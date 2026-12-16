const { randomUUID } = require("node:crypto");
const { Op } = require("sequelize");
const db = require("../models");
const OUTBOX_EVENT_TYPES = require("../constants/outboxEventTypes");
const auditLogService = require("./auditLogService");
const cacheService = require("./cacheService");
const conversationService = require("./conversationService");
const { conversationKey, conversationPageKey } = require("./cacheKeys");
const historyService = require("./messageHistoryService");
const { toPlainMessage, withReplySummary } = require("./messageView");
const httpError = require("../utils/httpError");
const attachmentService = require("./messageAttachmentService");
const friendshipService = require("./friendshipService");
const notificationService = require("./notificationService");

const MESSAGE_HISTORY_TTL_SECONDS = 30;
const { MESSAGE_PAGE_SIZE } = historyService;

async function recordMessageCreated({
  conversationId,
  messageId,
  senderId,
  recipientUserIds,
  transaction,
}) {
  const eventId = randomUUID();
  const payload = {
    eventId,
    conversationId: Number(conversationId),
    messageId: Number(messageId),
    senderId: Number(senderId),
    recipientUserIds: [...new Set(recipientUserIds.map(Number))].filter(
      (userId) => userId !== Number(senderId),
    ),
  };

  await db.MessageReadReceipt.create(
    { MessageId: messageId, UserId: senderId },
    { transaction },
  );
  await db.OutboxEvent.create(
    {
      eventId,
      eventType: OUTBOX_EVENT_TYPES.CHAT_MESSAGE_CREATED,
      payload: JSON.stringify(payload),
    },
    { transaction },
  );
}

/**
 * Hàm helper duy nhất xử lý trọn gói transaction, tạo tin nhắn, outbox, audit log và cache invalidation.
 */
