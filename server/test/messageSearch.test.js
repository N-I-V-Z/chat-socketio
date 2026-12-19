const assert = require("node:assert/strict");
const test = require("node:test");
const { Op } = require("sequelize");
const db = require("../models");
db.Conversation.findByPk = async () => ({ conversationKind: "direct" });
db.UserBlock.findOne = async () => null;
const messageService = require("../services/messageService");
const conversationController = require("../controller/conversationController");
db.Friendship.findOne = async () => ({ friendshipId: 1, status: "accepted" });
db.ConversationParticipant.findAll = async () => [{ userId: 7 }, { userId: 9 }];

function replace(target, key, value) {
  const original = target[key];
  target[key] = value;
  return () => {
    target[key] = original;
  };
}

function invoke(handler, req) {
  return new Promise((resolve, reject) => {
    const res = {
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        resolve({ statusCode: this.statusCode, body });
      },
    };
    handler(req, res, reject);
  });
}

test("message search denies nonparticipants before querying messages", async () => {
  const restores = [
    replace(db.ConversationParticipant, "findOne", async () => null),
    replace(db.Message, "findAll", async () =>
      assert.fail("must not query messages"),
    ),
  ];
  try {
    await assert.rejects(
      messageService.searchMessages(7, 55, "private"),
      (error) =>
        error.statusCode === 404 && error.code === "CONVERSATION_NOT_FOUND",
    );
  } finally {
    restores.reverse().forEach((restore) => restore());
  }
});

test("message search uses a literal query within one conversation and pages by ID", async () => {
  let options;
  const rows = Array.from({ length: 31 }, (_, index) => ({
    MessageId: 90 - index,
    ConversationId: 55,
    SenderId: 9,
    MessageText: "100% [done]",
    Timestamp: new Date("2026-12-01T00:00:00Z"),
  }));
  const restores = [
    replace(db.ConversationParticipant, "findOne", async () => ({
      conversationId: 55,
    })),
    replace(db.Message, "findAll", async (query) => {
      options = query;
      return rows;
    }),
  ];
  try {
    const page = await messageService.searchMessages(
      7,
      55,
      " 100% [done] ",
      91,
    );
    assert.equal(options.limit, 31);
    assert.deepEqual(options.order, [["MessageId", "DESC"]]);
    assert.deepEqual(options.attributes, [
      "MessageId",
      "SenderId",
      "MessageText",
      "Timestamp",
    ]);
    assert.equal(options.where.ConversationId, 55);
    assert.equal(options.where.MessageId[Op.lt], 91);
    const sql = db.sequelize.dialect.queryGenerator.whereQuery(options.where);
    assert.match(sql, /CHARINDEX\(N?'100% \[done\]',\s*\[MessageText\]\)/i);
    assert.deepEqual(
      page.items.map((item) => item.MessageId),
      rows.slice(0, 30).map((item) => item.MessageId),
    );
    assert.equal(page.hasMore, true);
    assert.equal(page.nextCursor, 61);
    assert.equal(page.items[0].SenderId, 9);
    assert.equal(
      page.items[0].Timestamp.toISOString(),
      "2026-12-01T00:00:00.000Z",
    );
  } finally {
    restores.reverse().forEach((restore) => restore());
  }
});

test("message search validates query and cursor at the HTTP boundary", async () => {
  const restore = replace(
    messageService,
    "searchMessages",
    async (_userId, _conversationId, query, cursor) => ({
      items: [{ MessageId: 3, MessageText: query }],
      hasMore: false,
      nextCursor: cursor,
    }),
  );
  try {
    const base = { auth: { userId: 7 }, params: { conversationId: "55" } };
    await assert.rejects(
      invoke(conversationController.searchMessages, {
        ...base,
        query: { q: "a" },
      }),
      (error) => error.statusCode === 400,
    );
    await assert.rejects(
      invoke(conversationController.searchMessages, {
        ...base,
        query: { q: "hello", beforeMessageId: "0" },
      }),
      (error) => error.statusCode === 400,
    );
    const response = await invoke(conversationController.searchMessages, {
      ...base,
      query: { q: "hello", beforeMessageId: "8" },
    });
    assert.equal(response.body.data.items[0].MessageText, "hello");
    assert.equal(response.body.data.nextCursor, 8);
  } finally {
    restore();
  }
});
