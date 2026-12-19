const assert = require("node:assert/strict");
const test = require("node:test");
const { Op } = require("sequelize");
const db = require("../models");
db.Conversation.findByPk = async () => ({ conversationKind: "direct" });
db.UserBlock.findOne = async () => null;
db.ConversationPreference.update = async () => [0];
const auditLogService = require("../services/auditLogService");
const cacheService = require("../services/cacheService");
const messageService = require("../services/messageService");
const attachmentService = require("../services/messageAttachmentService");
db.Friendship.findOne = async () => ({ friendshipId: 1, status: "accepted" });
require("../services/notificationService").recordMessage = async () =>
  undefined;
db.ConversationParticipant.findAll = async () => [{ userId: 7 }, { userId: 9 }];

test("file-only messages attach owned pending files in the message transaction", async () => {
  const attachmentId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const transaction = { id: "attachment-transaction" };
  const updates = [];
  const archiveUpdates = [];
  const restores = [
    replace(db.sequelize, "transaction", async (...args) =>
      args.at(-1)(transaction),
    ),
    replace(db.ConversationParticipant, "findAll", async () => [
      { userId: 7 },
      { userId: 9 },
    ]),
    replace(db.MessageAttachment, "findAll", async () => [{ attachmentId }]),
    replace(db.MessageAttachment, "update", async (values, options) => {
      updates.push({ values, options });
      return [1];
    }),
    replace(db.ConversationPreference, "update", async (values, options) => {
      archiveUpdates.push({ values, options });
      return [1];
    }),
    replace(db.Message, "create", async (values, options) => {
      assert.equal(options.transaction, transaction);
      assert.equal(values.MessageText, "");
      return { MessageId: 77, ...values };
    }),
    replace(db.MessageReadReceipt, "create", async () => undefined),
    replace(db.OutboxEvent, "create", async () => undefined),
    replace(auditLogService, "recordEvent", async () => undefined),
    replace(cacheService, "invalidate", async () => undefined),
    replace(
      attachmentService,
      "attachmentsForMessages",
      async () => new Map([["77", [{ attachmentId }]]]),
    ),
  ];
  try {
    const message = await messageService.addMessageToConversation(7, 8, "", {
      attachmentIds: [attachmentId],
    });
    assert.deepEqual(message.attachments, [{ attachmentId }]);
    assert.equal(updates.length, 1);
    assert.equal(updates[0].values.MessageId, 77);
    assert.equal(updates[0].options.transaction, transaction);
    assert.deepEqual(archiveUpdates[0].values, { archived: false });
    assert.deepEqual(archiveUpdates[0].options.where, {
      userId: 9,
      conversationId: 8,
      archived: true,
    });
    assert.equal(archiveUpdates[0].options.transaction, transaction);
  } finally {
    restores.reverse().forEach((restore) => restore());
  }
});

test("a concurrent retry with the same client message ID returns the committed file message", async () => {
  const attachmentId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const clientMessageId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  let lookups = 0;
  const existing = {
    MessageId: 77,
    ConversationId: 8,
    SenderId: 7,
    MessageText: "",
    clientMessageId,
  };
  const restores = [
    replace(db.Message, "findOne", async () => {
      lookups += 1;
      return lookups === 1 ? null : existing;
    }),
    replace(db.sequelize, "transaction", async () => {
      throw Object.assign(new Error("duplicate"), {
        name: "SequelizeUniqueConstraintError",
      });
    }),
    replace(db.ConversationParticipant, "findOne", async () => ({ userId: 7 })),
    replace(
      attachmentService,
      "attachmentsForMessages",
      async () => new Map([["77", [{ attachmentId }]]]),
    ),
  ];
  try {
    const message = await messageService.addMessageToConversation(7, 8, "", {
      attachmentIds: [attachmentId],
      clientMessageId,
    });
    assert.equal(message.MessageId, 77);
    assert.deepEqual(message.attachments, [{ attachmentId }]);
  } finally {
    restores.reverse().forEach((restore) => restore());
  }
});

