const { createHmac } = require("node:crypto");

const STUN_URL = "stun:stun.l.google.com:19302";
const CREDENTIAL_LIFETIME_SECONDS = 2 * 60 * 60 + 5 * 60;

function createIceServers(userId, now = Date.now(), env = process.env) {
  const urls = (env.TURN_URLS || "")
    .split(",")
    .map((url) => url.trim())
    .filter(Boolean);
  const secret = env.TURN_SHARED_SECRET;
  if (!urls.length && !secret) return [{ urls: STUN_URL }];
  if (
    !urls.length ||
    !secret ||
    Buffer.byteLength(secret) < 32 ||
    urls.some((url) => !/^turns?:[^\s,@]+$/i.test(url))
  ) {
    throw Object.assign(new Error("Invalid TURN configuration"), {
      code: "TURN_UNAVAILABLE",
    });
  }

  const expiresAt = Math.floor(now / 1000) + CREDENTIAL_LIFETIME_SECONDS;
  const username = `${expiresAt}:${userId}`;
  const credential = createHmac("sha1", secret)
    .update(username)
    .digest("base64");
  return [
    { urls: STUN_URL },
    { urls, username, credential, credentialType: "password" },
  ];
}

module.exports = { createIceServers };
