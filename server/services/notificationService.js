const { Op } = require("sequelize");
const db = require("../models");
const httpError = require("../utils/httpError");

const PAGE_SIZE = 30;
const FRIEND_TYPES = ["friend_invitation", "friend_accepted"];
const SOCIAL_TYPES = [...FRIEND_TYPES, "group_invitation"];

async function recordFriend(type, userId, actorId, subjectId, transaction) {
  if (!FRIEND_TYPES.includes(type))
    throw new Error("Invalid friend notification type");
  return db.Notification.create(
    {
      userId,
      actorId,
      type,
      subjectId,
      createdAt: new Date(),
      readAt: null,
    },
    { transaction },
  );
}

async function recordGroupInvitation(
  userId,
  actorId,
  invitationId,
  conversationId,
  transaction,
) {
  return db.Notification.create(
    {
      userId,
      actorId,
      type: "group_invitation",
      subjectId: invitationId,
      conversationId,
      createdAt: new Date(),
      readAt: null,
    },
    { transaction },
  );
}

async function recordMessage(
  userId,
  actorId,
  messageId,
  conversationId,
  transaction,
) {
  if (Number(userId) === Number(actorId)) return;
  return db.Notification.create(
    {
      userId,
      actorId,
      type: "message",
      subjectId: messageId,
      conversationId,
      createdAt: new Date(),
      readAt: null,
    },
    { transaction },
  );
}

function parseCursor(value) {
  if (value === undefined || value === null || value === "") return null;
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1)
    throw httpError(
      400,
      "INVALID_NOTIFICATION_CURSOR",
      "Invalid notification cursor",
    );
  return id;
}

async function list(userId, beforeId) {
  const cursor = parseCursor(beforeId);
  const rows = await db.Notification.findAll({
    where: {
      userId,
      [Op.or]: [
        { type: { [Op.in]: SOCIAL_TYPES } },
        { type: "message", readAt: { [Op.ne]: null } },
      ],
      ...(cursor ? { notificationId: { [Op.lt]: cursor } } : {}),
    },
    order: [["notificationId", "DESC"]],
    limit: PAGE_SIZE + 1,
  });
  const hasMore = rows.length > PAGE_SIZE;
  const page = rows.slice(0, PAGE_SIZE);
  const actorIds = [...new Set(page.map((row) => Number(row.actorId)))];
  const actors = actorIds.length
    ? await db.Users.findAll({
        where: { userId: actorIds },
        attributes: ["userId", "userName"],
      })
    : [];
  const names = new Map(
    actors.map((actor) => [Number(actor.userId), actor.userName]),
  );
  const conversationIds = [
    ...new Set(
      page
        .filter((row) => row.type === "message" && row.conversationId != null)
        .map((row) => Number(row.conversationId)),
    ),
  ];
  const groups = conversationIds.length
    ? await db.Group.findAll({
        where: { conversationId: conversationIds },
        attributes: ["groupId", "conversationId", "name"],
      })
    : [];
  const groupByConversation = new Map(
    groups.map((group) => [Number(group.conversationId), group]),
  );
  const unreadFriendCount = await unreadFriendCountForUser(userId);
  return {
    items: page.map((row) => {
      const group = groupByConversation.get(Number(row.conversationId));
      return {
        notificationId: Number(row.notificationId),
        type: row.type,
        actorId: Number(row.actorId),
        actorName:
          names.get(Number(row.actorId)) || `Người dùng #${row.actorId}`,
        conversationId:
          row.conversationId == null ? null : Number(row.conversationId),
        ...(group
          ? {
              conversationKind: "group",
              groupId: Number(group.groupId),
              conversationName: group.name,
            }
          : {}),
        createdAt: row.createdAt,
        readAt: row.readAt,
      };
    }),
    nextCursor: hasMore ? Number(page[page.length - 1].notificationId) : null,
    hasMore,
    unreadFriendCount: Number(unreadFriendCount),
  };
}

async function unreadFriendCountForUser(userId) {
  return Number(
    await db.Notification.count({
      where: { userId, type: { [Op.in]: SOCIAL_TYPES }, readAt: null },
    }),
  );
}

async function markFriendRead(userId) {
  const [readCount] = await db.Notification.update(
    { readAt: new Date() },
    {
      where: {
        userId,
        type: { [Op.in]: SOCIAL_TYPES },
        readAt: null,
      },
    },
  );
  return { readCount };
}

async function markMessagesRead(
  userId,
  conversationId,
  upToMessageId,
  transaction,
) {
  await db.Notification.update(
    { readAt: new Date() },
    {
      where: {
        userId,
        conversationId,
        type: "message",
        readAt: null,
        subjectId: { [Op.lte]: upToMessageId },
      },
      transaction,
    },
  );
}

module.exports = {
  recordFriend,
  recordGroupInvitation,
  recordMessage,
  list,
  unreadFriendCount: unreadFriendCountForUser,
  markFriendRead,
  markMessagesRead,
};
