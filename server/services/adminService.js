const { Op } = require("sequelize");
const db = require("../models");
const presenceService = require("./presenceService");

const AUDIT_UPDATE_LIMIT = 100;

async function getUsers() {
  const users = await db.Users.findAll({
    attributes: ["userId", "userName", "role", "isActive"],
    order: [["userName", "ASC"]],
  });
  const onlineUserIds = await presenceService.getOnlineUserIds(
    users.map((user) => user.userId),
  );

  return users.map((user) => ({
    userId: user.userId,
    userName: user.userName,
    role: user.role,
    isActive: user.isActive !== false,
    isOnline: onlineUserIds.has(user.userId),
  }));
}

async function getDashboardStats(now = new Date()) {
  const [users, eventsLast24h] = await Promise.all([
    getUsers(),
    db.AuditLog.count({
      where: {
        occurredAt: {
          [Op.gte]: new Date(now.getTime() - 24 * 60 * 60 * 1000),
        },
      },
    }),
  ]);

  return {
    totalUsers: users.length,
    onlineUsers: users.filter((user) => user.isOnline).length,
    eventsLast24h,
  };
}

async function getAuditLogs({ page, pageSize, eventType }) {
  const where = eventType ? { eventType } : undefined;
  const result = await db.AuditLog.findAndCountAll({
    attributes: [
      "eventId",
      "eventType",
      "actorUserId",
      "actorUserName",
      "targetUserId",
      "outcome",
      "occurredAt",
    ],
    where,
    order: [
      ["occurredAt", "DESC"],
      ["eventId", "DESC"],
    ],
    limit: pageSize,
    offset: (page - 1) * pageSize,
  });

  return {
    items: result.rows,
    total: result.count,
  };
}

async function getAuditLogUpdates({ afterEventId }) {
  const where = {
    eventId: { [Op.gt]: afterEventId },
  };
  const items = await db.AuditLog.findAll({
    attributes: [
      "eventId",
      "eventType",
      "actorUserId",
      "actorUserName",
      "targetUserId",
      "outcome",
      "occurredAt",
    ],
    where,
    order: [["eventId", "ASC"]],
    limit: AUDIT_UPDATE_LIMIT,
  });

  return { items };
}

module.exports = {
  getAuditLogUpdates,
  getAuditLogs,
  getDashboardStats,
  getUsers,
};
