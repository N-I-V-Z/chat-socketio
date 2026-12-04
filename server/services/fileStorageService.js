const { Readable } = require("node:stream");
const httpError = require("../utils/httpError");
const metrics = require("./metrics");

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

async function downloadAvatar(fileId, res) {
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
  const contentType = response.headers.get("content-type");
  if (
    !response.body ||
    !["image/png", "image/jpeg", "image/webp"].includes(contentType)
  ) {
    await response.body?.cancel();
    throw storageError(502);
  }
  res.set({
    "Content-Type": contentType,
  });
  Readable.fromWeb(response.body)
    .on("error", () => res.destroy())
    .pipe(res);
}

module.exports = { uploadAvatar, downloadAvatar };
