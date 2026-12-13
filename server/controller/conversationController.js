const asyncHandler = require("../middleware/asyncHandler");
const conversationService = require("../services/conversationService");
const messageService = require("../services/messageService");
const readReceiptService = require("../services/readReceiptService");
const { success } = require("../utils/apiResponse");
const httpError = require("../utils/httpError");

function parsePositiveId(value, code, message) {
  if (typeof value !== "string" && typeof value !== "number") {
    throw httpError(400, code, message);
  }
  if (typeof value === "string" && !/^[1-9]\d*$/.test(value)) {
    throw httpError(400, code, message);
  }

  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw httpError(400, code, message);
  }
  return parsed;
}

function parseOtherUserId(value) {
  return parsePositiveId(
    value,
    "INVALID_USER_ID",
    "A valid participant is required",
  );
}

const putDirectConversation = asyncHandler(async (req, res) => {
  const otherUserId = parseOtherUserId(req.params.otherUserId);
  const conversation = await conversationService.getOrCreateDirectConversation(
    req.auth.userId,
    otherUserId,
  );

  success(res, { conversationId: conversation.conversationId });
});

const getMessages = asyncHandler(async (req, res) => {
  if (
    req.query.beforeMessageId !== undefined &&
    req.query.afterMessageId !== undefined
  ) {
    throw httpError(
      400,
      "INVALID_MESSAGE_CURSOR",
      "Use one message cursor at a time",
    );
  }
  const conversationId = parsePositiveId(
    req.params.conversationId,
    "INVALID_CONVERSATION_ID",
    "A valid conversation is required",
  );
  const beforeMessageId =
    req.query.beforeMessageId === undefined
      ? null
      : parsePositiveId(
          req.query.beforeMessageId,
          "INVALID_MESSAGE_CURSOR",
          "A valid message cursor is required",
        );
  const afterMessageId =
    req.query.afterMessageId === undefined
      ? null
      : parsePositiveId(
          req.query.afterMessageId,
          "INVALID_MESSAGE_CURSOR",
          "A valid message cursor is required",
        );
  const page =
    afterMessageId === null
      ? await messageService.getMessagePage(
          req.auth.userId,
          conversationId,
          beforeMessageId,
        )
      : await messageService.getMessagePageAfter(
          req.auth.userId,
          conversationId,
          afterMessageId,
        );

  success(res, page);
});

const searchMessages = asyncHandler(async (req, res) => {
  const conversationId = parsePositiveId(
    req.params.conversationId,
    "INVALID_CONVERSATION_ID",
    "A valid conversation is required",
  );
  const query = req.query.q;
  if (
    typeof query !== "string" ||
    query.trim().length < 2 ||
    query.trim().length > 100
  ) {
    throw httpError(
      400,
      "INVALID_SEARCH_QUERY",
      "Search must contain 2 to 100 characters",
    );
  }
  const beforeMessageId =
    req.query.beforeMessageId === undefined
      ? null
      : parsePositiveId(
          req.query.beforeMessageId,
          "INVALID_MESSAGE_CURSOR",
          "A valid message cursor is required",
        );
  const page = await messageService.searchMessages(
    req.auth.userId,
    conversationId,
    query.trim(),
    beforeMessageId,
  );
  success(res, page);
});

const addMessage = asyncHandler(async (req, res) => {
  const conversationId = parsePositiveId(
    req.params.conversationId,
    "INVALID_CONVERSATION_ID",
    "A valid conversation is required",
  );
  const message = req.body?.message;
  const attachmentIds = req.body?.attachmentIds ?? [];
  const clientMessageId = req.body?.clientMessageId ?? null;
  const replyToMessageId =
    req.body?.replyToMessageId == null
      ? null
      : parsePositiveId(
          req.body.replyToMessageId,
          "INVALID_REPLY_TARGET",
          "A valid reply target is required",
        );

  if (
    typeof message !== "string" ||
    message.length > 4000 ||
    (!message.trim() &&
      (!Array.isArray(attachmentIds) || !attachmentIds.length))
  ) {
    throw httpError(
      400,
      "INVALID_MESSAGE",
      "Message must contain text or a file and no more than 4000 characters",
    );
  }
  if (
    !Array.isArray(attachmentIds) ||
    attachmentIds.length > 5 ||
    new Set(attachmentIds).size !== attachmentIds.length ||
    attachmentIds.some(
      (id) => typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id),
    ) ||
    (attachmentIds.length > 0 && !clientMessageId) ||
    (clientMessageId !== null &&
      (typeof clientMessageId !== "string" ||
        !/^[0-9a-f-]{36}$/i.test(clientMessageId)))
  ) {
    throw httpError(400, "INVALID_ATTACHMENTS", "Invalid file attachments");
  }

  const savedMessage = await messageService.addMessageToConversation(
    req.auth.userId,
    conversationId,
    message.trim(),
    { attachmentIds, clientMessageId, replyToMessageId },
  );
  success(res, savedMessage, 201, "Message saved");
});

const editMessage = asyncHandler(async (req, res) => {
  const conversationId = parsePositiveId(
    req.params.conversationId,
    "INVALID_CONVERSATION_ID",
    "A valid conversation is required",
  );
  const messageId = parsePositiveId(
    req.params.messageId,
    "INVALID_MESSAGE_ID",
    "A valid message is required",
  );
  const message = req.body?.message;
  if (typeof message !== "string" || !message.trim() || message.length > 4000)
    throw httpError(
      400,
      "INVALID_MESSAGE",
      "Message must contain 1 to 4000 characters",
    );
  success(
    res,
    await messageService.editMessage(
      req.auth.userId,
      conversationId,
      messageId,
      message,
    ),
  );
});

const unsendMessage = asyncHandler(async (req, res) => {
  const conversationId = parsePositiveId(
    req.params.conversationId,
    "INVALID_CONVERSATION_ID",
    "A valid conversation is required",
  );
  const messageId = parsePositiveId(
    req.params.messageId,
    "INVALID_MESSAGE_ID",
    "A valid message is required",
  );
  success(
    res,
    await messageService.unsendMessage(
      req.auth.userId,
      conversationId,
      messageId,
    ),
  );
});

const getUnreadSummary = asyncHandler(async (req, res) => {
  const unreadSummary = await readReceiptService.getUnreadSummary(
    req.auth.userId,
  );
  success(res, unreadSummary);
});

const updateConversationReadReceipt = asyncHandler(async (req, res) => {
  const conversationId = parsePositiveId(
    req.params.conversationId,
    "INVALID_CONVERSATION_ID",
    "A valid conversation is required",
  );
  const upToMessageId = parsePositiveId(
    req.body?.upToMessageId,
    "INVALID_MESSAGE_CURSOR",
    "A valid message cursor is required",
  );
  const readState = await readReceiptService.markConversationRead(
    req.auth.userId,
    conversationId,
    upToMessageId,
  );
  const io = req.app.get("io");
  const event = {
    conversationId: readState.conversationId,
    readerId: readState.readerId,
    upToMessageId: readState.upToMessageId,
    readAt: readState.readAt,
  };

  for (const participantId of readState.participantUserIds) {
    if (participantId !== readState.readerId) {
      io.to(`user:${participantId}`).emit("conversationRead", event);
    }
  }

  success(res, {
    conversationId: readState.conversationId,
    upToMessageId: readState.upToMessageId,
    readAt: readState.readAt,
  });
});

module.exports = {
  addMessage,
  editMessage,
  unsendMessage,
  getUnreadSummary,
  getMessages,
  searchMessages,
  putDirectConversation,
  updateConversationReadReceipt,
};