async function sendMessageInTransaction({
  senderId,
  receiverId,
  conversationId,
  message,
  attachmentIds = [],
  clientMessageId = null,
  replyToMessageId = null,
}) {
  if (clientMessageId) {
    const existing = await db.Message.findOne({
      where: { SenderId: senderId, clientMessageId },
    });
    if (existing) {
      if (Number(existing.ConversationId) !== Number(conversationId))
        throw httpError(
          409,
          "MESSAGE_ID_REUSED",
          "Message ID belongs to another conversation",
        );
      await attachmentService.requireParticipant(conversationId, senderId);
      const byId = await attachmentService.attachmentsForMessages([
        existing.MessageId,
      ]);
      const attachments = byId.get(String(existing.MessageId)) || [];
      if (
        existing.MessageText !== message ||
        Number(existing.replyToMessageId || 0) !==
          Number(replyToMessageId || 0) ||
        attachments.map((item) => item.attachmentId).join(",") !==
          attachmentIds.join(",")
      )
        throw httpError(
          409,
          "MESSAGE_ID_REUSED",
          "Message ID was already used",
        );
      return withReplySummary(
        { ...toPlainMessage(existing), attachments },
        conversationId,
      );
    }
  }
  let result;
  try {
    result = await db.sequelize.transaction(async (transaction) => {
      let resolvedConversationId = conversationId;
      let resolvedReceiverId = receiverId;

      if (!resolvedConversationId) {
        const conversation =
          await conversationService.getOrCreateDirectConversation(
            senderId,
            resolvedReceiverId,
            { transaction },
          );
        resolvedConversationId = conversation.conversationId;
      } else {
        const participants = await db.ConversationParticipant.findAll({
          attributes: ["userId"],
          where: { conversationId: resolvedConversationId },
          order: [["userId", "ASC"]],
          transaction,
        });
        const participantIds = participants.map(({ userId }) => Number(userId));

        if (!participantIds.includes(Number(senderId))) {
          throw httpError(
            404,
            "CONVERSATION_NOT_FOUND",
            "Conversation not found",
          );
        }
        if (participantIds.length < 1 || participantIds.length > 2) {
          throw httpError(
            409,
            "GROUP_MESSAGES_UNSUPPORTED",
            "Group messaging is not available",
          );
        }

        resolvedReceiverId =
          participantIds.find((userId) => userId !== Number(senderId)) ??
          Number(senderId);
        await friendshipService.requireFriend(
          senderId,
          resolvedReceiverId,
          transaction,
        );
      }

      if (attachmentIds.length) {
        const pendingAttachments = await db.MessageAttachment.findAll({
          where: {
            attachmentId: attachmentIds,
            conversationId: resolvedConversationId,
            uploaderId: senderId,
            MessageId: null,
            cleanupState: "pending",
            expiresAt: { [Op.gt]: new Date() },
          },
          transaction,
        });
        if (pendingAttachments.length !== attachmentIds.length)
          throw httpError(
            409,
            "ATTACHMENT_UNAVAILABLE",
            "One or more files are unavailable",
          );
      }
      if (replyToMessageId !== null) {
        const target = await db.Message.findOne({
          where: { MessageId: replyToMessageId },
          transaction,
        });
        if (
          !target ||
          Number(target.ConversationId) !== Number(resolvedConversationId) ||
          target.deletedAt
        ) {
          throw httpError(
            404,
            "REPLY_TARGET_NOT_FOUND",
            "Reply target not found",
          );
        }
      }
      const savedMessage = await db.Message.create(
        {
          ConversationId: resolvedConversationId,
          SenderId: senderId,
          MessageText: message,
          ...(replyToMessageId !== null ? { replyToMessageId } : {}),
          ...(clientMessageId ? { clientMessageId } : {}),
        },
        { transaction },
      );
      await notificationService.recordMessage(
        resolvedReceiverId,
        senderId,
        savedMessage.MessageId,
        resolvedConversationId,
        transaction,
      );
      for (const [position, attachmentId] of attachmentIds.entries()) {
        const [updated] = await db.MessageAttachment.update(
          {
            MessageId: savedMessage.MessageId,
            position,
            cleanupState: "attached",
          },
          {
            where: { attachmentId, MessageId: null, cleanupState: "pending" },
            transaction,
          },
        );
        if (updated !== 1)
          throw httpError(
            409,
            "ATTACHMENT_UNAVAILABLE",
            "File was already sent",
          );
      }

      const allParticipants = await db.ConversationParticipant.findAll({
        attributes: ["userId"],
        where: { conversationId: resolvedConversationId },
        transaction,
      });
      const participantUserIds = allParticipants.map((p) => Number(p.userId));

      await recordMessageCreated({
        conversationId: resolvedConversationId,
        messageId: savedMessage.MessageId,
        senderId,
        recipientUserIds:
          participantUserIds.length > 0
            ? participantUserIds
            : [resolvedReceiverId],
        transaction,
      });

      await auditLogService.recordEvent(
        {
          eventType: auditLogService.EVENT_TYPES.MESSAGE_SENT,
          actorUserId: senderId,
          targetUserId: resolvedReceiverId,
        },
        { transaction },
      );

      return {
        savedMessage,
        conversationId: resolvedConversationId,
        receiverId: resolvedReceiverId,
      };
    });
  } catch (error) {
    if (
      clientMessageId &&
      (error.name === "SequelizeUniqueConstraintError" ||
        [2601, 2627].includes(error.parent?.number))
    ) {
      const committed = await db.Message.findOne({
        where: { SenderId: senderId, clientMessageId },
      });
      if (committed)
        return sendMessageInTransaction({
          senderId,
          receiverId,
          conversationId,
          message,
          attachmentIds,
          clientMessageId,
          replyToMessageId,
        });
    }
    throw error;
  }

  await Promise.all([
    cacheService.invalidate(conversationPageKey(result.conversationId)),
    cacheService.invalidate(conversationKey(senderId, result.receiverId)),
  ]);

  if (!attachmentIds.length)
    return withReplySummary(result.savedMessage, result.conversationId);
  const byId = await attachmentService.attachmentsForMessages([
    result.savedMessage.MessageId,
  ]);
  return withReplySummary(
    {
      ...toPlainMessage(result.savedMessage),
      attachments: byId.get(String(result.savedMessage.MessageId)) || [],
    },
    result.conversationId,
  );
}

