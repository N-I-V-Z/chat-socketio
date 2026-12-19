const asyncHandler = require("../middleware/asyncHandler");
const db = require("../models");
const messageService = require("../services/messageService");
const readReceiptService = require("../services/readReceiptService");
const { success } = require("../utils/apiResponse");
const httpError = require("../utils/httpError");

async function resolveGroup(groupId) {
  const group = await db.Group.findByPk(groupId, {
    attributes: ["groupId", "conversationId"],
  });
  if (!group) throw httpError(404, "GROUP_NOT_FOUND", "Group not found");
  return group;
}

exports.list = asyncHandler(async (req, res) => {
  const group = await resolveGroup(req.params.groupId);
  const { beforeMessageId = null, afterMessageId = null } = req.validated.query;
  const page =
    afterMessageId === null
      ? await messageService.getMessagePage(
          req.auth.userId,
          group.conversationId,
          beforeMessageId,
          null,
          group.groupId,
        )
      : await messageService.getMessagePage(
          req.auth.userId,
          group.conversationId,
          null,
          afterMessageId,
          group.groupId,
        );
  success(res, page);
});

exports.search = asyncHandler(async (req, res) => {
  const group = await resolveGroup(req.params.groupId);
  const query = req.validated.query.q.trim();
  if (query.length < 2 || query.length > 100)
    throw httpError(400, "INVALID_SEARCH_QUERY", "Invalid search query");
  success(
    res,
    await messageService.searchMessages(
      req.auth.userId,
      group.conversationId,
      query,
      req.validated.query.beforeMessageId ?? null,
      group.groupId,
    ),
  );
});

exports.send = asyncHandler(async (req, res) => {
  const group = await resolveGroup(req.params.groupId);
  const {
    message,
    attachmentIds = [],
    clientMessageId = null,
    replyToMessageId = null,
  } = req.validated.body;
  if (!message.trim() && attachmentIds.length === 0)
    throw httpError(
      400,
      "INVALID_MESSAGE",
      "Message must contain text or a file",
    );
  success(
    res,
    await messageService.addMessageToGroup(
      group.groupId,
      req.auth.userId,
      message.trim(),
      {
        attachmentIds,
        clientMessageId,
        replyToMessageId,
      },
    ),
    201,
    "Message saved",
  );
});

exports.markRead = asyncHandler(async (req, res) => {
  const group = await resolveGroup(req.params.groupId);
  const readState = await readReceiptService.markConversationRead(
    req.auth.userId,
    group.conversationId,
    req.validated.body.upToMessageId,
  );
  const io = req.app.get("io");
  const event = {
    conversationId: readState.conversationId,
    readerId: readState.readerId,
    upToMessageId: readState.upToMessageId,
    readAt: readState.readAt,
  };
  for (const participantId of readState.participantUserIds)
    if (participantId !== readState.readerId)
      io?.to(`user:${participantId}`).emit("conversationRead", event);
  success(res, {
    conversationId: readState.conversationId,
    upToMessageId: readState.upToMessageId,
    readAt: readState.readAt,
  });
});
