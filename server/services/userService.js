const db = require("../models");
const { serializeUser } = require("./authService");
const cacheService = require("./cacheService");
const { USER_DIRECTORY_KEY } = require("./cacheKeys");
const presenceService = require("./presenceService");
const logger = require("./logger");
const fileStorageService = require("./fileStorageService");
const httpError = require("../utils/httpError");
const friendshipService = require("./friendshipService");
const { Op } = require("sequelize");

const userService = {
  getUserByUserId: async (userId) => {
    const user = await db.Users.findByPk(userId);
    return user ? serializeUser(user) : null;
  },
  getAll: async (userId) => {
    const { friends } = await friendshipService.list(userId);
    const visibleUsers = friends;
    const pairKeys = visibleUsers.map((user) => {
      const peerId = Number(user.userId);
      return `${Math.min(Number(userId), peerId)}:${Math.max(Number(userId), peerId)}`;
    });
    const conversations = pairKeys.length
      ? await db.Conversation.findAll({
          attributes: ["conversationId", "directPairKey"],
          where: { directPairKey: { [Op.in]: pairKeys } },
        })
      : [];
    const byPair = new Map(
      conversations.map((item) => [
        item.directPairKey,
        Number(item.conversationId),
      ]),
    );
    const conversationIds = conversations.map((item) =>
      Number(item.conversationId),
    );
    const preferenceRows = conversationIds.length
      ? await db.ConversationPreference.findAll({
          attributes: ["conversationId", "muted", "archived"],
          where: { userId, conversationId: { [Op.in]: conversationIds } },
        })
      : [];
    const byConversation = new Map(
      preferenceRows.map((item) => [Number(item.conversationId), item]),
    );
    let onlineUserIds = new Set();
    try {
      onlineUserIds = await presenceService.getOnlineUserIds(
        visibleUsers.map((user) => user.userId),
      );
    } catch (error) {
      logger.warn({ err: error }, "Could not load contact presence");
    }
    return visibleUsers.map((user) => {
      const peerId = Number(user.userId);
      const conversationId =
        byPair.get(
          `${Math.min(Number(userId), peerId)}:${Math.max(Number(userId), peerId)}`,
        ) ?? null;
      const preference = byConversation.get(conversationId);
      return {
        userId: user.userId,
        userName: user.userName,
        avatarFileId: user.avatarFileId || null,
        isOnline: onlineUserIds.has(peerId),
        conversationId,
        muted: Boolean(preference?.muted),
        archived: Boolean(preference?.archived),
      };
    });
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
