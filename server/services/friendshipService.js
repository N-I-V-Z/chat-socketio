const { randomBytes } = require("node:crypto");
const { Op } = require("sequelize");
const db = require("../models");
const httpError = require("../utils/httpError");
const notifications = require("./notificationService");

function normalizeCode(value) {
  const code = typeof value === "string" ? value.trim().toUpperCase() : "";
  if (!/^[A-Z0-9][A-Z0-9-]{2,30}[A-Z0-9]$/.test(code))
    throw httpError(
      400,
      "INVALID_FRIEND_CODE",
      "Friend code must have 4 to 32 letters, numbers or hyphens",
    );
  return code;
}

function generateCode() {
  return randomBytes(10).toString("hex").toUpperCase();
}

function pair(first, second) {
  const a = Number(first);
  const b = Number(second);
  if (
    !Number.isSafeInteger(a) ||
    !Number.isSafeInteger(b) ||
    a < 1 ||
    b < 1 ||
    a === b
  )
    throw httpError(400, "INVALID_FRIEND", "Choose another user");
  return { lowerUserId: Math.min(a, b), higherUserId: Math.max(a, b) };
}

async function isFriend(first, second, transaction) {
  if (Number(first) === Number(second)) return true;
  const row = await db.Friendship.findOne({
    where: { ...pair(first, second), status: "accepted" },
    attributes: ["friendshipId"],
    ...(transaction ? { transaction } : {}),
  });
  return Boolean(row);
}

async function acceptedFriendIds(userId) {
  const id = Number(userId);
  const rows = await db.Friendship.findAll({
    where: {
      status: "accepted",
      [Op.or]: [{ lowerUserId: id }, { higherUserId: id }],
    },
    attributes: ["lowerUserId", "higherUserId"],
  });
  return [
    ...new Set(
      rows.map((row) =>
        Number(row.lowerUserId) === id
          ? Number(row.higherUserId)
          : Number(row.lowerUserId),
      ),
    ),
  ];
}

async function requireFriend(first, second, transaction) {
  if (!(await isFriend(first, second, transaction)))
    throw httpError(404, "CONVERSATION_NOT_FOUND", "Conversation not found");
}

async function requireConversationFriendship(
  conversationId,
  userId,
  transaction,
) {
  const participants = await db.ConversationParticipant.findAll({
    where: { conversationId },
    attributes: ["userId"],
    ...(transaction ? { transaction } : {}),
  });
  const ids = participants.map((item) => Number(item.userId));
  if (!ids.includes(Number(userId)) || ids.length < 1 || ids.length > 2)
    throw httpError(404, "CONVERSATION_NOT_FOUND", "Conversation not found");
  await requireFriend(ids[0], ids[ids.length - 1], transaction);
  return ids;
}

async function updateCode(userId, value) {
  const code = normalizeCode(value);
  try {
    const [updated] = await db.Users.update(
      { friendCode: code },
      { where: { userId } },
    );
    if (!updated) throw httpError(404, "USER_NOT_FOUND", "User not found");
  } catch (error) {
    if (
      error.name === "SequelizeUniqueConstraintError" ||
      error.parent?.number === 2601 ||
      error.parent?.number === 2627
    )
      throw httpError(409, "FRIEND_CODE_TAKEN", "Friend code is already used");
    throw error;
  }
  return { friendCode: code };
}

async function lookup(code, userId) {
  const user = await db.Users.findOne({
    where: { friendCode: normalizeCode(code), isActive: true },
    attributes: ["userId", "userName", "avatarFileId", "friendCode"],
  });
  if (!user || Number(user.userId) === Number(userId))
    throw httpError(404, "USER_NOT_FOUND", "User not found");
  const relation = await db.Friendship.findOne({
    where: pair(userId, user.userId),
  });
  return {
    userId: user.userId,
    userName: user.userName,
    avatarFileId: user.avatarFileId || null,
    friendCode: user.friendCode,
    relationship:
      relation?.status === "accepted"
        ? "friend"
        : relation?.recipientId === Number(userId)
          ? "received"
          : relation
            ? "sent"
            : "none",
    invitationId: relation?.status === "pending" ? relation.friendshipId : null,
  };
}

