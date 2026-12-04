const db = require("../models");
const { serializeUser } = require("./authService");
const cacheService = require("./cacheService");
const { USER_DIRECTORY_KEY } = require("./cacheKeys");
const presenceService = require("./presenceService");
const logger = require("./logger");
const fileStorageService = require("./fileStorageService");
const httpError = require("../utils/httpError");

const userService = {
  getUserByUserId: async (userId) => {
    const user = await db.Users.findByPk(userId);
    return user ? serializeUser(user) : null;
  },
  getAll: async (userId) => {
    const users = await cacheService.getOrLoad(USER_DIRECTORY_KEY, 60, () =>
      db.Users.findAll({
        attributes: ["userId", "userName", "avatarFileId"],
      }),
    );
    const visibleUsers = users.filter(
      (user) => Number(user.userId) !== Number(userId),
    );
    let onlineUserIds = new Set();
    try {
      onlineUserIds = await presenceService.getOnlineUserIds(
        visibleUsers.map((user) => user.userId),
      );
    } catch (error) {
      logger.warn({ err: error }, "Could not load contact presence");
    }
    return visibleUsers.map((user) => ({
      userId: user.userId,
      userName: user.userName,
      avatarFileId: user.avatarFileId || null,
      isOnline: onlineUserIds.has(Number(user.userId)),
    }));
  },
  updateAvatar: async (userId, bytes, contentType) => {
    const fileId = await fileStorageService.uploadAvatar(bytes, contentType);
    const user = await db.Users.findByPk(userId);
    if (!user) throw httpError(404, "USER_NOT_FOUND", "User not found");
    await user.update({ avatarFileId: fileId });
    await cacheService.invalidate(USER_DIRECTORY_KEY);
    return serializeUser(user);
  },
  streamAvatar: async (userId, res, ifNoneMatch) => {
    const user = await db.Users.findByPk(userId, {
      attributes: ["avatarFileId"],
    });
    if (!user?.avatarFileId)
      throw httpError(404, "AVATAR_NOT_FOUND", "Avatar not found");
    const etag = `"${user.avatarFileId}"`;
    if (ifNoneMatch === etag) {
      res.set({
        ETag: etag,
        "Cache-Control": "private, max-age=604800, immutable",
        "X-Content-Type-Options": "nosniff",
      });
      res.status(304).end();
      return;
    }
    await fileStorageService.downloadThumbnail(user.avatarFileId, res, etag);
  },
};

module.exports = userService;
