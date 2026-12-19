const assert = require("node:assert/strict");
const test = require("node:test");
const { Op, QueryTypes } = require("sequelize");
const db = require("../models");
const messageService = require("../services/messageService");
const friendshipService = require("../services/friendshipService");
const notificationService = require("../services/notificationService");
const preferences = require("../services/conversationPreferenceService");
const auditLogService = require("../services/auditLogService");
const cacheService = require("../services/cacheService");
const readReceiptService = require("../services/readReceiptService");
const attachmentService = require("../services/messageAttachmentService");

function replace(target, key, value, restores) {
  const original = target[key];
  target[key] = value;
  restores.push(() => {
    target[key] = original;
  });
}

test("group search requires active membership and applies the join cursor", async () => {
  const restores = [];
  let query;
  replace(
    db.Group,
    "findOne",
    async () => ({ groupId: 12, conversationId: 88 }),
    restores,
  );
  replace(
    db.GroupMember,
    "findOne",
    async () => ({ joinedAfterMessageId: 40 }),
    restores,
  );
  replace(
    db.ConversationParticipant,
    "findOne",
    async () => ({ conversationId: 88 }),
    restores,
  );
  replace(
    db.Message,
    "findAll",
    async (options) => {
      query = options;
      return [];
    },
    restores,
  );
  try {
    await messageService.searchMessages(7, 88, "hello", 90, 12);
    assert.equal(query.where.MessageId[Op.gt], 40);
    assert.equal(query.where.MessageId[Op.lt], 90);
    assert.equal(query.where.ConversationId, 88);
  } finally {
    restores.reverse().forEach((restore) => restore());
  }
});

test("group search hides all history from nonmembers", async () => {
  const restores = [];
  replace(
    db.Group,
    "findOne",
    async () => ({ groupId: 12, conversationId: 88 }),
    restores,
  );
  replace(db.GroupMember, "findOne", async () => null, restores);
  replace(
    db.Message,
    "findAll",
    async () => assert.fail("nonmember message search must be denied"),
    restores,
  );
  try {
    await assert.rejects(
      messageService.searchMessages(7, 88, "hello", null, 12),
      {
        statusCode: 404,
        code: "GROUP_NOT_FOUND",
      },
    );
  } finally {
    restores.reverse().forEach((restore) => restore());
  }
});

test("group message history redacts reply previews from before the join cursor", async () => {
  const restores = [];
  let replyQuery;
  replace(
    db.Group,
    "findOne",
    async () => ({ groupId: 12, conversationId: 88 }),
    restores,
  );
  replace(
    db.GroupMember,
    "findOne",
    async () => ({ joinedAfterMessageId: 40 }),
    restores,
  );
  replace(
    db.GroupMember,
    "findAll",
    async () => [{ userId: 7 }, { userId: 9 }],
    restores,
  );
  replace(
    db.ConversationParticipant,
    "findOne",
    async () => ({ conversationId: 88 }),
    restores,
  );
  replace(
    db.Message,
    "findAll",
    async (options) => {
      if (options.limit)
        return [
          {
            MessageId: 51,
            ConversationId: 88,
            SenderId: 9,
            MessageText: "new message",
            Timestamp: new Date(),
            replyToMessageId: 35,
            revision: 0,
          },
        ];
      if (options.where.MessageId?.[Op.in]) {
        replyQuery = options;
        return [];
      }
      return [
        {
          MessageId: 51,
          ConversationId: 88,
          SenderId: 9,
          MessageText: "new message",
          Timestamp: new Date(),
          replyToMessageId: 35,
          revision: 0,
        },
      ];
    },
    restores,
  );
  replace(
    attachmentService,
    "attachmentsForMessages",
    async () => new Map(),
    restores,
  );
  replace(db.MessageReadReceipt, "findAll", async () => [], restores);
  try {
    const page = await messageService.getMessagePage(7, 88, null, null, 12);
    assert.equal(replyQuery.where.MessageId[Op.gt], 40);
    assert.equal(page.items[0].replyTo.MessageId, 35);
    assert.equal(page.items[0].replyTo.MessageText, null);
  } finally {
    restores.reverse().forEach((restore) => restore());
  }
});

