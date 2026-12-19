const assert = require("node:assert/strict");
const test = require("node:test");
const {
  createPushNotificationService,
} = require("../services/pushNotificationService");

function harness(
  statusCode,
  activeFamilies = ["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"],
  mutedConversationIds = [],
  summary,
) {
  const calls = { sends: [], deleted: [] };
  const sender = createPushNotificationService({
    db: {
      PushSubscription: {
        findAll: async ({ where }) => {
          assert.equal(where.userId, 9);
          return [
            {
              endpointHash: "hash",
              familyId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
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
      RefreshToken: {
        findAll: async () => activeFamilies.map((familyId) => ({ familyId })),
      },
      ConversationPreference: {
        findAll: async () =>
          mutedConversationIds.map((conversationId) => ({ conversationId })),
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
    getUnreadSummary: async () =>
      summary || [
        {
          conversationId: 55,
          unreadCount: 2,
          peerName: "An",
          latestMessageAt: "2026-12-14T09:00:00.000Z",
        },
        {
          conversationId: 56,
          unreadCount: 3,
          peerName: "Bình",
          latestMessageAt: "2026-12-14T10:00:00.000Z",
        },
      ],
    logger: { warn: () => {} },
    vapid: {
      subject: "mailto:test@example.com",
      publicKey: "public",
      privateKey: "private",
    },
  });
  return { sender, calls };
}

test("push sender delivers the total, sender names and latest time", async () => {
  const { sender, calls } = harness();
  await sender.notifyUser(9);
  assert.deepEqual(calls.sends[0].payload, {
    type: "unread-summary",
    unreadCount: 5,
    senderNames: ["Bình", "An"],
    otherSenderCount: 0,
    latestMessageAt: "2026-12-14T10:00:00.000Z",
  });
  assert.equal(calls.sends[0].options.topic, "chat-unread-summary");
  assert.equal(calls.sends[0].options.timeout, 5000);
  assert.equal(
    calls.sends[0].subscription.endpoint,
    "https://fcm.googleapis.com/fcm/send/1",
  );
});

test("muted conversation does not trigger Web Push or enter another conversation's summary", async () => {
  const { sender, calls } = harness(
    undefined,
    ["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"],
    [55],
  );
  await sender.notifyUser(9, 55);
  assert.equal(calls.sends.length, 0);
  await sender.notifyUser(9, 56);
  assert.deepEqual(calls.sends[0].payload, {
    type: "unread-summary",
    unreadCount: 3,
    senderNames: ["Bình"],
    otherSenderCount: 0,
    latestMessageAt: "2026-12-14T10:00:00.000Z",
  });
});

test("combined push summary names groups without adding message content", async () => {
  const { sender, calls } = harness(
    undefined,
    undefined,
    [],
    [
      {
        conversationId: 88,
        conversationKind: "group",
        groupId: 12,
        groupName: "Design team",
        unreadCount: 3,
        latestMessageAt: "2026-12-14T10:00:00.000Z",
      },
    ],
  );
  await sender.notifyUser(9);
  assert.deepEqual(calls.sends[0].payload, {
    type: "unread-summary",
    unreadCount: 3,
    senderNames: [],
    groupNames: ["Design team"],
    otherSenderCount: 0,
    latestMessageAt: "2026-12-14T10:00:00.000Z",
  });
  assert.equal(
    JSON.stringify(calls.sends[0].payload).includes("message text"),
    false,
  );
});

test("invalid optional VAPID configuration disables push without crashing chat startup", () => {
  const sender = createPushNotificationService({
    db: {},
    webPush: {
      setVapidDetails: () => {
        throw new Error("invalid VAPID key");
      },
    },
    logger: { warn: () => {} },
    vapid: {
      subject: "mailto:test@example.com",
      publicKey: "bad",
      privateKey: "bad",
    },
  });
  assert.equal(sender.enabled, false);
});

test("expired login sessions lose their subscription before any push is sent", async () => {
  const { sender, calls } = harness(undefined, []);
  await sender.notifyUser(9);
  assert.equal(calls.sends.length, 0);
  assert.deepEqual(calls.deleted, [{ userId: 9, endpointHash: "hash" }]);
});

test("push sender removes expired endpoints without failing the chat event", async () => {
  const { sender, calls } = harness(410);
  await sender.notifyUser(9);
  assert.deepEqual(calls.deleted, [{ userId: 9, endpointHash: "hash" }]);
});

test("friend invitation push includes the sender and does not read message summaries", async () => {
  const { sender, calls } = harness();
  await sender.notifyFriendship(9, "invitation", "An");
  assert.deepEqual(calls.sends[0].payload, {
    type: "friendship",
    kind: "invitation",
    actorName: "An",
  });
  assert.equal(calls.sends[0].options.topic, "friendship-invitation");
});
