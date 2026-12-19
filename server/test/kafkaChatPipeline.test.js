const assert = require("node:assert/strict");
const test = require("node:test");
const redisConnection = require("../services/redisConnection");
const metrics = require("../services/metrics");
const {
  CHAT_EVENTS_TOPIC,
  createChatEventPipeline,
} = require("../services/kafkaChatPipeline");

const outboxPayload = {
  eventId: "8a65ec09-f34b-41fd-9e4e-1d6652abdf20",
  conversationId: 55,
  messageId: 3,
  senderId: 7,
  recipientUserIds: [9],
};

function createPipelineFakes({
  send,
  message: messageOverride,
  notifyUser,
  canDeliverToPeer = async () => true,
  group,
  activeGroupMembers = [],
} = {}) {
  const calls = { emits: [], marks: [], queries: [], sent: [] };
  const consumerHandlers = {};
  const db = {
    sequelize: {
      async query(sql, options) {
        calls.queries.push({ sql, options });
        if (sql.includes("WITH [PendingOutboxEvents]")) {
          return [
            {
              eventId: outboxPayload.eventId,
              eventType: "chat.message.created",
              payload: JSON.stringify(outboxPayload),
              attempts: 1,
            },
          ];
        }
        if (sql.includes("[publishedAt] = GETDATE()")) {
          calls.marks.push(options);
        }
        return [];
      },
    },
    Message: {
      async findByPk(messageId, options) {
        assert.equal(messageId, outboxPayload.messageId);
        assert.equal(options.include[0].as, "Sender");
        return (
          messageOverride || {
            MessageId: messageId,
            ConversationId: outboxPayload.conversationId,
            SenderId: outboxPayload.senderId,
            MessageText: "hello",
            Timestamp: new Date("2026-01-02T03:04:05.000Z"),
            Sender: { userName: "nivz" },
          }
        );
      },
    },
    Group: {
      async findOne() {
        return group || null;
      },
    },
    GroupMember: {
      async findAll() {
        return activeGroupMembers.map((userId) => ({ userId }));
      },
    },
  };
  const kafka = {
    producer: () => ({
      async connect() {},
      async disconnect() {},
      async send(payload) {
        calls.sent.push(payload);
        if (send) await send(payload);
      },
    }),
    consumer: () => ({
      async connect() {},
      async disconnect() {},
      async subscribe(options) {
        consumerHandlers.subscription = options;
      },
      run(options) {
        consumerHandlers.eachMessage = options.eachMessage;
        return Promise.resolve();
      },
    }),
  };
  const io = {
    to(room) {
      return {
        emit(eventName, payload) {
          calls.emits.push({ room, eventName, payload });
        },
      };
    },
  };
  const logger = { error() {}, warn() {} };
  const pipeline = createChatEventPipeline({
    db,
    io,
    kafka,
    logger,
    pollIntervalMs: 60_000,
    pushNotifier: { notifyUser: notifyUser || (async () => {}) },
    canDeliverToPeer,
  });

  return { calls, consumerHandlers, pipeline };
}

test("group events reach active members only and do not use direct friendship or receiver fields", async () => {
  const notified = [];
  let friendshipChecks = 0;
  const { calls, pipeline } = createPipelineFakes({
    group: { groupId: 12, name: "Design team" },
    activeGroupMembers: [7, 9],
    notifyUser: async (userId) => notified.push(userId),
    canDeliverToPeer: async () => {
      friendshipChecks += 1;
      return false;
    },
  });
  await pipeline.consumeMessage(
    Buffer.from(
      JSON.stringify({
        ...outboxPayload,
        kind: "group",
        recipientUserIds: [9, 10],
        eventType: "chat.message.created",
      }),
    ),
  );
  assert.deepEqual(
    calls.emits.map(({ room }) => room),
    ["user:7", "user:9"],
  );
  assert.equal(calls.emits[1].payload.kind, "group");
  assert.equal(calls.emits[1].payload.groupId, 12);
  assert.equal(calls.emits[1].payload.groupName, "Design team");
  assert.equal("receiverId" in calls.emits[1].payload, false);
  assert.deepEqual(notified, [9]);
  assert.equal(friendshipChecks, 0);
});

test("queued message does not reach a peer after friendship is removed", async () => {
  const notified = [];
  const { calls, pipeline } = createPipelineFakes({
    canDeliverToPeer: async () => false,
    notifyUser: async (id) => notified.push(id),
  });
  await pipeline.consumeMessage(
    Buffer.from(
      JSON.stringify({
        ...outboxPayload,
        eventType: "chat.message.created",
      }),
    ),
  );
  assert.deepEqual(
    calls.emits.map(({ room }) => room),
    ["user:7"],
  );
  assert.deepEqual(notified, []);
});

