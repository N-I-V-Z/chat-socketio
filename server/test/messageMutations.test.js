const assert = require("node:assert/strict");
const test = require("node:test");
const db = require("../models");
const messageService = require("../services/messageService");
const conversationController = require("../controller/conversationController");

function replace(target, key, value) {
  const original = target[key];
  target[key] = value;
  return () => {
    target[key] = original;
  };
}

test("message model and migration support reply and mutation metadata", async () => {
  for (const field of ["replyToMessageId", "editedAt", "deletedAt", "revision"])
    assert.ok(db.Message.rawAttributes[field], `missing ${field}`);
  const migration = require("../migrations/20261212000002-add-message-mutations");
  const added = [];
  await migration.up({
    addColumn: async (_table, name) => added.push(name),
    addIndex: async () => undefined,
  });
  assert.deepEqual(added, [
    "replyToMessageId",
    "editedAt",
    "deletedAt",
    "revision",
  ]);
});

test("reply creation rejects a target from another conversation", async () => {
  const restores = [
    replace(db.sequelize, "transaction", async (callback) =>
      callback({ id: "tx" }),
    ),
    replace(db.ConversationParticipant, "findAll", async () => [
      { userId: 7 },
      { userId: 9 },
    ]),
    replace(db.Message, "findOne", async () => ({
      MessageId: 10,
      ConversationId: 77,
      deletedAt: null,
    })),
    replace(db.Message, "create", async () =>
      assert.fail("invalid reply must not create message"),
    ),
  ];
  try {
    await assert.rejects(
      messageService.addMessageToConversation(7, 55, "hello", {
        replyToMessageId: 10,
      }),
      (error) => error.statusCode === 404,
    );
  } finally {
    restores.reverse().forEach((restore) => restore());
  }
});

test("reply creation stores the target ID after verifying it is active", async () => {
  let created;
  const restores = [
    replace(db.sequelize, "transaction", async (callback) =>
      callback({ id: "tx" }),
    ),
    replace(db.ConversationParticipant, "findAll", async () => [
      { userId: 7 },
      { userId: 9 },
    ]),
    replace(db.Message, "findOne", async () => ({
      MessageId: 10,
      ConversationId: 55,
      deletedAt: null,
    })),
    replace(db.Message, "create", async (values) => {
      created = values;
      return { MessageId: 11, ...values };
    }),
    replace(db.MessageReadReceipt, "create", async () => undefined),
    replace(db.OutboxEvent, "create", async () => undefined),
    replace(
      require("../services/auditLogService"),
      "recordEvent",
      async () => undefined,
    ),
    replace(
      require("../services/cacheService"),
      "invalidate",
      async () => undefined,
    ),
  ];
  try {
    await messageService.addMessageToConversation(7, 55, "hello", {
      replyToMessageId: 10,
    });
    assert.equal(created.replyToMessageId, 10);
  } finally {
    restores.reverse().forEach((restore) => restore());
  }
});

test("history replaces stale cached content and resolves a removed reply target", async () => {
  const deletedAt = new Date("2026-12-12T10:00:00Z");
  const cachedPage = {
    items: [
      {
        MessageId: 20,
        ConversationId: 55,
        SenderId: 9,
        MessageText: "secret",
        replyToMessageId: 10,
        attachments: [{ attachmentId: "file" }],
      },
    ],
    hasMore: false,
    nextCursor: null,
  };
  const restores = [
    replace(db.ConversationParticipant, "findOne", async () => ({
      conversationId: 55,
    })),
    replace(
      require("../services/cacheService"),
      "getOrLoad",
      async () => cachedPage,
    ),
    replace(db.Message, "findAll", async ({ where }) => {
      const ids = where.MessageId;
      if (ids.includes(20))
        return [
          {
            MessageId: 20,
            ConversationId: 55,
            SenderId: 9,
            MessageText: null,
            replyToMessageId: 10,
            deletedAt,
            revision: 1,
          },
        ];
      return [
        {
          MessageId: 10,
          ConversationId: 55,
          SenderId: 7,
          MessageText: null,
          deletedAt,
          revision: 1,
        },
      ];
    }),
    replace(
      require("../services/messageAttachmentService"),
      "attachmentsForMessages",
      async (ids) => {
        assert.deepEqual(ids, []);
        return new Map();
      },
    ),
    replace(db.MessageReadReceipt, "findAll", async () => []),
  ];
  try {
    const page = await messageService.getMessagePage(7, 55);
    assert.equal(page.items[0].MessageText, null);
    assert.deepEqual(page.items[0].attachments, []);
    assert.equal(page.items[0].replyTo.MessageText, null);
    assert.equal(
      page.items[0].replyTo.deletedAt.toISOString(),
      deletedAt.toISOString(),
    );
  } finally {
    restores.reverse().forEach((restore) => restore());
  }
});

