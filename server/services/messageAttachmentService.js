const { randomUUID } = require("node:crypto");
const { createReadStream, createWriteStream } = require("node:fs");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { Readable, Transform, pipeline } = require("node:stream");
const { promisify } = require("node:util");
const { Op } = require("sequelize");
const jwt = require("jsonwebtoken");
const db = require("../models");
const httpError = require("../utils/httpError");
const friendshipService = require("./friendshipService");
const logger = require("./logger");
const metrics = require("./metrics");
const videoFaststart = require("./videoFaststart");

const pipe = promisify(pipeline);
const MAX_BYTES = 512 * 1024 * 1024;
const ONE_SHOT_MAX_BYTES = 30 * 1024 * 1024;
const ALLOWED_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "application/pdf",
  "video/mp4",
  "application/zip",
]);
const MAX_ACTIVE_UPLOADS = 2;
let activeUploads = 0;
const FILE_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_FILE_CACHE_ITEMS = 100;
const MAX_FILE_CACHE_BYTES = 16 * 1024 * 1024;
const MAX_CACHED_FILE_BYTES = 1024 * 1024;
const RETRYABLE_READ_ERROR_CODES = new Set([
  "ECONNRESET",
  "UND_ERR_SOCKET",
  "EPIPE",
  "ETIMEDOUT",
  "EAI_AGAIN",
]);
const fileCache = new Map();
let fileCacheBytes = 0;

function cachedFile(key) {
  const entry = fileCache.get(key);
  if (entry) {
    fileCache.delete(key);
    fileCache.set(key, entry);
  }
  return entry;
}

function saveFile(key, bytes, upstreamEtag) {
  if (bytes.length > MAX_CACHED_FILE_BYTES) return;
  fileCacheBytes -= fileCache.get(key)?.bytes.length || 0;
  fileCache.delete(key);
  fileCache.set(key, { bytes, upstreamEtag, checkedAt: Date.now() });
  fileCacheBytes += bytes.length;
  while (
    fileCache.size > MAX_FILE_CACHE_ITEMS ||
    fileCacheBytes > MAX_FILE_CACHE_BYTES
  ) {
    const oldest = fileCache.keys().next().value;
    fileCacheBytes -= fileCache.get(oldest).bytes.length;
    fileCache.delete(oldest);
  }
}

function storageConfig() {
  const base = process.env.FILE_STORAGE_API_BASE_URL;
  const projectId = process.env.FILE_STORAGE_PROJECT_ID;
  const key = process.env.FILE_STORAGE_API_KEY;
  const folder = process.env.FILE_STORAGE_FOLDER_NAME?.trim();
  let parsedBase;
  try {
    parsedBase = new URL(base);
  } catch {
    parsedBase = null;
  }
  if (
    !base ||
    !projectId ||
    !key ||
    !folder ||
    parsedBase?.protocol !== "https:" ||
    !parsedBase.pathname.replace(/\/$/, "").endsWith("/api/v1") ||
    parsedBase.search ||
    parsedBase.hash ||
    parsedBase.username ||
    parsedBase.password ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      projectId,
    ) ||
    folder.length > 120 ||
    folder === "." ||
    folder === ".." ||
    /[\\/\p{Cc}]/u.test(folder)
  ) {
    throw httpError(
      503,
      "FILE_STORAGE_NOT_CONFIGURED",
      "File storage is not configured",
    );
  }
  return {
    projectRoot: `${base.replace(/\/$/, "")}/projects/${projectId}`,
    root: `${base.replace(/\/$/, "")}/projects/${projectId}/files`,
    key,
    folder,
    projectId,
  };
}

