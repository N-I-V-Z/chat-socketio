const { QueryTypes } = require("sequelize");
const db = require("../models");
const httpError = require("../utils/httpError");
const friendshipService = require("./friendshipService");
const notificationService = require("./notificationService");
const metrics = require("./metrics");

function parseId(value, code, message) {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw httpError(400, code, message);
  }
  return parsed;
}

async function getUnreadSummaryInternal(userId) {
  const currentUserId = parseId(
    userId,
    "INVALID_USER_ID",
    "A valid user is required",
  );
  const rows = await db.sequelize.query(
    `SELECT [self].[conversationId] AS [conversationId],
      [peer].[userId] AS [peerUserId],
      [sender].[userName] AS [peerName],
      COUNT([m].[MessageId]) AS [unreadCount],
      MAX([m].[Timestamp]) AS [latestMessageAt]
    FROM [dbo].[ConversationParticipants] AS [self]
    INNER JOIN [dbo].[ConversationParticipants] AS [peer]
      ON [peer].[conversationId] = [self].[conversationId]
      AND [peer].[userId] <> [self].[userId]
    INNER JOIN [dbo].[Users] AS [sender]
      ON [sender].[userId] = [peer].[userId]
    INNER JOIN [dbo].[Friendships] AS [friendship]
      ON [friendship].[lowerUserId] = CASE WHEN [self].[userId] < [peer].[userId] THEN [self].[userId] ELSE [peer].[userId] END
      AND [friendship].[higherUserId] = CASE WHEN [self].[userId] > [peer].[userId] THEN [self].[userId] ELSE [peer].[userId] END
      AND [friendship].[status] = 'accepted'
    LEFT JOIN [dbo].[Message] AS [m]
      ON [m].[ConversationId] = [self].[conversationId]
      AND [m].[SenderId] <> [self].[userId]
      AND [m].[deletedAt] IS NULL
    LEFT JOIN [dbo].[MessageReadReceipts] AS [receipt]
      ON [receipt].[MessageId] = [m].[MessageId]
      AND [receipt].[UserId] = [self].[userId]
    WHERE [self].[userId] = :userId
      AND [receipt].[MessageId] IS NULL
    GROUP BY [self].[conversationId], [peer].[userId], [sender].[userName]
    HAVING COUNT([m].[MessageId]) > 0;`,
    {
      replacements: { userId: currentUserId },
      type: QueryTypes.SELECT,
    },
  );

  return rows.map(
    ({
      conversationId,
      peerUserId,
      peerName,
      unreadCount,
      latestMessageAt,
    }) => ({
      conversationId: Number(conversationId),
      peerUserId: Number(peerUserId),
      peerName,
      unreadCount: Number(unreadCount),
      latestMessageAt: latestMessageAt
        ? new Date(latestMessageAt).toISOString()
        : null,
    }),
  );
}

async function getUnreadSummary(userId) {
  const stop = metrics.chatQueryDuration.startTimer({ query: "unread" });
  try {
    return await getUnreadSummaryInternal(userId);
  } finally {
    stop();
  }
}

async function markConversationRead(userId, conversationId, upToMessageId) {
  const currentUserId = parseId(
    userId,
    "INVALID_USER_ID",
    "A valid user is required",
  );
  const currentConversationId = parseId(
    conversationId,
    "INVALID_CONVERSATION_ID",
    "A valid conversation is required",
  );
  const cursorMessageId = parseId(
    upToMessageId,
    "INVALID_MESSAGE_CURSOR",
    "A valid message cursor is required",
  );
  await friendshipService.requireConversationFriendship(
    currentConversationId,
    currentUserId,
  );

  return db.sequelize.transaction(async (transaction) => {
    const membership = await db.ConversationParticipant.findOne({
      attributes: ["conversationId"],
      where: { conversationId: currentConversationId, userId: currentUserId },
      transaction,
    });
    if (!membership) {
      throw httpError(404, "CONVERSATION_NOT_FOUND", "Conversation not found");
    }

    const cursor = await db.Message.findOne({
      attributes: ["MessageId"],
      where: {
        MessageId: cursorMessageId,
        ConversationId: currentConversationId,
      },
      transaction,
    });
    if (!cursor) {
      throw httpError(
        400,
        "INVALID_MESSAGE_CURSOR",
        "Message cursor does not belong to this conversation",
      );
    }

    const participantRows = await db.ConversationParticipant.findAll({
      attributes: ["userId"],
      where: { conversationId: currentConversationId },
      transaction,
    });

    await db.sequelize.query(
      `INSERT INTO [dbo].[MessageReadReceipts] ([MessageId], [UserId], [readAt])
      SELECT [m].[MessageId], :userId, GETDATE()
      FROM [dbo].[Message] AS [m] WITH (UPDLOCK, HOLDLOCK)
      WHERE [m].[ConversationId] = :conversationId
        AND [m].[MessageId] <= :upToMessageId
        AND [m].[SenderId] <> :userId
        AND NOT EXISTS (
          SELECT 1
          FROM [dbo].[MessageReadReceipts] AS [existing] WITH (UPDLOCK, HOLDLOCK)
          WHERE [existing].[MessageId] = [m].[MessageId]
            AND [existing].[UserId] = :userId
        );`,
      {
        replacements: {
          userId: currentUserId,
          conversationId: currentConversationId,
          upToMessageId: cursorMessageId,
        },
        transaction,
        type: QueryTypes.INSERT,
      },
    );

    await notificationService.markMessagesRead(
      currentUserId,
      currentConversationId,
      cursorMessageId,
      transaction,
    );

    const [clock] = await db.sequelize.query("SELECT GETDATE() AS [readAt];", {
      transaction,
      type: QueryTypes.SELECT,
    });

    return {
      conversationId: currentConversationId,
      upToMessageId: cursorMessageId,
      readerId: currentUserId,
      participantUserIds: participantRows.map(({ userId: id }) => Number(id)),
      readAt: clock.readAt,
    };
  });
}

module.exports = {
  getUnreadSummary,
  markConversationRead,
};
