const assert = require("node:assert/strict");
const test = require("node:test");
const validate = require("../middleware/validateRequest");
const schema = require("../validation/chat");
const { positiveId } = require("../validation/common");
const messageService = require("../services/messageService");
const conversationController = require("../controller/conversationController");

function check(schemas, req, codes) {
  return new Promise((resolve) =>
    validate(schemas, {
      conversationId: "INVALID_CONVERSATION_ID",
      beforeMessageId: "INVALID_MESSAGE_CURSOR",
      message: "INVALID_MESSAGE",
      ...codes,
    })(req, {}, (error) => resolve(error || null)),
  );
}

test("positive IDs reject unsafe, fractional, zero, and array values", () => {
  for (const value of [0, "0", "1.5", "9007199254740992", ["1", "2"]])
    assert.throws(() => positiveId(value, "INVALID_ID"), {
      code: "INVALID_ID",
      statusCode: 400,
    });
  assert.equal(positiveId("12"), 12);
});

test("invalid query arrays and IDs fail before a message service call", async () => {
  for (const beforeMessageId of [["1", "2"], "0", "1.5", "9007199254740992"])
    assert.equal(
      (
        await check(
          { params: schema.conversation, query: schema.cursor },
          { params: { conversationId: "3" }, query: { beforeMessageId } },
        )
      ).code,
      "INVALID_MESSAGE_CURSOR",
    );
  assert.equal(
    (
      await check(
        { params: schema.conversation },
        { params: { conversationId: "0" } },
      )
    ).code,
    "INVALID_CONVERSATION_ID",
  );
});

test("body schemas reject extra fields and invalid text", async () => {
  const params = { conversationId: "3" };
  for (const body of [
    { message: "hello", extra: true },
    { message: "" },
    { message: "x".repeat(4001) },
  ])
    assert.equal(
      (
        await check(
          { params: schema.conversation, body: schema.conversationMessage },
          { params, body },
        )
      ).statusCode,
      400,
    );
  for (const q of ["a", "x".repeat(101), ["ab", "cd"]])
    assert.equal(
      (
        await check(
          { query: schema.search },
          { query: { q } },
          { q: "INVALID_SEARCH_QUERY" },
        )
      ).code,
      "INVALID_SEARCH_QUERY",
    );
});

test("legacy create and edit reject text over 4000 raw characters before trimming", async () => {
  const message = "x".repeat(4000) + " ";
  for (const [body, params, bodySchema] of [
    [{ receiverId: "2", message }, undefined, schema.legacyMessage],
    [{ message }, { conversationId: "3", messageId: "4" }, schema.edit],
  ]) {
    const error = await check(
      { ...(params ? { params: schema.mutation } : {}), body: bodySchema },
      { ...(params ? { params } : {}), body },
    );
    assert.equal(error?.statusCode, 400);
    assert.equal(error?.code, "INVALID_MESSAGE");
  }
});

test("notification cursor array fails before service invocation", async () => {
  const notificationService = require("../services/notificationService");
  const original = notificationService.list;
  let called = false;
  notificationService.list = async () => {
    called = true;
  };
  try {
    const error = await check(
      { query: schema.notificationQuery },
      { query: { beforeId: ["1", "2"] } },
      { beforeId: "INVALID_NOTIFICATION_CURSOR" },
    );
    assert.equal(error.statusCode, 400);
    assert.equal(error.code, "INVALID_NOTIFICATION_CURSOR");
    assert.equal(called, false);
  } finally {
    notificationService.list = original;
  }
});

test("attachment-only message reaches service with existing response envelope", async () => {
  const attachment = "11111111-1111-1111-1111-111111111111";
  const req = {
    auth: { userId: 7 },
    params: { conversationId: "3" },
    body: {
      message: "",
      attachmentIds: [attachment],
      clientMessageId: attachment,
    },
  };
  assert.equal(
    await check(
      { params: schema.conversation, body: schema.conversationMessage },
      req,
    ),
    null,
  );
  const original = messageService.addMessageToConversation;
  messageService.addMessageToConversation = async (...args) => {
    assert.deepEqual(args, [
      7,
      3,
      "",
      {
        attachmentIds: [attachment],
        clientMessageId: attachment,
        replyToMessageId: null,
      },
    ]);
    return { messageId: 9 };
  };
  try {
    const response = await new Promise((resolve, reject) =>
      conversationController.addMessage(
        req,
        {
          status(code) {
            this.code = code;
            return this;
          },
          json(body) {
            resolve({ code: this.code, body });
          },
        },
        reject,
      ),
    );
    assert.equal(response.code, 201);
    assert.deepEqual(response.body.data, { messageId: 9 });
  } finally {
    messageService.addMessageToConversation = original;
  }
});