function replace(target, key, value) {
  const original = target[key];
  target[key] = value;
  return () => {
    target[key] = original;
  };
}

function createRows(ids) {
  return ids.map((MessageId) => ({
    MessageId,
    ConversationId: 8,
    SenderId: MessageId % 2 ? 3 : 7,
    MessageText: `message-${MessageId}`,
    Timestamp: null,
  }));
}

test("latest message page queries 31 rows and returns 30 in chronological order", async () => {
  const restores = [
    replace(db.ConversationParticipant, "findOne", async (options) => {
      assert.deepEqual(options.where, { conversationId: 8, userId: 7 });
      return { conversationId: 8 };
    }),
  ];
  const rows = createRows(Array.from({ length: 31 }, (_, index) => 50 - index));
  let queryOptions;
  let cacheRequest;
  restores.push(
    replace(db.Message, "findAll", async (options) => {
      if (!queryOptions) queryOptions = options;
      return Array.isArray(options.where.MessageId)
        ? rows.filter((row) => options.where.MessageId.includes(row.MessageId))
        : rows;
    }),
    replace(db.MessageReadReceipt, "findAll", async () => [
      { MessageId: 21, UserId: 3, readAt: new Date("2026-01-02T03:04:05Z") },
    ]),
    replace(db.MessageAttachment, "findAll", async () => []),
    replace(cacheService, "getOrLoad", async (key, ttl, loader) => {
      cacheRequest = { key, ttl };
      return loader();
    }),
  );

  try {
    const page = await messageService.getMessagePage(7, 8);

    assert.deepEqual(cacheRequest, {
      key: "messages:conversation:v1:8:latest",
      ttl: 30,
    });
    assert.deepEqual(queryOptions.where, { ConversationId: 8 });
    assert.deepEqual(queryOptions.order, [["MessageId", "DESC"]]);
    assert.equal(queryOptions.limit, 31);
    assert.equal(page.items.length, 30);
    assert.equal(page.items[0].MessageId, 21);
    assert.equal(page.items[29].MessageId, 50);
    assert.equal(page.hasMore, true);
    assert.equal(page.nextCursor, 21);
    assert.deepEqual(page.items[0].readReceipts, [
      { UserId: 3, readAt: new Date("2026-01-02T03:04:05Z") },
    ]);
  } finally {
    restores.reverse().forEach((restore) => restore());
  }
});

test("older message pages use an exclusive cursor and report no further pages", async () => {
  const restores = [
    replace(db.ConversationParticipant, "findOne", async () => ({
      conversationId: 8,
    })),
  ];
  const rows = createRows([10, 9]);
  let queryOptions;
  let cacheKey;
  restores.push(
    replace(db.Message, "findAll", async (options) => {
      if (!queryOptions) queryOptions = options;
      return Array.isArray(options.where.MessageId)
        ? rows.filter((row) => options.where.MessageId.includes(row.MessageId))
        : rows;
    }),
    replace(db.MessageReadReceipt, "findAll", async () => []),
    replace(db.MessageAttachment, "findAll", async () => []),
    replace(cacheService, "getOrLoad", async (key, _ttl, loader) => {
      cacheKey = key;
      return loader();
    }),
  );

  try {
    const page = await messageService.getMessagePage(7, 8, 11);

    assert.equal(cacheKey, "messages:conversation:v1:8:before:11");
    assert.equal(queryOptions.where.MessageId[Op.lt], 11);
    assert.equal(queryOptions.limit, 31);
    assert.deepEqual(
      page.items.map(({ MessageId }) => MessageId),
      [9, 10],
    );
    assert.equal(page.hasMore, false);
    assert.equal(page.nextCursor, null);
    assert.deepEqual(page.items[0].readReceipts, []);
  } finally {
    restores.reverse().forEach((restore) => restore());
  }
});

