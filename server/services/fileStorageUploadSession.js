const { createHash } = require("node:crypto");
const fs = require("node:fs/promises");
const { setTimeout: delay } = require("node:timers/promises");
const httpError = require("../utils/httpError");

const PART_SIZE = 4194304;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const retryable = () =>
  httpError(
    503,
    "STORAGE_SESSION_RETRYABLE",
    "File storage session is temporarily unavailable",
  );
const inconsistent = () =>
  httpError(
    502,
    "STORAGE_SESSION_INCONSISTENT",
    "File storage session cannot be reconciled",
  );
const sessionUrl = (config, id) =>
  `${config.projectRoot}/upload-sessions${id ? `/${id}` : ""}`;

async function request(url, config, method, body, headers = {}) {
  let response;
  try {
    response = await fetch(url, {
      method,
      headers: { Authorization: `ApiKey ${config.key}`, ...headers },
      ...(body === undefined ? {} : { body }),
      redirect: "error",
      signal: AbortSignal.timeout(120000),
    });
  } catch (error) {
    throw retryable();
  }
  if (response.status === 204) return { response, data: null };
  let payload;
  try {
    payload = await response.json();
  } catch {
    if (response.status >= 500 || response.status === 429) throw retryable();
    throw inconsistent();
  }
  if (!response.ok || payload?.success !== true) {
    if (response.status === 410)
      throw httpError(
        410,
        "STORAGE_SESSION_EXPIRED",
        "File storage session expired",
      );
    if (response.status === 413)
      throw httpError(413, "FILE_TOO_LARGE", "File exceeds storage limit");
    if ([400, 415, 422].includes(response.status))
      throw httpError(400, "FILE_REJECTED", "File storage rejected the file");
    if (response.status === 409) throw inconsistent();
    if (response.status >= 500 || response.status === 429) throw retryable();
    throw inconsistent();
  }
  return { response, data: payload.data };
}

async function getSession(config, id) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const result = await request(sessionUrl(config, id), config, "GET");
      if (result.data?.id && result.data.id !== id) throw inconsistent();
      return result.data;
    } catch (error) {
      if (error.code !== "STORAGE_SESSION_RETRYABLE" || attempt === 2)
        throw error;
      await delay(200 * (attempt + 1));
    }
  }
}

function validateReady(session, config, sizeBytes, contentType) {
  const file = session?.file;
  if (
    !file ||
    !UUID.test(file.id || "") ||
    file.status !== "ready" ||
    file.projectId?.toLowerCase() !== config.projectId.toLowerCase() ||
    Number(file.sizeBytes) !== sizeBytes ||
    file.contentType !== contentType ||
    !file.folderId
  ) {
    throw inconsistent();
  }
  return { state: "ready", file };
}

function inspect(session, config, sizeBytes, contentType) {
  if (session?.state === "ready")
    return validateReady(session, config, sizeBytes, contentType);
  if (session?.state === "failed")
    throw httpError(
      400,
      session.failureCode || "FILE_REJECTED",
      "File storage processing failed",
    );
  if (session?.state === "processing")
    return { state: "processing", retryAfterMs: 2000 };
  if (
    session?.state !== "uploading" ||
    !Number.isSafeInteger(Number(session.offsetBytes)) ||
    Number(session.offsetBytes) < 0 ||
    Number(session.offsetBytes) > sizeBytes
  )
    throw inconsistent();
  return null;
}

async function readPart(handle, number, sizeBytes) {
  const offset = number * PART_SIZE;
  const length = Math.min(PART_SIZE, sizeBytes - offset);
  const bytes = Buffer.allocUnsafe(length);
  let read = 0;
  while (read < length) {
    const result = await handle.read(bytes, read, length - read, offset + read);
    if (!result.bytesRead) throw inconsistent();
    read += result.bytesRead;
  }
  return bytes;
}

function verifyLastPart(session, number, hash) {
  const part = session.parts?.find((item) => Number(item.number) === number);
  if (!part || part.sha256 !== hash) throw inconsistent();
}

