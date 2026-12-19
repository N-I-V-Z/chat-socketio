const assert = require("node:assert/strict");
const test = require("node:test");
const { Op } = require("sequelize");
const db = require("../models");
db.Group.findAll = async () => [];
const notifications = require("../services/notificationService");

test("history uses a stable cursor and keeps read message and friendship events", async () => {
  const findAll = db.Notification.findAll;
  const count = db.Notification.count;
  const usersFindAll = db.Users.findAll;
  const rows = Array.from({ length: 31 }, (_, index) => ({
    notificationId: 100 - index,
    userId: 7,
    actorId: 9,
    type: index ? "message" : "friend_invitation",
    createdAt: new Date(),
    readAt: index ? new Date() : null,
  }));
  try {
    db.Notification.findAll = async ({ where, limit, order }) => {
      assert.equal(where.userId, 7);
      assert.deepEqual(where.notificationId?.[Op.lt], 80);
      assert.equal(limit, 31);
      assert.deepEqual(order, [["notificationId", "DESC"]]);
      assert.equal(where[Op.or][1].readAt[Op.ne], null);
      return rows;
    };
    db.Notification.count = async ({ where }) => {
      assert.equal(where.userId, 7);
      assert.equal(where.readAt, null);
      return 2;
    };
    db.Users.findAll = async () => [{ userId: 9, userName: "An" }];
    const page = await notifications.list(7, "80");
    assert.equal(page.items.length, 30);
    assert.equal(page.items[0].actorName, "An");
    assert.equal(page.nextCursor, 71);
    assert.equal(page.hasMore, true);
    assert.equal(page.unreadFriendCount, 2);
    await assert.rejects(notifications.list(7, "invalid"), {
      code: "INVALID_NOTIFICATION_CURSOR",
    });
  } finally {
    db.Notification.findAll = findAll;
    db.Notification.count = count;
    db.Users.findAll = usersFindAll;
  }
});

test("reading a conversation updates only its own received notification history", async () => {
  const update = db.Notification.update;
  try {
    db.Notification.update = async (values, { where, transaction }) => {
      assert.ok(values.readAt instanceof Date);
      assert.deepEqual(
        [where.userId, where.conversationId, where.type, where.readAt],
        [7, 3, "message", null],
      );
      assert.equal(where.subjectId[Op.lte], 42);
      assert.equal(transaction.id, "transaction");
      return [2];
    };
    await notifications.markMessagesRead(7, 3, 42, { id: "transaction" });
  } finally {
    db.Notification.update = update;
  }
});

test("group message history contains group identity without message text", async () => {
  const originals = {
    findAll: db.Notification.findAll,
    count: db.Notification.count,
    usersFindAll: db.Users.findAll,
    groupsFindAll: db.Group.findAll,
  };
  db.Notification.findAll = async () => [
    {
      notificationId: 8,
      userId: 7,
      actorId: 9,
      type: "message",
      subjectId: 51,
      conversationId: 88,
      createdAt: new Date("2026-12-14T10:00:00Z"),
      readAt: new Date("2026-12-14T10:01:00Z"),
    },
  ];
  db.Notification.count = async () => 0;
  db.Users.findAll = async () => [{ userId: 9, userName: "An" }];
  db.Group.findAll = async (query) => {
    assert.deepEqual(query.where, { conversationId: [88] });
    return [{ groupId: 12, conversationId: 88, name: "Design team" }];
  };
  try {
    const page = await notifications.list(7);
    assert.deepEqual(page.items[0], {
      notificationId: 8,
      type: "message",
      actorId: 9,
      actorName: "An",
      conversationId: 88,
      conversationKind: "group",
      groupId: 12,
      conversationName: "Design team",
      createdAt: new Date("2026-12-14T10:00:00Z"),
      readAt: new Date("2026-12-14T10:01:00Z"),
    });
    assert.equal(JSON.stringify(page).includes("MessageText"), false);
  } finally {
    db.Notification.findAll = originals.findAll;
    db.Notification.count = originals.count;
    db.Users.findAll = originals.usersFindAll;
    db.Group.findAll = originals.groupsFindAll;
  }
});

test("lightweight friend badge count is scoped to the authenticated user", async () => {
  const count = db.Notification.count;
  try {
    db.Notification.count = async ({ where }) => {
      assert.equal(where.userId, 7);
      assert.equal(where.readAt, null);
      assert.deepEqual(where.type[Op.in], [
        "friend_invitation",
        "friend_accepted",
        "group_invitation",
      ]);
      return 4;
    };
    assert.equal(await notifications.unreadFriendCount(7), 4);
  } finally {
    db.Notification.count = count;
  }
});

test("group invitations are recorded with their group conversation", async () => {
  const create = db.Notification.create;
  try {
    db.Notification.create = async (values, options) => {
      assert.deepEqual(values, {
        userId: 9,
        actorId: 7,
        type: "group_invitation",
        subjectId: 31,
        conversationId: 88,
        createdAt: values.createdAt,
        readAt: null,
      });
      assert.ok(values.createdAt instanceof Date);
      assert.equal(options.transaction.id, "group-service-transaction");
      return { notificationId: 55 };
    };
    const result = await notifications.recordGroupInvitation(9, 7, 31, 88, {
      id: "group-service-transaction",
    });
    assert.equal(result.notificationId, 55);
  } finally {
    db.Notification.create = create;
  }
});
