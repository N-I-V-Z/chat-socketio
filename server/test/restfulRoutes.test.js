const assert = require("node:assert/strict");
const test = require("node:test");
const authRouter = require("../routes/authRouter");
const conversationRouter = require("../routes/conversationRouter");
const messageRouter = require("../routes/messageRouter");
const friendshipRouter = require("../routes/friendshipRouter");
const notificationRouter = require("../routes/notificationRouter");
const userRouter = require("../routes/userRouter");
const attachmentRouter = require("../routes/attachmentRouter");
const attachmentUploadRouter = require("../routes/attachmentUploadRouter");
const pushSubscriptionRouter = require("../routes/pushSubscriptionRouter");
const conversationController = require("../controller/conversationController");
const messageService = require("../services/messageService");
const messageController = require("../controller/messageController");

function routeSignatures(router) {
  return router.stack.flatMap((layer) => {
    if (!layer.route) return [];
    return Object.entries(layer.route.methods)
      .filter(([, enabled]) => enabled)
      .map(([method]) => `${method.toUpperCase()} ${layer.route.path}`);
  });
}

test("API routes use resource paths and HTTP methods for reads and writes", () => {
  assert.deepEqual(routeSignatures(authRouter), [
    "POST /login",
    "POST /register",
    "POST /refresh",
    "POST /logout",
  ]);
  assert.deepEqual(routeSignatures(userRouter), [
    "GET /",
    "GET /me",
    "PUT /me/avatar",
    "GET /:userId/avatar",
  ]);
  assert.deepEqual(routeSignatures(messageRouter), ["GET /", "POST /"]);
  assert.deepEqual(routeSignatures(attachmentRouter), [
    "POST /:attachmentId/ticket",
    "DELETE /:attachmentId",
    "GET /:attachmentId/content",
  ]);
  assert.deepEqual(routeSignatures(attachmentUploadRouter), [
    "GET /:uploadId",
    "PUT /:uploadId/chunks",
    "POST /:uploadId/complete",
    "DELETE /:uploadId",
  ]);
  assert.deepEqual(routeSignatures(pushSubscriptionRouter), [
    "GET /config",
    "POST /current",
    "POST /",
    "DELETE /",
  ]);
  assert.deepEqual(routeSignatures(conversationRouter), [
    "PUT /direct/:otherUserId",
    "GET /unread-summary",
    "GET /:conversationId/messages",
    "GET /:conversationId/messages/search",
    "GET /:conversationId/attachment-uploads",
    "POST /:conversationId/attachment-uploads",
    "PUT /:conversationId/attachments",
    "POST /:conversationId/messages",
    "PATCH /:conversationId/messages/:messageId",
    "DELETE /:conversationId/messages/:messageId",
    "PUT /:conversationId/read-receipt",
    "GET /:conversationId/preferences",
    "POST /:conversationId/preferences",
  ]);
});

test("notification routes use the cursor history and lightweight count endpoints", () => {
  assert.deepEqual(routeSignatures(notificationRouter), [
    "GET /unread-count",
    "GET /",
    "POST /read",
  ]);
  assert.equal(
    routeSignatures(friendshipRouter).some((route) =>
      route.includes("/notifications"),
    ),
    false,
  );
});

test("legacy message history returns 410 without loading the entire conversation", async () => {
  const original = messageService.getAllMessageOfRoom;
  let called = false;
  messageService.getAllMessageOfRoom = async () => {
    called = true;
    return [];
  };
  try {
    const result = await new Promise((resolve) => {
      messageController.listMessages(
        { auth: { userId: 7 }, query: { receiverId: "9" } },
        {
          status(statusCode) {
            this.statusCode = statusCode;
            return this;
          },
          json(body) {
            resolve({ statusCode: this.statusCode || 200, body });
          },
        },
        resolve,
      );
    });
    assert.equal(result.statusCode, 410);
    assert.equal(result.code, "LEGACY_MESSAGES_RETIRED");
    assert.equal(called, false);
  } finally {
    messageService.getAllMessageOfRoom = original;
  }
});

test("message endpoint validates after cursor and rejects conflicting cursors", async () => {
  const original = messageService.getMessagePageAfter;
  let called;
  messageService.getMessagePageAfter = async (...args) => {
    called = args;
    return { items: [], hasMore: false, nextCursor: null };
  };
  let complete;
  const response = {
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      complete();
      return this;
    },
  };
  const invoke = (query) =>
    new Promise((resolve) => {
      complete = () => resolve(null);
      conversationController.getMessages(
        { params: { conversationId: "8" }, auth: { userId: 7 }, query },
        response,
        resolve,
      );
    });
  try {
    await invoke({ afterMessageId: "100" });
    assert.deepEqual(called, [7, 8, 100]);
    assert.deepEqual(response.body.data.items, []);
    for (const query of [
      { afterMessageId: "0" },
      { afterMessageId: "abc" },
      { beforeMessageId: "1", afterMessageId: "2" },
    ]) {
      const error = await invoke(query);
      assert.equal(error.statusCode, 400);
    }
  } finally {
    messageService.getMessagePageAfter = original;
  }
});