async function mutateMessage(userId, conversationId, messageId, text) {
  await friendshipService.requireConversationFriendship(conversationId, userId);
  const result = await db.sequelize.transaction(async (transaction) => {
    const membership = await db.ConversationParticipant.findOne({
      where: { conversationId, userId },
      transaction,
    });
    if (!membership)
      throw httpError(404, "CONVERSATION_NOT_FOUND", "Conversation not found");
    const message = await db.Message.findOne({
      where: { MessageId: messageId, ConversationId: conversationId },
      transaction,
    });
    if (!message || Number(message.SenderId) !== Number(userId))
      throw httpError(404, "MESSAGE_NOT_FOUND", "Message not found");
    if (message.deletedAt) {
      if (text !== null)
        throw httpError(409, "MESSAGE_REMOVED", "Message was removed");
      return { ...toPlainMessage(message), MessageText: null };
    }
    if (text !== null) {
      const attachmentCount = await db.MessageAttachment.count({
        where: { MessageId: messageId, cleanupState: "attached" },
        transaction,
      });
      if (attachmentCount)
        throw httpError(
          409,
          "MESSAGE_HAS_FILES",
          "File messages cannot be edited",
        );
    }
    const now = new Date();
    const revision = Number(message.revision || 0);
    const values =
      text === null
        ? { MessageText: null, deletedAt: now, revision: revision + 1 }
        : { MessageText: text, editedAt: now, revision: revision + 1 };
    const [updated] = await db.Message.update(values, {
      where: {
        MessageId: messageId,
        ConversationId: conversationId,
        SenderId: userId,
        revision,
        deletedAt: null,
      },
      transaction,
    });
    if (updated !== 1)
      throw httpError(409, "MESSAGE_CHANGED", "Message changed; please retry");
    if (text === null)
      await db.MessageAttachment.update(
        { cleanupState: "revoked" },
        {
          where: { MessageId: messageId, cleanupState: "attached" },
          transaction,
        },
      );
    const participants = await db.ConversationParticipant.findAll({
      attributes: ["userId"],
      where: { conversationId },
      transaction,
    });
    const eventId = randomUUID();
    await db.OutboxEvent.create(
      {
        eventId,
        eventType: OUTBOX_EVENT_TYPES.CHAT_MESSAGE_CHANGED,
        payload: JSON.stringify({
          eventId,
          conversationId: Number(conversationId),
          messageId: Number(messageId),
          senderId: Number(userId),
          recipientUserIds: participants
            .map((row) => Number(row.userId))
            .filter((id) => id !== Number(userId)),
        }),
      },
      { transaction },
    );
    await auditLogService.recordEvent(
      {
        eventType:
          text === null
            ? auditLogService.EVENT_TYPES.MESSAGE_UNSENT
            : auditLogService.EVENT_TYPES.MESSAGE_EDITED,
        actorUserId: userId,
        targetUserId:
          participants.find((row) => Number(row.userId) !== Number(userId))
            ?.userId ?? userId,
      },
      { transaction },
    );
    return { ...toPlainMessage(message), ...values };
  });
  await cacheService.invalidate(conversationPageKey(conversationId));
  return result;
}

const messageService = {
  MESSAGE_PAGE_SIZE,

  addMessageToConversation: async (
    senderId,
    conversationId,
    message,
    options = {},
  ) => {
    return sendMessageInTransaction({
      senderId,
      conversationId,
      message,
      ...options,
    });
  },

  getAllMessageOfRoom: historyService.getAllMessageOfRoom,

  getMessagePage: historyService.getMessagePage,
  getMessagePageAfter: historyService.getMessagePageAfter,
  searchMessages: historyService.searchMessages,
  editMessage: (userId, conversationId, messageId, text) => {
    if (typeof text !== "string" || !text.trim() || text.length > 4000)
      throw httpError(
        400,
        "INVALID_MESSAGE",
        "Message must contain 1 to 4000 characters",
      );
    return mutateMessage(userId, conversationId, messageId, text.trim());
  },
  unsendMessage: (userId, conversationId, messageId) =>
    mutateMessage(userId, conversationId, messageId, null),

  addMessage: async (senderId, receiverId, message) => {
    return sendMessageInTransaction({
      senderId,
      receiverId,
      message,
    });
  },
};

module.exports = messageService;