async function uploadSession(
  filePath,
  name,
  contentType,
  sizeBytes,
  config,
  options,
) {
  let id = options.sessionId;
  let session;
  if (id) session = await getSession(config, id);
  else {
    const result = await request(
      sessionUrl(config),
      config,
      "POST",
      JSON.stringify({
        originalName: name,
        contentType,
        sizeBytes,
        folderName: config.folder,
      }),
      { "Content-Type": "application/json" },
    );
    session = result.data;
    if (
      result.response.status !== 201 ||
      !UUID.test(session?.id || "") ||
      !UUID.test(session?.fileId || "") ||
      Number(session.partSizeBytes) !== PART_SIZE ||
      Number(session.offsetBytes) !== 0 ||
      session.state !== "uploading"
    )
      throw inconsistent();
    id = session.id;
    try {
      await options.onCreated(id);
    } catch {
      throw inconsistent();
    }
  }
  let outcome = inspect(session, config, sizeBytes, contentType);
  if (outcome) return outcome;
  if (await options.shouldCancel()) {
    await request(sessionUrl(config, id), config, "DELETE");
    throw httpError(409, "UPLOAD_CANCELED", "Upload was canceled");
  }
  const handle = await fs.open(filePath, "r").catch(() => {
    throw inconsistent();
  });
  try {
    if ((await handle.stat()).size !== sizeBytes) throw inconsistent();
    let offset = Number(session.offsetBytes);
    if (offset > 0) {
      const lastNumber = Math.floor((offset - 1) / PART_SIZE);
      if (offset !== Math.min(sizeBytes, (lastNumber + 1) * PART_SIZE))
        throw inconsistent();
      for (let number = 0; number <= lastNumber; number += 1) {
        const prior = await readPart(handle, number, sizeBytes);
        verifyLastPart(
          session,
          number,
          createHash("sha256").update(prior).digest("hex"),
        );
      }
    }
    while (offset < sizeBytes) {
      if (await options.shouldCancel()) {
        await request(sessionUrl(config, id), config, "DELETE");
        throw httpError(409, "UPLOAD_CANCELED", "Upload was canceled");
      }
      const number = offset / PART_SIZE;
      if (!Number.isInteger(number)) throw inconsistent();
      const bytes = await readPart(handle, number, sizeBytes);
      const hash = createHash("sha256").update(bytes).digest("hex");
      let acknowledged = false;
      for (let attempt = 0; attempt < 3 && !acknowledged; attempt += 1) {
        try {
          const result = await request(
            `${sessionUrl(config, id)}/parts/${number}`,
            config,
            "PUT",
            bytes,
            {
              "Content-Type": "application/octet-stream",
              "Content-Length": String(bytes.length),
              "X-Content-SHA256": hash,
            },
          );
          if (
            result.response.status !== 204 ||
            Number(result.response.headers.get("upload-offset")) !==
              offset + bytes.length
          )
            throw inconsistent();
          acknowledged = true;
        } catch (error) {
          if (
            ![
              "STORAGE_SESSION_RETRYABLE",
              "STORAGE_SESSION_INCONSISTENT",
            ].includes(error.code)
          )
            throw error;
          session = await getSession(config, id);
          outcome = inspect(session, config, sizeBytes, contentType);
          if (outcome) return outcome;
          const remoteOffset = Number(session.offsetBytes);
          if (remoteOffset === offset + bytes.length) {
            verifyLastPart(session, number, hash);
            acknowledged = true;
          } else if (remoteOffset !== offset) throw inconsistent();
          if (!acknowledged && attempt < 2) await delay(200 * (attempt + 1));
        }
      }
      if (!acknowledged) throw retryable();
      offset += bytes.length;
    }
  } finally {
    await handle.close();
  }
  if (await options.shouldCancel()) {
    await request(sessionUrl(config, id), config, "DELETE");
    throw httpError(409, "UPLOAD_CANCELED", "Upload was canceled");
  }
  try {
    const result = await request(
      `${sessionUrl(config, id)}/complete`,
      config,
      "POST",
      "{}",
      { "Content-Type": "application/json" },
    );
    if (result.response.status === 200)
      return validateReady(result.data, config, sizeBytes, contentType);
    if (result.response.status !== 202 || result.data?.state !== "processing")
      throw inconsistent();
    const seconds = Number(result.response.headers.get("retry-after"));
    return {
      state: "processing",
      retryAfterMs:
        Number.isFinite(seconds) && seconds >= 2
          ? Math.min(seconds * 1000, 60000)
          : 2000,
    };
  } catch (error) {
    if (error.code !== "STORAGE_SESSION_RETRYABLE") throw error;
    session = await getSession(config, id);
    outcome = inspect(session, config, sizeBytes, contentType);
    if (outcome) return outcome;
    if (Number(session.offsetBytes) !== sizeBytes) throw inconsistent();
    throw retryable();
  }
}

module.exports = { uploadSession, PART_SIZE };