test("group send locks order, records member-scoped notification and outbox recipients", async () => {
  const restores = [];
  const transaction = { id: "group-message-transaction" };
  let outboxPayload;
  const notified = [];
  replace(
    db.sequelize,
    "transaction",
    async (...args) => args.at(-1)(transaction),
    restores,
  );
  replace(
    db.sequelize,
    "query",
    async (_sql, options) => {
      assert.equal(options.type, QueryTypes.SELECT);
      return [{ lockResult: 0 }];
    },
    restores,
  );
  replace(
    db.Group,
    "findByPk",
    async () => ({ groupId: 12, conversationId: 88 }),
    restores,
  );
  replace(
    db.GroupMember,
    "findOne",
    async () => ({ groupId: 12, userId: 7, joinedAfterMessageId: 3 }),
    restores,
  );
  replace(
    db.GroupMember,
    "findAll",
    async () => [{ userId: 7 }, { userId: 9 }, { userId: 10 }],
    restores,
  );
  replace(
    db.ConversationParticipant,
    "findAll",
    async () => [{ userId: 7 }, { userId: 9 }, { userId: 10 }],
    restores,
  );
  replace(
    db.Message,
    "create",
    async (values, options) => {
      assert.equal(options.transaction, transaction);
      return { MessageId: 51, ...values };
    },
    restores,
  );
  replace(db.MessageReadReceipt, "create", async () => undefined, restores);
  replace(
    db.OutboxEvent,
    "create",
    async (values) => {
      outboxPayload = JSON.parse(values.payload);
    },
    restores,
  );
  replace(
    notificationService,
    "recordMessage",
    async (userId) => notified.push(userId),
    restores,
  );
  replace(preferences, "clearArchiveForIncoming", async () => {}, restores);
  replace(auditLogService, "recordEvent", async () => {}, restores);
  replace(cacheService, "invalidate", async () => {}, restores);
  replace(
    friendshipService,
    "requireFriend",
    async () => {
      assert.fail("group send must not require every member to be a friend");
    },
    restores,
  );
  try {
    const message = await messageService.addMessageToGroup(12, 7, "hello");
    assert.equal(message.MessageId, 51);
    assert.deepEqual(notified, [9, 10]);
    assert.deepEqual(outboxPayload.recipientUserIds, [9, 10]);
    assert.equal(outboxPayload.conversationId, 88);
    assert.equal("receiverId" in outboxPayload, false);
  } finally {
    restores.reverse().forEach((restore) => restore());
  }
});

test("group read receipts apply the join boundary and notify only active members", async () => {
  const restores = [];
  let insertOptions;
  let insertSql;
  replace(
    db.Conversation,
    "findByPk",
    async () => ({ conversationKind: "group" }),
    restores,
  );
  replace(db.Group, "findOne", async () => ({ groupId: 12 }), restores);
  replace(
    db.GroupMember,
    "findOne",
    async () => ({ joinedAfterMessageId: 40 }),
    restores,
  );
  replace(
    db.GroupMember,
    "findAll",
    async () => [{ userId: 7 }, { userId: 9 }],
    restores,
  );
  replace(
    db.sequelize,
    "transaction",
    async (callback) => callback({ id: "group-read-transaction" }),
    restores,
  );
  replace(
    db.ConversationParticipant,
    "findOne",
    async () => ({ conversationId: 88 }),
    restores,
  );
  replace(
    db.Message,
    "findOne",
    async (options) => {
      assert.equal(options.where.MessageId[Op.eq], 51);
      assert.equal(options.where.MessageId[Op.gt], 40);
      return { MessageId: 51 };
    },
    restores,
  );
  replace(
    db.sequelize,
    "query",
    async (sql, options) => {
      if (sql.includes("INSERT INTO [dbo].[MessageReadReceipts]")) {
        insertOptions = options;
        insertSql = sql;
        return [];
      }
      return [{ readAt: new Date("2026-12-18T10:00:00Z") }];
    },
    restores,
  );
  replace(notificationService, "markMessagesRead", async () => {}, restores);
  try {
    const result = await readReceiptService.markConversationRead(7, 88, 51);
    assert.match(insertSql, /> :joinCursor/);
    assert.equal(insertOptions.replacements.joinCursor, 40);
    assert.deepEqual(result.participantUserIds, [7, 9]);
  } finally {
    restores.reverse().forEach((restore) => restore());
  }
});

test("former group members cannot issue attachment tickets", async () => {
  const restores = [];
  replace(
    db.MessageAttachment,
    "findByPk",
    async () => ({
      attachmentId: "file-1",
      conversationId: 88,
      MessageId: 51,
      cleanupState: "attached",
    }),
    restores,
  );
  replace(
    db.Conversation,
    "findByPk",
    async () => ({ conversationKind: "group" }),
    restores,
  );
  replace(db.Group, "findOne", async () => ({ groupId: 12 }), restores);
  replace(db.GroupMember, "findOne", async () => null, restores);
  try {
    await assert.rejects(attachmentService.issueTicket("file-1", 7), {
      statusCode: 404,
      code: "CONVERSATION_NOT_FOUND",
    });
  } finally {
    restores.reverse().forEach((restore) => restore());
  }
});

test("new group members cannot issue tickets for pre-join attachments", async () => {
  const restores = [];
  replace(
    db.MessageAttachment,
    "findByPk",
    async () => ({
      attachmentId: "file-1",
      conversationId: 88,
      MessageId: 35,
      cleanupState: "attached",
    }),
    restores,
  );
  replace(
    db.Conversation,
    "findByPk",
    async () => ({ conversationKind: "group" }),
    restores,
  );
  replace(db.Group, "findOne", async () => ({ groupId: 12 }), restores);
  replace(
    db.GroupMember,
    "findOne",
    async () => ({ joinedAfterMessageId: 40 }),
    restores,
  );
  replace(
    db.Message,
    "findByPk",
    async () => ({ MessageId: 35, deletedAt: null }),
    restores,
  );
  try {
    await assert.rejects(attachmentService.issueTicket("file-1", 7), {
      statusCode: 404,
      code: "ATTACHMENT_NOT_FOUND",
    });
  } finally {
    restores.reverse().forEach((restore) => restore());
  }
});
