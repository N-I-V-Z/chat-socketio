const assert = require("node:assert/strict");
const test = require("node:test");
const { failure, success } = require("../utils/apiResponse");
const errorHandler = require("../middleware/errorHandler");
const httpError = require("../utils/httpError");

function createResponse() {
  return {
    statusCode: null,
    body: null,
    status(statusCode) {
      this.statusCode = statusCode;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

test("success responses use the standard envelope", () => {
  const res = createResponse();
  success(res, { userId: 7 }, 201, "Created");

  assert.equal(res.statusCode, 201);
  assert.deepEqual(res.body, {
    success: true,
    data: { userId: 7 },
    message: "Created",
  });
});

test("error responses use the standard envelope", () => {
  const res = createResponse();
  failure(res, 401, "UNAUTHORIZED", "Authentication required");

  assert.equal(res.statusCode, 401);
  assert.deepEqual(res.body, {
    success: false,
    data: null,
    error: {
      code: "UNAUTHORIZED",
      message: "Authentication required",
    },
  });
});

test("known storage failures expose a safe code while unexpected failures remain generic", () => {
  const req = { requestId: "avatar-test" };
  const unavailable = createResponse();
  errorHandler(
    httpError(502, "FILE_STORAGE_UNAVAILABLE", "File storage is unavailable"),
    req,
    unavailable,
    () => {},
  );
  assert.equal(unavailable.statusCode, 502);
  assert.equal(unavailable.body.error.code, "FILE_STORAGE_UNAVAILABLE");

  const videoUnavailable = createResponse();
  errorHandler(
    httpError(
      503,
      "VIDEO_PROCESSING_UNAVAILABLE",
      "Video processing is unavailable",
    ),
    req,
    videoUnavailable,
    () => {},
  );
  assert.equal(
    videoUnavailable.body.error.code,
    "VIDEO_PROCESSING_UNAVAILABLE",
  );

  const unexpected = createResponse();
  errorHandler(new Error("private details"), req, unexpected, () => {});
  assert.equal(unexpected.statusCode, 500);
  assert.deepEqual(unexpected.body.error, {
    code: "INTERNAL_SERVER_ERROR",
    message: "Internal server error",
  });
});