async function requireParticipant(conversationId, userId) {
  const conversation = await db.Conversation.findByPk(conversationId, {
    attributes: ["conversationKind"],
  });
  if (conversation?.conversationKind === "group") {
    const group = await db.Group.findOne({
      where: { conversationId },
      attributes: ["groupId"],
    });
    if (!group)
      throw httpError(404, "CONVERSATION_NOT_FOUND", "Conversation not found");
    await requireGroupMember(group.groupId, userId);
    return;
  }
  await friendshipService.requireConversationFriendship(conversationId, userId);
  const row = await db.ConversationParticipant.findOne({
    where: { conversationId, userId },
    attributes: ["userId"],
  });
  if (!row)
    throw httpError(404, "CONVERSATION_NOT_FOUND", "Conversation not found");
}

async function requireGroupMember(groupId, userId) {
  const membership = await db.GroupMember.findOne({
    where: { groupId, userId, leftAt: null },
    attributes: ["joinedAfterMessageId"],
  });
  if (!membership)
    throw httpError(404, "CONVERSATION_NOT_FOUND", "Conversation not found");
  return membership;
}

function parseName(value) {
  let name;
  try {
    name = decodeURIComponent(value || "");
  } catch {
    name = "";
  }
  name = path.basename(name.replace(/\\/g, "/")).trim();
  if (!name || name.length > 255 || /[\p{Cc}]/u.test(name))
    throw httpError(400, "INVALID_FILE_NAME", "Invalid file name");
  return name;
}

async function storageErrorCode(response) {
  if (
    !/(?:application\/json|\+json)(?:\s*;|$)/i.test(
      response.headers.get("content-type") || "",
    )
  )
    return undefined;
  const length = Number(response.headers.get("content-length"));
  if (length > 8192 || !response.body) return undefined;
  const reader = response.body.getReader();
  const chunks = [];
  let bytes = 0;
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    void reader.cancel().catch(() => {});
  }, 1500);
  timer.unref?.();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (timedOut) return undefined;
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 8192) return undefined;
      chunks.push(Buffer.from(value));
    }
    const code = JSON.parse(Buffer.concat(chunks).toString("utf8"))?.error
      ?.code;
    return typeof code === "string" && /^[A-Z][A-Z0-9_]{0,79}$/.test(code)
      ? code
      : undefined;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
    void reader.cancel().catch(() => {});
  }
}

async function uploadToStorage(
  filePath,
  name,
  contentType,
  sizeBytes,
  config,
  context = {},
) {
  if (sizeBytes > ONE_SHOT_MAX_BYTES)
    throw httpError(
      413,
      "FILE_TOO_LARGE",
      "Use attachment upload sessions for files over 30 MiB",
    );
  const startedAt = Date.now();
  let streamedFileBytes = 0;
  const diagnostic = (stage, details = {}) =>
    logger.warn(
      {
        operation: "attachment-upload",
        uploadId: context.uploadId,
        stage,
        elapsedMs: Date.now() - startedAt,
        streamedFileBytes,
        ...details,
      },
      "File storage upload failed",
    );
  const boundary = `chat-${randomUUID()}`;
  const safeName = name.replace(/["\r\n]/g, "_");
  const prefix = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${safeName}"\r\nContent-Type: ${contentType}\r\n\r\n`,
  );
  const suffix = Buffer.from(`\r\n--${boundary}--\r\n`);
  async function* body() {
    yield prefix;
    for await (const chunk of createReadStream(filePath)) {
      streamedFileBytes += chunk.length;
      yield chunk;
    }
    yield suffix;
  }
  let response;
  try {
    response = await fetch(config.root, {
      method: "POST",
      headers: {
        Authorization: `ApiKey ${config.key}`,
        "X-Folder-Name": encodeURIComponent(config.folder),
        "Content-Type": `multipart/form-data; boundary=${boundary}`,
        "Content-Length": String(prefix.length + sizeBytes + suffix.length),
      },
      body: Readable.from(body()),
      duplex: "half",
      redirect: "error",
      signal: AbortSignal.timeout(60 * 60 * 1000),
    });
  } catch (error) {
    diagnostic("transport", {
      causeCode: error.cause?.code || error.code || error.name || "unknown",
    });
    throw httpError(
      502,
      "FILE_STORAGE_UNAVAILABLE",
      "File storage upload failed",
    );
  }
  if (!response.ok) {
    const upstreamErrorCode = await storageErrorCode(response);
    diagnostic("upstream-response", {
      upstreamStatus: response.status,
      upstreamRequestId: response.headers.get("x-request-id") || undefined,
      upstreamErrorCode,
    });
    if (response.status === 413)
      throw httpError(413, "FILE_TOO_LARGE", "File exceeds storage limit");
    if ([400, 415, 422].includes(response.status))
      throw httpError(400, "FILE_REJECTED", "File storage rejected the file");
    throw httpError(
      502,
      "FILE_STORAGE_UNAVAILABLE",
      "File storage upload failed",
    );
  }
  let payload;
  try {
    payload = await response.json();
  } catch {
    diagnostic("invalid-json", { upstreamStatus: response.status });
    throw httpError(
      502,
      "FILE_STORAGE_UNAVAILABLE",
      "Invalid file storage response",
    );
  }
  const file = payload?.data;
  if (
    response.status !== 201 ||
    payload.success !== true ||
    file?.status !== "ready" ||
    file?.projectId?.toLowerCase() !== config.projectId.toLowerCase() ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      file?.id || "",
    ) ||
    Number(file.sizeBytes) !== sizeBytes ||
    file.contentType !== contentType ||
    !file.folderId
  ) {
    diagnostic("invalid-response", {
      upstreamStatus: response.status,
      fileStatus: typeof file?.status === "string" ? file.status : undefined,
      hasFileId: Boolean(file?.id),
      hasFolderId: Boolean(file?.folderId),
      sizeMatches: Number(file?.sizeBytes) === sizeBytes,
      contentTypeMatches: file?.contentType === contentType,
      projectMatches:
        file?.projectId?.toLowerCase() === config.projectId.toLowerCase(),
    });
    throw httpError(
      502,
      "FILE_STORAGE_UNAVAILABLE",
      "Invalid file storage response",
    );
  }
  return file;
}

