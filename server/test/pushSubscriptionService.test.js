const assert = require("node:assert/strict");
const test = require("node:test");
const db = require("../models");
const pushSubscriptions = require("../services/pushSubscriptionService");

const subscription = {
  endpoint: "https://fcm.googleapis.com/fcm/send/device-token",
  keys: { p256dh: "A".repeat(87), auth: "B".repeat(22) },
};

function replace(target, key, value) {
  const original = target[key];
  target[key] = value;
  return () => {
    target[key] = original;
  };
}

test("subscription registration transfers a browser endpoint to the signed-in user", async () => {
  const updates = [];
  const restores = [
    replace(db.RefreshToken, "findOne", async (options) => {
      assert.equal(
        options.where.familyId,
        "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      );
      assert.equal(options.where.userId, 7);
      assert.equal(options.where.tokenHash, undefined);
      return { familyId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" };
    }),
    replace(db.PushSubscription, "findOrCreate", async () => [
      { userId: 3, update: async (values) => updates.push(values) },
      false,
    ]),
  ];
  try {
    await pushSubscriptions.register(
      7,
      subscription,
      "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    );
    assert.equal(updates[0].userId, 7);
    assert.equal(updates[0].familyId, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
  } finally {
    restores.reverse().forEach((restore) => restore());
  }
});

test("logout revokes every endpoint bound to that device session", async () => {
  let where;
  const restore = replace(db.PushSubscription, "destroy", async (options) => {
    where = options.where;
    return 1;
  });
  try {
    await pushSubscriptions.revokeSession(
      7,
      "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    );
    assert.deepEqual(where, {
      userId: 7,
      familyId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    });
  } finally {
    restore();
  }
});

test("subscription registration rejects private or non-HTTPS endpoints", async () => {
  for (const endpoint of [
    "http://localhost/push",
    "https://127.0.0.1/push",
    "https://example.com/push",
  ]) {
    await assert.rejects(
      pushSubscriptions.register(7, { ...subscription, endpoint }),
      (error) => error.statusCode === 400,
    );
  }
});

test("device revocation is scoped to the signed-in user", async () => {
  let where;
  const restore = replace(db.PushSubscription, "destroy", async (options) => {
    where = options.where;
    return 1;
  });
  try {
    await pushSubscriptions.revoke(7, subscription.endpoint);
    assert.equal(where.userId, 7);
    assert.match(where.endpointHash, /^[0-9a-f]{64}$/);
  } finally {
    restore();
  }
});
