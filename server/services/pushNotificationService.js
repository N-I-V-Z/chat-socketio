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

  async function activeSubscriptionsFor(userId) {
    if (!enabled) return;
    const subscriptions = await db.PushSubscription.findAll({
      attributes: ["endpointHash", "endpoint", "familyId", "p256dh", "auth"],
      where: { userId },
    });
    if (!subscriptions.length) return [];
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
    return activeSubscriptions;
  }

  async function deliver(userId, subscriptions, payload, topic) {
    for (const subscription of subscriptions) {
      try {
        await webPush.sendNotification(
          {
            endpoint: subscription.endpoint,
            keys: { p256dh: subscription.p256dh, auth: subscription.auth },
          },
          JSON.stringify(payload),
          { TTL: 300, topic, timeout: 5000 },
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

  async function notifyUser(userId, conversationId = null) {
    const activeSubscriptions = await activeSubscriptionsFor(userId);
    if (!activeSubscriptions?.length) return;
    const mutedRows = await db.ConversationPreference.findAll({
      attributes: ["conversationId"],
      where: { userId, muted: true },
    });
    const mutedIds = new Set(
      mutedRows.map((row) => Number(row.conversationId)),
    );
    if (conversationId !== null && mutedIds.has(Number(conversationId))) return;
    const summary = (await getUnreadSummary(userId)).filter(
      (item) => !mutedIds.has(Number(item.conversationId)),
    );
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
      .filter((item) => item.conversationKind !== "group")
      .map((item) => item.peerName)
      .filter((name) => typeof name === "string" && name.trim())
      .slice(0, 2);
    const groupNames = recent
      .filter((item) => item.conversationKind === "group")
      .map((item) => item.groupName || item.peerName)
      .filter((name) => typeof name === "string" && name.trim())
      .slice(0, 2);
    const payload = {
      type: "unread-summary",
      unreadCount,
      senderNames,
      ...(groupNames.length ? { groupNames } : {}),
      otherSenderCount: Math.max(
        0,
        summary.filter((item) => item.conversationKind !== "group").length -
          senderNames.length,
      ),
      latestMessageAt: recent[0]?.latestMessageAt || null,
    };
    await deliver(userId, activeSubscriptions, payload, "chat-unread-summary");
  }

  async function notifyFriendship(userId, kind, actorName) {
    if (!["invitation", "accepted"].includes(kind)) return;
    const activeSubscriptions = await activeSubscriptionsFor(userId);
    if (!activeSubscriptions?.length) return;
    await deliver(
      userId,
      activeSubscriptions,
      {
        type: "friendship",
        kind,
        actorName: String(actorName || "Người dùng").slice(0, 80),
      },
      `friendship-${kind}`,
    );
  }

  return { notifyUser, notifyFriendship, enabled };
}

const defaultPushNotifier = createPushNotificationService();

module.exports = { createPushNotificationService, defaultPushNotifier };
