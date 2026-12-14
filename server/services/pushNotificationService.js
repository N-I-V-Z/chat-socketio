const webPushLibrary = require("web-push");
const dbModels = require("../models");
const readReceiptService = require("./readReceiptService");
const loggerService = require("./logger");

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
  const enabled = Boolean(vapid.subject && vapid.publicKey && vapid.privateKey);
  if (enabled)
    webPush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);

  async function notifyUser(userId) {
    if (!enabled) return;
    const subscriptions = await db.PushSubscription.findAll({
      attributes: ["endpointHash", "endpoint", "p256dh", "auth"],
      where: { userId },
    });
    if (!subscriptions.length) return;
    const summary = await getUnreadSummary(userId);
    const unreadCount = summary.reduce(
      (sum, item) => sum + Number(item.unreadCount || 0),
      0,
    );
    if (unreadCount < 1) return;
    const payload = JSON.stringify({ type: "unread-summary", unreadCount });
    for (const subscription of subscriptions) {
      try {
        await webPush.sendNotification(
          {
            endpoint: subscription.endpoint,
            keys: { p256dh: subscription.p256dh, auth: subscription.auth },
          },
          payload,
          { TTL: 300, topic: "chat-unread-summary" },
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

module.exports = { createPushNotificationService };
