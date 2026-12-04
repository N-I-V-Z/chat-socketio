const { Readable } = require("node:stream");
const httpError = require("../utils/httpError");
const metrics = require("./metrics");

const THUMBNAIL_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_THUMBNAIL_CACHE_ITEMS = 100;
const MAX_CACHED_THUMBNAIL_BYTES = 1024 * 1024;
const MAX_THUMBNAIL_CACHE_BYTES = 16 * 1024 * 1024;
const thumbnailCache = new Map();
let thumbnailCacheBytes = 0;

function setImageHeaders(
  res,
  contentType,
  etag,
  cacheControl = "private, max-age=604800, immutable",
) {
  res.set({
    "Content-Type": contentType,
    "Cache-Control": cacheControl,
    "X-Content-Type-Options": "nosniff",
    ETag: etag,
  });
}

function sendCachedThumbnail(res, entry, etag) {
  setImageHeaders(res, "image/webp", etag);
  res.end(entry.bytes);
}

function saveThumbnail(cacheKey, bytes, upstreamEtag) {
  if (bytes.length > MAX_CACHED_THUMBNAIL_BYTES) return;
  thumbnailCacheBytes -= thumbnailCache.get(cacheKey)?.bytes.length || 0;
  thumbnailCache.delete(cacheKey);
  thumbnailCache.set(cacheKey, {
    bytes,
    upstreamEtag,
    checkedAt: Date.now(),
  });
  thumbnailCacheBytes += bytes.length;
  while (
    thumbnailCache.size > MAX_THUMBNAIL_CACHE_ITEMS ||
    thumbnailCacheBytes > MAX_THUMBNAIL_CACHE_BYTES
  ) {
    const oldestKey = thumbnailCache.keys().next().value;
    thumbnailCacheBytes -= thumbnailCache.get(oldestKey).bytes.length;
    thumbnailCache.delete(oldestKey);
  }
}

function configuration() {
  const {
    FILE_STORAGE_API_BASE_URL,
    FILE_STORAGE_PROJECT_ID,
    FILE_STORAGE_API_KEY,
  } = process.env;
  if (
    !FILE_STORAGE_API_BASE_URL ||
    !FILE_STORAGE_PROJECT_ID ||
    !FILE_STORAGE_API_KEY
  ) {
    throw httpError(
      503,
      "FILE_STORAGE_NOT_CONFIGURED",
      "File storage is not configured",
    );
  }
  let base;
  try {
    base = new URL(FILE_STORAGE_API_BASE_URL);
  } catch {
    throw httpError(
      503,
      "FILE_STORAGE_NOT_CONFIGURED",
      "File storage is not configured",
    );
  }
  if (
    base.protocol !== "https:" ||
    !base.pathname.endsWith("/api/v1") ||
    base.search ||
    base.hash ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      FILE_STORAGE_PROJECT_ID,
    )
  ) {
    throw httpError(
      503,
      "FILE_STORAGE_NOT_CONFIGURED",
      "File storage is not configured",
    );
  }
  return {
    root: `${base.href.replace(/\/$/, "")}/projects/${FILE_STORAGE_PROJECT_ID}/files`,
    key: FILE_STORAGE_API_KEY,
    projectId: FILE_STORAGE_PROJECT_ID,
  };
}

function storageError(status) {
  if (status === 413)
    return httpError(
      413,
      "AVATAR_TOO_LARGE",
      "Avatar exceeds the storage limit",
    );
  if (status === 422)
    return httpError(
      422,
      "AVATAR_REJECTED",
      "Avatar was rejected by file storage",
    );
  if (status === 400)
    return httpError(400, "INVALID_AVATAR", "Avatar format is invalid");
  if (status === 404)
    return httpError(404, "AVATAR_NOT_FOUND", "Avatar is unavailable");
  return httpError(
    502,
    "FILE_STORAGE_UNAVAILABLE",
    "File storage is unavailable",
  );
}

function avatarFolderName() {
  const name = process.env.FILE_STORAGE_AVATAR_FOLDER_NAME?.trim();
  if (
    !name ||
    name.length > 120 ||
    name === "." ||
    name === ".." ||
    /[\\/\p{Cc}]/u.test(name)
  ) {
    throw httpError(
      503,
      "FILE_STORAGE_NOT_CONFIGURED",
      "Avatar storage folder is not configured",
    );
  }
  return name;
}

async function uploadAvatar(bytes, contentType) {
  const { root, key, projectId } = configuration();
  const folderName = avatarFolderName();
  const form = new FormData();
  const extension = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/webp": "webp",
  }[contentType];
  form.append(
    "file",
    new Blob([bytes], { type: contentType }),
    `avatar.${extension}`,
  );
  let response;
  const started = Date.now();
  try {
    response = await fetch(root, {
      method: "POST",
      headers: {
        Authorization: `ApiKey ${key}`,
        "X-Folder-Name": encodeURIComponent(folderName),
      },
      body: form,
      redirect: "error",
      signal: AbortSignal.timeout(120000),
    });
  } catch {
    metrics.fileStorageTimeToHeaders.observe(
      { operation: "upload", status: "network_error" },
      (Date.now() - started) / 1000,
    );
    throw httpError(
      502,
      "FILE_STORAGE_UNAVAILABLE",
      "File storage is unavailable",
    );
  }
  metrics.fileStorageTimeToHeaders.observe(
    { operation: "upload", status: String(response.status) },
    (Date.now() - started) / 1000,
  );
  if (!response.ok) throw storageError(response.status);
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw storageError(502);
  }
  const file = payload?.data;
  if (
    response.status !== 201 ||
    payload.success !== true ||
    file?.status !== "ready" ||
    file.projectId?.toLowerCase() !== projectId.toLowerCase() ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      file?.folderId || "",
    ) ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      file?.id || "",
    )
  ) {
    throw storageError(502);
  }
  return file.id;
}

