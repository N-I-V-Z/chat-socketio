const assert = require("node:assert/strict");
const test = require("node:test");
const db = require("../models");
db.Conversation.findByPk = async () => ({ conversationKind: "direct" });
db.UserBlock.findOne = async () => null;
db.ConversationPreference.update = async () => [0];
const messageService = require("../services/messageService");
const conversationController = require("../controller/conversationController");
db.Friendship.findOne = async () => ({ friendshipId: 1, status: "accepted" });
require("../services/notificationService").recordMessage = async () =>
  undefined;
db.ConversationParticipant.findAll = async () => [{ userId: 7 }, { userId: 9 }];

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
    replace(db.sequelize, "transaction", async (...args) =>
      args.at(-1)({ id: "tx" }),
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
    replace(db.sequelize, "transaction", async (...args) =>
      args.at(-1)({ id: "tx" }),
    ),
    replace(db.ConversationParticipant, "findAll", async () => [
      { userId: 7 },
      { userId: 9 },
    ]),
    replace(db.Message, "findOne", async () => ({
      MessageId: 10,
      ConversationId: 55,
      MessageText: "original",
      deletedAt: null,
      revision: 2,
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
    const saved = await messageService.addMessageToConversation(
      7,
      55,
      "hello",
      {
        replyToMessageId: 10,
      },
    );
    assert.equal(created.replyToMessageId, 10);
    assert.equal(saved.replyTo.MessageId, 10);
    assert.equal(saved.replyTo.MessageText, "original");
    assert.equal(saved.replyTo.revision, 2);
  } finally {
    restores.reverse().forEach((restore) => restore());
  }
});

test("retrying a client message ID cannot silently change its reply target", async () => {
  const restores = [
    replace(db.Message, "findOne", async () => ({
      MessageId: 11,
      ConversationId: 55,
      MessageText: "hello",
      replyToMessageId: 10,
    })),
    replace(
      require("../services/messageAttachmentService"),
      "requireParticipant",
      async () => undefined,
    ),
    replace(
      require("../services/messageAttachmentService"),
      "attachmentsForMessages",
      async () => new Map(),
    ),
  ];
  try {
    await assert.rejects(
      messageService.addMessageToConversation(7, 55, "hello", {
        clientMessageId: "44444444-4444-4444-8444-444444444444",
        replyToMessageId: 12,
      }),
      (error) => error.statusCode === 409,
    );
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
    assert.equal(page.items[0].replyTo.revision, 1);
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
    replace(db.sequelize, "transaction", async (...args) =>
      args.at(-1)({ LOCK: { UPDATE: "UPDATE" } }),
    ),
    replace(db.ConversationParticipant, "findOne", async () => ({
      conversationId: 55,
    })),
    replace(db.Message, "findOne", async () => row),
    replace(db.Message, "update", async () => [1]),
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
    replace(db.sequelize, "transaction", async (...args) =>
      args.at(-1)({ LOCK: { UPDATE: "UPDATE" } }),
    ),
    replace(db.ConversationParticipant, "findOne", async () => ({
      conversationId: 55,
    })),
    replace(db.Message, "findOne", async () => row),
    replace(db.Message, "update", async () => [1]),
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

test("a competing mutation cannot overwrite an unsend with the same revision", async () => {
  let updateWhere;
  const restores = [
    replace(db.sequelize, "transaction", async (...args) => args.at(-1)({})),
    replace(db.ConversationParticipant, "findOne", async () => ({
      conversationId: 55,
    })),
    replace(db.Message, "findOne", async () => ({
      MessageId: 20,
      ConversationId: 55,
      SenderId: 7,
      MessageText: "old",
      revision: 0,
      deletedAt: null,
    })),
    replace(db.MessageAttachment, "count", async () => 0),
    replace(db.Message, "update", async (_values, options) => {
      updateWhere = options.where;
      return [0];
    }),
    replace(db.OutboxEvent, "create", async () =>
      assert.fail("conflict must not publish"),
    ),
  ];
  try {
    await assert.rejects(
      messageService.editMessage(7, 55, 20, "restored"),
      (error) => error.statusCode === 409 && error.code === "MESSAGE_CHANGED",
    );
    assert.equal(updateWhere.revision, 0);
    assert.equal(updateWhere.deletedAt, null);
  } finally {
    restores.reverse().forEach((restore) => restore());
  }
});

test("repeating an unsend returns a redacted tombstone without another event", async () => {
  const restores = [
    replace(db.sequelize, "transaction", async (...args) => args.at(-1)({})),
    replace(db.ConversationParticipant, "findOne", async () => ({
      conversationId: 55,
    })),
    replace(db.Message, "findOne", async () => ({
      MessageId: 20,
      ConversationId: 55,
      SenderId: 7,
      MessageText: "legacy",
      deletedAt: new Date(),
      revision: 1,
    })),
    replace(db.Message, "update", async () => assert.fail("already removed")),
    replace(db.OutboxEvent, "create", async () =>
      assert.fail("duplicate event"),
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
    assert.equal(result.revision, 1);
  } finally {
    restores.reverse().forEach((restore) => restore());
  }
});

test("previously issued file tickets cannot resolve after unsend", async () => {
  const attachments = require("../services/messageAttachmentService");
  const jwt = require("jsonwebtoken");
  const previousSecret = process.env.CHAT_FILE_TICKET_SECRET;
  process.env.CHAT_FILE_TICKET_SECRET =
    "test-secret-with-at-least-thirty-two-characters";
  const attachmentId = "44444444-4444-4444-8444-444444444444";
  const restores = [
    replace(db.MessageAttachment, "findByPk", async () => ({
      attachmentId,
      MessageId: 20,
      cleanupState: "revoked",
      conversationId: 55,
    })),
    replace(db.Users, "findByPk", async () => ({ userId: 7, isActive: true })),
  ];
  try {
    const ticket = jwt.sign(
      { attachmentId, userId: 7, purpose: "chat-file" },
      process.env.CHAT_FILE_TICKET_SECRET,
      { audience: "chat-file", expiresIn: "10m" },
    );
    await assert.rejects(
      attachments.resolveTicket(attachmentId, ticket),
      (error) => error.statusCode === 404,
    );
  } finally {
    restores.reverse().forEach((restore) => restore());
    if (previousSecret === undefined)
      delete process.env.CHAT_FILE_TICKET_SECRET;
    else process.env.CHAT_FILE_TICKET_SECRET = previousSecret;
  }
});

test("ticket issuance rejects a file whose parent message was removed", async () => {
  const attachments = require("../services/messageAttachmentService");
  const restores = [
    replace(db.MessageAttachment, "findByPk", async () => ({
      MessageId: 20,
      cleanupState: "attached",
      conversationId: 55,
    })),
    replace(db.ConversationParticipant, "findOne", async () => ({ userId: 7 })),
    replace(db.Message, "findByPk", async () => ({ deletedAt: new Date() })),
  ];
  try {
    await assert.rejects(
      attachments.issueTicket("file", 7),
      (error) => error.statusCode === 404,
    );
  } finally {
    restores.reverse().forEach((restore) => restore());
  }
});

test("background cleanup recovers interrupted revoked file work", async () => {
  const attachments = require("../services/messageAttachmentService");
  const fs = require("node:fs/promises");
  const previousKey = process.env.FILE_STORAGE_CLEANUP_API_KEY;
  process.env.FILE_STORAGE_CLEANUP_API_KEY = "test-key";
  const updates = [];
  const restores = [
    replace(fs, "readdir", async () => []),
    replace(db.MessageAttachment, "findAll", async () => []),
    replace(db.MessageAttachment, "update", async (values, options) => {
      updates.push({ values, options });
      return [0];
    }),
  ];
  try {
    await attachments.cleanupExpired();
    assert.ok(
      updates.some(
        ({ values, options }) =>
          values.cleanupState === "revoked" &&
          options.where.cleanupState === "cleaning" &&
          options.where.updatedAt,
      ),
    );
  } finally {
    restores.reverse().forEach((restore) => restore());
    if (previousKey === undefined)
      delete process.env.FILE_STORAGE_CLEANUP_API_KEY;
    else process.env.FILE_STORAGE_CLEANUP_API_KEY = previousKey;
  }
});

test("search filters unsent messages", async () => {
  let condition;
  const restores = [
    replace(db.ConversationParticipant, "findOne", async () => ({
      conversationId: 55,
    })),
    replace(db.Message, "findAll", async ({ where }) => {
      condition = where;
      return [];
    }),
  ];
  try {
    await messageService.searchMessages(7, 55, "secret");
    assert.equal(condition.deletedAt, null);
  } finally {
    restores.reverse().forEach((restore) => restore());
  }
});

test("legacy history does not expose a cached message after unsend", async () => {
  const restores = [
    replace(
      require("../services/conversationService"),
      "getOrCreateDirectConversation",
      async () => ({ conversationId: 55 }),
    ),
    replace(require("../services/cacheService"), "getOrLoad", async () => [
      { MessageId: 20, MessageText: "secret" },
    ]),
    replace(db.Message, "findAll", async () => [
      { MessageId: 20, MessageText: null, deletedAt: new Date() },
    ]),
  ];
  try {
    const rows = await messageService.getAllMessageOfRoom(7, 9);
    assert.equal(rows[0].MessageText, null);
  } finally {
    restores.reverse().forEach((restore) => restore());
  }
});
