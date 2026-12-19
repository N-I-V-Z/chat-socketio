const assert = require("node:assert/strict");
const test = require("node:test");
const apiRateLimiter = require("../middleware/apiRateLimiter");

const routers = [
  "../routes/adminRouter",
  "../routes/attachmentRouter",
  "../routes/attachmentUploadRouter",
  "../routes/blockRouter",
  "../routes/conversationRouter",
  "../routes/friendshipRouter",
  "../routes/groupRouter",
  "../routes/messageRouter",
  "../routes/notificationRouter",
  "../routes/pushSubscriptionRouter",
  "../routes/userRouter",
];

test("authenticated API routers use the shared rate limiter", () => {
  for (const path of routers) {
    const router = require(path);
    assert.ok(
      router.stack.some(({ handle }) => handle === apiRateLimiter),
      `${path} must use the shared API rate limiter`,
    );
  }
});
