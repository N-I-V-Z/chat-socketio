const assert = require("node:assert/strict");
const test = require("node:test");
const {
  createPushNotificationService,
} = require("../services/pushNotificationService");

function harness(statusCode) {
  const calls = { sends: [], deleted: [] };
  const sender = createPushNotificationService({
    db: {
      PushSubscription: {
        findAll: async ({ where }) => {
          assert.equal(where.userId, 9);
          return [
            {
              endpointHash: "hash",
              endpoint: "https://fcm.googleapis.com/fcm/send/1",
              p256dh: "key",
              auth: "secret",
            },
          ];
        },
        destroy: async ({ where }) => {
          calls.deleted.push(where);
        },
      },
    },
    webPush: {
      setVapidDetails: () => {},
      sendNotification: async (subscription, payload, options) => {
        calls.sends.push({
          subscription,
          payload: JSON.parse(payload),
          options,
        });
        if (statusCode) throw { statusCode };
      },
    },
    getUnreadSummary: async () => [{ unreadCount: 2 }, { unreadCount: 3 }],
    logger: { warn: () => {} },
    vapid: {
      subject: "mailto:test@example.com",
      publicKey: "public",
      privateKey: "private",
    },
  });
  return { sender, calls };
}

test("push sender delivers only a total unread count and a collapse topic", async () => {
  const { sender, calls } = harness();
  await sender.notifyUser(9);
  assert.deepEqual(calls.sends[0].payload, {
    type: "unread-summary",
    unreadCount: 5,
  });
  assert.equal(calls.sends[0].options.topic, "chat-unread-summary");
  assert.equal(
    calls.sends[0].subscription.endpoint,
    "https://fcm.googleapis.com/fcm/send/1",
  );
});

test("push sender removes expired endpoints without failing the chat event", async () => {
  const { sender, calls } = harness(410);
  await sender.notifyUser(9);
  assert.deepEqual(calls.deleted, [{ userId: 9, endpointHash: "hash" }]);
});
