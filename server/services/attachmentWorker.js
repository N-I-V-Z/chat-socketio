const { randomUUID } = require("node:crypto");
const fs = require("node:fs/promises");
const os = require("node:os");
const { Op } = require("sequelize");
const db = require("../models");
const httpError = require("../utils/httpError");
const attachments = require("./messageAttachmentService");
const logger = require("./logger");
const metrics = require("./metrics");
const videoFaststart = require("./videoFaststart");
const storageSessions = require("./fileStorageUploadSession");
const {
  filePath,
  optimizedPath,
  locks,
  DAY,
} = require("./attachmentStagingService");
let activeJobs = 0;
let timer;
let ticking = false;
let lastCleanup = 0;
let lastCapacitySample = 0;

async function sampleUploadCapacity() {
  const oldest = await db.AttachmentUpload.findOne({
    attributes: ["createdAt"],
    where: { status: "queued" },
    order: [["createdAt", "ASC"]],
  });
  metrics.uploadOldestQueuedAge.set(
    oldest
      ? Math.max(0, (Date.now() - new Date(oldest.createdAt).getTime()) / 1000)
      : 0,
  );
  const disk = await fs.statfs(process.env.CHAT_UPLOAD_TMP_DIR || os.tmpdir());
  metrics.uploadStagingFreeBytes.set(Number(disk.bavail) * Number(disk.bsize));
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
    if (["failed", "uncertain"].includes(row.status))
      metrics.uploadJobFailures.inc();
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
    if (Date.now() - lastCapacitySample >= 30000) {
      lastCapacitySample = Date.now();
      await sampleUploadCapacity().catch((error) =>
        logger.warn({ err: error }, "Attachment capacity sample unavailable"),
      );
    }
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
    metrics.uploadWorkerTickFailures.inc();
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

module.exports = { startWorker, processJob, tick };