async function list(userId) {
  const rows = await db.Friendship.findAll({
    where: {
      [Op.or]: [{ requesterId: userId }, { recipientId: userId }],
    },
    order: [["createdAt", "DESC"]],
  });
  const ids = [
    ...new Set(
      rows.map((row) =>
        Number(row.requesterId) === Number(userId)
          ? Number(row.recipientId)
          : Number(row.requesterId),
      ),
    ),
  ];
  const users = await db.Users.findAll({
    where: { userId: ids, isActive: true },
    attributes: ["userId", "userName", "avatarFileId"],
  });
  const byId = new Map(users.map((user) => [Number(user.userId), user]));
  const sent = [];
  const received = [];
  const friends = [];
  for (const row of rows) {
    const otherId =
      Number(row.requesterId) === Number(userId)
        ? Number(row.recipientId)
        : Number(row.requesterId);
    const other = byId.get(otherId);
    if (!other) continue;
    const item = {
      invitationId: row.friendshipId,
      userId: otherId,
      userName: other.userName,
      avatarFileId: other.avatarFileId || null,
      createdAt: row.createdAt,
    };
    if (row.status === "accepted") friends.push(item);
    else if (Number(row.requesterId) === Number(userId)) sent.push(item);
    else received.push(item);
  }
  return { friends, sent, received };
}

async function send(userId, code) {
  const target = await db.Users.findOne({
    where: { friendCode: normalizeCode(code), isActive: true },
    attributes: ["userId"],
  });
  if (!target) throw httpError(404, "USER_NOT_FOUND", "User not found");
  const keys = pair(userId, target.userId);
  const existing = await db.Friendship.findOne({ where: keys });
  if (existing)
    throw httpError(
      409,
      existing.status === "accepted"
        ? "ALREADY_FRIENDS"
        : existing.recipientId === Number(userId)
          ? "INVITATION_RECEIVED"
          : "INVITATION_PENDING",
      "Friendship already exists",
    );
  try {
    const row = await db.sequelize.transaction(async (transaction) => {
      const created = await db.Friendship.create(
        {
          ...keys,
          requesterId: userId,
          recipientId: target.userId,
          status: "pending",
        },
        { transaction },
      );
      await notifications.recordFriend(
        "friend_invitation",
        target.userId,
        userId,
        created.friendshipId,
        transaction,
      );
      return created;
    });
    return {
      invitationId: row.friendshipId,
      userId: target.userId,
      recipientId: target.userId,
    };
  } catch (error) {
    if (
      error.name === "SequelizeUniqueConstraintError" ||
      [2601, 2627].includes(error.parent?.number)
    )
      throw httpError(409, "INVITATION_PENDING", "Friendship already exists");
    throw error;
  }
}

async function transition(userId, invitationId, action) {
  const id = Number(invitationId);
  if (!Number.isSafeInteger(id) || id < 1)
    throw httpError(400, "INVALID_INVITATION", "Invalid invitation");
  if (!["accept", "reject", "cancel"].includes(action))
    throw httpError(
      400,
      "INVALID_INVITATION_ACTION",
      "Invalid invitation action",
    );
  const where = {
    friendshipId: id,
    status: "pending",
    ...(action === "cancel"
      ? { requesterId: userId }
      : { recipientId: userId }),
  };
  const prior = await db.Friendship.findOne({ where });
  if (!prior)
    throw httpError(404, "INVITATION_NOT_FOUND", "Invitation not found");
  if (action === "accept") {
    await db.sequelize.transaction(async (transaction) => {
      const [count] = await db.Friendship.update(
        { status: "accepted", acceptedAt: new Date() },
        { where, transaction },
      );
      if (!count)
        throw httpError(404, "INVITATION_NOT_FOUND", "Invitation not found");
      await notifications.recordFriend(
        "friend_accepted",
        prior.requesterId,
        prior.recipientId,
        id,
        transaction,
      );
    });
  } else {
    const count = await db.Friendship.destroy({ where });
    if (!count)
      throw httpError(404, "INVITATION_NOT_FOUND", "Invitation not found");
  }
  return {
    invitationId: id,
    status: action === "accept" ? "accepted" : "removed",
    otherUserId:
      Number(prior.requesterId) === Number(userId)
        ? Number(prior.recipientId)
        : Number(prior.requesterId),
  };
}