async function upload(conversationId, userId, req) {
  await requireParticipant(conversationId, userId);
  const pendingCount = await db.MessageAttachment.count({
    where: {
      uploaderId: userId,
      MessageId: null,
      cleanupState: "pending",
      expiresAt: { [Op.gt]: new Date() },
    },
  });
  const conversationPendingCount = await db.MessageAttachment.count({
    where: {
      uploaderId: userId,
      conversationId,
      MessageId: null,
      cleanupState: "pending",
      expiresAt: { [Op.gt]: new Date() },
    },
  });
  if (pendingCount >= 20 || conversationPendingCount >= 5)
    throw httpError(
      429,
      "PENDING_FILE_LIMIT",
      "Send or remove pending files before uploading more",
    );
  const config = storageConfig();
  const contentType = req.get("content-type")?.split(";")[0].toLowerCase();
  if (!ALLOWED_TYPES.has(contentType))
    throw httpError(415, "UNSUPPORTED_FILE_TYPE", "Unsupported file type");
  const name = parseName(req.get("x-file-name"));
  const declaredSize =
    req.get("content-length") === undefined
      ? null
      : Number(req.get("content-length"));
  if (
    declaredSize !== null &&
    (!Number.isSafeInteger(declaredSize) ||
      declaredSize < 1 ||
      declaredSize > ONE_SHOT_MAX_BYTES)
  )
    throw httpError(
      413,
      "FILE_TOO_LARGE",
      "Use attachment upload sessions for files over 30 MiB",
    );
  if (activeUploads >= MAX_ACTIVE_UPLOADS)
    throw httpError(429, "UPLOAD_BUSY", "Too many uploads; try again shortly");
  activeUploads += 1;
  const tempRoot = process.env.CHAT_UPLOAD_TMP_DIR || os.tmpdir();
  const tempPath = path.join(tempRoot, `chat-upload-${randomUUID()}`);
  const optimizedPath = path.join(tempRoot, `chat-upload-${randomUUID()}`);
  let sizeBytes = 0;
  try {
    await fs.mkdir(tempRoot, { recursive: true });
    await pipe(
      req,
      new Transform({
        transform(chunk, _encoding, callback) {
          sizeBytes += chunk.length;
          callback(
            sizeBytes <= ONE_SHOT_MAX_BYTES
              ? null
              : httpError(
                  413,
                  "FILE_TOO_LARGE",
                  "Use attachment upload sessions for files over 30 MiB",
                ),
            chunk,
          );
        },
      }),
      createWriteStream(tempPath, { flags: "wx", mode: 0o600 }),
    );
    if (sizeBytes < 1 || (declaredSize !== null && sizeBytes !== declaredSize))
      throw httpError(400, "INVALID_FILE", "File size does not match request");
    const uploadFile =
      contentType === "video/mp4"
        ? await videoFaststart.prepareVideoForUpload(tempPath, optimizedPath)
        : { path: tempPath, sizeBytes };
    const file = await uploadToStorage(
      uploadFile.path,
      name,
      contentType,
      uploadFile.sizeBytes,
      config,
    );
    let attachment;
    try {
      attachment = await db.MessageAttachment.create({
        attachmentId: randomUUID(),
        fileId: file.id,
        conversationId,
        uploaderId: userId,
        originalName: name,
        contentType,
        sizeBytes: uploadFile.sizeBytes,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        cleanupState: "pending",
      });
    } catch (error) {
      if (process.env.FILE_STORAGE_CLEANUP_API_KEY) {
        try {
          await purge(file.id);
        } catch (cleanupError) {
          logger.error(
            { err: cleanupError, fileId: file.id },
            "Uploaded file needs cleanup after database failure",
          );
        }
      }
      throw error;
    }
    return publicAttachment(attachment);
  } finally {
    activeUploads -= 1;
    await Promise.all([
      fs.rm(tempPath, { force: true }).catch(() => {}),
      fs.rm(optimizedPath, { force: true }).catch(() => {}),
    ]);
  }
}

