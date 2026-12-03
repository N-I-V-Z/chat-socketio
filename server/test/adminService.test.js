const assert = require("node:assert/strict");
const test = require("node:test");
const { Op } = require("sequelize");
const db = require("../models");
const adminService = require("../services/adminService");
const presenceService = require("../services/presenceService");

test("admin user listing exposes safe fields and current socket presence", async () => {
  const originalFindAll = db.Users.findAll;
  const originalGetOnline = presenceService.getOnlineUserIds;
  let queryOptions;
  db.Users.findAll = async (options) => {
    queryOptions = options;
    return [
      { userId: 1, userName: "admin", role: "admin", password: "hash" },
      { userId: 2, userName: "member", role: "user", password: "hash" },
    ];
  };
  presenceService.getOnlineUserIds = async () => new Set([2]);

  try {
    const users = await adminService.getUsers();
    assert.deepEqual(queryOptions.attributes, [
      "userId",
      "userName",
      "role",
      "isActive",
    ]);
    assert.deepEqual(users, [
      {
        userId: 1,
        userName: "admin",
        role: "admin",
        isActive: true,
        isOnline: false,
      },
      {
        userId: 2,
        userName: "member",
        role: "user",
        isActive: true,
        isOnline: true,
      },
    ]);
    assert.equal(JSON.stringify(users).includes("password"), false);
  } finally {
    presenceService.getOnlineUserIds = originalGetOnline;
    db.Users.findAll = originalFindAll;
  }
});

test("dashboard stats count users, online presence, and events from the last day", async () => {
  const originalFindAll = db.Users.findAll;
  const originalGetOnline = presenceService.getOnlineUserIds;
  const originalCount = db.AuditLog.count;
  const now = new Date("2026-02-01T12:00:00.000Z");
  let auditQuery;
  db.Users.findAll = async () => [
    { userId: 1, userName: "admin", role: "admin", isActive: true },
    { userId: 2, userName: "member", role: "user", isActive: true },
    { userId: 3, userName: "offline", role: "user", isActive: true },
  ];
  presenceService.getOnlineUserIds = async () => new Set([2]);
  db.AuditLog.count = async (options) => {
    auditQuery = options;
    return 17;
  };

  try {
    const stats = await adminService.getDashboardStats(now);

    assert.deepEqual(stats, {
      totalUsers: 3,
      onlineUsers: 1,
      eventsLast24h: 17,
    });
    assert.equal(
      auditQuery.where.occurredAt[Op.gte].toISOString(),
      new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString(),
    );
  } finally {
    db.AuditLog.count = originalCount;
    presenceService.getOnlineUserIds = originalGetOnline;
    db.Users.findAll = originalFindAll;
  }
});

test("audit log listing applies pagination and event filters without message bodies", async () => {
  const originalFindAndCountAll = db.AuditLog.findAndCountAll;
  let queryOptions;
  const rows = [{ eventId: 1, eventType: "message.sent" }];
  db.AuditLog.findAndCountAll = async (options) => {
    queryOptions = options;
    return { count: 1, rows };
  };

  try {
    const result = await adminService.getAuditLogs({
      page: 2,
      pageSize: 10,
      eventType: "message.sent",
    });

    assert.deepEqual(queryOptions.where, { eventType: "message.sent" });
    assert.equal(queryOptions.limit, 10);
    assert.equal(queryOptions.offset, 10);
    assert.ok(queryOptions.attributes.includes("targetUserId"));
    assert.equal(queryOptions.attributes.includes("MessageText"), false);
    assert.deepEqual(result, { items: rows, total: 1 });
  } finally {
    db.AuditLog.findAndCountAll = originalFindAndCountAll;
  }
});

test("incremental audit log reads return bounded metadata newer than the cursor", async () => {
  const originalFindAll = db.AuditLog.findAll;
  const rows = [{ eventId: 36, eventType: "message.sent" }];
  let queryOptions;
  db.AuditLog.findAll = async (options) => {
    queryOptions = options;
    return rows;
  };

  try {
    const result = await adminService.getAuditLogUpdates({ afterEventId: 35 });

    assert.deepEqual(queryOptions.where, {
      eventId: { [Op.gt]: 35 },
    });
    assert.equal(queryOptions.limit, 100);
    assert.deepEqual(queryOptions.order, [["eventId", "ASC"]]);
    assert.equal(queryOptions.attributes.includes("MessageText"), false);
    assert.deepEqual(result, { items: rows });
  } finally {
    db.AuditLog.findAll = originalFindAll;
  }
});
