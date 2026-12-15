const { randomUUID } = require("node:crypto");
const { Op, fn, col, where } = require("sequelize");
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

const MESSAGE_HISTORY_TTL_SECONDS = 30;
const MESSAGE_PAGE_SIZE = 30;

function toPlainMessage(message) {
  return typeof message.get === "function"
    ? message.get({ plain: true })
    : message;
}

async function withReplySummary(message, conversationId) {
  if (!message.replyToMessageId) return message;
  const target = await db.Message.findOne({
    attributes: [
      "MessageId",
      "SenderId",
      "MessageText",
      "deletedAt",
      "revision",
    ],
    where: {
      MessageId: message.replyToMessageId,
      ConversationId: conversationId,
    },
  });
  const replyTo = target ? toPlainMessage(target) : null;
  return {
    ...toPlainMessage(message),
    replyTo: replyTo
      ? {
          ...replyTo,
          MessageText: replyTo.deletedAt ? null : replyTo.MessageText,
        }
      : {
          MessageId: message.replyToMessageId,
          MessageText: null,
          deletedAt: new Date(),
        },
  };
}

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

async function getMessagePage(
  userId,
  conversationId,
  beforeMessageId = null,
  afterMessageId = null,
) {
  await friendshipService.requireConversationFriendship(conversationId, userId);
  const membership = await db.ConversationParticipant.findOne({
    attributes: ["conversationId"],
    where: { conversationId, userId },
  });
  if (!membership) {
    throw httpError(404, "CONVERSATION_NOT_FOUND", "Conversation not found");
  }

  const loadPage = async () => {
    const where = { ConversationId: conversationId };
    if (beforeMessageId !== null) {
      where.MessageId = { [Op.lt]: beforeMessageId };
    } else if (afterMessageId !== null) {
      where.MessageId = { [Op.gt]: afterMessageId };
    }

    const rows = await db.Message.findAll({
      attributes: [
        "MessageId",
        "ConversationId",
        "SenderId",
        "MessageText",
        "Timestamp",
        "replyToMessageId",
        "editedAt",
        "deletedAt",
        "revision",
      ],
      where,
      order: [["MessageId", afterMessageId === null ? "DESC" : "ASC"]],
      limit: MESSAGE_PAGE_SIZE + 1,
    });
    const hasMore = rows.length > MESSAGE_PAGE_SIZE;
    const selected = rows.slice(0, MESSAGE_PAGE_SIZE);
    const items = (afterMessageId === null ? selected.reverse() : selected).map(
      toPlainMessage,
    );

    return {
      items,
      hasMore,
      nextCursor:
        hasMore && items.length > 0
          ? Number(
              afterMessageId === null
                ? items[0].MessageId
                : items[items.length - 1].MessageId,
            )
          : null,
    };
  };
  const page =
    afterMessageId === null
      ? await cacheService.getOrLoad(
          conversationPageKey(conversationId, beforeMessageId),
          MESSAGE_HISTORY_TTL_SECONDS,
          loadPage,
        )
      : await loadPage();

  if (page.items.length === 0) return page;

  const pageIds = page.items.map(({ MessageId }) => MessageId);
  const freshRows = await db.Message.findAll({
    attributes: [
      "MessageId",
      "ConversationId",
      "SenderId",
      "MessageText",
      "Timestamp",
      "replyToMessageId",
      "editedAt",
      "deletedAt",
      "revision",
    ],
    where: { ConversationId: conversationId, MessageId: pageIds },
  });
  const freshById = new Map(
    freshRows.map((row) => {
      const item = toPlainMessage(row);
      return [String(item.MessageId), item];
    }),
  );
  const freshItems = page.items.map(
    (cached) =>
      freshById.get(String(cached.MessageId)) || {
        MessageId: cached.MessageId,
        ConversationId: conversationId,
        SenderId: cached.SenderId,
        MessageText: null,
        deletedAt: new Date(),
        revision: cached.revision ?? 0,
      },
  );
  const replyIds = [
    ...new Set(freshItems.map((item) => item.replyToMessageId).filter(Boolean)),
  ];
  const replyRows = replyIds.length
    ? await db.Message.findAll({
        attributes: [
          "MessageId",
          "SenderId",
          "MessageText",
          "deletedAt",
          "revision",
        ],
        where: { ConversationId: conversationId, MessageId: replyIds },
      })
    : [];
  const repliesById = new Map(
    replyRows.map((row) => {
      const item = toPlainMessage(row);
      return [
        String(item.MessageId),
        {
          ...item,
          MessageText: item.deletedAt ? null : item.MessageText,
        },
      ];
    }),
  );
  const attachmentsById = await attachmentService.attachmentsForMessages(
    freshItems
      .filter((item) => !item.deletedAt)
      .map(({ MessageId }) => MessageId),
  );

  const receipts = await db.MessageReadReceipt.findAll({
    attributes: ["MessageId", "UserId", "readAt"],
    where: { MessageId: pageIds },
    raw: true,
  });
  const receiptsByMessageId = new Map();
  for (const receipt of receipts) {
    const key = String(receipt.MessageId);
    const messageReceipts = receiptsByMessageId.get(key) || [];
    messageReceipts.push({
      UserId: receipt.UserId,
      readAt: receipt.readAt,
    });
    receiptsByMessageId.set(key, messageReceipts);
  }

  return {
    ...page,
    items: freshItems.map((item) => ({
      ...item,
      MessageText: item.deletedAt ? null : item.MessageText,
      replyTo: item.replyToMessageId
        ? repliesById.get(String(item.replyToMessageId)) || {
            MessageId: item.replyToMessageId,
            MessageText: null,
            deletedAt: new Date(),
          }
        : null,
      attachments: item.deletedAt
        ? []
        : attachmentsById.get(String(item.MessageId)) || [],
      readReceipts: receiptsByMessageId.get(String(item.MessageId)) || [],
    })),
  };
}