function publicAttachment(row) {
  const data = typeof row.get === "function" ? row.get({ plain: true }) : row;
  return {
    attachmentId: data.attachmentId,
    originalName: data.originalName,
    contentType: data.contentType,
    sizeBytes: Number(data.sizeBytes),
    position: data.position,
  };
}

async function attachmentsForMessages(messageIds) {
  if (!messageIds.length) return new Map();
  const rows = await db.MessageAttachment.findAll({
    where: { MessageId: messageIds, cleanupState: "attached" },
    order: [["position", "ASC"]],
  });
  const byId = new Map();
  for (const row of rows) {
    const key = String(row.MessageId);
    if (!byId.has(key)) byId.set(key, []);
    byId.get(key).push(publicAttachment(row));
  }
  return byId;
}

function ticketSecret() {
  const value = process.env.CHAT_FILE_TICKET_SECRET;
  if (!value || value.length < 32)
    throw httpError(
      503,
      "FILE_TICKET_NOT_CONFIGURED",
      "File access is not configured",
    );
  return value;
}

async function getAuthorizedAttachment(attachmentId, userId) {
  const attachment = await db.MessageAttachment.findByPk(attachmentId);
  if (
    !attachment ||
    !attachment.MessageId ||
    attachment.cleanupState !== "attached"
  )
    throw httpError(404, "ATTACHMENT_NOT_FOUND", "File not found");
  await requireParticipant(attachment.conversationId, userId);
  const message = await db.Message.findByPk(attachment.MessageId, {
    attributes: ["MessageId", "deletedAt"],
  });
  if (!message || message.deletedAt)
    throw httpError(404, "ATTACHMENT_NOT_FOUND", "File not found");
  const conversation = await db.Conversation.findByPk(
    attachment.conversationId,
    { attributes: ["conversationKind"] },
  );
  if (conversation?.conversationKind === "group") {
    const group = await db.Group.findOne({
      where: { conversationId: attachment.conversationId },
      attributes: ["groupId"],
    });
    const membership = group
      ? await requireGroupMember(group.groupId, userId)
      : null;
    if (
      !membership ||
      Number(message.MessageId) <= Number(membership.joinedAfterMessageId)
    )
      throw httpError(404, "ATTACHMENT_NOT_FOUND", "File not found");
  }
  return attachment;
}

