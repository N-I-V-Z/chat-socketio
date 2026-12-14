const { createHash } = require("node:crypto");
const db = require("../models");
const httpError = require("../utils/httpError");
const authService = require("./authService");

const ALLOWED_HOSTS = new Set([
  "fcm.googleapis.com",
  "updates.push.services.mozilla.com",
  "push.services.mozilla.com",
  "web.push.apple.com",
]);

function validateEndpoint(endpoint) {
  if (typeof endpoint !== "string" || endpoint.length > 2048)
    throw httpError(
      400,
      "INVALID_PUSH_SUBSCRIPTION",
      "Invalid push subscription",
    );
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    throw httpError(
      400,
      "INVALID_PUSH_SUBSCRIPTION",
      "Invalid push subscription",
    );
  }
  if (
    url.protocol !== "https:" ||
    !ALLOWED_HOSTS.has(url.hostname) ||
    url.username ||
    url.password ||
    url.hash
  ) {
    throw httpError(
      400,
      "INVALID_PUSH_SUBSCRIPTION",
      "Invalid push subscription",
    );
  }
  return endpoint;
}

function validateKey(value) {
  return (
    typeof value === "string" &&
    value.length >= 16 &&
    value.length <= 512 &&
    /^[A-Za-z0-9_-]+={0,2}$/.test(value)
  );
}

function endpointHash(endpoint) {
  return createHash("sha256").update(endpoint).digest("hex");
}

async function register(userId, subscription, refreshToken) {
  const endpoint = validateEndpoint(subscription?.endpoint);
  if (
    !validateKey(subscription?.keys?.p256dh) ||
    !validateKey(subscription?.keys?.auth)
  ) {
    throw httpError(
      400,
      "INVALID_PUSH_SUBSCRIPTION",
      "Invalid push subscription",
    );
  }
  if (!refreshToken)
    throw httpError(401, "UNAUTHORIZED", "Authentication required");
  const session = await db.RefreshToken.findOne({
    attributes: ["familyId"],
    where: {
      userId,
      tokenHash: authService.hashRefreshToken(refreshToken),
      revokedAt: null,
    },
  });
  if (!session) throw httpError(401, "UNAUTHORIZED", "Authentication required");
  const hash = endpointHash(endpoint);
  const values = {
    userId,
    familyId: session.familyId,
    endpointHash: hash,
    endpoint,
    p256dh: subscription.keys.p256dh,
    auth: subscription.keys.auth,
  };
  const [stored, created] = await db.PushSubscription.findOrCreate({
    where: { endpointHash: hash },
    defaults: { ...values, createdAt: new Date() },
  });
  if (!created) await stored.update(values);
  return { enabled: true };
}

async function revokeSession(userId, familyId) {
  if (!userId || !familyId) return;
  await db.PushSubscription.destroy({ where: { userId, familyId } });
}

async function isEnabled(userId, endpoint) {
  const hash = endpointHash(validateEndpoint(endpoint));
  return Boolean(
    await db.PushSubscription.findOne({
      attributes: ["subscriptionId"],
      where: { userId, endpointHash: hash },
    }),
  );
}

async function revoke(userId, endpoint) {
  const hash = endpointHash(validateEndpoint(endpoint));
  await db.PushSubscription.destroy({ where: { userId, endpointHash: hash } });
  return { enabled: false };
}

async function revokeIfPresent(userId, endpoint) {
  if (!userId || !endpoint) return;
  try {
    await revoke(userId, endpoint);
  } catch (error) {
    if (error.statusCode !== 400) throw error;
  }
}

module.exports = {
  register,
  isEnabled,
  revoke,
  revokeIfPresent,
  revokeSession,
  endpointHash,
};
