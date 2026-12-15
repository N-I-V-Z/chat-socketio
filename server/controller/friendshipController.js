const asyncHandler = require("../middleware/asyncHandler");
const friendships = require("../services/friendshipService");
const rateLimiter = require("../services/rateLimiter");
const httpError = require("../utils/httpError");
const { success } = require("../utils/apiResponse");
const { Users } = require("../models");
const { defaultPushNotifier } = require("../services/pushNotificationService");
const logger = require("../services/logger");

async function limit(userId, operation, count) {
  if (
    !(await rateLimiter.allow(
      `friends:${operation}:${userId}`,
      count,
      60,
      "friends",
    ))
  )
    throw httpError(429, "RATE_LIMITED", "Too many requests");
}

function emit(req, ids) {
  const io = req.app.get("io");
  for (const id of new Set(ids.map(Number)))
    io?.to(`user:${id}`).emit("friendshipChanged", {});
}

const me = asyncHandler(async (req, res) => {
  const user = await Users.findByPk(req.auth.userId, {
    attributes: ["friendCode"],
  });
  success(res, { friendCode: user?.friendCode || null });
});
const setCode = asyncHandler(async (req, res) => {
  await limit(req.auth.userId, "code", 10);
  success(
    res,
    await friendships.updateCode(req.auth.userId, req.body?.friendCode),
  );
});
const lookup = asyncHandler(async (req, res) => {
  await limit(req.auth.userId, "lookup", 20);
  success(res, await friendships.lookup(req.query.code, req.auth.userId));
});
const list = asyncHandler(async (req, res) => {
  success(res, await friendships.list(req.auth.userId));
});
const notifications = asyncHandler(async (req, res) => {
  success(res, await friendships.listNotifications(req.auth.userId));
});
const markNotificationsRead = asyncHandler(async (req, res) => {
  const result = await friendships.markNotificationsRead(
    req.auth.userId,
    req.body?.invitationIds,
  );
  emit(req, [req.auth.userId]);
  success(res, result);
});
const unfriend = asyncHandler(async (req, res) => {
  const result = await friendships.unfriend(
    req.auth.userId,
    req.params.friendshipId,
  );
  emit(req, [req.auth.userId, result.otherUserId]);
  success(res, result);
});
const send = asyncHandler(async (req, res) => {
  await limit(req.auth.userId, "send", 10);
  const result = await friendships.send(req.auth.userId, req.body?.friendCode);
  emit(req, [req.auth.userId, result.recipientId]);
  const actor = await Users.findByPk(req.auth.userId, {
    attributes: ["userName"],
  });
  defaultPushNotifier
    .notifyFriendship(result.recipientId, "invitation", actor?.userName)
    .catch((error) =>
      logger.warn({ err: error }, "Friend invitation push failed"),
    );
  success(res, result, 201);
});
function action(name) {
  return asyncHandler(async (req, res) => {
    const result = await friendships.transition(
      req.auth.userId,
      req.params.invitationId,
      name,
    );
    emit(req, [req.auth.userId, result.otherUserId]);
    if (name === "accept") {
      const actor = await Users.findByPk(req.auth.userId, {
        attributes: ["userName"],
      });
      defaultPushNotifier
        .notifyFriendship(result.otherUserId, "accepted", actor?.userName)
        .catch((error) =>
          logger.warn({ err: error }, "Friend acceptance push failed"),
        );
    }
    success(res, result);
  });
}

module.exports = {
  me,
  setCode,
  lookup,
  list,
  notifications,
  markNotificationsRead,
  unfriend,
  send,
  accept: action("accept"),
  reject: action("reject"),
  cancel: action("cancel"),
};
