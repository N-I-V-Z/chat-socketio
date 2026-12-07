const { failure } = require("../utils/apiResponse");
const logger = require("../services/logger");
const publicServiceErrors = new Set([
  "FILE_STORAGE_NOT_CONFIGURED",
  "FILE_STORAGE_UNAVAILABLE",
  "FILE_TICKET_NOT_CONFIGURED",
  "VIDEO_PROCESSING_UNAVAILABLE",
  "VIDEO_PROCESSING_TIMEOUT",
]);

module.exports = (error, req, res, next) => {
  if (res.headersSent) {
    return next(error);
  }

  const status = Number(error.statusCode || error.status) || 500;
  if (status >= 500) {
    logger.error(
      { err: error, requestId: req.requestId },
      "HTTP request failed",
    );
  }

  if (error.type === "entity.parse.failed") {
    return failure(res, 400, "INVALID_JSON", "Malformed JSON request");
  }
  if (error.type === "entity.too.large") {
    return failure(res, 413, "PAYLOAD_TOO_LARGE", "Request body is too large");
  }

  const exposeServiceError =
    status >= 500 && publicServiceErrors.has(error.code);
  const code =
    status >= 500 && !exposeServiceError
      ? "INTERNAL_SERVER_ERROR"
      : error.code || "REQUEST_ERROR";
  const message =
    status >= 500 && !exposeServiceError
      ? "Internal server error"
      : error.message || "Request failed";
  return failure(res, status, code, message);
};