test("cached message pages load current read receipts outside the shared cache", async () => {
  const cachedPage = {
    items: createRows([10]),
    hasMore: false,
    nextCursor: null,
  };
  const restores = [
    replace(db.ConversationParticipant, "findOne", async () => ({
      conversationId: 8,
    })),
    replace(cacheService, "getOrLoad", async (_key, _ttl, loader) => {
      assert.equal(typeof loader, "function");
      return cachedPage;
    }),
    replace(db.MessageReadReceipt, "findAll", async (options) => {
      assert.deepEqual(options.where, { MessageId: [10] });
      return [{ MessageId: 10, UserId: 7, readAt: null }];
    }),
    replace(db.MessageAttachment, "findAll", async () => []),
    replace(db.Message, "findAll", async () => createRows([10])),
  ];

  try {
    const page = await messageService.getMessagePage(7, 8);

    assert.deepEqual(page.items[0].readReceipts, [{ UserId: 7, readAt: null }]);
    assert.equal(cachedPage.items[0].readReceipts, undefined);
  } finally {
    restores.reverse().forEach((restore) => restore());
  }
});

test("message pages do not read cache or data for nonparticipants", async () => {
  const restores = [
    replace(db.ConversationParticipant, "findOne", async () => null),
    replace(cacheService, "getOrLoad", async () => {
      assert.fail("nonparticipants must not reach the cache");
    }),
  ];

  try {
    await assert.rejects(
      messageService.getMessagePage(7, 8),
      (error) =>
        error.statusCode === 404 && error.code === "CONVERSATION_NOT_FOUND",
    );
  } finally {
    restores.reverse().forEach((restore) => restore());
  }
});

test("after cursor pages return 30 ascending messages with enriched data", async () => {
  const rows = createRows(
    Array.from({ length: 31 }, (_, index) => 101 + index),
  );
  let queryOptions;
  const restores = [
    replace(db.ConversationParticipant, "findOne", async () => ({
      conversationId: 8,
    })),
    replace(db.Message, "findAll", async (options) => {
      if (!queryOptions) queryOptions = options;
      return Array.isArray(options.where.MessageId)
        ? rows.filter((row) => options.where.MessageId.includes(row.MessageId))
        : rows;
    }),
    replace(db.MessageReadReceipt, "findAll", async () => [
      { MessageId: 101, UserId: 7, readAt: null },
    ]),
    replace(
      attachmentService,
      "attachmentsForMessages",
      async () => new Map([["101", [{ attachmentId: "file" }]]]),
    ),
  ];
  try {
    const page = await messageService.getMessagePageAfter(7, 8, 100);
    assert.equal(queryOptions.where.MessageId[Op.gt], 100);
    assert.deepEqual(queryOptions.order, [["MessageId", "ASC"]]);
    assert.equal(queryOptions.limit, 31);
    assert.deepEqual(
      page.items.map(({ MessageId }) => MessageId),
      rows.slice(0, 30).map(({ MessageId }) => MessageId),
    );
    assert.equal(page.nextCursor, 130);
    assert.equal(page.hasMore, true);
    assert.deepEqual(page.items[0].attachments, [{ attachmentId: "file" }]);
    assert.deepEqual(page.items[0].readReceipts, [{ UserId: 7, readAt: null }]);
  } finally {
    restores.reverse().forEach((restore) => restore());
  }
});

test("after cursor rejects nonparticipants", async () => {
  const restore = replace(
    db.ConversationParticipant,
    "findOne",
    async () => null,
  );
  try {
    await assert.rejects(
      messageService.getMessagePageAfter(7, 8, 100),
      (error) => error.statusCode === 404,
    );
  } finally {
    restore();
  }
});

