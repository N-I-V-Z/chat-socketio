const userService = require("../services/userService");
const asyncHandler = require("../middleware/asyncHandler");
const { failure, success } = require("../utils/apiResponse");
const httpError = require("../utils/httpError");

const getCurrentUser = asyncHandler(async (req, res) => {
  const user = await userService.getUserByUserId(req.auth.userId);
  if (!user) {
    return failure(res, 404, "USER_NOT_FOUND", "User not found");
  }
  return success(res, user);
});

const listUsers = asyncHandler(async (req, res) => {
  const users = await userService.getAll(req.auth.userId);
  success(res, users);
});

const updateAvatar = asyncHandler(async (req, res) => {
  const contentType = req.get("content-type")?.split(";")[0]?.toLowerCase();
  if (
    !["image/png", "image/jpeg", "image/webp"].includes(contentType) ||
    !Buffer.isBuffer(req.body) ||
    req.body.length === 0
  ) {
    throw httpError(400, "INVALID_AVATAR", "Choose a PNG, JPEG, or WebP image");
  }
  const user = await userService.updateAvatar(
    req.auth.userId,
    req.body,
    contentType,
  );
  return success(res, user);
});

const getAvatar = asyncHandler(async (req, res) => {
  const userId = Number(req.params.userId);
  if (!Number.isSafeInteger(userId) || userId < 1) {
    throw httpError(400, "INVALID_USER_ID", "Invalid user ID");
  }
  await userService.streamAvatar(userId, res, req.get("if-none-match"));
});

module.exports = {
  getCurrentUser,
  listUsers,
  updateAvatar,
  getAvatar,
};
