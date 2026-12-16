const db = require("../models");

function toPlainMessage(message) {
  return typeof message.get === "function"
    ? message.get({ plain: true })
    : message;
}

async function withReplySummary(message, conversationId) {
  if (!message.replyToMessageId) return message;
  const target = await db.Message.findOne({
    attributes: [
      "MessageId",
      "SenderId",
      "MessageText",
      "deletedAt",
      "revision",
    ],
    where: {
      MessageId: message.replyToMessageId,
      ConversationId: conversationId,
    },
  });
  const replyTo = target ? toPlainMessage(target) : null;
  return {
    ...toPlainMessage(message),
    replyTo: replyTo
      ? {
          ...replyTo,
          MessageText: replyTo.deletedAt ? null : replyTo.MessageText,
        }
      : {
          MessageId: message.replyToMessageId,
          MessageText: null,
          deletedAt: new Date(),
        },
  };
}

module.exports = { toPlainMessage, withReplySummary };
