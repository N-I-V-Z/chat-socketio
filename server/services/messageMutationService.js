const { randomUUID } = require("node:crypto");
const db = require("../models");
const OUTBOX_EVENT_TYPES = require("../constants/outboxEventTypes");
const auditLogService = require("./auditLogService");
const cacheService = require("./cacheService");
const { conversationPageKey } = require("./cacheKeys");
const httpError = require("../utils/httpError");
const friendshipService = require("./friendshipService");
const { toPlainMessage } = require("./messageView");
const groupAccessService = require("./groupAccessService");

async function mutateMessage(userId, conversationId, messageId, text) {
  const conversation = await db.Conversation.findByPk(conversationId, {
    attributes: ["conversationKind"],
  });
  const group =
    conversation?.conversationKind === "group"
      ? await db.Group.findOne({ where: { conversationId } })
      : null;
  if (group)
    await groupAccessService.requireActiveGroupMember(group.groupId, userId);
  else
    await friendshipService.requireConversationFriendship(
      conversationId,
      userId,
    );
  const result = await db.sequelize.transaction(async (transaction) => {
    const membership = await db.ConversationParticipant.findOne({
      where: { conversationId, userId },
      transaction,
    });
    if (!membership)
      throw httpError(404, "CONVERSATION_NOT_FOUND", "Conversation not found");
    const message = await db.Message.findOne({
      where: { MessageId: messageId, ConversationId: conversationId },
      transaction,
    });
    if (!message || Number(message.SenderId) !== Number(userId))
      throw httpError(404, "MESSAGE_NOT_FOUND", "Message not found");
    if (message.deletedAt) {
      if (text !== null)
        throw httpError(409, "MESSAGE_REMOVED", "Message was removed");
      return { ...toPlainMessage(message), MessageText: null };
    }
    if (text !== null) {
      const attachmentCount = await db.MessageAttachment.count({
        where: { MessageId: messageId, cleanupState: "attached" },
        transaction,
      });
      if (attachmentCount)
        throw httpError(
          409,
          "MESSAGE_HAS_FILES",
          "File messages cannot be edited",
        );
    }
    const now = new Date();
    const revision = Number(message.revision || 0);
    const values =
      text === null
        ? { MessageText: null, deletedAt: now, revision: revision + 1 }
        : { MessageText: text, editedAt: now, revision: revision + 1 };
    const [updated] = await db.Message.update(values, {
      where: {
        MessageId: messageId,
        ConversationId: conversationId,
        SenderId: userId,
        revision,
        deletedAt: null,
      },
      transaction,
    });
    if (updated !== 1)
      throw httpError(409, "MESSAGE_CHANGED", "Message changed; please retry");
    if (text === null)
      await db.MessageAttachment.update(
        { cleanupState: "revoked" },
        {
          where: { MessageId: messageId, cleanupState: "attached" },
          transaction,
        },
      );
    const participants = group
      ? await db.GroupMember.findAll({
          attributes: ["userId"],
          where: { groupId: group.groupId, leftAt: null },
          transaction,
        })
      : await db.ConversationParticipant.findAll({
          attributes: ["userId"],
          where: { conversationId },
          transaction,
        });
    const eventId = randomUUID();
    await db.OutboxEvent.create(
      {
        eventId,
        eventType: OUTBOX_EVENT_TYPES.CHAT_MESSAGE_CHANGED,
        payload: JSON.stringify({
          eventId,
          conversationId: Number(conversationId),
          messageId: Number(messageId),
          senderId: Number(userId),
          ...(group ? { kind: "group" } : {}),
          recipientUserIds: participants
            .map((row) => Number(row.userId))
            .filter((id) => id !== Number(userId)),
        }),
      },
      { transaction },
    );
    await auditLogService.recordEvent(
      {
        eventType:
          text === null
            ? auditLogService.EVENT_TYPES.MESSAGE_UNSENT
            : auditLogService.EVENT_TYPES.MESSAGE_EDITED,
        actorUserId: userId,
        targetUserId:
          participants.find((row) => Number(row.userId) !== Number(userId))
            ?.userId ?? userId,
      },
      { transaction },
    );
    return { ...toPlainMessage(message), ...values };
  });
  await cacheService.invalidate(conversationPageKey(conversationId));
  return result;
}

function editMessage(userId, conversationId, messageId, text) {
  if (typeof text !== "string" || !text.trim() || text.length > 4000)
    throw httpError(
      400,
      "INVALID_MESSAGE",
      "Message must contain 1 to 4000 characters",
    );
  return mutateMessage(userId, conversationId, messageId, text.trim());
}

function unsendMessage(userId, conversationId, messageId) {
  return mutateMessage(userId, conversationId, messageId, null);
}

module.exports = { editMessage, unsendMessage };
