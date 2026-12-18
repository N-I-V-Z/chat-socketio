const asyncHandler = require("../middleware/asyncHandler");
const blocks = require("../services/blockService");
const { success } = require("../utils/apiResponse");

function refresh(req, userId) {
  const io = req.app.get("io");
  for (const id of new Set([Number(req.auth.userId), Number(userId)]))
    io?.to(`user:${id}`).emit("friendshipChanged", {});
}

exports.list = asyncHandler(async (req, res) =>
  success(res, await blocks.list(req.auth.userId)),
);

exports.block = asyncHandler(async (req, res) => {
  const result = await blocks.block(req.auth.userId, req.body?.userId);
  refresh(req, result.blockedUserId);
  success(res, result, 201);
});

exports.unblock = asyncHandler(async (req, res) => {
  const result = await blocks.unblock(req.auth.userId, req.params.userId);
  refresh(req, result.blockedUserId);
  success(res, result);
});
