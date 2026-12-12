const { randomUUID } = require("node:crypto");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { Op } = require("sequelize");
const db = require("../models");
const httpError = require("../utils/httpError");
const attachments = require("./messageAttachmentService");
const logger = require("./logger");
const videoFaststart = require("./videoFaststart");
const storageSessions = require("./fileStorageUploadSession");

const CHUNK_SIZE = 4 * 1024 * 1024;
const STAGING_LIMIT = 2 * 1024 * 1024 * 1024;
const MIN_FREE = 1024 * 1024 * 1024;
const DAY = 24 * 60 * 60 * 1000;
const live = ["receiving", "queued", "optimizing", "uploading", "uncertain"];
const locks = new Set();
let activeJobs = 0;
let timer;
let ticking = false;
let lastCleanup = 0;

function root() {
  return process.env.CHAT_UPLOAD_TMP_DIR || os.tmpdir();
}
function filePath(uploadId) {
  return path.join(root(), `chat-session-${uploadId}`);
}
function optimizedPath(uploadId) {
  return path.join(root(), `chat-session-${uploadId}-optimized`);
}
function reservedBytesFor(sizeBytes, contentType) {
  return sizeBytes * (contentType === "video/mp4" ? 2 : 1);
}
function publicSession(row) {
  return {
    uploadId: row.uploadId,
    status: row.status,
    nextOffset: Number(row.nextOffset),
    sizeBytes: Number(row.sizeBytes),
    originalName: row.originalName,
    contentType: row.contentType,
    chunkSizeBytes: CHUNK_SIZE,
    ...(row.errorCode ? { errorCode: row.errorCode } : {}),
    ...(row.status === "ready" && row.attachmentId
      ? { attachmentId: row.attachmentId }
      : {}),
  };
}
async function authorized(uploadId, userId) {
  const row = await db.AttachmentUpload.findByPk(uploadId);
  if (!row || row.uploaderId !== userId)
    throw httpError(404, "UPLOAD_NOT_FOUND", "Upload not found");
  await attachments.requireParticipant(row.conversationId, userId);
  return row;
}
async function withLock(uploadId, fn) {
  if (locks.has(uploadId))
    throw httpError(409, "UPLOAD_BUSY", "Upload is busy");
  locks.add(uploadId);
  try {
    return await fn();
  } finally {
    locks.delete(uploadId);
  }
}
async function create(conversationId, userId, input) {
  await attachments.requireParticipant(conversationId, userId);
  attachments.storageConfig();
  const contentType =
    typeof input?.contentType === "string"
      ? input.contentType.toLowerCase()
      : "";
  if (!attachments.ALLOWED_TYPES.has(contentType))
    throw httpError(415, "UNSUPPORTED_FILE_TYPE", "Unsupported file type");
  let name;
  try {
    name = attachments.parseName(encodeURIComponent(input?.originalName || ""));
  } catch {
    throw httpError(400, "INVALID_FILE_NAME", "Invalid file name");
  }
  const size = Number(input?.sizeBytes);
  if (!Number.isSafeInteger(size) || size < 1 || size > attachments.MAX_BYTES)
    throw httpError(413, "FILE_TOO_LARGE", "File must be 1 byte to 512 MiB");
  await fs.mkdir(root(), { recursive: true });
  const reservation = reservedBytesFor(size, contentType);
  const pending = await db.MessageAttachment.count({
    where: {
      uploaderId: userId,
      MessageId: null,
      cleanupState: "pending",
      expiresAt: { [Op.gt]: new Date() },
    },
  });
  const pendingConversation = await db.MessageAttachment.count({
    where: {
      uploaderId: userId,
      conversationId,
      MessageId: null,
      cleanupState: "pending",
      expiresAt: { [Op.gt]: new Date() },
    },
  });
  const sessions = await db.AttachmentUpload.count({
    where: { uploaderId: userId, status: { [Op.in]: live } },
  });
  const conversationSessions = await db.AttachmentUpload.count({
    where: { uploaderId: userId, conversationId, status: { [Op.in]: live } },
  });
  if (
    pending + sessions >= 20 ||
    pendingConversation + conversationSessions >= 5
  )
    throw httpError(
      429,
      "PENDING_FILE_LIMIT",
      "Send or remove pending files before uploading more",
    );
  const uploadId = randomUUID();
  const row = await db.sequelize.transaction(async (transaction) => {
    const [lock] = await db.sequelize.query(
      "DECLARE @result int; EXEC @result = sp_getapplock @Resource = N'chat-attachment-staging', @LockMode = N'Exclusive', @LockOwner = N'Transaction', @LockTimeout = 5000; SELECT @result AS lockResult",
      { transaction, type: db.Sequelize.QueryTypes.SELECT },
    );
    if (!Number.isInteger(lock?.lockResult) || lock.lockResult < 0)
      throw httpError(
        503,
        "UPLOAD_CAPACITY_BUSY",
        "Upload capacity check is busy",
      );
    const rows = await db.AttachmentUpload.findAll({
      attributes: ["reservedBytes"],
      where: { status: { [Op.in]: live } },
      transaction,
    });
    const reserved = rows.reduce(
      (sum, item) => sum + Number(item.reservedBytes),
      0,
    );
    const disk = await fs.statfs(root());
    if (disk.bavail * disk.bsize - reserved - reservation < MIN_FREE)
      throw httpError(507, "UPLOAD_DISK_FULL", "Not enough upload space");
    if (reserved + reservation > STAGING_LIMIT)
      throw httpError(507, "UPLOAD_CAPACITY_FULL", "Upload staging is full");
    return db.AttachmentUpload.create(
      {
        uploadId,
        conversationId,
        uploaderId: userId,
        originalName: name,
        contentType,
        sizeBytes: size,
        reservedBytes: reservation,
        expiresAt: new Date(Date.now() + DAY),
      },
      { transaction },
    );
  });
  try {
    const handle = await fs.open(filePath(uploadId), "wx", 0o600);
    await handle.close();
  } catch (error) {
    await row.destroy();
    throw error;
  }
  return publicSession(row);
}
function parseRange(header, total, length) {
  const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(header || "");
  if (!match)
    throw httpError(400, "INVALID_CHUNK_RANGE", "Invalid Content-Range");
  const start = Number(match[1]),
    end = Number(match[2]),
    declared = Number(match[3]);
  if (
    declared !== total ||
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    end < start ||
    end >= total ||
    end - start + 1 !== length ||
    length < 1 ||
    length > CHUNK_SIZE
  )
    throw httpError(400, "INVALID_CHUNK_RANGE", "Invalid chunk range");
  return { start, end };
}
async function readChunk(req, length) {
  const parts = [];
  let count = 0;
  for await (const chunk of req) {
    count += chunk.length;
    if (count > length || count > CHUNK_SIZE)
      throw httpError(413, "CHUNK_TOO_LARGE", "Chunk exceeds limit");
    parts.push(chunk);
  }
  if (count !== length)
    throw httpError(400, "INVALID_CHUNK", "Incomplete chunk");
  return Buffer.concat(parts);
}
async function writeChunk(uploadId, userId, req) {
  return withLock(uploadId, async () => {
    const row = await authorized(uploadId, userId);
    if (row.status !== "receiving")
      throw httpError(
        409,
        "UPLOAD_NOT_RECEIVING",
        "Upload cannot accept chunks",
      );
    const length = Number(req.get("content-length"));
    if (!Number.isSafeInteger(length))
      throw httpError(411, "CHUNK_LENGTH_REQUIRED", "Content-Length required");
    if (req.get("content-type")?.split(";")[0] !== "application/octet-stream")
      throw httpError(415, "INVALID_CHUNK_TYPE", "Expected binary chunk");
    const { start, end } = parseRange(
      req.get("content-range"),
      Number(row.sizeBytes),
      length,
    );
    const offset = Number(row.nextOffset);
    if (start > offset || (start < offset && end >= offset))
      throw httpError(409, "UPLOAD_OFFSET_MISMATCH", "Chunk offset mismatch");
    const bytes = await readChunk(req, length);
    const handle = await fs.open(filePath(uploadId), "r+");
    try {
      if (start < offset) {
        const previous = Buffer.alloc(length);
        let read = 0;
        while (read < length) {
          const result = await handle.read(
            previous,
            read,
            length - read,
            start + read,
          );
          if (!result.bytesRead) break;
          read += result.bytesRead;
        }
        if (read !== length || !previous.equals(bytes))
          throw httpError(
            409,
            "CHUNK_CONFLICT",
            "Chunk differs from stored bytes",
          );
        return { nextOffset: offset };
      }
      let written = 0;
      while (written < bytes.length) {
        const result = await handle.write(
          bytes,
          written,
          bytes.length - written,
          start + written,
        );
        if (!result.bytesWritten)
          throw new Error("Chunk write made no progress");
        written += result.bytesWritten;
      }
      await handle.sync();
    } finally {
      await handle.close();
    }
    row.nextOffset = end + 1;
    row.expiresAt = new Date(Date.now() + DAY);
    await row.save();
    return { nextOffset: end + 1 };
  });
}
async function complete(uploadId, userId) {
  return withLock(uploadId, async () => {
    const row = await authorized(uploadId, userId);
    if (row.status === "receiving") {
      const staged = await fs.stat(filePath(uploadId)).catch(() => null);
      if (
        Number(row.nextOffset) !== Number(row.sizeBytes) ||
        staged?.size !== Number(row.sizeBytes)
      )
        throw httpError(409, "UPLOAD_INCOMPLETE", "Upload is incomplete");
      row.status = "queued";
      row.expiresAt = new Date(Date.now() + DAY);
      await row.save();
    }
    return publicSession(row);
  });
}
async function get(uploadId, userId) {
  return publicSession(await authorized(uploadId, userId));
}
async function list(conversationId, userId) {
  await attachments.requireParticipant(conversationId, userId);
  const rows = await db.AttachmentUpload.findAll({
    where: {
      conversationId,
      uploaderId: userId,
      status: {
        [Op.in]: [
          "receiving",
          "queued",
          "optimizing",
          "uploading",
          "ready",
          "failed",
          "uncertain",
        ],
      },
      createdAt: { [Op.gt]: new Date(Date.now() - DAY) },
    },
    order: [["createdAt", "DESC"]],
    limit: 20,
  });
  const readyIds = rows
    .filter((row) => row.status === "ready" && row.attachmentId)
    .map((row) => row.attachmentId);
  const pending = readyIds.length
    ? await db.MessageAttachment.findAll({
        attributes: ["attachmentId"],
        where: {
          attachmentId: { [Op.in]: readyIds },
          MessageId: null,
          cleanupState: "pending",
          expiresAt: { [Op.gt]: new Date() },
        },
      })
    : [];
  const pendingIds = new Set(pending.map((row) => row.attachmentId));
  return rows
    .filter((row) => row.status !== "ready" || pendingIds.has(row.attachmentId))
    .map(publicSession);
}
async function cancel(uploadId, userId) {
  const current = await authorized(uploadId, userId);
  if (
    (["queued", "optimizing", "uploading"].includes(current.status) &&
      locks.has(uploadId)) ||
    ["optimizing", "uploading"].includes(current.status)
  ) {
    const [updated] = await db.AttachmentUpload.update(
      { cancelRequested: true },
      {
        where: {
          uploadId,
          status: { [Op.in]: ["queued", "optimizing", "uploading"] },
        },
      },
    );
    if (!updated) {
      const latest = await authorized(uploadId, userId);
      if (latest.status === "ready" && latest.attachmentId) {
        await attachments.discard(latest.attachmentId, userId);
        latest.status = "canceled";
        await latest.save();
        return;
      }
      if (latest.status === "canceled") return;
      throw httpError(409, "UPLOAD_BUSY", "Upload state changed; try again");
    }
    return;
  }
  return withLock(uploadId, async () => {
    const row = await authorized(uploadId, userId);
    if (["optimizing", "uploading"].includes(row.status)) {
      row.cancelRequested = true;
      await row.save();
      return;
    }
    if (row.status === "ready" && row.attachmentId)
      await attachments.discard(row.attachmentId, userId);
    row.status = "canceled";
    await row.save();
    await fs.rm(filePath(uploadId), { force: true });
    await fs.rm(optimizedPath(uploadId), { force: true });
  });
}
async function processJob(row) {
  const uploadId = row.uploadId;
  if (locks.has(uploadId)) return;
  locks.add(uploadId);
  let storageStarted = false;
  let uploadedFileId = null;
  activeJobs += 1;
  try {
    let status = row.status;
    const resumingSession =
      status === "uploading" && Boolean(row.storageSessionId);
    if (status === "queued") {
      row.status = "optimizing";
      await row.save();
      status = "optimizing";
    }
    let uploadFile = resumingSession
      ? {
          path:
            row.storageSource === "optimized"
              ? optimizedPath(uploadId)
              : filePath(uploadId),
          sizeBytes: Number(row.storageSizeBytes),
        }
      : { path: filePath(uploadId), sizeBytes: Number(row.sizeBytes) };
    if (!resumingSession && row.contentType === "video/mp4") {
      await fs.rm(optimizedPath(uploadId), { force: true });
      uploadFile = await videoFaststart.prepareVideoForUpload(
        filePath(uploadId),
        optimizedPath(uploadId),
      );
    }
    await row.reload();
    if (row.cancelRequested && !resumingSession) {
      row.status = "canceled";
      await row.save();
      return;
    }
    if (status === "optimizing") {
      row.status = "uploading";
      await row.save();
    }
    storageStarted = true;
    let file;
    if (
      resumingSession ||
      uploadFile.sizeBytes > attachments.ONE_SHOT_MAX_BYTES
    ) {
      if (!resumingSession) {
        row.storageSource =
          uploadFile.path === optimizedPath(uploadId)
            ? "optimized"
            : "original";
        row.storageSizeBytes = uploadFile.sizeBytes;
        await row.save();
      }
      const result = await storageSessions.uploadSession(
        uploadFile.path,
        row.originalName,
        row.contentType,
        uploadFile.sizeBytes,
        attachments.storageConfig(),
        {
          sessionId: row.storageSessionId || undefined,
          onCreated: async (sessionId) => {
            row.storageSessionId = sessionId;
            await row.save();
          },
          shouldCancel: async () => {
            await row.reload();
            return Boolean(row.cancelRequested);
          },
        },
      );
      if (result.state === "processing") {
        row.storageRetryAt = new Date(Date.now() + result.retryAfterMs);
        await row.save();
        return;
      }
      file = result.file;
    } else {
      file = await attachments.uploadToStorage(
        uploadFile.path,
        row.originalName,
        row.contentType,
        uploadFile.sizeBytes,
        attachments.storageConfig(),
        { uploadId },
      );
    }
    uploadedFileId = file.id;
    await db.sequelize.transaction(async (transaction) => {
      await row.reload({ transaction, lock: transaction.LOCK?.UPDATE });
      if (row.cancelRequested)
        throw httpError(409, "UPLOAD_CANCELED", "Upload was canceled");
      const attachment = await db.MessageAttachment.create(
        {
          attachmentId: randomUUID(),
          fileId: file.id,
          conversationId: row.conversationId,
          uploaderId: row.uploaderId,
          originalName: row.originalName,
          contentType: row.contentType,
          sizeBytes: uploadFile.sizeBytes,
          expiresAt: new Date(Date.now() + DAY),
          cleanupState: "pending",
        },
        { transaction },
      );
      row.attachmentId = attachment.attachmentId;
      row.status = "ready";
      row.storageRetryAt = null;
      await row.save({ transaction });
    });
  } catch (error) {
    logger.error({ err: error, uploadId }, "Attachment upload job failed");
    if (error.code === "STORAGE_SESSION_RETRYABLE" && row.storageSessionId) {
      row.storageRetryAt = new Date(Date.now() + 10000);
      row.errorCode = error.code;
      await row
        .save()
        .catch((saveError) =>
          logger.error(
            { err: saveError, uploadId },
            "Upload status save failed",
          ),
        );
      return;
    }
    if (
      error.code === "UPLOAD_CANCELED" &&
      row.storageSessionId &&
      !uploadedFileId
    )
      storageStarted = false;
    if (uploadedFileId && process.env.FILE_STORAGE_CLEANUP_API_KEY) {
      try {
        await attachments.purge(uploadedFileId);
        storageStarted = false;
      } catch (cleanupError) {
        logger.error(
          { err: cleanupError, uploadId, fileId: uploadedFileId },
          "Uploaded file needs manual cleanup",
        );
      }
    }
    row.status =
      error.code === "UPLOAD_CANCELED" && !storageStarted
        ? "canceled"
        : storageStarted &&
            ![
              "FILE_REJECTED",
              "FILE_TOO_LARGE",
              "STORAGE_SESSION_EXPIRED",
            ].includes(error.code) &&
            !(
              row.storageSessionId &&
              error.statusCode === 400 &&
              error.code !== "STORAGE_SESSION_INCONSISTENT"
            )
          ? "uncertain"
          : "failed";
    row.errorCode =
      row.status === "canceled"
        ? null
        : error.code || "UPLOAD_PROCESSING_FAILED";
    await row
      .save()
      .catch((saveError) =>
        logger.error({ err: saveError, uploadId }, "Upload status save failed"),
      );
  } finally {
    if (!["uncertain", "uploading"].includes(row.status)) {
      await fs.rm(filePath(uploadId), { force: true }).catch(() => {});
      await fs.rm(optimizedPath(uploadId), { force: true }).catch(() => {});
    }
    activeJobs -= 1;
    locks.delete(uploadId);
  }
}
async function tick() {
  if (ticking) return;
  ticking = true;
  try {
    if (activeJobs < 2) {
      const rows = await db.AttachmentUpload.findAll({
        where: {
          [Op.or]: [
            { status: "queued" },
            {
              status: "uploading",
              storageSessionId: { [Op.ne]: null },
              [Op.or]: [
                { storageRetryAt: null },
                { storageRetryAt: { [Op.lte]: new Date() } },
              ],
            },
          ],
        },
        order: [["createdAt", "ASC"]],
        limit: 2 - activeJobs,
      });
      for (const row of rows) void processJob(row);
    }
    const expired = await db.AttachmentUpload.findAll({
      where: { status: "receiving", expiresAt: { [Op.lt]: new Date() } },
      limit: 20,
    });
    for (const row of expired) {
      if (locks.has(row.uploadId)) continue;
      row.status = "canceled";
      await row.save();
      await fs.rm(filePath(row.uploadId), { force: true });
    }
    if (Date.now() - lastCleanup >= 60 * 60 * 1000) {
      lastCleanup = Date.now();
      const terminal = await db.AttachmentUpload.findAll({
        attributes: ["uploadId", "createdAt"],
        where: {
          status: { [Op.in]: ["ready", "failed", "canceled"] },
          updatedAt: { [Op.lt]: new Date(Date.now() - 60 * 1000) },
        },
        order: [["createdAt", "ASC"]],
        limit: 1000,
      });
      for (const row of terminal) {
        await fs.rm(filePath(row.uploadId), { force: true });
        await fs.rm(optimizedPath(row.uploadId), { force: true });
      }
      const oldIds = terminal
        .filter(
          (row) => new Date(row.createdAt).getTime() < Date.now() - 30 * DAY,
        )
        .map((row) => row.uploadId);
      if (oldIds.length)
        await db.AttachmentUpload.destroy({
          where: { uploadId: { [Op.in]: oldIds } },
        });
    }
  } catch (error) {
    logger.error({ err: error }, "Attachment upload worker tick failed");
  } finally {
    ticking = false;
  }
}
async function startWorker() {
  await db.AttachmentUpload.update(
    { status: "uncertain", errorCode: "UPLOAD_RESULT_UNKNOWN" },
    { where: { status: "uploading", storageSessionId: null } },
  );
  await db.AttachmentUpload.update(
    { status: "queued" },
    { where: { status: "optimizing" } },
  );
  timer = setInterval(() => {
    void tick();
  }, 2000);
  timer.unref?.();
  void tick();
  return () => clearInterval(timer);
}

module.exports = {
  create,
  writeChunk,
  complete,
  get,
  list,
  cancel,
  startWorker,
  reservedBytesFor,
  parseRange,
  CHUNK_SIZE,
  processJob,
};
