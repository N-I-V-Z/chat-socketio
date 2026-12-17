const asyncHandler = require("../middleware/asyncHandler");
const conversationService = require("../services/conversationService");
const messageService = require("../services/messageService");
const readReceiptService = require("../services/readReceiptService");
const { success } = require("../utils/apiResponse");
const httpError = require("../utils/httpError");
const { parseRequest } = require("../middleware/validateRequest");
const schema = require("../validation/chat");
const validated = (req, schemas, codes) =>
  req.validated || parseRequest(req, schemas, codes);
const idCodes = {
  conversationId: "INVALID_CONVERSATION_ID",
  messageId: "INVALID_MESSAGE_ID",
  beforeMessageId: "INVALID_MESSAGE_CURSOR",
  afterMessageId: "INVALID_MESSAGE_CURSOR",
  query: "INVALID_MESSAGE_CURSOR",
  q: "INVALID_SEARCH_QUERY",
  replyToMessageId: "INVALID_REPLY_TARGET",
  body: "INVALID_MESSAGE",
};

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
  const otherUserId = validated(
    req,
    { params: schema.otherUser },
    { otherUserId: "INVALID_USER_ID" },
  ).params.otherUserId;
  const conversation = await conversationService.getOrCreateDirectConversation(
    req.auth.userId,
    otherUserId,
  );

  success(res, { conversationId: conversation.conversationId });
});

const getMessages = asyncHandler(async (req, res) => {
  req.validated = validated(
    req,
    { params: schema.conversation, query: schema.cursor },
    idCodes,
  );
  const conversationId = req.validated.params.conversationId;
  const beforeMessageId = req.validated.query.beforeMessageId ?? null;
  const afterMessageId = req.validated.query.afterMessageId ?? null;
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
  req.validated = validated(
    req,
    { params: schema.conversation, query: schema.search },
    idCodes,
  );
  const conversationId = req.validated.params.conversationId;
  const query = req.validated.query.q;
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
  const beforeMessageId = req.validated.query.beforeMessageId ?? null;
  const page = await messageService.searchMessages(
    req.auth.userId,
    conversationId,
    query.trim(),
    beforeMessageId,
  );
  success(res, page);
});

const addMessage = asyncHandler(async (req, res) => {
  req.validated = validated(
    req,
    { params: schema.conversation, body: schema.conversationMessage },
    idCodes,
  );
  const conversationId = req.validated.params.conversationId;
  const { message } = req.validated.body;
  const attachmentIds = req.validated.body.attachmentIds ?? [];
  const clientMessageId = req.validated.body.clientMessageId ?? null;
  const replyToMessageId = req.validated.body.replyToMessageId ?? null;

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
  req.validated = validated(
    req,
    { params: schema.mutation, body: schema.edit },
    idCodes,
  );
  const { conversationId, messageId } = req.validated.params;
  const { message } = req.validated.body;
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
  req.validated = validated(req, { params: schema.mutation }, idCodes);
  const { conversationId, messageId } = req.validated.params;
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
  req.validated = validated(
    req,
    { params: schema.conversation, body: schema.receipt },
    idCodes,
  );
  const { conversationId } = req.validated.params;
  const { upToMessageId } = req.validated.body;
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
