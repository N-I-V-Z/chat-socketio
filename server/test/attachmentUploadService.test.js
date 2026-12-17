const assert = require("node:assert/strict");
const test = require("node:test");
const { Readable } = require("node:stream");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

test("staging and worker preserve facade entry points", () => {
  const facade = require("../services/attachmentUploadService");
  const staging = require("../services/attachmentStagingService");
  const worker = require("../services/attachmentWorker");
  for (const name of [
    "create",
    "writeChunk",
    "complete",
    "get",
    "list",
    "cancel",
    "reservedBytesFor",
    "parseRange",
    "CHUNK_SIZE",
  ])
    assert.equal(facade[name], staging[name]);
  for (const name of ["startWorker", "processJob", "tick"])
    assert.equal(facade[name], worker[name]);
});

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
  const chunk = (bytes, range = "bytes 0-3/4") => {
    const req = Readable.from([Buffer.from(bytes)]);
    req.get = (name) =>
      ({
        "content-type": "application/octet-stream",
        "content-length": String(Buffer.byteLength(bytes)),
        "content-range": range,
      })[name];
    return req;
  };
  try {
    await fs.writeFile(path.join(folder, `chat-session-${uploadId}`), "");
    await assert.rejects(
      service.writeChunk(uploadId, 1, chunk("bcd", "bytes 1-3/4")),
      {
        code: "UPLOAD_OFFSET_MISMATCH",
      },
    );
    assert.equal(row.nextOffset, 0);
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

test("upstream session worker keeps a processing file and resumes it to READY", async () => {
  const service = require("../services/attachmentUploadService");
  const attachments = require("../services/messageAttachmentService");
  const sessions = require("../services/fileStorageUploadSession");
  const db = require("../models");
  const folder = await fs.mkdtemp(
    path.join(os.tmpdir(), "chat-upstream-session-"),
  );
  const uploadId = "55555555-5555-4555-8555-555555555555";
  const upstreamId = "66666666-6666-4666-8666-666666666666";
  const sizeBytes = 31 * 1024 * 1024;
  const row = {
    uploadId,
    conversationId: 2,
    uploaderId: 1,
    originalName: "large.pdf",
    contentType: "application/pdf",
    sizeBytes,
    status: "queued",
    cancelRequested: false,
    async save() {
      return this;
    },
    async reload() {
      return this;
    },
  };
  const originalRoot = process.env.CHAT_UPLOAD_TMP_DIR;
  const originalUpload = sessions.uploadSession;
  const originalConfig = attachments.storageConfig;
  const originalTransaction = db.sequelize.transaction;
  const originalCreate = db.MessageAttachment.create;
  const created = [];
  const calls = [];
  process.env.CHAT_UPLOAD_TMP_DIR = folder;
  attachments.storageConfig = () => ({});
  db.sequelize.transaction = async (callback) => callback({});
  db.MessageAttachment.create = async (data) => {
    created.push(data);
    return data;
  };
  sessions.uploadSession = async (
    _path,
    _name,
    _type,
    _size,
    _config,
    options,
  ) => {
    calls.push(options.sessionId || "create");
    if (!options.sessionId) {
      await options.onCreated(upstreamId);
      assert.equal(row.storageSessionId, upstreamId);
      return { state: "processing", retryAfterMs: 2000 };
    }
    return {
      state: "ready",
      file: { id: "77777777-7777-4777-8777-777777777777" },
    };
  };
  try {
    const handle = await fs.open(
      path.join(folder, `chat-session-${uploadId}`),
      "w",
    );
    await handle.truncate(sizeBytes);
    await handle.close();
    await service.processJob(row);
    assert.equal(row.status, "uploading");
    assert.equal(row.storageSource, "original");
    assert.equal(Number(row.storageSizeBytes), sizeBytes);
    assert.ok(row.storageRetryAt instanceof Date);
    await fs.stat(path.join(folder, `chat-session-${uploadId}`));
    await service.processJob(row);
    assert.equal(row.status, "ready");
    assert.equal(created.length, 1);
    assert.deepEqual(calls, ["create", upstreamId]);
  } finally {
    sessions.uploadSession = originalUpload;
    attachments.storageConfig = originalConfig;
    db.sequelize.transaction = originalTransaction;
    db.MessageAttachment.create = originalCreate;
    if (originalRoot === undefined) delete process.env.CHAT_UPLOAD_TMP_DIR;
    else process.env.CHAT_UPLOAD_TMP_DIR = originalRoot;
    await fs.rm(folder, { recursive: true, force: true });
  }
});

test("upstream session worker defers a temporary storage outage without discarding staged bytes", async () => {
  const service = require("../services/attachmentUploadService");
  const attachments = require("../services/messageAttachmentService");
  const sessions = require("../services/fileStorageUploadSession");
  const folder = await fs.mkdtemp(
    path.join(os.tmpdir(), "chat-session-outage-"),
  );
  const uploadId = "88888888-8888-4888-8888-888888888888";
  const file = path.join(folder, `chat-session-${uploadId}`);
  const row = {
    uploadId,
    originalName: "large.pdf",
    contentType: "application/pdf",
    sizeBytes: 31 * 1024 * 1024,
    storageSizeBytes: 31 * 1024 * 1024,
    storageSource: "original",
    storageSessionId: "99999999-9999-4999-8999-999999999999",
    status: "uploading",
    async save() {
      return this;
    },
    async reload() {
      return this;
    },
  };
  const originalRoot = process.env.CHAT_UPLOAD_TMP_DIR;
  const originalConfig = attachments.storageConfig;
  const originalUpload = sessions.uploadSession;
  process.env.CHAT_UPLOAD_TMP_DIR = folder;
  attachments.storageConfig = () => ({});
  try {
    await fs.writeFile(file, "staged");
    sessions.uploadSession = async () => {
      throw Object.assign(new Error("temporary"), {
        code: "STORAGE_SESSION_RETRYABLE",
      });
    };
    await service.processJob(row);
    assert.equal(row.status, "uploading");
    assert.equal(row.errorCode, "STORAGE_SESSION_RETRYABLE");
    assert.ok(row.storageRetryAt instanceof Date);
    await fs.stat(file);
  } finally {
    sessions.uploadSession = originalUpload;
    attachments.storageConfig = originalConfig;
    if (originalRoot === undefined) delete process.env.CHAT_UPLOAD_TMP_DIR;
    else process.env.CHAT_UPLOAD_TMP_DIR = originalRoot;
    await fs.rm(folder, { recursive: true, force: true });
  }
});

test("cancel after storage READY stays uncertain when cleanup credentials are missing", async () => {
  const metrics = require("../services/metrics");
  const before = await metrics.uploadJobFailures.get();
  const previous = before.values[0]?.value || 0;
  const service = require("../services/attachmentUploadService");
  const attachments = require("../services/messageAttachmentService");
  const sessions = require("../services/fileStorageUploadSession");
  const db = require("../models");
  const row = {
    uploadId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    conversationId: 1,
    uploaderId: 1,
    originalName: "large.pdf",
    contentType: "application/pdf",
    sizeBytes: 31 * 1024 * 1024,
    storageSizeBytes: 31 * 1024 * 1024,
    storageSource: "original",
    storageSessionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    status: "uploading",
    cancelRequested: true,
    async save() {
      return this;
    },
    async reload() {
      return this;
    },
  };
  const originalUpload = sessions.uploadSession;
  const originalConfig = attachments.storageConfig;
  const originalTransaction = db.sequelize.transaction;
  const originalKey = process.env.FILE_STORAGE_CLEANUP_API_KEY;
  delete process.env.FILE_STORAGE_CLEANUP_API_KEY;
  sessions.uploadSession = async () => ({
    state: "ready",
    file: { id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" },
  });
  attachments.storageConfig = () => ({});
  db.sequelize.transaction = async (callback) => callback({});
  try {
    await service.processJob(row);
    assert.equal(row.status, "uncertain");
    assert.equal(row.errorCode, "UPLOAD_CANCELED");
    const after = await metrics.uploadJobFailures.get();
    assert.equal(after.values[0].value, previous + 1);
  } finally {
    sessions.uploadSession = originalUpload;
    attachments.storageConfig = originalConfig;
    db.sequelize.transaction = originalTransaction;
    if (originalKey === undefined)
      delete process.env.FILE_STORAGE_CLEANUP_API_KEY;
    else process.env.FILE_STORAGE_CLEANUP_API_KEY = originalKey;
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

test("duplicate worker ticks process a queued job only once", async () => {
  const worker = require("../services/attachmentWorker");
  const attachments = require("../services/messageAttachmentService");
  const db = require("../models");
  const row = {
    uploadId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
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
  const originalFindAll = db.AttachmentUpload.findAll;
  const originalUpload = attachments.uploadToStorage;
  const originalConfig = attachments.storageConfig;
  const originalTransaction = db.sequelize.transaction;
  const originalCreate = db.MessageAttachment.create;
  let calls = 0;
  let release;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  db.AttachmentUpload.findAll = async ({ where }) =>
    where.status === "receiving" ? [] : where.status ? [] : [row];
  attachments.uploadToStorage = async () => {
    calls += 1;
    await pending;
    return { id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee" };
  };
  attachments.storageConfig = () => ({});
  db.sequelize.transaction = async (callback) => callback({});
  db.MessageAttachment.create = async (data) => data;
  try {
    await Promise.all([worker.tick(), worker.tick()]);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(calls, 1);
  } finally {
    release();
    for (let attempt = 0; attempt < 50 && row.status !== "ready"; attempt += 1)
      await new Promise((resolve) => setTimeout(resolve, 2));
    db.AttachmentUpload.findAll = originalFindAll;
    attachments.uploadToStorage = originalUpload;
    attachments.storageConfig = originalConfig;
    db.sequelize.transaction = originalTransaction;
    db.MessageAttachment.create = originalCreate;
  }
});

test("cancel during upstream processing prevents attachment insertion", async () => {
  const service = require("../services/attachmentUploadService");
  const attachments = require("../services/messageAttachmentService");
  const sessions = require("../services/fileStorageUploadSession");
  const db = require("../models");
  const row = {
    uploadId: "ffffffff-ffff-4fff-8fff-ffffffffffff",
    conversationId: 2,
    uploaderId: 1,
    originalName: "a.pdf",
    contentType: "application/pdf",
    sizeBytes: 31 * 1024 * 1024,
    storageSizeBytes: 31 * 1024 * 1024,
    storageSource: "original",
    storageSessionId: "abababab-abab-4aba-8aba-abababababab",
    status: "uploading",
    async save() {
      return this;
    },
    async reload() {
      return this;
    },
  };
  const originals = {
    upload: sessions.uploadSession,
    config: attachments.storageConfig,
    participant: attachments.requireParticipant,
    find: db.AttachmentUpload.findByPk,
    update: db.AttachmentUpload.update,
    transaction: db.sequelize.transaction,
    create: db.MessageAttachment.create,
  };
  const originalCleanupKey = process.env.FILE_STORAGE_CLEANUP_API_KEY;
  delete process.env.FILE_STORAGE_CLEANUP_API_KEY;
  let created = 0;
  attachments.storageConfig = () => ({});
  attachments.requireParticipant = async () => {};
  db.AttachmentUpload.findByPk = async () => row;
  db.AttachmentUpload.update = async (fields) => {
    row.cancelRequested = fields.cancelRequested;
    return [1];
  };
  db.sequelize.transaction = async (callback) => callback({});
  db.MessageAttachment.create = async () => {
    created += 1;
  };
  sessions.uploadSession = async () => {
    await service.cancel(row.uploadId, row.uploaderId);
    return {
      state: "ready",
      file: { id: "cdcdcdcd-cdcd-4cdc-8cdc-cdcdcdcdcdcd" },
    };
  };
  try {
    await service.processJob(row);
    assert.equal(row.cancelRequested, true);
    assert.equal(created, 0);
    assert.equal(row.status, "uncertain");
  } finally {
    sessions.uploadSession = originals.upload;
    attachments.storageConfig = originals.config;
    attachments.requireParticipant = originals.participant;
    db.AttachmentUpload.findByPk = originals.find;
    db.AttachmentUpload.update = originals.update;
    db.sequelize.transaction = originals.transaction;
    db.MessageAttachment.create = originals.create;
    if (originalCleanupKey === undefined)
      delete process.env.FILE_STORAGE_CLEANUP_API_KEY;
    else process.env.FILE_STORAGE_CLEANUP_API_KEY = originalCleanupKey;
  }
});