async function unfriend(userId, friendshipId) {
  const id = Number(friendshipId);
  if (!Number.isSafeInteger(id) || id < 1)
    throw httpError(400, "INVALID_FRIENDSHIP", "Invalid friendship");
  const where = {
    friendshipId: id,
    status: "accepted",
    [Op.or]: [{ requesterId: userId }, { recipientId: userId }],
  };
  const row = await db.Friendship.findOne({ where });
  if (!row) throw httpError(404, "FRIEND_NOT_FOUND", "Friend not found");
  const removed = await db.Friendship.destroy({ where });
  if (!removed) throw httpError(404, "FRIEND_NOT_FOUND", "Friend not found");
  return {
    friendshipId: id,
    otherUserId:
      Number(row.requesterId) === Number(userId)
        ? Number(row.recipientId)
        : Number(row.requesterId),
  };
}

async function listNotifications(userId) {
  const rows = await db.Friendship.findAll({
    where: {
      [Op.or]: [
        { recipientId: userId, status: "pending" },
        {
          requesterId: userId,
          status: "accepted",
          acceptedAt: { [Op.ne]: null },
        },
      ],
    },
    order: [["updatedAt", "DESC"]],
    limit: 30,
  });
  const actorIds = [
    ...new Set(
      rows.map((row) =>
        row.status === "pending"
          ? Number(row.requesterId)
          : Number(row.recipientId),
      ),
    ),
  ];
  const actors = actorIds.length
    ? await db.Users.findAll({
        where: { userId: actorIds },
        attributes: ["userId", "userName"],
      })
    : [];
  const names = new Map(
    actors.map((actor) => [Number(actor.userId), actor.userName]),
  );
  return rows.map((row) => {
    const invitation = row.status === "pending";
    const actorId = invitation
      ? Number(row.requesterId)
      : Number(row.recipientId);
    return {
      invitationId: Number(row.friendshipId),
      type: invitation ? "friend_invitation" : "friend_accepted",
      actorId,
      actorName: names.get(actorId) || `Người dùng #${actorId}`,
      createdAt: invitation ? row.createdAt : row.acceptedAt,
      readAt: invitation ? row.invitationReadAt : row.acceptanceReadAt,
    };
  });
}

async function markNotificationsRead(userId, invitationIds) {
  if (
    !Array.isArray(invitationIds) ||
    invitationIds.length > 30 ||
    invitationIds.some(
      (id) => !Number.isSafeInteger(Number(id)) || Number(id) < 1,
    )
  )
    throw httpError(400, "INVALID_NOTIFICATIONS", "Invalid notification IDs");
  const ids = [...new Set(invitationIds.map(Number))];
  if (!ids.length) return { readCount: 0 };
  const now = new Date();
  const [invitationCount] = await db.Friendship.update(
    { invitationReadAt: now },
    {
      silent: true,
      where: {
        friendshipId: { [Op.in]: ids },
        recipientId: userId,
        status: "pending",
        invitationReadAt: null,
      },
    },
  );
  const [acceptanceCount] = await db.Friendship.update(
    { acceptanceReadAt: now },
    {
      silent: true,
      where: {
        friendshipId: { [Op.in]: ids },
        requesterId: userId,
        status: "accepted",
        acceptanceReadAt: null,
      },
    },
  );
  return { readCount: invitationCount + acceptanceCount };
}

module.exports = {
  normalizeCode,
  generateCode,
  pair,
  isFriend,
  acceptedFriendIds,
  requireFriend,
  requireConversationFriendship,
  updateCode,
  lookup,
  list,
  send,
  transition,
  unfriend,
  listNotifications,
  markNotificationsRead,
};
