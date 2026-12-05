const asyncHandler = require("../middleware/asyncHandler");
const attachmentService = require("../services/messageAttachmentService");
const httpError = require("../utils/httpError");
const { success } = require("../utils/apiResponse");

function uuid(value) {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value || "",
    )
  )
    throw httpError(400, "INVALID_ATTACHMENT_ID", "Invalid file ID");
  return value;
}

const upload = asyncHandler(async (req, res) => {
  const conversationId = Number(req.params.conversationId);
  if (!Number.isSafeInteger(conversationId) || conversationId < 1)
    throw httpError(400, "INVALID_CONVERSATION_ID", "Invalid conversation");
  const attachment = await attachmentService.upload(
    conversationId,
    req.auth.userId,
    req,
  );
  success(res, attachment, 201);
});

const ticket = asyncHandler(async (req, res) => {
  const result = await attachmentService.issueTicket(
    uuid(req.params.attachmentId),
    req.auth.userId,
  );
  success(res, result);
});

const content = asyncHandler(async (req, res) => {
  const attachmentId = uuid(req.params.attachmentId);
  const attachment = await attachmentService.resolveTicket(
    attachmentId,
    req.query.ticket,
  );
  await attachmentService.streamContent(attachment, req, res);
});

const discard = asyncHandler(async (req, res) => {
  await attachmentService.discard(
    uuid(req.params.attachmentId),
    req.auth.userId,
  );
  res.sendStatus(204);
});

module.exports = { upload, ticket, content, discard };
