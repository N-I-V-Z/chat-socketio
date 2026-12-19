const userRouter = require("./userRouter");
const authRouter = require("./authRouter");
const messageRouter = require("./messageRouter");
const conversationRouter = require("./conversationRouter");
const adminRouter = require("./adminRouter");
const attachmentRouter = require("./attachmentRouter");
const attachmentUploadRouter = require("./attachmentUploadRouter");
const pushSubscriptionRouter = require("./pushSubscriptionRouter");
const friendshipRouter = require("./friendshipRouter");
const notificationRouter = require("./notificationRouter");
const blockRouter = require("./blockRouter");
const groupRouter = require("./groupRouter");
const { success } = require("../utils/apiResponse");
const initRouters = (app) => {
  app.use("/api/v1/auth", authRouter);
  app.use("/api/v1/users", userRouter);
  app.use("/api/v1/messages", messageRouter);
  app.use("/api/v1/conversations", conversationRouter);
  app.use("/api/v1/attachments", attachmentRouter);
  app.use("/api/v1/attachment-uploads", attachmentUploadRouter);
  app.use("/api/v1/push-subscriptions", pushSubscriptionRouter);
  app.use("/api/v1/friends", friendshipRouter);
  app.use("/api/v1/notifications", notificationRouter);
  app.use("/api/v1/blocks", blockRouter);
  app.use("/api/v1/groups", groupRouter);
  app.use("/api/v1/admin", adminRouter);

  app.get("/", (req, res) => {
    success(res, { status: "ok" }, 200, "Server is running");
  });

  return app;
};

module.exports = initRouters;
