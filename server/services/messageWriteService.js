const { randomUUID } = require("node:crypto");
const { Op } = require("sequelize");
const db = require("../models");
const OUTBOX_EVENT_TYPES = require("../constants/outboxEventTypes");
const auditLogService = require("./auditLogService");
const cacheService = require("./cacheService");
const conversationService = require("./conversationService");
const { conversationKey, conversationPageKey } = require("./cacheKeys");
const httpError = require("../utils/httpError");
const attachmentService = require("./messageAttachmentService");
const friendshipService = require("./friendshipService");
const notificationService = require("./notificationService");
const preferences = require("./conversationPreferenceService");
const { toPlainMessage, withReplySummary } = require("./messageView");
const groupAccessService = require("./groupAccessService");
const { acquireGroupMessageOrderLock } = require("./groupMessageOrderLock");

async function recordMessageCreated({
  conversationId,
  kind = "direct",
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
    ...(kind === "group" ? { kind: "group" } : {}),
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
  groupId = null,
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
    result = await db.sequelize.transaction(
      {
        isolationLevel: db.Sequelize.Transaction.ISOLATION_LEVELS.SERIALIZABLE,
      },
      async (transaction) => {
        let resolvedConversationId = conversationId;
        let resolvedReceiverId = receiverId;
        let groupRecipientIds = null;
        let groupJoinCursor = null;

        if (groupId !== null) {
          const group = await db.Group.findByPk(groupId, { transaction });
          if (!group)
            throw httpError(404, "GROUP_NOT_FOUND", "Group not found");
          resolvedConversationId = Number(group.conversationId);
          await acquireGroupMessageOrderLock(groupId, transaction);
          const groupMembership =
            await groupAccessService.requireActiveGroupMember(
              groupId,
              senderId,
              transaction,
            );
          groupJoinCursor = Number(groupMembership.joinedAfterMessageId || 0);
          const activeMembers = await db.GroupMember.findAll({
            attributes: ["userId"],
            where: { groupId, leftAt: null },
            transaction,
          });
          groupRecipientIds = activeMembers.map(({ userId }) => Number(userId));
          resolvedReceiverId = null;
        }

        if (!resolvedConversationId) {
          const conversation =
            await conversationService.getOrCreateDirectConversation(
              senderId,
              resolvedReceiverId,
              { transaction },
            );
          resolvedConversationId = conversation.conversationId;
        } else if (groupId === null) {
          const conversation = await db.Conversation.findByPk(
            resolvedConversationId,
            { attributes: ["conversationKind"], transaction },
          );
          if (conversation?.conversationKind !== "direct") {
            throw httpError(
              404,
              "CONVERSATION_NOT_FOUND",
              "Conversation not found",
            );
          }
          const participants = await db.ConversationParticipant.findAll({
            attributes: ["userId"],
            where: { conversationId: resolvedConversationId },
            order: [["userId", "ASC"]],
            transaction,
          });
          const participantIds = participants.map(({ userId }) =>
            Number(userId),
          );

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
            target.deletedAt ||
            (groupJoinCursor !== null &&
              Number(target.MessageId) <= groupJoinCursor)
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
        const notificationRecipients = groupRecipientIds
          ? groupRecipientIds.filter((id) => id !== Number(senderId))
          : [Number(resolvedReceiverId)].filter(
              (id) => id !== Number(senderId),
            );
        for (const recipientId of notificationRecipients) {
          await notificationService.recordMessage(
            recipientId,
            senderId,
            savedMessage.MessageId,
            resolvedConversationId,
            transaction,
          );
          await preferences.clearArchiveForIncoming(
            recipientId,
            resolvedConversationId,
            transaction,
          );
        }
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
          kind: groupId === null ? "direct" : "group",
          recipientUserIds:
            groupRecipientIds ||
            (participantUserIds.length > 0
              ? participantUserIds
              : [resolvedReceiverId]),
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
      },
    );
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
    ...(result.receiverId == null
      ? []
      : [
          cacheService.invalidate(conversationKey(senderId, result.receiverId)),
        ]),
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

async function addMessageToConversation(
  senderId,
  conversationId,
  message,
  options = {},
) {
  return sendMessageInTransaction({
    senderId,
    conversationId,
    message,
    ...options,
  });
}

async function addMessageToGroup(groupId, senderId, message, options = {}) {
  const group = await db.Group.findByPk(groupId, {
    attributes: ["conversationId"],
  });
  if (!group) throw httpError(404, "GROUP_NOT_FOUND", "Group not found");
  return sendMessageInTransaction({
    senderId,
    conversationId: Number(group.conversationId),
    groupId: Number(groupId),
    message,
    ...options,
  });
}

async function addMessage(senderId, receiverId, message) {
  return sendMessageInTransaction({ senderId, receiverId, message });
}

module.exports = { addMessage, addMessageToConversation, addMessageToGroup };
