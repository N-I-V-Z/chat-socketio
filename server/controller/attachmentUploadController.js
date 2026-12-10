const asyncHandler = require("../middleware/asyncHandler");
const service = require("../services/attachmentUploadService");
const httpError = require("../utils/httpError");
const { success } = require("../utils/apiResponse");

function uuid(value) {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value || "",
    )
  )
    throw httpError(400, "INVALID_UPLOAD_ID", "Invalid upload ID");
  return value;
}
function conversationId(value) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1)
    throw httpError(400, "INVALID_CONVERSATION_ID", "Invalid conversation");
  return id;
}
exports.create = asyncHandler(async (req, res) =>
  success(
    res,
    await service.create(
      conversationId(req.params.conversationId),
      req.auth.userId,
      req.body,
    ),
    201,
  ),
);
exports.list = asyncHandler(async (req, res) =>
  success(
    res,
    await service.list(
      conversationId(req.params.conversationId),
      req.auth.userId,
    ),
  ),
);
exports.chunk = asyncHandler(async (req, res) =>
  success(
    res,
    await service.writeChunk(uuid(req.params.uploadId), req.auth.userId, req),
  ),
);
exports.complete = asyncHandler(async (req, res) =>
  success(
    res,
    await service.complete(uuid(req.params.uploadId), req.auth.userId),
    202,
  ),
);
exports.get = asyncHandler(async (req, res) =>
  success(res, await service.get(uuid(req.params.uploadId), req.auth.userId)),
);
exports.cancel = asyncHandler(async (req, res) => {
  await service.cancel(uuid(req.params.uploadId), req.auth.userId);
  res.sendStatus(204);
});