function getMessagePageAfter(userId, conversationId, afterMessageId) {
  return getMessagePage(userId, conversationId, null, afterMessageId);
}

async function searchMessages(
  userId,
  conversationId,
  query,
  beforeMessageId = null,
) {
  await friendshipService.requireConversationFriendship(conversationId, userId);
  const membership = await db.ConversationParticipant.findOne({
    attributes: ["conversationId"],
    where: { conversationId, userId },
  });
  if (!membership) {
    throw httpError(404, "CONVERSATION_NOT_FOUND", "Conversation not found");
  }

  const rows = await db.Message.findAll({
    attributes: ["MessageId", "SenderId", "MessageText", "Timestamp"],
    where: {
      ConversationId: conversationId,
      deletedAt: null,
      ...(beforeMessageId === null
        ? {}
        : { MessageId: { [Op.lt]: beforeMessageId } }),
      [Op.and]: where(fn("CHARINDEX", query.trim(), col("MessageText")), {
        [Op.gt]: 0,
      }),
    },
    order: [["MessageId", "DESC"]],
    limit: MESSAGE_PAGE_SIZE + 1,
  });
  const hasMore = rows.length > MESSAGE_PAGE_SIZE;
  const items = rows.slice(0, MESSAGE_PAGE_SIZE).map(toPlainMessage);
  return {
    items,
    hasMore,
    nextCursor: hasMore ? Number(items[items.length - 1].MessageId) : null,
  };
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

  getAllMessageOfRoom: async (userId, receiverId) => {
    const conversation =
      await conversationService.getOrCreateDirectConversation(
        userId,
        receiverId,
      );

    const cached = await cacheService.getOrLoad(
      conversationKey(userId, receiverId),
      MESSAGE_HISTORY_TTL_SECONDS,
      () =>
        db.Message.findAll({
          where: { ConversationId: conversation.conversationId },
          order: [
            ["Timestamp", "ASC"],
            ["MessageId", "ASC"],
          ],
        }),
    );
    if (!cached.length) return cached;
    const current = await db.Message.findAll({
      where: {
        ConversationId: conversation.conversationId,
        MessageId: cached.map((row) => row.MessageId),
      },
    });
    const byId = new Map(
      current.map((row) => {
        const plain = toPlainMessage(row);
        return [String(plain.MessageId), plain];
      }),
    );
    return cached.map((row) => {
      const plain = toPlainMessage(row);
      const fresh = byId.get(String(plain.MessageId));
      return fresh
        ? { ...fresh, MessageText: fresh.deletedAt ? null : fresh.MessageText }
        : { ...plain, MessageText: null, deletedAt: new Date() };
    });
  },

  getMessagePage,
  getMessagePageAfter,
  searchMessages,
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