test("outbox relay publishes acknowledged events and consumer fans them to user rooms", async () => {
  const { calls, consumerHandlers, pipeline } = createPipelineFakes();

  try {
    await pipeline.start();

    assert.equal(calls.sent.length, 1);
    assert.equal(calls.sent[0].topic, CHAT_EVENTS_TOPIC);
    assert.equal(calls.sent[0].messages[0].key, "55");
    assert.deepEqual(JSON.parse(calls.sent[0].messages[0].value), {
      ...outboxPayload,
      eventType: "chat.message.created",
    });
    assert.equal(calls.marks.length, 1);
    assert.equal(calls.marks[0].replacements.eventId, outboxPayload.eventId);

    await consumerHandlers.eachMessage({
      message: {
        value: Buffer.from(
          JSON.stringify({
            ...outboxPayload,
            eventType: "chat.message.created",
          }),
        ),
      },
    });

    assert.deepEqual(
      calls.emits.map(({ room, eventName }) => [room, eventName]),
      [
        ["user:7", "receiveMessage"],
        ["user:9", "receiveMessage"],
      ],
    );
    assert.deepEqual(calls.emits[0].payload, {
      senderId: 7,
      receiverId: 9,
      conversationId: 55,
      messageId: 3,
      message: "hello",
      replyToMessageId: null,
      replyTo: null,
      editedAt: null,
      deletedAt: null,
      revision: 0,
      attachments: [],
      timestamp: new Date("2026-01-02T03:04:05.000Z"),
      senderName: "nivz",
      eventId: outboxPayload.eventId,
    });
  } finally {
    await pipeline.stop();
  }
});

test("created chat events push only to recipients, while edits do not push", async () => {
  const notified = [];
  const { pipeline } = createPipelineFakes({
    notifyUser: async (id) => notified.push(id),
  });
  await pipeline.consumeMessage(
    Buffer.from(
      JSON.stringify({ ...outboxPayload, eventType: "chat.message.created" }),
    ),
  );
  await pipeline.consumeMessage(
    Buffer.from(
      JSON.stringify({
        ...outboxPayload,
        eventType: "chat.message.changed",
        eventId: "8a65ec09-f34b-41fd-9e4e-1d6652abdf21",
      }),
    ),
  );
  assert.deepEqual(notified, [9]);
});

test("push delivery errors do not prevent Socket.IO fanout", async () => {
  const { calls, pipeline } = createPipelineFakes({
    notifyUser: async () => {
      throw new Error("push unavailable");
    },
  });
  await pipeline.consumeMessage(
    Buffer.from(
      JSON.stringify({ ...outboxPayload, eventType: "chat.message.created" }),
    ),
  );
  assert.equal(calls.emits.length, 2);
});

test("changed events emit the current revision and tombstone", async () => {
  const { calls, pipeline } = createPipelineFakes({
    message: {
      MessageId: 3,
      ConversationId: 55,
      SenderId: 7,
      MessageText: "stale",
      deletedAt: new Date("2026-12-12T10:00:00Z"),
      revision: 2,
    },
  });
  await pipeline.consumeMessage(
    Buffer.from(
      JSON.stringify({
        ...outboxPayload,
        eventId: "8a65ec09-f34b-41fd-9e4e-1d6652abdf21",
        eventType: "chat.message.changed",
      }),
    ),
  );
  assert.deepEqual(
    calls.emits.map((item) => item.eventName),
    ["messageChanged", "messageChanged"],
  );
  assert.equal(calls.emits[0].payload.revision, 2);
  assert.equal(calls.emits[0].payload.message, null);
  assert.deepEqual(calls.emits[0].payload.attachments, []);
});

test("outbox failures release the claim and schedule bounded retries", async () => {
  const before = await metrics.outboxPublishFailures.get();
  const previous = before.values[0]?.value || 0;
  const { calls, pipeline } = createPipelineFakes({
    send: async () => {
      throw Object.assign(new Error("broker unavailable"), { code: "E_KAFKA" });
    },
  });

  await pipeline.relayPendingEvents();

  const retry = calls.queries.find(({ sql }) =>
    sql.includes("[nextAttemptAt] = DATEADD"),
  );
  assert.ok(retry);
  assert.equal(retry.options.replacements.eventId, outboxPayload.eventId);
  assert.equal(retry.options.replacements.delaySeconds, 1);
  assert.equal(retry.options.replacements.lastErrorCode, "E_KAFKA");
  assert.equal(calls.marks.length, 0);
  const after = await metrics.outboxPublishFailures.get();
  assert.equal(after.values[0].value, previous + 1);
});

test("consumer skips an event already delivered by this group", async () => {
  const original = redisConnection.getClient;
  const delivered = new Set();
  redisConnection.getClient = () => ({
    isReady: true,
    async get(key) {
      return delivered.has(key) ? "1" : null;
    },
    async set(key) {
      delivered.add(key);
    },
  });
  const { calls, consumerHandlers, pipeline } = createPipelineFakes();
  try {
    await pipeline.start();
    const message = {
      value: Buffer.from(
        JSON.stringify({ ...outboxPayload, eventType: "chat.message.created" }),
      ),
    };
    await consumerHandlers.eachMessage({ message });
    await consumerHandlers.eachMessage({ message });
    assert.equal(calls.emits.length, 2);
  } finally {
    redisConnection.getClient = original;
    await pipeline.stop();
  }
});
