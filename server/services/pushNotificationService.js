const webPushLibrary = require("web-push");
const dbModels = require("../models");
const readReceiptService = require("./readReceiptService");
const loggerService = require("./logger");
const { Op } = require("sequelize");

function createPushNotificationService({
  db = dbModels,
  webPush = webPushLibrary,
  getUnreadSummary = readReceiptService.getUnreadSummary,
  logger = loggerService,
  vapid = {
    subject: process.env.VAPID_SUBJECT,
    publicKey: process.env.VAPID_PUBLIC_KEY,
    privateKey: process.env.VAPID_PRIVATE_KEY,
  },
} = {}) {
  let enabled = Boolean(vapid.subject && vapid.publicKey && vapid.privateKey);
  if (enabled) {
    try {
      webPush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
    } catch {
      enabled = false;
      logger.warn("Web Push disabled: invalid VAPID configuration");
    }
  }

  async function notifyUser(userId) {
    if (!enabled) return;
    const subscriptions = await db.PushSubscription.findAll({
      attributes: ["endpointHash", "endpoint", "familyId", "p256dh", "auth"],
      where: { userId },
    });
    if (!subscriptions.length) return;
    const activeSessions = await db.RefreshToken.findAll({
      attributes: ["familyId"],
      where: {
        userId,
        familyId: {
          [Op.in]: [...new Set(subscriptions.map((item) => item.familyId))],
        },
        revokedAt: null,
        expiresAt: { [Op.gt]: new Date() },
      },
    });
    const activeFamilies = new Set(
      activeSessions.map((session) => String(session.familyId)),
    );
    const activeSubscriptions = [];
    for (const subscription of subscriptions) {
      if (activeFamilies.has(String(subscription.familyId)))
        activeSubscriptions.push(subscription);
      else
        await db.PushSubscription.destroy({
          where: { userId, endpointHash: subscription.endpointHash },
        });
    }
    if (!activeSubscriptions.length) return;
    const summary = await getUnreadSummary(userId);
    const unreadCount = summary.reduce(
      (sum, item) => sum + Number(item.unreadCount || 0),
      0,
    );
    if (unreadCount < 1) return;
    const recent = [...summary].sort(
      (a, b) =>
        new Date(b.latestMessageAt || 0).getTime() -
        new Date(a.latestMessageAt || 0).getTime(),
    );
    const senderNames = recent
      .map((item) => item.peerName)
      .filter((name) => typeof name === "string" && name.trim())
      .slice(0, 2);
    const payload = JSON.stringify({
      type: "unread-summary",
      unreadCount,
      senderNames,
      otherSenderCount: Math.max(0, summary.length - senderNames.length),
      latestMessageAt: recent[0]?.latestMessageAt || null,
    });
    for (const subscription of activeSubscriptions) {
      try {
        await webPush.sendNotification(
          {
            endpoint: subscription.endpoint,
            keys: { p256dh: subscription.p256dh, auth: subscription.auth },
          },
          payload,
          { TTL: 300, topic: "chat-unread-summary", timeout: 5000 },
        );
      } catch (error) {
        if ([404, 410].includes(error.statusCode)) {
          await db.PushSubscription.destroy({
            where: { userId, endpointHash: subscription.endpointHash },
          });
        } else {
          logger.warn(
            { statusCode: error.statusCode || null },
            "Web Push delivery failed",
          );
        }
      }
    }
  }

  return { notifyUser, enabled };
}

const defaultPushNotifier = createPushNotificationService();

module.exports = { createPushNotificationService, defaultPushNotifier };
