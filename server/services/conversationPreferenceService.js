const db = require("../models");
const httpError = require("../utils/httpError");

function positiveId(value) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1)
    throw httpError(400, "INVALID_CONVERSATION_ID", "Invalid conversation");
  return id;
}

async function requireMember(userId, conversationId) {
  const member = await db.ConversationParticipant.findOne({
    attributes: ["userId"],
    where: { userId, conversationId },
  });
  if (!member)
    throw httpError(404, "CONVERSATION_NOT_FOUND", "Conversation not found");
}

function publicPreference(row) {
  return { muted: Boolean(row?.muted), archived: Boolean(row?.archived) };
}

async function getPreference(userId, conversationId) {
  const id = positiveId(conversationId);
  await requireMember(userId, id);
  const row = await db.ConversationPreference.findOne({
    attributes: ["muted", "archived"],
    where: { userId, conversationId: id },
  });
  return publicPreference(row);
}

async function setPreference(userId, conversationId, input) {
  const id = positiveId(conversationId);
  const values = {};
  if (Object.hasOwn(input || {}, "muted")) values.muted = input.muted;
  if (Object.hasOwn(input || {}, "archived")) values.archived = input.archived;
  if (
    !Object.keys(values).length ||
    Object.values(values).some((value) => typeof value !== "boolean") ||
    Object.keys(input || {}).some((key) => !["muted", "archived"].includes(key))
  )
    throw httpError(
      400,
      "INVALID_PREFERENCE",
      "Invalid conversation preference",
    );
  await requireMember(userId, id);
  return db.sequelize.transaction(async (transaction) => {
    const [row] = await db.ConversationPreference.findOrCreate({
      where: { userId, conversationId: id },
      defaults: { muted: false, archived: false },
      transaction,
    });
    await row.update(values, { transaction });
    return publicPreference(row);
  });
}

async function clearArchiveForIncoming(userId, conversationId, transaction) {
  await db.ConversationPreference.update(
    { archived: false },
    { where: { userId, conversationId, archived: true }, transaction },
  );
}

module.exports = { getPreference, setPreference, clearArchiveForIncoming };