test("create message API passes a validated reply target", async () => {
  let options;
  const restore = replace(
    messageService,
    "addMessageToConversation",
    async (_userId, _conversationId, _text, value) => {
      options = value;
      return { MessageId: 11 };
    },
  );
  try {
    const invoke = (replyToMessageId) =>
      new Promise((resolve, reject) => {
        const res = {
          status() {
            return this;
          },
          json(body) {
            resolve(body);
          },
        };
        conversationController.addMessage(
          {
            auth: { userId: 7 },
            params: { conversationId: "55" },
            body: { message: "hello", replyToMessageId },
          },
          res,
          reject,
        );
      });
    await invoke(10);
    assert.equal(options.replyToMessageId, 10);
    await assert.rejects(invoke(0), (error) => error.statusCode === 400);
  } finally {
    restore();
  }
});

test("only the author can edit an active text message", async () => {
  const row = {
    MessageId: 20,
    ConversationId: 55,
    SenderId: 7,
    MessageText: "old",
    revision: 0,
    deletedAt: null,
    async update(values) {
      Object.assign(this, values);
      return this;
    },
  };
  const restores = [
    replace(db.sequelize, "transaction", async (callback) =>
      callback({ LOCK: { UPDATE: "UPDATE" } }),
    ),
    replace(db.ConversationParticipant, "findOne", async () => ({
      conversationId: 55,
    })),
    replace(db.Message, "findOne", async () => row),
    replace(db.MessageAttachment, "count", async () => 0),
    replace(db.ConversationParticipant, "findAll", async () => [
      { userId: 7 },
      { userId: 9 },
    ]),
    replace(db.OutboxEvent, "create", async () => undefined),
    replace(
      require("../services/auditLogService"),
      "recordEvent",
      async () => undefined,
    ),
    replace(
      require("../services/cacheService"),
      "invalidate",
      async () => undefined,
    ),
  ];
  try {
    await assert.rejects(
      messageService.editMessage(9, 55, 20, "new"),
      (error) => error.statusCode === 404,
    );
    const result = await messageService.editMessage(7, 55, 20, "new");
    assert.equal(result.MessageText, "new");
    assert.equal(result.revision, 1);
    assert.ok(result.editedAt);
  } finally {
    restores.reverse().forEach((restore) => restore());
  }
});

test("unsend leaves a tombstone and revokes attached files", async () => {
  const row = {
    MessageId: 20,
    ConversationId: 55,
    SenderId: 7,
    MessageText: "secret",
    revision: 0,
    deletedAt: null,
    async update(values) {
      Object.assign(this, values);
      return this;
    },
  };
  let revoked;
  const restores = [
    replace(db.sequelize, "transaction", async (callback) =>
      callback({ LOCK: { UPDATE: "UPDATE" } }),
    ),
    replace(db.ConversationParticipant, "findOne", async () => ({
      conversationId: 55,
    })),
    replace(db.Message, "findOne", async () => row),
    replace(db.MessageAttachment, "update", async (values) => {
      revoked = values;
      return [1];
    }),
    replace(db.ConversationParticipant, "findAll", async () => [
      { userId: 7 },
      { userId: 9 },
    ]),
    replace(db.OutboxEvent, "create", async () => undefined),
    replace(
      require("../services/auditLogService"),
      "recordEvent",
      async () => undefined,
    ),
    replace(
      require("../services/cacheService"),
      "invalidate",
      async () => undefined,
    ),
  ];
  try {
    const result = await messageService.unsendMessage(7, 55, 20);
    assert.equal(result.MessageText, null);
    assert.ok(result.deletedAt);
    assert.equal(result.revision, 1);
    assert.equal(revoked.cleanupState, "revoked");
  } finally {
    restores.reverse().forEach((restore) => restore());
  }
});
