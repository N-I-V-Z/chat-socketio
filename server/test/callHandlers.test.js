const assert = require("node:assert/strict");
const test = require("node:test");
const calls = require("../services/callSessionService");
const registerCallHandlers = require("../sockets/callHandlers");
const metrics = require("../services/metrics");

test("call signaling rejects malformed payloads without forwarding", async () => {
  const handlers = new Map();
  const events = [];
  const socket = {
    id: "socket-1",
    data: { userId: 1, userName: "one" },
    on: (name, fn) => handlers.set(name, fn),
  };
  const io = {
    to: (room) => ({ emit: (name, data) => events.push({ room, name, data }) }),
  };
  registerCallHandlers(io, socket);
  let reply;
  await handlers.get("offer")(
    { to: 2, callId: "bad", offer: { type: "offer", sdp: "x" } },
    (value) => {
      reply = value;
    },
  );
  assert.deepEqual(reply, { ok: false, code: "INVALID_PAYLOAD" });
  assert.equal(events.length, 0);
});

test("call signaling checks session membership before forwarding", async () => {
  const original = calls.authorizeSignal;
  const handlers = new Map();
  const events = [];
  calls.authorizeSignal = async () => {
    throw Object.assign(new Error("forbidden"), { code: "CALL_FORBIDDEN" });
  };
  try {
    registerCallHandlers(
      { to: (room) => ({ emit: (name) => events.push([room, name]) }) },
      {
        id: "socket-1",
        data: { userId: 1 },
        on: (name, fn) => handlers.set(name, fn),
      },
    );
    let reply;
    await handlers.get("offer")(
      {
        to: 2,
        callId: "8a65ec09-f34b-41fd-9e4e-1d6652abdf20",
        offer: { type: "offer", sdp: "v=0" },
      },
      (value) => {
        reply = value;
      },
    );
    assert.deepEqual(reply, { ok: false, code: "CALL_FORBIDDEN" });
    assert.equal(events.length, 0);
  } finally {
    calls.authorizeSignal = original;
  }
});

test("ICE credentials require the accepted call socket", async () => {
  const originalGet = calls.get;
  const originalAuthorize = calls.authorizeSignal;
  const handlers = new Map();
  const secret = process.env.TURN_SHARED_SECRET;
  const urls = process.env.TURN_URLS;
  process.env.TURN_SHARED_SECRET =
    "a-random-turn-shared-secret-longer-than-32-bytes";
  process.env.TURN_URLS = "turn:turn.example.com:3478";
  calls.get = async () => ({ from: 1, to: 2 });
  calls.authorizeSignal = async (_id, actor, socketId, to) => {
    assert.equal(actor, 1);
    assert.equal(socketId, "socket-1");
    assert.equal(to, 2);
  };
  try {
    registerCallHandlers(
      { to: () => ({ emit() {} }) },
      {
        id: "socket-1",
        data: { userId: 1 },
        on: (name, fn) => handlers.set(name, fn),
      },
    );
    const callId = "8a65ec09-f34b-41fd-9e4e-1d6652abdf20";
    let reply;
    await handlers.get("callIceServers")({ callId }, (value) => {
      reply = value;
    });
    assert.equal(reply.ok, true);
    assert.match(reply.iceServers[1].username, /^\d+:1$/);
    assert.equal(
      JSON.stringify(reply).includes(process.env.TURN_SHARED_SECRET),
      false,
    );
    calls.authorizeSignal = async () => {
      throw Object.assign(new Error("forbidden"), { code: "CALL_FORBIDDEN" });
    };
    await handlers.get("callIceServers")({ callId }, (value) => {
      reply = value;
    });
    assert.deepEqual(reply, { ok: false, code: "CALL_FORBIDDEN" });
  } finally {
    calls.get = originalGet;
    calls.authorizeSignal = originalAuthorize;
    if (secret === undefined) delete process.env.TURN_SHARED_SECRET;
    else process.env.TURN_SHARED_SECRET = secret;
    if (urls === undefined) delete process.env.TURN_URLS;
    else process.env.TURN_URLS = urls;
  }
});

test("a call outcome is counted once after session authorization", async () => {
  const originalRecord = calls.recordConnectionOutcome;
  const originalInc = metrics.callConnectionOutcomes.inc;
  const originalObserve = metrics.callConnectionSeconds.observe;
  const handlers = new Map();
  const counted = [];
  const durations = [];
  let first = true;
  calls.recordConnectionOutcome = async (_id, userId, socketId, outcome) => {
    assert.equal(userId, 1);
    assert.equal(socketId, "socket-1");
    assert.equal(outcome, "connected");
    const fresh = first;
    first = false;
    return fresh;
  };
  metrics.callConnectionOutcomes.inc = (labels) => counted.push(labels);
  metrics.callConnectionSeconds.observe = (value) => durations.push(value);
  try {
    registerCallHandlers(
      { to: () => ({ emit() {} }) },
      {
        id: "socket-1",
        data: { userId: 1 },
        on: (name, fn) => handlers.set(name, fn),
      },
    );
    const report = {
      callId: "8a65ec09-f34b-41fd-9e4e-1d6652abdf20",
      outcome: "connected",
      elapsedMs: 2500,
    };
    await handlers.get("callConnectionOutcome")(report, () => {});
    await handlers.get("callConnectionOutcome")(report, () => {});
    assert.deepEqual(counted, [{ outcome: "connected" }]);
    assert.deepEqual(durations, [2.5]);
  } finally {
    calls.recordConnectionOutcome = originalRecord;
    metrics.callConnectionOutcomes.inc = originalInc;
    metrics.callConnectionSeconds.observe = originalObserve;
  }
});