async function issueTicket(attachmentId, userId) {
  await getAuthorizedAttachment(attachmentId, userId);
  const ticket = jwt.sign(
    { attachmentId, userId, purpose: "chat-file" },
    ticketSecret(),
    { expiresIn: "10m", audience: "chat-file" },
  );
  return { ticket, expiresInSeconds: 600 };
}

async function resolveTicket(attachmentId, ticket) {
  let claims;
  try {
    claims = jwt.verify(ticket, ticketSecret(), {
      audience: "chat-file",
      algorithms: ["HS256"],
    });
  } catch {
    throw httpError(401, "INVALID_FILE_TICKET", "File access expired");
  }
  if (claims.purpose !== "chat-file" || claims.attachmentId !== attachmentId)
    throw httpError(401, "INVALID_FILE_TICKET", "File access expired");
  const user = await db.Users.findByPk(claims.userId, {
    attributes: ["userId", "isActive"],
  });
  if (!user || user.isActive === false)
    throw httpError(401, "INVALID_FILE_TICKET", "File access expired");
  return getAuthorizedAttachment(attachmentId, claims.userId);
}

async function streamContent(attachment, req, res) {
  const config = storageConfig();
  const preview = req.query.preview === "1";
  const isImage = attachment.contentType.startsWith("image/");
  const useThumbnail = preview && isImage;
  const range = req.get("range");
  if (range && !/^bytes=(\d+-\d*|-\d+)$/.test(range))
    throw httpError(416, "INVALID_RANGE", "Invalid byte range");
  const fileName = encodeURIComponent(attachment.originalName);
  const baseHeaders = {
    "Content-Type": useThumbnail ? "image/webp" : attachment.contentType,
    "Content-Disposition": `${preview ? "inline" : "attachment"}; filename*=UTF-8''${fileName}`,
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    ...(attachment.contentType === "video/mp4"
      ? { "X-Accel-Buffering": "no" }
      : {}),
  };
  const cacheKey =
    useThumbnail || (!range && attachment.sizeBytes <= MAX_CACHED_FILE_BYTES)
      ? `${config.projectId}:${attachment.fileId}:${useThumbnail ? "thumbnail" : "original"}`
      : null;
  const cached = cacheKey ? cachedFile(cacheKey) : null;
  if (cached && Date.now() - cached.checkedAt < FILE_CACHE_TTL_MS) {
    return res
      .status(200)
      .set({ ...baseHeaders, "Content-Length": String(cached.bytes.length) })
      .end(cached.bytes);
  }
  const url = `${config.root}/${attachment.fileId}/${useThumbnail ? "thumbnail" : "download"}`;
  const headers = { Authorization: `ApiKey ${config.key}` };
  if (cached?.upstreamEtag) headers["If-None-Match"] = cached.upstreamEtag;
  if (range && !useThumbnail) headers.Range = range;
  if (req.get("if-range") && range) headers["If-Range"] = req.get("if-range");
  let upstream;
  const operation = useThumbnail
    ? "attachment-thumbnail"
    : "attachment-download";
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const started = Date.now();
    try {
      upstream = await fetch(url, {
        headers,
        redirect: "error",
        signal: AbortSignal.timeout(30 * 60 * 1000),
      });
      metrics.fileStorageTimeToHeaders.observe(
        { operation, status: String(upstream.status) },
        (Date.now() - started) / 1000,
      );
      break;
    } catch (error) {
      const causeCode = error.cause?.code || error.code || "unknown";
      const retrying =
        attempt === 1 && RETRYABLE_READ_ERROR_CODES.has(causeCode);
      metrics.fileStorageTimeToHeaders.observe(
        { operation, status: "network_error" },
        (Date.now() - started) / 1000,
      );
      logger.warn(
        { requestId: req.requestId, operation, causeCode, attempt, retrying },
        "File storage read failed",
      );
      if (!retrying)
        throw httpError(
          502,
          "FILE_STORAGE_UNAVAILABLE",
          "File storage is unavailable",
        );
      await delay(200);
    }
  }
  if (useThumbnail && [202, 503].includes(upstream.status)) {
    const retryAfter = upstream.status === 202 ? "2" : "30";
    await upstream.body?.cancel();
    return res
      .status(503)
      .set({ "Retry-After": retryAfter, "Cache-Control": "private, no-store" })
      .end();
  }
  if (cacheKey && upstream.status === 304) {
    if (!cached)
      throw httpError(
        502,
        "FILE_STORAGE_UNAVAILABLE",
        "File storage is unavailable",
      );
    cached.checkedAt = Date.now();
    return res
      .status(200)
      .set({ ...baseHeaders, "Content-Length": String(cached.bytes.length) })
      .end(cached.bytes);
  }
  if (upstream.status === 416) {
    res.set({
      "Content-Range":
        upstream.headers.get("content-range") ||
        `bytes */${attachment.sizeBytes}`,
      "Cache-Control": "private, no-store",
    });
    return res.status(416).end();
  }
  if (![200, 206].includes(upstream.status) || !upstream.body)
    throw httpError(
      502,
      "FILE_STORAGE_UNAVAILABLE",
      "File storage is unavailable",
    );
  res.status(upstream.status).set({
    ...baseHeaders,
    ...(upstream.headers.get("content-length")
      ? { "Content-Length": upstream.headers.get("content-length") }
      : {}),
    ...(upstream.headers.get("content-range")
      ? { "Content-Range": upstream.headers.get("content-range") }
      : {}),
    ...(upstream.headers.get("accept-ranges")
      ? { "Accept-Ranges": upstream.headers.get("accept-ranges") }
      : {}),
  });
  if (attachment.contentType === "video/mp4") res.flushHeaders?.();
  const source = Readable.fromWeb(upstream.body).on("error", () =>
    res.destroy(),
  );
  if (!cacheKey || upstream.status !== 200) return source.pipe(res);
  let chunks = [];
  let total = 0;
  const collector = new Transform({
    transform(chunk, _encoding, callback) {
      if (chunks) {
        total += chunk.length;
        if (total <= MAX_CACHED_FILE_BYTES) chunks.push(chunk);
        else chunks = null;
      }
      callback(null, chunk);
    },
    final(callback) {
      if (chunks)
        saveFile(cacheKey, Buffer.concat(chunks), upstream.headers.get("etag"));
      callback();
    },
  });
  return source
    .pipe(collector)
    .on("error", () => res.destroy())
    .pipe(res);
}

