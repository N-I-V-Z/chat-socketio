const assert = require("node:assert/strict");
const test = require("node:test");
const { Readable } = require("node:stream");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

test("storage session persistence adds nullable recovery fields", async () => {
  const db = require("../models");
  const fields = db.AttachmentUpload.rawAttributes;
  assert.equal(fields.storageSessionId.type.key, "UUID");
  assert.equal(fields.storageSource.type.key, "STRING");
  assert.equal(fields.storageSizeBytes.type.key, "BIGINT");
  assert.equal(fields.storageRetryAt.type.key, "DATE");
  for (const name of [
    "storageSessionId",
    "storageSource",
    "storageSizeBytes",
    "storageRetryAt",
  ])
    assert.equal(fields[name].allowNull, true);
});

test("storage session persistence migration adds and removes only recovery columns", async () => {
  const migration = require("../migrations/20261212000001-add-storage-upload-session");
  const added = [];
  const removed = [];
  const queryInterface = {
    addColumn: async (table, name, definition) =>
      added.push([table, name, definition.allowNull]),
    removeColumn: async (table, name) => removed.push([table, name]),
  };
  await migration.up(queryInterface);
  assert.deepEqual(
    added.map((item) => item[1]),
    ["storageSessionId", "storageSource", "storageSizeBytes", "storageRetryAt"],
  );
  assert.ok(
    added.every(
      ([table, , nullable]) => table === "AttachmentUploads" && nullable,
    ),
  );
  await migration.down(queryInterface);
  assert.deepEqual(
    removed.map((item) => item[1]),
    added.map((item) => item[1]).reverse(),
  );
});

test("MP4 sessions reserve space for both original and faststart copies", () => {
  const { reservedBytesFor } = require("../services/attachmentUploadService");
  assert.equal(
    reservedBytesFor(50 * 1024 * 1024, "video/mp4"),
    100 * 1024 * 1024,
  );
  assert.equal(
    reservedBytesFor(50 * 1024 * 1024, "application/pdf"),
    50 * 1024 * 1024,
  );
});

test("chunk write, identical retry, conflict and completion keep one offset", async () => {
  const service = require("../services/attachmentUploadService");
  const attachments = require("../services/messageAttachmentService");
  const db = require("../models");
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "chat-chunk-test-"));
  const uploadId = "11111111-1111-4111-8111-111111111111";
  const row = {
    uploadId,
    uploaderId: 1,
    conversationId: 2,
    status: "receiving",
    sizeBytes: 4,
    nextOffset: 0,
    originalName: "a.pdf",
    contentType: "application/pdf",
    async save() {
      return this;
    },
    async reload() {
      return this;
    },
  };
  const originalRoot = process.env.CHAT_UPLOAD_TMP_DIR;
  const originalFind = db.AttachmentUpload.findByPk;
  const originalParticipant = attachments.requireParticipant;
  process.env.CHAT_UPLOAD_TMP_DIR = folder;
  db.AttachmentUpload.findByPk = async () => row;
  attachments.requireParticipant = async () => {};
  const chunk = (bytes) => {
    const req = Readable.from([Buffer.from(bytes)]);
    req.get = (name) =>
      ({
        "content-type": "application/octet-stream",
        "content-length": "4",
        "content-range": "bytes 0-3/4",
      })[name];
    return req;
  };
  try {
    await fs.writeFile(path.join(folder, `chat-session-${uploadId}`), "");
    assert.deepEqual(await service.writeChunk(uploadId, 1, chunk("abcd")), {
      nextOffset: 4,
    });
    assert.deepEqual(await service.writeChunk(uploadId, 1, chunk("abcd")), {
      nextOffset: 4,
    });
    await assert.rejects(service.writeChunk(uploadId, 1, chunk("wxyz")), {
      code: "CHUNK_CONFLICT",
    });
    assert.equal((await service.complete(uploadId, 1)).status, "queued");
    assert.equal(
      (
        await fs.readFile(path.join(folder, `chat-session-${uploadId}`))
      ).toString(),
      "abcd",
    );
  } finally {
    db.AttachmentUpload.findByPk = originalFind;
    attachments.requireParticipant = originalParticipant;
    if (originalRoot === undefined) delete process.env.CHAT_UPLOAD_TMP_DIR;
    else process.env.CHAT_UPLOAD_TMP_DIR = originalRoot;
    await fs.rm(folder, { recursive: true, force: true });
  }
});

test("worker creates one ready attachment after storage acknowledges the file", async () => {
  const service = require("../services/attachmentUploadService");
  const attachments = require("../services/messageAttachmentService");
  const db = require("../models");
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "chat-worker-test-"));
  const uploadId = "22222222-2222-4222-8222-222222222222";
  const row = {
    uploadId,
    conversationId: 2,
    uploaderId: 1,
    originalName: "a.pdf",
    contentType: "application/pdf",
    sizeBytes: 4,
    status: "queued",
    async save() {
      return this;
    },
    async reload() {
      return this;
    },
  };
  const originalRoot = process.env.CHAT_UPLOAD_TMP_DIR;
  const originalTransaction = db.sequelize.transaction;
  const originalCreate = db.MessageAttachment.create;
  const originalUpload = attachments.uploadToStorage;
  const originalConfig = attachments.storageConfig;
  const created = [];
  process.env.CHAT_UPLOAD_TMP_DIR = folder;
  db.sequelize.transaction = async (callback) => callback({});
  db.MessageAttachment.create = async (data) => {
    created.push(data);
    return data;
  };
  attachments.uploadToStorage = async () => ({
    id: "33333333-3333-4333-8333-333333333333",
  });
  attachments.storageConfig = () => ({});
  try {
    await fs.writeFile(path.join(folder, `chat-session-${uploadId}`), "abcd");
    await service.processJob(row);
    assert.equal(row.status, "ready");
    assert.equal(created.length, 1);
    assert.equal(row.attachmentId, created[0].attachmentId);
    await assert.rejects(
      fs.stat(path.join(folder, `chat-session-${uploadId}`)),
      { code: "ENOENT" },
    );
  } finally {
    db.sequelize.transaction = originalTransaction;
    db.MessageAttachment.create = originalCreate;
    attachments.uploadToStorage = originalUpload;
    attachments.storageConfig = originalConfig;
    if (originalRoot === undefined) delete process.env.CHAT_UPLOAD_TMP_DIR;
    else process.env.CHAT_UPLOAD_TMP_DIR = originalRoot;
    await fs.rm(folder, { recursive: true, force: true });
  }
});

test("cancel while storage is active records a cancellation request", async () => {
  const service = require("../services/attachmentUploadService");
  const attachments = require("../services/messageAttachmentService");
  const db = require("../models");
  const originalFind = db.AttachmentUpload.findByPk;
  const originalUpdate = db.AttachmentUpload.update;
  const originalParticipant = attachments.requireParticipant;
  const calls = [];
  db.AttachmentUpload.findByPk = async () => ({
    uploadId: "44444444-4444-4444-8444-444444444444",
    uploaderId: 1,
    conversationId: 2,
    status: "uploading",
  });
  db.AttachmentUpload.update = async (fields) => {
    calls.push(fields);
    return [1];
  };
  attachments.requireParticipant = async () => {};
  try {
    await service.cancel("44444444-4444-4444-8444-444444444444", 1);
    assert.deepEqual(calls, [{ cancelRequested: true }]);
  } finally {
    db.AttachmentUpload.findByPk = originalFind;
    db.AttachmentUpload.update = originalUpdate;
    attachments.requireParticipant = originalParticipant;
  }
});