async function downloadAvatar(fileId, res, etag, { cacheControl } = {}) {
  const { root, key } = configuration();
  let response;
  const started = Date.now();
  try {
    response = await fetch(`${root}/${fileId}/download`, {
      headers: { Authorization: `ApiKey ${key}` },
      redirect: "error",
      signal: AbortSignal.timeout(30000),
    });
  } catch {
    metrics.fileStorageTimeToHeaders.observe(
      { operation: "download", status: "network_error" },
      (Date.now() - started) / 1000,
    );
    throw storageError(502);
  }
  metrics.fileStorageTimeToHeaders.observe(
    { operation: "download", status: String(response.status) },
    (Date.now() - started) / 1000,
  );
  if (!response.ok) throw storageError(response.status);
  const contentType = response.headers
    .get("content-type")
    ?.split(";")[0]
    .trim()
    .toLowerCase();
  if (
    !response.body ||
    !["image/png", "image/jpeg", "image/webp"].includes(contentType)
  ) {
    await response.body?.cancel();
    throw storageError(502);
  }
  setImageHeaders(res, contentType, etag, cacheControl);
  Readable.fromWeb(response.body)
    .on("error", () => res.destroy())
    .pipe(res);
}

async function downloadThumbnail(fileId, res, etag) {
  const { root, key, projectId } = configuration();
  const cacheKey = `${projectId}:${fileId}`;
  const cached = thumbnailCache.get(cacheKey);
  if (cached) {
    thumbnailCache.delete(cacheKey);
    thumbnailCache.set(cacheKey, cached);
  }
  if (cached && Date.now() - cached.checkedAt < THUMBNAIL_CACHE_TTL_MS) {
    sendCachedThumbnail(res, cached, etag);
    return;
  }

  for (let attempt = 0; attempt < 2; attempt += 1) {
    let response;
    const started = Date.now();
    try {
      response = await fetch(`${root}/${fileId}/thumbnail`, {
        headers: {
          Authorization: `ApiKey ${key}`,
          ...(cached?.upstreamEtag
            ? { "If-None-Match": cached.upstreamEtag }
            : {}),
        },
        redirect: "error",
        signal: AbortSignal.timeout(30000),
      });
    } catch {
      metrics.fileStorageTimeToHeaders.observe(
        { operation: "thumbnail", status: "network_error" },
        (Date.now() - started) / 1000,
      );
      await downloadAvatar(fileId, res, etag, {
        cacheControl: "private, no-store",
      });
      return;
    }
    metrics.fileStorageTimeToHeaders.observe(
      { operation: "thumbnail", status: String(response.status) },
      (Date.now() - started) / 1000,
    );

    if (response.status === 202) {
      await response.body?.cancel();
      if (attempt === 1) {
        await downloadAvatar(fileId, res, etag, {
          cacheControl: "private, no-store",
        });
        return;
      }
      const retryAfter = Number(response.headers.get("retry-after"));
      const delayMs = Number.isFinite(retryAfter)
        ? Math.min(Math.max(retryAfter, 0), 3) * 1000
        : 2000;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      continue;
    }

    if (response.status === 304) {
      if (!cached) throw storageError(502);
      cached.checkedAt = Date.now();
      sendCachedThumbnail(res, cached, etag);
      return;
    }

    if (response.status === 415 || response.status === 422) {
      await response.body?.cancel();
      await downloadAvatar(fileId, res, etag);
      return;
    }

    if (!response.ok) {
      if ([404, 429, 500, 502, 503, 507].includes(response.status)) {
        await response.body?.cancel();
        await downloadAvatar(fileId, res, etag, {
          cacheControl: "private, no-store",
        });
        return;
      }
      throw storageError(response.status);
    }
    const contentType = response.headers
      .get("content-type")
      ?.split(";")[0]
      .trim()
      .toLowerCase();
    if (contentType !== "image/webp" || !response.body) {
      await response.body?.cancel();
      throw storageError(502);
    }

    const contentLength = Number(response.headers.get("content-length"));
    if (contentLength > 0 && contentLength <= MAX_CACHED_THUMBNAIL_BYTES) {
      let bytes;
      try {
        bytes = Buffer.from(await response.arrayBuffer());
      } catch {
        throw storageError(502);
      }
      saveThumbnail(cacheKey, bytes, response.headers.get("etag"));
      sendCachedThumbnail(res, { bytes }, etag);
      return;
    }

    setImageHeaders(res, "image/webp", etag);
    Readable.fromWeb(response.body)
      .on("error", () => res.destroy())
      .pipe(res);
    return;
  }
}

module.exports = { uploadAvatar, downloadAvatar, downloadThumbnail };
