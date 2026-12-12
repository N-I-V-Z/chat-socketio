const assert = require("node:assert/strict");
const test = require("node:test");
const authRouter = require("../routes/authRouter");
const conversationRouter = require("../routes/conversationRouter");
const messageRouter = require("../routes/messageRouter");
const userRouter = require("../routes/userRouter");
const attachmentRouter = require("../routes/attachmentRouter");
const attachmentUploadRouter = require("../routes/attachmentUploadRouter");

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
  ]);
});
