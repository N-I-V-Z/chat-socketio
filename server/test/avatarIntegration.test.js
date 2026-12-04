const assert = require("node:assert/strict");
const test = require("node:test");
const { PassThrough } = require("node:stream");
const db = require("../models");
const cacheService = require("../services/cacheService");
const userService = require("../services/userService");
const fileStorageService = require("../services/fileStorageService");

test("avatar upload saves the ready file ID and private download streams its bytes", async () => {
  const projectId = "11111111-1111-4111-8111-111111111111";
  const fileId = "22222222-2222-4222-8222-222222222222";
  const folderId = "33333333-3333-4333-8333-333333333333";
  const originalFetch = global.fetch;
  const originalDateNow = Date.now;
  const originalFindByPk = db.Users.findByPk;
  const originalInvalidate = cacheService.invalidate;
  const previous = Object.fromEntries(
    [
      "FILE_STORAGE_API_BASE_URL",
      "FILE_STORAGE_PROJECT_ID",
      "FILE_STORAGE_API_KEY",
      "FILE_STORAGE_AVATAR_FOLDER_NAME",
    ].map((key) => [key, process.env[key]]),
  );
  process.env.FILE_STORAGE_API_BASE_URL = "https://storage.example.com/api/v1";
  process.env.FILE_STORAGE_PROJECT_ID = projectId;
  process.env.FILE_STORAGE_API_KEY = "secret-test-key";
  process.env.FILE_STORAGE_AVATAR_FOLDER_NAME = "  ảnh dev  ";
  const user = {
    userId: 7,
    userName: "member",
    role: "user",
    avatarFileId: null,
    async update(values) {
      Object.assign(this, values);
    },
  };
  const requests = [];
  global.fetch = async (url, options) => {
    requests.push({ url, options });
    assert.equal(options.headers.Authorization, "ApiKey secret-test-key");
    assert.equal(options.redirect, "error");
    if (options.method === "POST") {
      assert.equal(
        options.headers["X-Folder-Name"],
        encodeURIComponent("ảnh dev"),
      );
      const parts = options.body.getAll("file");
      assert.equal(parts.length, 1);
      assert.equal(parts[0].type, "image/png");
      return new Response(
        JSON.stringify({
          success: true,
          data: { id: fileId, folderId, projectId, status: "ready" },
        }),
        {
          status: 201,
          headers: { "Content-Type": "application/json" },
        },
      );
    }
    if (options.headers["If-None-Match"]) {
      assert.equal(options.headers["If-None-Match"], '"thumbnail-etag"');
      return new Response(null, { status: 304 });
    }
    return new Response(Buffer.from("thumbnail bytes"), {
      headers: {
        "Content-Type": "image/webp",
        "Content-Length": "15",
        ETag: '"thumbnail-etag"',
      },
    });
  };
  db.Users.findByPk = async () => user;
  cacheService.invalidate = async () => true;

  try {
    delete process.env.FILE_STORAGE_AVATAR_FOLDER_NAME;
    await assert.rejects(
      fileStorageService.uploadAvatar(Buffer.from("image bytes"), "image/png"),
      { code: "FILE_STORAGE_NOT_CONFIGURED" },
    );
    process.env.FILE_STORAGE_AVATAR_FOLDER_NAME = "../prod";
    await assert.rejects(
      fileStorageService.uploadAvatar(Buffer.from("image bytes"), "image/png"),
      { code: "FILE_STORAGE_NOT_CONFIGURED" },
    );
    assert.equal(requests.length, 0);
    process.env.FILE_STORAGE_AVATAR_FOLDER_NAME = "  ảnh dev  ";
    const saved = await userService.updateAvatar(
      7,
      Buffer.from("image bytes"),
      "image/png",
    );
    assert.equal(saved.avatarFileId, fileId);
    const response = new PassThrough();
    const headers = {};
    response.set = (values) => Object.assign(headers, values);
    const chunks = [];
    response.on("data", (chunk) => chunks.push(chunk));
    const ended = new Promise((resolve) => response.on("end", resolve));
    await userService.streamAvatar(7, response);
    await ended;
    assert.equal(Buffer.concat(chunks).toString(), "thumbnail bytes");
    assert.equal(headers["Content-Type"], "image/webp");
    assert.equal(
      headers["Cache-Control"],
      "private, max-age=604800, immutable",
    );
    assert.equal(headers.ETag, `"${fileId}"`);
    assert.equal(
      requests[0].url,
      `https://storage.example.com/api/v1/projects/${projectId}/files`,
    );
    assert.equal(
      requests[1].url,
      `https://storage.example.com/api/v1/projects/${projectId}/files/${fileId}/thumbnail`,
    );
    const conditionalResponse = {
      headers: {},
      set(values) {
        Object.assign(this.headers, values);
      },
      status(code) {
        this.statusCode = code;
        return this;
      },
      end() {
        this.ended = true;
      },
    };
    await userService.streamAvatar(7, conditionalResponse, `"${fileId}"`);
    assert.equal(conditionalResponse.statusCode, 304);
    assert.equal(conditionalResponse.ended, true);
    assert.equal(requests.length, 2);

    Date.now = () => originalDateNow() + 5 * 60 * 1000 + 1;
    const revalidated = new PassThrough();
    revalidated.set = () => {};
    const revalidatedChunks = [];
    revalidated.on("data", (chunk) => revalidatedChunks.push(chunk));
    const revalidatedEnd = new Promise((resolve) =>
      revalidated.on("end", resolve),
    );
    await userService.streamAvatar(7, revalidated);
    await revalidatedEnd;
    assert.equal(
      Buffer.concat(revalidatedChunks).toString(),
      "thumbnail bytes",
    );
    assert.equal(requests.length, 3);
  } finally {
    Date.now = originalDateNow;
    global.fetch = originalFetch;
    db.Users.findByPk = originalFindByPk;
    cacheService.invalidate = originalInvalidate;
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("thumbnail download waits for a processing image and retries once", async () => {
  const originalFetch = global.fetch;
  const previous = Object.fromEntries(
    [
      "FILE_STORAGE_API_BASE_URL",
      "FILE_STORAGE_PROJECT_ID",
      "FILE_STORAGE_API_KEY",
    ].map((key) => [key, process.env[key]]),
  );
  process.env.FILE_STORAGE_API_BASE_URL = "https://storage.example.com/api/v1";
  process.env.FILE_STORAGE_PROJECT_ID = "11111111-1111-4111-8111-111111111111";
  process.env.FILE_STORAGE_API_KEY = "secret-test-key";
  let requests = 0;
  global.fetch = async (url, options) => {
    requests += 1;
    assert.match(url, /\/thumbnail$/);
    assert.equal(options.headers.Authorization, "ApiKey secret-test-key");
    if (requests === 1) {
      return new Response(null, {
        status: 202,
        headers: { "Retry-After": "0" },
      });
    }
    return new Response(Buffer.from("ready"), {
      headers: { "Content-Type": "image/webp", "Content-Length": "5" },
    });
  };

  try {
    const response = new PassThrough();
    const headers = {};
    response.set = (values) => Object.assign(headers, values);
    const chunks = [];
    response.on("data", (chunk) => chunks.push(chunk));
    const ended = new Promise((resolve) => response.on("end", resolve));
    await fileStorageService.downloadThumbnail(
      "44444444-4444-4444-8444-444444444444",
      response,
      '"file-id"',
    );
    await ended;
    assert.equal(requests, 2);
    assert.equal(Buffer.concat(chunks).toString(), "ready");
    assert.equal(headers["Content-Type"], "image/webp");
  } finally {
    global.fetch = originalFetch;
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("processing thumbnails fall back to the original without long-lived caching", async () => {
  const originalFetch = global.fetch;
  const previous = Object.fromEntries(
    [
      "FILE_STORAGE_API_BASE_URL",
      "FILE_STORAGE_PROJECT_ID",
      "FILE_STORAGE_API_KEY",
    ].map((key) => [key, process.env[key]]),
  );
  process.env.FILE_STORAGE_API_BASE_URL = "https://storage.example.com/api/v1";
  process.env.FILE_STORAGE_PROJECT_ID = "11111111-1111-4111-8111-111111111111";
  process.env.FILE_STORAGE_API_KEY = "secret-test-key";
  const requests = [];
  global.fetch = async (url) => {
    requests.push(url);
    if (url.endsWith("/thumbnail")) {
      return new Response(null, {
        status: 202,
        headers: { "Retry-After": "0" },
      });
    }
    return new Response(Buffer.from("original"), {
      headers: { "Content-Type": "image/png" },
    });
  };

  try {
    const response = new PassThrough();
    const headers = {};
    response.set = (values) => Object.assign(headers, values);
    const chunks = [];
    response.on("data", (chunk) => chunks.push(chunk));
    const ended = new Promise((resolve) => response.on("end", resolve));
    await fileStorageService.downloadThumbnail(
      "55555555-5555-4555-8555-555555555555",
      response,
      '"file-id"',
    );
    await ended;
    assert.equal(requests.length, 3);
    assert.match(requests[2], /\/download$/);
    assert.equal(Buffer.concat(chunks).toString(), "original");
    assert.equal(headers["Cache-Control"], "private, no-store");
  } finally {
    global.fetch = originalFetch;
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("an undecodable thumbnail falls back to the private original image", async () => {
  const originalFetch = global.fetch;
  const previous = Object.fromEntries(
    [
      "FILE_STORAGE_API_BASE_URL",
      "FILE_STORAGE_PROJECT_ID",
      "FILE_STORAGE_API_KEY",
    ].map((key) => [key, process.env[key]]),
  );
  process.env.FILE_STORAGE_API_BASE_URL = "https://storage.example.com/api/v1";
  process.env.FILE_STORAGE_PROJECT_ID = "11111111-1111-4111-8111-111111111111";
  process.env.FILE_STORAGE_API_KEY = "secret-test-key";
  const paths = [];
  global.fetch = async (url) => {
    paths.push(url);
    if (url.endsWith("/thumbnail")) return new Response(null, { status: 422 });
    return new Response(Buffer.from("original"), {
      headers: { "Content-Type": "image/png" },
    });
  };

  try {
    const response = new PassThrough();
    const headers = {};
    response.set = (values) => Object.assign(headers, values);
    const chunks = [];
    response.on("data", (chunk) => chunks.push(chunk));
    const ended = new Promise((resolve) => response.on("end", resolve));
    await fileStorageService.downloadThumbnail(
      "66666666-6666-4666-8666-666666666666",
      response,
      '"file-id"',
    );
    await ended;
    assert.equal(Buffer.concat(chunks).toString(), "original");
    assert.equal(headers["Content-Type"], "image/png");
    assert.equal(paths.length, 2);
    assert.match(paths[1], /\/download$/);
  } finally {
    global.fetch = originalFetch;
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("a thumbnail network failure falls back to the original image", async () => {
  const originalFetch = global.fetch;
  const previous = Object.fromEntries(
    [
      "FILE_STORAGE_API_BASE_URL",
      "FILE_STORAGE_PROJECT_ID",
      "FILE_STORAGE_API_KEY",
    ].map((key) => [key, process.env[key]]),
  );
  process.env.FILE_STORAGE_API_BASE_URL = "https://storage.example.com/api/v1";
  process.env.FILE_STORAGE_PROJECT_ID = "11111111-1111-4111-8111-111111111111";
  process.env.FILE_STORAGE_API_KEY = "secret-test-key";
  let requests = 0;
  global.fetch = async (url) => {
    requests += 1;
    if (url.endsWith("/thumbnail"))
      throw new Error("temporary network failure");
    return new Response(Buffer.from("original"), {
      headers: { "Content-Type": "image/png; charset=binary" },
    });
  };

  try {
    const response = new PassThrough();
    const headers = {};
    response.set = (values) => Object.assign(headers, values);
    const chunks = [];
    response.on("data", (chunk) => chunks.push(chunk));
    const ended = new Promise((resolve) => response.on("end", resolve));
    await fileStorageService.downloadThumbnail(
      "77777777-7777-4777-8777-777777777777",
      response,
      '"file-id"',
    );
    await ended;
    assert.equal(requests, 2);
    assert.equal(Buffer.concat(chunks).toString(), "original");
    assert.equal(headers["Content-Type"], "image/png");
    assert.equal(headers["Cache-Control"], "private, no-store");
  } finally {
    global.fetch = originalFetch;
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
