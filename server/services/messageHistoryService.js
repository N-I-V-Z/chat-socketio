const { Op, fn, col, where } = require("sequelize");
const db = require("../models");
const cacheService = require("./cacheService");
const conversationService = require("./conversationService");
const { conversationKey, conversationPageKey } = require("./cacheKeys");
const httpError = require("../utils/httpError");
const attachmentService = require("./messageAttachmentService");
const friendshipService = require("./friendshipService");
const metrics = require("./metrics");
const { toPlainMessage } = require("./messageView");
const groupAccessService = require("./groupAccessService");
const MESSAGE_HISTORY_TTL_SECONDS = 30;
const MESSAGE_PAGE_SIZE = 30;

async function getMessagePage(
  userId,
  conversationId,
  beforeMessageId = null,
  afterMessageId = null,
  groupId = null,
) {
  let joinCursor = null;
  if (groupId !== null) {
    const group = await db.Group.findOne({
      where: { groupId, conversationId },
      attributes: ["groupId"],
    });
    if (!group) throw httpError(404, "GROUP_NOT_FOUND", "Group not found");
    const membership = await groupAccessService.requireActiveGroupMember(
      groupId,
      userId,
    );
    joinCursor = Number(membership.joinedAfterMessageId || 0);
  } else {
    const conversation = await db.Conversation.findByPk(conversationId, {
      attributes: ["conversationKind"],
    });
    if (conversation?.conversationKind === "group") {
      throw httpError(404, "CONVERSATION_NOT_FOUND", "Conversation not found");
    } else {
      await friendshipService.requireConversationFriendship(
        conversationId,
        userId,
      );
    }
  }
  const membership = await db.ConversationParticipant.findOne({
    attributes: ["conversationId"],
    where: { conversationId, userId },
  });
  if (!membership) {
    throw httpError(404, "CONVERSATION_NOT_FOUND", "Conversation not found");
  }

  const loadPage = async () => {
    const where = { ConversationId: conversationId };
    if (joinCursor !== null) where.MessageId = { [Op.gt]: joinCursor };
    if (beforeMessageId !== null) {
      where.MessageId = {
        ...(joinCursor !== null ? { [Op.gt]: joinCursor } : {}),
        [Op.lt]: beforeMessageId,
      };
    } else if (afterMessageId !== null) {
      where.MessageId = {
        [Op.gt]:
          joinCursor === null
            ? afterMessageId
            : Math.max(joinCursor, Number(afterMessageId)),
      };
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
    afterMessageId === null && joinCursor === null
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
        where: {
          ConversationId: conversationId,
          MessageId:
            joinCursor === null
              ? replyIds
              : { [Op.in]: replyIds, [Op.gt]: joinCursor },
        },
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

  const activeMemberIds =
    joinCursor === null
      ? null
      : (
          await db.GroupMember.findAll({
            attributes: ["userId"],
            where: { groupId, leftAt: null },
          })
        ).map(({ userId }) => Number(userId));
  const receipts = await db.MessageReadReceipt.findAll({
    attributes: ["MessageId", "UserId", "readAt"],
    where: {
      MessageId: pageIds,
      ...(activeMemberIds === null ? {} : { UserId: activeMemberIds }),
    },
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

async function searchMessagesInternal(
  userId,
  conversationId,
  query,
  beforeMessageId = null,
  groupId = null,
) {
  let joinCursor = null;
  if (groupId !== null) {
    const group = await db.Group.findOne({
      where: { groupId, conversationId },
    });
    if (!group) throw httpError(404, "GROUP_NOT_FOUND", "Group not found");
    const membership = await groupAccessService.requireActiveGroupMember(
      groupId,
      userId,
    );
    joinCursor = Number(membership.joinedAfterMessageId || 0);
  } else {
    const conversation = await db.Conversation.findByPk(conversationId, {
      attributes: ["conversationKind"],
    });
    if (conversation?.conversationKind === "group")
      throw httpError(404, "CONVERSATION_NOT_FOUND", "Conversation not found");
    await friendshipService.requireConversationFriendship(
      conversationId,
      userId,
    );
  }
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
      ...(joinCursor === null ? {} : { MessageId: { [Op.gt]: joinCursor } }),
      ...(beforeMessageId === null
        ? {}
        : {
            MessageId: {
              ...(joinCursor === null ? {} : { [Op.gt]: joinCursor }),
              [Op.lt]: beforeMessageId,
            },
          }),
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

async function searchMessages(...args) {
  const stop = metrics.chatQueryDuration.startTimer({ query: "search" });
  try {
    return await searchMessagesInternal(...args);
  } finally {
    stop();
  }
}

async function getAllMessageOfRoom(userId, receiverId) {
  const conversation = await conversationService.getOrCreateDirectConversation(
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
}

module.exports = {
  MESSAGE_PAGE_SIZE,
  getAllMessageOfRoom,
  getMessagePage,
  getMessagePageAfter,
  searchMessages,
};
