const assert = require("node:assert/strict");
const test = require("node:test");
const controller = require("../controller/attachmentUploadController");
const service = require("../services/attachmentUploadService");

test("chunk endpoint accepts a standard upload UUID", async () => {
  const uploadId = "b78d0284-3fde-49be-8fae-7a6725f14cad";
  const original = service.writeChunk;
  const calls = [];
  service.writeChunk = async (id, userId) => {
    calls.push({ id, userId });
    return { nextOffset: 4 };
  };
  const response = {
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
  let error;
  try {
    await controller.chunk(
      { params: { uploadId }, auth: { userId: 7 } },
      response,
      (caught) => {
        error = caught;
      },
    );
    assert.equal(error, undefined);
    assert.deepEqual(calls, [{ id: uploadId, userId: 7 }]);
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.body.data, { nextOffset: 4 });
    error = undefined;
    await controller.chunk(
      {
        params: { uploadId: "b78d0284-3fde-49be-8fae-7a6725f14ca" },
        auth: { userId: 7 },
      },
      response,
      (caught) => {
        error = caught;
      },
    );
    assert.equal(error?.code, "INVALID_UPLOAD_ID");
    assert.equal(calls.length, 1);
  } finally {
    service.writeChunk = original;
  }
});