test("direct conversation writes commit before invalidating latest and legacy pages", async () => {
  const restores = [
    replace(db.sequelize, "transaction", async (...args) =>
      args.at(-1)({ id: "transaction" }),
    ),
  ];
  const invalidatedKeys = [];
  let transactionCommitted = false;
  restores.push(
    replace(db.ConversationParticipant, "findAll", async (options) => {
      assert.equal(options.where.conversationId, 8);
      assert.equal(options.transaction.id, "transaction");
      return [{ userId: 3 }, { userId: 7 }];
    }),
    replace(db.Message, "create", async (values, options) => {
      assert.equal(options.transaction.id, "transaction");
      assert.deepEqual(values, {
        ConversationId: 8,
        SenderId: 7,
        MessageText: "hello",
      });
      return { MessageId: 51, ...values };
    }),
    replace(db.MessageReadReceipt, "create", async (values, options) => {
      assert.deepEqual(values, { MessageId: 51, UserId: 7 });
      assert.equal(options.transaction.id, "transaction");
    }),
    replace(db.OutboxEvent, "create", async (values, options) => {
      assert.equal(options.transaction.id, "transaction");
      assert.match(
        values.eventId,
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      );
      assert.equal(values.eventType, "chat.message.created");
      assert.deepEqual(JSON.parse(values.payload), {
        eventId: values.eventId,
        conversationId: 8,
        messageId: 51,
        senderId: 7,
        recipientUserIds: [3],
      });
    }),
    replace(auditLogService, "recordEvent", async (event, options) => {
      assert.equal(options.transaction.id, "transaction");
      assert.equal(event.targetUserId, 3);
    }),
    replace(cacheService, "invalidate", async (key) => {
      assert.equal(transactionCommitted, true);
      invalidatedKeys.push(key);
      return true;
    }),
  );

  const originalTransaction = db.sequelize.transaction;
  db.sequelize.transaction = async (...args) => {
    const value = await args.at(-1)({ id: "transaction" });
    transactionCommitted = true;
    return value;
  };

  try {
    const message = await messageService.addMessageToConversation(
      7,
      8,
      "hello",
    );

    assert.equal(message.MessageId, 51);
    assert.deepEqual(invalidatedKeys.sort(), [
      "messages:conversation:v1:8:latest",
      "messages:room:v1:3:7",
    ]);
  } finally {
    db.sequelize.transaction = originalTransaction;
    restores.reverse().forEach((restore) => restore());
  }
});

test("message creation fails atomically when its outbox event cannot be saved", async () => {
  const restores = [
    replace(db.sequelize, "transaction", async (...args) => {
      try {
        const result = await args.at(-1)({ id: "transaction" });
        transactionCommitted = true;
        return result;
      } catch (error) {
        transactionRolledBack = true;
        throw error;
      }
    }),
    replace(db.ConversationParticipant, "findAll", async () => [
      { userId: 3 },
      { userId: 7 },
    ]),
    replace(db.Message, "create", async () => ({ MessageId: 52 })),
    replace(db.MessageReadReceipt, "create", async () => undefined),
    replace(db.OutboxEvent, "create", async () => {
      throw new Error("outbox insert failed");
    }),
    replace(cacheService, "invalidate", async () => {
      assert.fail("cache invalidation must wait for the transaction");
    }),
  ];
  let transactionCommitted = false;
  let transactionRolledBack = false;

  try {
    await assert.rejects(
      messageService.addMessageToConversation(7, 8, "hello"),
      /outbox insert failed/,
    );
    assert.equal(transactionCommitted, false);
    assert.equal(transactionRolledBack, true);
  } finally {
    restores.reverse().forEach((restore) => restore());
  }
});

test("conversation writes reject participants outside the direct-chat scope", async () => {
  const restores = [
    replace(db.sequelize, "transaction", async (...args) =>
      args.at(-1)({ id: "transaction" }),
    ),
    replace(db.ConversationParticipant, "findAll", async () => [
      { userId: 3 },
      { userId: 7 },
      { userId: 9 },
    ]),
  ];
  const originalMessageCreate = db.Message.create;
  db.Message.create = async () => {
    assert.fail("group messages are not enabled");
  };
  restores.push(() => {
    db.Message.create = originalMessageCreate;
  });

  try {
    await assert.rejects(
      messageService.addMessageToConversation(7, 8, "hello"),
      (error) =>
        error.statusCode === 409 && error.code === "GROUP_MESSAGES_UNSUPPORTED",
    );
  } finally {
    restores.reverse().forEach((restore) => restore());
  }
});
