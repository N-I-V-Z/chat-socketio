const { Kafka } = require("kafkajs");
const { QueryTypes } = require("sequelize");
const OUTBOX_EVENT_TYPES = require("../constants/outboxEventTypes");
const { userRoom, parseUserId } = require("../utils/chatUtils"); //[cite: 6]
const redisConnection = require("./redisConnection");
const metrics = require("./metrics");
const { defaultPushNotifier } = require("./pushNotificationService");
const friendshipService = require("./friendshipService");

const CHAT_EVENTS_TOPIC = "chat.events";
const OUTBOX_BATCH_SIZE = 25;
const OUTBOX_LEASE_SECONDS = 30;
const MAX_RETRY_DELAY_SECONDS = 300;

function errorCode(error) {
  const code = error?.code || error?.name || "UNKNOWN";
  return String(code).slice(0, 100);
}

function createChatEventPipeline({
  db,
  io,
  kafka,
  logger = require("./logger"),
  pollIntervalMs = 1000,
  brokers = (process.env.KAFKA_BROKERS || "localhost:9092")
    .split(",")
    .map((broker) => broker.trim())
    .filter(Boolean),
  groupId = process.env.KAFKA_CONSUMER_GROUP || "chat-notifications-v1",
  pushNotifier = defaultPushNotifier,
  canDeliverToPeer = friendshipService.isFriend,
} = {}) {
  if (!db || !io) {
    throw new Error("Chat event pipeline requires database and Socket.IO.");
  }

  const kafkaClient =
    kafka ||
    new Kafka({
      clientId: "chat-socketio",
      brokers,
    });
  const producer = kafkaClient.producer();
  const consumer = kafkaClient.consumer({ groupId });
  const admin =
    typeof kafkaClient.admin === "function" ? kafkaClient.admin() : null;
  let lagTimer = null;
  let adminConnected = false;
  let producerConnected = false;
  let consumerConnected = false;
  let timer = null;
  let tickInProgress = false;
  let unavailableWarningLogged = false;
  let lastOutboxAgeSample = 0;

  async function sampleOutboxAge() {
    const rows = await db.sequelize.query(
      `SELECT TOP (1) [createdAt] FROM [dbo].[OutboxEvents]
      WHERE [publishedAt] IS NULL ORDER BY [createdAt], [eventId];`,
      { type: QueryTypes.SELECT },
    );
    const oldest = rows[0]?.createdAt;
    metrics.outboxOldestPendingAge.set(
      oldest
        ? Math.max(0, (Date.now() - new Date(oldest).getTime()) / 1000)
        : 0,
    );
  }

  async function claimPendingEvents() {
    return db.sequelize.query(
      `WITH [PendingOutboxEvents] AS (
        SELECT TOP (${OUTBOX_BATCH_SIZE}) [eventId], [eventType], [payload],
          [claimedUntil], [attempts]
        FROM [dbo].[OutboxEvents] WITH (UPDLOCK, READPAST, ROWLOCK)
        WHERE [publishedAt] IS NULL
          AND [nextAttemptAt] <= GETDATE()
          AND ([claimedUntil] IS NULL OR [claimedUntil] <= GETDATE())
        ORDER BY [createdAt], [eventId]
      )
      UPDATE [PendingOutboxEvents]
      SET [claimedUntil] = DATEADD(SECOND, :leaseSeconds, GETDATE()),
          [attempts] = [attempts] + 1
      OUTPUT INSERTED.[eventId], INSERTED.[eventType], INSERTED.[payload],
        INSERTED.[attempts];`,
      {
        replacements: { leaseSeconds: OUTBOX_LEASE_SECONDS },
        type: QueryTypes.SELECT,
      },
    );
  }

  async function markPublished(eventId) {
    await db.sequelize.query(
      `UPDATE [dbo].[OutboxEvents]
      SET [publishedAt] = GETDATE(), [claimedUntil] = NULL, [lastErrorCode] = NULL
      WHERE [eventId] = :eventId AND [publishedAt] IS NULL;`,
      { replacements: { eventId }, type: QueryTypes.UPDATE },
    );
  }

  async function scheduleRetry(event, error) {
    const attempts = Math.max(1, Number(event.attempts) || 1);
    const delaySeconds = Math.min(
      2 ** Math.min(attempts - 1, 8),
      MAX_RETRY_DELAY_SECONDS,
    );
    const code = errorCode(error);
    await db.sequelize.query(
      `UPDATE [dbo].[OutboxEvents]
      SET [nextAttemptAt] = DATEADD(SECOND, :delaySeconds, GETDATE()),
          [claimedUntil] = NULL,
          [lastErrorCode] = :lastErrorCode
      WHERE [eventId] = :eventId AND [publishedAt] IS NULL;`,
      {
        replacements: {
          delaySeconds,
          eventId: event.eventId,
          lastErrorCode: code,
        },
        type: QueryTypes.UPDATE,
      },
    );
    logger.warn(`Kafka outbox delivery deferred (${code}).`);
  }

  async function relayPendingEvents() {
    const events = await claimPendingEvents();
    for (const event of events) {
      try {
        const payload = JSON.parse(event.payload);
        const conversationId = parseUserId(payload.conversationId);
        if (!conversationId || payload.eventId !== event.eventId) {
          throw Object.assign(new Error("Invalid outbox payload"), {
            code: "INVALID_OUTBOX_PAYLOAD",
          });
        }
        await producer.send({
          topic: CHAT_EVENTS_TOPIC,
          messages: [
            {
              key: String(conversationId),
              value: JSON.stringify({ ...payload, eventType: event.eventType }),
            },
          ],
        });
        await markPublished(event.eventId);
      } catch (error) {
        metrics.outboxPublishFailures.inc();
        try {
          await scheduleRetry(event, error);
        } catch (retryError) {
          logger.error(
            `Could not schedule Kafka outbox retry (${errorCode(retryError)}).`,
          );
        }
      }
    }
  }

  async function consumeMessage(value) {
    let event;
    try {
      if (!value || typeof value.toString !== "function") {
        throw new Error("Missing Kafka message value");
      }
      event = JSON.parse(value.toString());
    } catch {
      logger.warn("Ignoring malformed Kafka chat event.");
      return;
    }

    if (!event || typeof event !== "object" || Array.isArray(event)) {
      logger.warn("Ignoring invalid Kafka chat event.");
      return;
    }

    const messageId = parseUserId(event.messageId);
    const conversationId = parseUserId(event.conversationId);
    const senderId = parseUserId(event.senderId);
    const recipientUserIds = Array.isArray(event.recipientUserIds)
      ? [
          ...new Set(
            event.recipientUserIds.map((id) => parseUserId(id)).filter(Boolean),
          ),
        ]
      : [];
    if (
      ![
        OUTBOX_EVENT_TYPES.CHAT_MESSAGE_CREATED,
        OUTBOX_EVENT_TYPES.CHAT_MESSAGE_CHANGED,
      ].includes(event.eventType) ||
      typeof event.eventId !== "string" ||
      (event.kind !== undefined &&
        event.kind !== "direct" &&
        event.kind !== "group") ||
      !messageId ||
      !conversationId ||
      !senderId
    ) {
      logger.warn("Ignoring invalid Kafka chat event.");
      return;
    }

    const dedupClient = redisConnection.getClient();
    const dedupKey = `kafka:consumed:${event.eventId}`;
    if (dedupClient?.isReady && (await dedupClient.get(dedupKey))) return;

    const message = await db.Message.findByPk(messageId, {
      attributes: [
        "MessageId",
        "ConversationId",
        "SenderId",
        "MessageText",
        "Timestamp",
        "replyToMessageId",
        "editedAt",
        "deletedAt",
        "revision",
      ],
      include: [
        {
          model: db.Users,
          as: "Sender",
          attributes: ["userName"],
        },
      ],
    });
    if (!message) return;

    const plainMessage =
      typeof message.get === "function"
        ? message.get({ plain: true })
        : message;
    if (
      Number(plainMessage.ConversationId) !== conversationId ||
      Number(plainMessage.SenderId) !== senderId
    ) {
      logger.warn("Ignoring mismatched Kafka chat event.");
      return;
    }

    const receiverId =
      recipientUserIds.find((userId) => userId !== senderId) ?? senderId;
    let group = null;
    let allowedRecipients = [];
    let targetUserIds;
    if (event.kind === "group") {
      group = await db.Group.findOne({
        where: { conversationId },
        attributes: ["groupId", "name"],
      });
      if (!group) return;
      const members = await db.GroupMember.findAll({
        attributes: ["userId"],
        where: {
          groupId: group.groupId,
          userId: [senderId, ...recipientUserIds],
          leftAt: null,
        },
      });
      const activeMemberIds = new Set(
        members.map(({ userId }) => Number(userId)),
      );
      allowedRecipients = recipientUserIds.filter(
        (userId) => userId !== senderId && activeMemberIds.has(userId),
      );
      targetUserIds = activeMemberIds;
    } else {
      for (const userId of recipientUserIds) {
        if (userId !== senderId && (await canDeliverToPeer(senderId, userId)))
          allowedRecipients.push(userId);
      }
      targetUserIds = new Set([senderId, ...allowedRecipients]);
    }
    const attachmentRows =
      db.MessageAttachment && !plainMessage.deletedAt
        ? await db.MessageAttachment.findAll({
            where: { MessageId: messageId, cleanupState: "attached" },
            order: [["position", "ASC"]],
          })
        : [];
    const replyTo =
      plainMessage.replyToMessageId && !group
        ? await db.Message.findByPk(plainMessage.replyToMessageId, {
            attributes: [
              "MessageId",
              "SenderId",
              "MessageText",
              "deletedAt",
              "revision",
            ],
          })
        : null;
    const replySummary = replyTo
      ? typeof replyTo.get === "function"
        ? replyTo.get({ plain: true })
        : replyTo
      : null;
    const messageEvent = {
      senderId,
      ...(group
        ? {
            kind: "group",
            groupId: Number(group.groupId),
            groupName: group.name,
          }
        : { receiverId }),
      conversationId,
      messageId,
      message: plainMessage.deletedAt ? null : plainMessage.MessageText,
      replyToMessageId: plainMessage.replyToMessageId ?? null,
      replyTo: replySummary
        ? {
            ...replySummary,
            MessageText: replySummary.deletedAt
              ? null
              : replySummary.MessageText,
          }
        : null,
      editedAt: plainMessage.editedAt ?? null,
      deletedAt: plainMessage.deletedAt ?? null,
      revision: Number(plainMessage.revision || 0),
      attachments: attachmentRows.map((row) => {
        const item =
          typeof row.get === "function" ? row.get({ plain: true }) : row;
        return {
          attachmentId: item.attachmentId,
          originalName: item.originalName,
          contentType: item.contentType,
          sizeBytes: Number(item.sizeBytes),
          position: item.position,
        };
      }),
      timestamp: plainMessage.Timestamp,
      senderName: plainMessage.Sender?.userName,
      eventId: event.eventId,
    };
    for (const userId of targetUserIds) {
      io.to(userRoom(userId)).emit(
        event.eventType === OUTBOX_EVENT_TYPES.CHAT_MESSAGE_CHANGED
          ? "messageChanged"
          : "receiveMessage",
        messageEvent,
      );
    }
    if (
      event.eventType === OUTBOX_EVENT_TYPES.CHAT_MESSAGE_CREATED &&
      !plainMessage.deletedAt
    ) {
      for (const userId of allowedRecipients) {
        try {
          await pushNotifier.notifyUser(userId, conversationId);
        } catch (error) {
          logger.warn(
            { code: errorCode(error) },
            "Web Push notification failed",
          );
        }
      }
    }
    if (dedupClient?.isReady)
      await dedupClient.set(dedupKey, "1", { EX: 86400 });
  }

  async function ensureKafkaConnected() {
    if (!consumerConnected) {
      await consumer.connect();
      await consumer.subscribe({
        topic: CHAT_EVENTS_TOPIC,
        fromBeginning: false,
      });
      const runPromise = consumer.run({
        eachMessage: async ({ message }) => {
          await consumeMessage(message.value);
        },
      });
      runPromise.catch((error) => {
        consumerConnected = false;
        logger.error(`Kafka consumer stopped (${errorCode(error)}).`);
      });
      consumerConnected = true;
    }
    if (!producerConnected) {
      await producer.connect();
      producerConnected = true;
    }
  }

  async function tick() {
    if (tickInProgress) return;
    tickInProgress = true;
    try {
      await ensureKafkaConnected();
      unavailableWarningLogged = false;
      await relayPendingEvents();
      if (Date.now() - lastOutboxAgeSample >= 30000) {
        lastOutboxAgeSample = Date.now();
        await sampleOutboxAge().catch((error) =>
          logger.warn(`Outbox age sample unavailable (${errorCode(error)}).`),
        );
      }
    } catch (error) {
      if (!unavailableWarningLogged) {
        logger.warn(`Kafka pipeline unavailable (${errorCode(error)}).`);
        unavailableWarningLogged = true;
      }
    } finally {
      tickInProgress = false;
    }
  }

  async function start() {
    if (timer) return;
    timer = setInterval(() => {
      void tick();
    }, pollIntervalMs);
    timer.unref?.();
    await tick();
    if (admin) {
      lagTimer = setInterval(() => {
        void sampleLag();
      }, 30000);
      lagTimer.unref?.();
      void sampleLag();
    }
  }

  async function sampleLag() {
    try {
      if (!adminConnected) {
        await admin.connect();
        adminConnected = true;
      }
      const [topicOffsets, groupOffsets] = await Promise.all([
        admin.fetchTopicOffsets(CHAT_EVENTS_TOPIC),
        admin.fetchOffsets({ groupId, topics: [CHAT_EVENTS_TOPIC] }),
      ]);
      const committed = new Map(
        (groupOffsets[0]?.partitions || []).map((part) => [
          part.partition,
          Number(part.offset),
        ]),
      );
      for (const part of topicOffsets) {
        const offset = committed.get(part.partition);
        const high = Number(part.high);
        metrics.kafkaLag.set(
          { topic: CHAT_EVENTS_TOPIC, partition: String(part.partition) },
          offset === undefined || offset < 0 ? 0 : Math.max(0, high - offset),
        );
      }
    } catch (error) {
      logger.warn(`Kafka lag sample unavailable (${errorCode(error)}).`);
    }
  }

  async function stop() {
    if (lagTimer) clearInterval(lagTimer);
    lagTimer = null;
    if (timer) clearInterval(timer);
    timer = null;
    const disconnects = [];
    if (producerConnected) disconnects.push(producer.disconnect());
    if (consumerConnected) disconnects.push(consumer.disconnect());
    if (adminConnected) disconnects.push(admin.disconnect());
    producerConnected = false;
    consumerConnected = false;
    adminConnected = false;
    await Promise.all(disconnects);
  }

  return {
    consumeMessage,
    relayPendingEvents,
    start,
    stop,
    isReady: () => producerConnected && consumerConnected,
  };
}

module.exports = {
  CHAT_EVENTS_TOPIC,
  createChatEventPipeline,
};
