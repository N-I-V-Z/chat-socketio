const asyncHandler = require("../middleware/asyncHandler");
const notifications = require("../services/notificationService");
const { success } = require("../utils/apiResponse");
const { userRoom } = require("../utils/chatUtils");

const list = asyncHandler(async (req, res) => {
  success(
    res,
    await notifications.list(req.auth.userId, req.validated.query.beforeId),
  );
});

const unreadCount = asyncHandler(async (req, res) => {
  success(res, {
    unreadFriendCount: await notifications.unreadFriendCount(req.auth.userId),
  });
});

const markFriendRead = asyncHandler(async (req, res) => {
  const result = await notifications.markFriendRead(req.auth.userId);
  if (result.readCount)
    req.app
      .get("io")
      ?.to(userRoom(req.auth.userId))
      .emit("notificationsChanged");
  success(res, result);
});

module.exports = { list, unreadCount, markFriendRead };