async function purge(fileId) {
  const config = storageConfig();
  const key = process.env.FILE_STORAGE_CLEANUP_API_KEY;
  if (!key)
    throw httpError(
      503,
      "FILE_STORAGE_NOT_CONFIGURED",
      "File cleanup is not configured",
    );
  for (const url of [
    `${config.root}/${fileId}`,
    `${config.root.replace(/\/files$/, "")}/trash/${fileId}`,
  ]) {
    const response = await fetch(url, {
      method: "DELETE",
      headers: { Authorization: `ApiKey ${key}` },
      redirect: "error",
      signal: AbortSignal.timeout(30000),
    });
    if (response.status !== 204)
      throw new Error(`Cleanup returned ${response.status}`);
  }
  return true;
}

async function discard(attachmentId, userId) {
  if (!process.env.FILE_STORAGE_CLEANUP_API_KEY)
    throw httpError(
      503,
      "FILE_STORAGE_NOT_CONFIGURED",
      "File cleanup is not configured",
    );
  const row = await db.MessageAttachment.findOne({
    where: {
      attachmentId,
      uploaderId: userId,
      MessageId: null,
      cleanupState: "pending",
    },
  });
  if (!row) throw httpError(404, "ATTACHMENT_NOT_FOUND", "File not found");
  const [claimed] = await db.MessageAttachment.update(
    { cleanupState: "cleaning" },
    {
      where: {
        attachmentId,
        uploaderId: userId,
        MessageId: null,
        cleanupState: "pending",
      },
    },
  );
  if (!claimed)
    throw httpError(409, "ATTACHMENT_UNAVAILABLE", "File is unavailable");
  try {
    await purge(row.fileId);
    await db.MessageAttachment.destroy({
      where: { attachmentId, MessageId: null, cleanupState: "cleaning" },
    });
  } catch (error) {
    await db.MessageAttachment.update(
      { cleanupState: "uncertain" },
      { where: { attachmentId, MessageId: null } },
    );
    throw error;
  }
}

