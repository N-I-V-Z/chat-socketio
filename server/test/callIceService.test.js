const assert = require("node:assert/strict");
const test = require("node:test");
const { createHmac } = require("node:crypto");
const { createIceServers } = require("../services/callIceService");

test("TURN credentials are scoped to a user and expire without exposing the secret", () => {
  const secret = "a-long-random-turn-shared-secret-123456";
  const servers = createIceServers(7, 1_700_000_000_000, {
    TURN_URLS:
      "turn:turn.example.com:3478?transport=udp, turns:turn.example.com:5349?transport=tcp",
    TURN_SHARED_SECRET: secret,
  });
  assert.equal(servers.length, 2);
  assert.deepEqual(servers[1].urls, [
    "turn:turn.example.com:3478?transport=udp",
    "turns:turn.example.com:5349?transport=tcp",
  ]);
  assert.match(servers[1].username, /^\d+:7$/);
  assert.equal(
    servers[1].credential,
    createHmac("sha1", secret).update(servers[1].username).digest("base64"),
  );
  assert.equal(JSON.stringify(servers).includes(secret), false);
  assert.notEqual(
    createIceServers(8, 1_700_000_000_000, {
      TURN_URLS: "turn:turn.example.com:3478",
      TURN_SHARED_SECRET: secret,
    })[1].credential,
    servers[1].credential,
  );
});

test("STUN remains available without TURN, but partial configuration is rejected", () => {
  assert.equal(createIceServers(7, Date.now(), {}).length, 1);
  assert.throws(
    () =>
      createIceServers(7, Date.now(), { TURN_URLS: "turn:turn.example.com" }),
    { code: "TURN_UNAVAILABLE" },
  );
});