async function cleanupExpired() {
  const tempRoot = process.env.CHAT_UPLOAD_TMP_DIR || os.tmpdir();
  try {
    for (const name of await fs.readdir(tempRoot)) {
      if (!/^chat-upload-[0-9a-f-]{36}$/.test(name)) continue;
      const filePath = path.join(tempRoot, name);
      const stat = await fs.stat(filePath);
      if (stat.isFile() && Date.now() - stat.mtimeMs > 4 * 60 * 60 * 1000)
        await fs.rm(filePath, { force: true });
    }
  } catch (error) {
    if (error.code !== "ENOENT")
      logger.warn({ err: error }, "Temporary upload cleanup failed");
  }
  if (!process.env.FILE_STORAGE_CLEANUP_API_KEY) return;
  const rows = await db.MessageAttachment.findAll({
    where: {
      MessageId: null,
      cleanupState: "pending",
      expiresAt: { [Op.lt]: new Date() },
    },
    limit: 20,
  });
  for (const row of rows) {
    const [claimed] = await db.MessageAttachment.update(
      { cleanupState: "cleaning" },
      {
        where: {
          attachmentId: row.attachmentId,
          MessageId: null,
          cleanupState: "pending",
        },
      },
    );
    if (!claimed) continue;
    try {
      await purge(row.fileId);
      await db.MessageAttachment.destroy({
        where: {
          attachmentId: row.attachmentId,
          MessageId: null,
          cleanupState: "cleaning",
        },
      });
    } catch (error) {
      logger.error(
        { err: error, attachmentId: row.attachmentId },
        "Attachment cleanup needs review",
      );
      await db.MessageAttachment.update(
        { cleanupState: "uncertain" },
        { where: { attachmentId: row.attachmentId, MessageId: null } },
      );
    }
  }
  await db.MessageAttachment.update(
    { cleanupState: "revoked" },
    {
      where: {
        MessageId: { [Op.ne]: null },
        cleanupState: "cleaning",
        updatedAt: { [Op.lt]: new Date(Date.now() - 10 * 60 * 1000) },
      },
    },
  );
  const revoked = await db.MessageAttachment.findAll({
    where: { cleanupState: "revoked" },
    limit: 20,
  });
  for (const row of revoked) {
    const [claimed] = await db.MessageAttachment.update(
      { cleanupState: "cleaning" },
      { where: { attachmentId: row.attachmentId, cleanupState: "revoked" } },
    );
    if (!claimed) continue;
    try {
      await purge(row.fileId);
      await db.MessageAttachment.destroy({
        where: { attachmentId: row.attachmentId, cleanupState: "cleaning" },
      });
    } catch (error) {
      logger.error(
        { err: error, attachmentId: row.attachmentId },
        "Revoked attachment cleanup failed",
      );
      await db.MessageAttachment.update(
        { cleanupState: "revoked" },
        { where: { attachmentId: row.attachmentId, cleanupState: "cleaning" } },
      );
    }
  }
}

module.exports = {
  upload,
  discard,
  publicAttachment,
  attachmentsForMessages,
  requireParticipant,
  issueTicket,
  resolveTicket,
  streamContent,
  cleanupExpired,
  MAX_BYTES,
  ONE_SHOT_MAX_BYTES,
  ALLOWED_TYPES,
  storageConfig,
  parseName,
  uploadToStorage,
  purge,
};
