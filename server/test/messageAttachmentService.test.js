const assert = require("node:assert/strict");
const test = require("node:test");
const { Readable, PassThrough } = require("node:stream");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const db = require("../models");
db.Conversation.findByPk = async () => ({ conversationKind: "direct" });
db.UserBlock.findOne = async () => null;
const service = require("../services/messageAttachmentService");
const videoFaststart = require("../services/videoFaststart");
const logger = require("../services/logger");
db.ConversationParticipant.findAll = async (options) =>
  options.where.conversationId === 1
    ? [{ userId: 1 }, { userId: 2 }]
    : [{ userId: 7 }, { userId: 9 }];
db.Friendship.findOne = async () => ({ friendshipId: 1, status: "accepted" });

function replace(target, key, value) {
  const original = target[key];
  target[key] = value;
  return () => {
    target[key] = original;
  };
}

test("one-shot gateway limit rejects a file over 30 MiB before storage fetch", async () => {
  let called = false;
  const restore = replace(global, "fetch", async () => {
    called = true;
    throw new Error("must not fetch");
  });
  try {
    await assert.rejects(
      service.uploadToStorage(
        "missing.pdf",
        "large.pdf",
        "application/pdf",
        30 * 1024 * 1024 + 1,
        {
          root: "https://storage.example/api/v1/projects/project/files",
          key: "test-key",
          folder: "prod",
          projectId: "11111111-1111-4111-8111-111111111111",
        },
      ),
      { statusCode: 413, code: "FILE_TOO_LARGE" },
    );
    assert.equal(called, false);
  } finally {
    restore();
  }
});

test("one-shot gateway limit rejects a legacy request over 30 MiB from Content-Length", async () => {
  const keys = [
    "FILE_STORAGE_API_BASE_URL",
    "FILE_STORAGE_PROJECT_ID",
    "FILE_STORAGE_API_KEY",
    "FILE_STORAGE_FOLDER_NAME",
  ];
  const previous = Object.fromEntries(
    keys.map((key) => [key, process.env[key]]),
  );
  process.env.FILE_STORAGE_API_BASE_URL = "https://storage.example/api/v1";
  process.env.FILE_STORAGE_PROJECT_ID = "11111111-1111-4111-8111-111111111111";
  process.env.FILE_STORAGE_API_KEY = "test-key";
  process.env.FILE_STORAGE_FOLDER_NAME = "prod";
  const restores = [
    replace(db.ConversationParticipant, "findOne", async () => ({ userId: 1 })),
    replace(db.MessageAttachment, "count", async () => 0),
    replace(global, "fetch", async () =>
      assert.fail("oversized legacy upload reached storage"),
    ),
  ];
  const req = Readable.from([]);
  req.get = (name) =>
    ({
      "content-type": "application/pdf",
      "content-length": String(30 * 1024 * 1024 + 1),
      "x-file-name": "large.pdf",
    })[name.toLowerCase()];
  try {
    await assert.rejects(service.upload(1, 1, req), {
      statusCode: 413,
      code: "FILE_TOO_LARGE",
    });
  } finally {
    restores.reverse().forEach((restore) => restore());
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});

test("storage upload logs a safe transport diagnostic for an ambiguous failure", async () => {
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "storage-diagnostic-test-"),
  );
  const filePath = path.join(root, "file.pdf");
  await fs.writeFile(filePath, "pdf-bytes");
  const logs = [];
  const restores = [
    replace(logger, "warn", (fields, message) =>
      logs.push({ fields, message }),
    ),
    replace(global, "fetch", async () => {
      throw Object.assign(new Error("fetch failed"), {
        cause: { code: "ECONNRESET" },
      });
    }),
  ];
  try {
    await assert.rejects(
      service.uploadToStorage(
        filePath,
        "file.pdf",
        "application/pdf",
        9,
        {
          root: "https://storage.example.com/api/v1/projects/project/files",
          key: "secret-test-key",
          folder: "prod",
          projectId: "11111111-1111-4111-8111-111111111111",
        },
        { uploadId: "22222222-2222-4222-8222-222222222222" },
      ),
      { code: "FILE_STORAGE_UNAVAILABLE" },
    );
    assert.equal(logs.length, 1);
    assert.equal(
      logs[0].fields.uploadId,
      "22222222-2222-4222-8222-222222222222",
    );
    assert.equal(logs[0].fields.stage, "transport");
    assert.equal(logs[0].fields.causeCode, "ECONNRESET");
    assert.doesNotMatch(JSON.stringify(logs), /secret-test-key/);
  } finally {
    restores.reverse().forEach((restore) => restore());
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("storage upload logs upstream HTTP status without logging response body", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "storage-status-test-"));
  const filePath = path.join(root, "file.pdf");
  await fs.writeFile(filePath, "pdf-bytes");
  const logs = [];
  const upstreamBody = JSON.stringify({
    success: false,
    error: {
      code: "STORAGE_PROCESSING_UNAVAILABLE",
      message: "private upstream details",
    },
  });
  const restores = [
    replace(logger, "warn", (fields, message) =>
      logs.push({ fields, message }),
    ),
    replace(
      global,
      "fetch",
      async () =>
        new Response(upstreamBody, {
          status: 503,
          headers: {
            "x-request-id": "storage-request-123",
            "content-type": "application/json",
            "content-length": String(Buffer.byteLength(upstreamBody)),
          },
        }),
    ),
  ];
  try {
    await assert.rejects(
      service.uploadToStorage(
        filePath,
        "file.pdf",
        "application/pdf",
        9,
        {
          root: "https://storage.example.com/api/v1/projects/project/files",
          key: "secret-test-key",
          folder: "prod",
          projectId: "11111111-1111-4111-8111-111111111111",
        },
        { uploadId: "22222222-2222-4222-8222-222222222222" },
      ),
      { code: "FILE_STORAGE_UNAVAILABLE" },
    );
    assert.equal(logs.length, 1);
    assert.equal(logs[0].fields.stage, "upstream-response");
    assert.equal(logs[0].fields.upstreamStatus, 503);
    assert.equal(
      logs[0].fields.upstreamErrorCode,
      "STORAGE_PROCESSING_UNAVAILABLE",
    );
    assert.equal(logs[0].fields.upstreamRequestId, "storage-request-123");
    assert.doesNotMatch(
      JSON.stringify(logs),
      /secret-test-key|private upstream details/,
    );
  } finally {
    restores.reverse().forEach((restore) => restore());
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("uploads one bounded file to the configured folder and persists only its metadata", async () => {
  const keys = [
    "FILE_STORAGE_API_BASE_URL",
    "FILE_STORAGE_PROJECT_ID",
    "FILE_STORAGE_API_KEY",
    "FILE_STORAGE_FOLDER_NAME",
  ];
  const previous = Object.fromEntries(
    keys.map((key) => [key, process.env[key]]),
  );
  const projectId = "11111111-1111-4111-8111-111111111111";
  const fileId = "22222222-2222-4222-8222-222222222222";
  process.env.FILE_STORAGE_API_BASE_URL = "https://storage.example.com/api/v1";
  process.env.FILE_STORAGE_PROJECT_ID = projectId;
  process.env.FILE_STORAGE_API_KEY = "test-key";
  process.env.FILE_STORAGE_FOLDER_NAME = "dev";
  const restores = [
    replace(db.ConversationParticipant, "findOne", async () => ({ userId: 7 })),
    replace(db.MessageAttachment, "count", async () => 0),
    replace(db.MessageAttachment, "create", async (values) => values),
    replace(global, "fetch", async (url, options) => {
      assert.equal(
        url,
        `https://storage.example.com/api/v1/projects/${projectId}/files`,
      );
      assert.equal(options.headers.Authorization, "ApiKey test-key");
      assert.equal(options.headers["X-Folder-Name"], "dev");
      const chunks = [];
      for await (const chunk of options.body) chunks.push(chunk);
      const body = Buffer.concat(chunks);
      assert.match(body.toString(), /name="file"; filename="report.pdf"/);
      assert.ok(body.includes(Buffer.from("pdf-bytes")));
      assert.equal(Number(options.headers["Content-Length"]), body.length);
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            id: fileId,
            projectId,
            status: "ready",
            folderId: "33333333-3333-4333-8333-333333333333",
            originalName: "report.pdf",
            contentType: "application/pdf",
            sizeBytes: 9,
          },
        }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      );
    }),
  ];
  const req = Readable.from([Buffer.from("pdf-bytes")]);
  req.get = (name) =>
    ({
      "content-type": "application/pdf",
      "content-length": "9",
      "x-file-name": "report.pdf",
    })[name.toLowerCase()];
  try {
    const uploaded = await service.upload(8, 7, req);
    assert.equal(uploaded.originalName, "report.pdf");
    assert.equal(uploaded.sizeBytes, 9);
    assert.ok(uploaded.attachmentId);
    assert.equal(uploaded.fileId, undefined);
  } finally {
    restores.reverse().forEach((restore) => restore());
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});

test("uploads the faststart MP4 and removes both temporary copies", async () => {
  const keys = [
    "FILE_STORAGE_API_BASE_URL",
    "FILE_STORAGE_PROJECT_ID",
    "FILE_STORAGE_API_KEY",
    "FILE_STORAGE_FOLDER_NAME",
  ];
  const previous = Object.fromEntries(
    keys.map((key) => [key, process.env[key]]),
  );
  const projectId = "11111111-1111-4111-8111-111111111111";
  process.env.FILE_STORAGE_API_BASE_URL = "https://storage.example.com/api/v1";
  process.env.FILE_STORAGE_PROJECT_ID = projectId;
  process.env.FILE_STORAGE_API_KEY = "test-key";
  process.env.FILE_STORAGE_FOLDER_NAME = "dev";
  const paths = [];
  const optimized = Buffer.from("optimized!");
  const restores = [
    replace(db.ConversationParticipant, "findOne", async () => ({ userId: 7 })),
    replace(db.MessageAttachment, "count", async () => 0),
    replace(db.MessageAttachment, "create", async (values) => values),
    replace(videoFaststart, "prepareVideoForUpload", async (input, output) => {
      paths.push(input, output);
      assert.equal((await fs.readFile(input)).toString(), "source-video");
      await fs.writeFile(output, optimized);
      return { path: output, sizeBytes: optimized.length };
    }),
    replace(global, "fetch", async (_url, options) => {
      const chunks = [];
      for await (const chunk of options.body) chunks.push(chunk);
      const body = Buffer.concat(chunks);
      assert.ok(body.includes(optimized));
      assert.ok(!body.includes(Buffer.from("source-video")));
      assert.equal(Number(options.headers["Content-Length"]), body.length);
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            id: "22222222-2222-4222-8222-222222222222",
            projectId,
            status: "ready",
            folderId: "33333333-3333-4333-8333-333333333333",
            contentType: "video/mp4",
            sizeBytes: optimized.length,
          },
        }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      );
    }),
  ];
  const req = Readable.from([Buffer.from("source-video")]);
  req.get = (name) =>
    ({
      "content-type": "video/mp4",
      "content-length": "12",
      "x-file-name": "clip.mp4",
    })[name.toLowerCase()];
  try {
    const uploaded = await service.upload(8, 7, req);
    assert.equal(uploaded.sizeBytes, optimized.length);
    assert.equal(paths.length, 2);
    for (const filePath of paths)
      await assert.rejects(fs.stat(filePath), { code: "ENOENT" });
  } finally {
    restores.reverse().forEach((restore) => restore());
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});

test("rejects an invalid MP4 without uploading or leaving temporary files", async () => {
  const keys = [
    "FILE_STORAGE_API_BASE_URL",
    "FILE_STORAGE_PROJECT_ID",
    "FILE_STORAGE_API_KEY",
    "FILE_STORAGE_FOLDER_NAME",
    "CHAT_UPLOAD_TMP_DIR",
  ];
  const previous = Object.fromEntries(
    keys.map((key) => [key, process.env[key]]),
  );
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "chat-video-test-"));
  process.env.FILE_STORAGE_API_BASE_URL = "https://storage.example.com/api/v1";
  process.env.FILE_STORAGE_PROJECT_ID = "11111111-1111-4111-8111-111111111111";
  process.env.FILE_STORAGE_API_KEY = "test-key";
  process.env.FILE_STORAGE_FOLDER_NAME = "dev";
  process.env.CHAT_UPLOAD_TMP_DIR = tempRoot;
  const restores = [
    replace(db.ConversationParticipant, "findOne", async () => ({ userId: 7 })),
    replace(db.MessageAttachment, "count", async () => 0),
    replace(global, "fetch", async () => {
      throw new Error("Invalid video must not reach storage");
    }),
  ];
  const req = Readable.from([Buffer.from("not-an-mp4")]);
  req.get = (name) =>
    ({
      "content-type": "video/mp4",
      "content-length": "10",
      "x-file-name": "bad.mp4",
    })[name.toLowerCase()];
  try {
    await assert.rejects(service.upload(8, 7, req), {
      code: "INVALID_VIDEO",
    });
    assert.deepEqual(await fs.readdir(tempRoot), []);
  } finally {
    restores.reverse().forEach((restore) => restore());
    await fs.rm(tempRoot, { recursive: true, force: true });
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});

test("rejects a sixth pending file before accepting the request body", async () => {
  const restores = [
    replace(db.ConversationParticipant, "findOne", async () => ({ userId: 7 })),
    replace(db.MessageAttachment, "count", async ({ where }) =>
      where.conversationId ? 5 : 5,
    ),
  ];
  const req = Readable.from([Buffer.from("data")]);
  req.get = () => undefined;
  try {
    await assert.rejects(service.upload(8, 7, req), {
      code: "PENDING_FILE_LIMIT",
    });
  } finally {
    restores.reverse().forEach((restore) => restore());
  }
});

test("ticketed file streaming preserves byte range and denies nonmembers", async () => {
  const previous = Object.fromEntries(
    [
      "CHAT_FILE_TICKET_SECRET",
      "FILE_STORAGE_API_BASE_URL",
      "FILE_STORAGE_PROJECT_ID",
      "FILE_STORAGE_API_KEY",
      "FILE_STORAGE_FOLDER_NAME",
    ].map((key) => [key, process.env[key]]),
  );
  process.env.CHAT_FILE_TICKET_SECRET =
    "test-secret-with-at-least-thirty-two-characters";
  process.env.FILE_STORAGE_API_BASE_URL = "https://storage.example.com/api/v1";
  process.env.FILE_STORAGE_PROJECT_ID = "11111111-1111-4111-8111-111111111111";
  process.env.FILE_STORAGE_API_KEY = "test-key";
  process.env.FILE_STORAGE_FOLDER_NAME = "dev";
  const attachmentId = "44444444-4444-4444-8444-444444444444";
  const attachment = {
    attachmentId,
    fileId: "22222222-2222-4222-8222-222222222222",
    MessageId: 9,
    cleanupState: "attached",
    conversationId: 8,
    contentType: "video/mp4",
    originalName: "clip.mp4",
    sizeBytes: 100,
  };
  let member = true;
  let active = true;
  let completeUpstream;
  let fetchAttempts = 0;
  const restores = [
    replace(db.MessageAttachment, "findByPk", async () => attachment),
    replace(db.Message, "findByPk", async () => ({ deletedAt: null })),
    replace(db.Users, "findByPk", async () => ({
      userId: 7,
      isActive: active,
    })),
    replace(db.ConversationParticipant, "findOne", async () =>
      member ? { userId: 7 } : null,
    ),
    replace(global, "fetch", async (_url, options) => {
      assert.equal(options.headers.Range, "bytes=10-19");
      fetchAttempts += 1;
      if (fetchAttempts === 1) {
        const error = new TypeError("fetch failed");
        error.cause = Object.assign(new Error("socket closed"), {
          code: "ECONNRESET",
        });
        throw error;
      }
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(Buffer.from("01234"));
          completeUpstream = () => {
            controller.enqueue(Buffer.from("56789"));
            controller.close();
          };
        },
      });
      return new Response(body, {
        status: 206,
        headers: {
          "Content-Range": "bytes 10-19/100",
          "Content-Length": "10",
          "Accept-Ranges": "bytes",
        },
      });
    }),
  ];
  try {
    const { ticket } = await service.issueTicket(attachmentId, 7);
    assert.equal(
      (await service.resolveTicket(attachmentId, ticket)).fileId,
      attachment.fileId,
    );
    const res = new PassThrough();
    res.status = function (code) {
      this.statusCode = code;
      return this;
    };
    res.set = function (headers) {
      this.headers = headers;
      return this;
    };
    res.flushHeaders = function () {
      this.flushedHeaders = true;
    };
    const chunks = [];
    res.on("data", (chunk) => chunks.push(chunk));
    const firstChunk = new Promise((resolve) => res.once("data", resolve));
    const ended = new Promise((resolve) => res.on("end", resolve));
    await service.streamContent(
      attachment,
      {
        query: {},
        get: (name) => (name === "range" ? "bytes=10-19" : undefined),
      },
      res,
    );
    assert.equal(fetchAttempts, 2);
    assert.equal(res.headers["X-Accel-Buffering"], "no");
    assert.equal(res.flushedHeaders, true);
    assert.equal((await firstChunk).toString(), "01234");
    assert.equal(res.writableEnded, false);
    completeUpstream();
    await ended;
    assert.equal(res.statusCode, 206);
    assert.equal(res.headers["Content-Range"], "bytes 10-19/100");
    assert.equal(Buffer.concat(chunks).toString(), "0123456789");
    member = false;
    await assert.rejects(service.resolveTicket(attachmentId, ticket), {
      code: "CONVERSATION_NOT_FOUND",
    });
    member = true;
    active = false;
    await assert.rejects(service.resolveTicket(attachmentId, ticket), {
      code: "INVALID_FILE_TICKET",
    });
  } finally {
    restores.reverse().forEach((restore) => restore());
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("video download stops after one retry when storage keeps resetting connections", async () => {
  const keys = [
    "FILE_STORAGE_API_BASE_URL",
    "FILE_STORAGE_PROJECT_ID",
    "FILE_STORAGE_API_KEY",
    "FILE_STORAGE_FOLDER_NAME",
  ];
  const previous = Object.fromEntries(
    keys.map((key) => [key, process.env[key]]),
  );
  process.env.FILE_STORAGE_API_BASE_URL = "https://storage.example.com/api/v1";
  process.env.FILE_STORAGE_PROJECT_ID = "11111111-1111-4111-8111-111111111111";
  process.env.FILE_STORAGE_API_KEY = "test-key";
  process.env.FILE_STORAGE_FOLDER_NAME = "dev";
  let attempts = 0;
  const warnings = [];
  const logger = require("../services/logger");
  const restores = [
    replace(global, "fetch", async () => {
      attempts += 1;
      const error = new TypeError("fetch failed");
      error.cause = Object.assign(new Error("socket closed"), {
        code: "ECONNRESET",
      });
      throw error;
    }),
    replace(logger, "warn", (details) => warnings.push(details)),
  ];
  try {
    await assert.rejects(
      service.streamContent(
        {
          fileId: "22222222-2222-4222-8222-222222222222",
          contentType: "video/mp4",
          originalName: "clip.mp4",
          sizeBytes: 100,
        },
        {
          requestId: "download-test",
          query: { preview: "1" },
          get: (name) => (name === "range" ? "bytes=0-" : undefined),
        },
        new PassThrough(),
      ),
      { statusCode: 502, code: "FILE_STORAGE_UNAVAILABLE" },
    );
    assert.equal(attempts, 2);
    assert.deepEqual(
      warnings.map(({ requestId, causeCode, retrying }) => ({
        requestId,
        causeCode,
        retrying,
      })),
      [
        { requestId: "download-test", causeCode: "ECONNRESET", retrying: true },
        {
          requestId: "download-test",
          causeCode: "ECONNRESET",
          retrying: false,
        },
      ],
    );
  } finally {
    restores.reverse().forEach((restore) => restore());
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("discard purges only an unattached file owned by the caller", async () => {
  const previous = Object.fromEntries(
    [
      "FILE_STORAGE_API_BASE_URL",
      "FILE_STORAGE_PROJECT_ID",
      "FILE_STORAGE_API_KEY",
      "FILE_STORAGE_FOLDER_NAME",
      "FILE_STORAGE_CLEANUP_API_KEY",
    ].map((key) => [key, process.env[key]]),
  );
  process.env.FILE_STORAGE_API_BASE_URL = "https://storage.example.com/api/v1";
  process.env.FILE_STORAGE_PROJECT_ID = "11111111-1111-4111-8111-111111111111";
  process.env.FILE_STORAGE_API_KEY = "read-write-key";
  process.env.FILE_STORAGE_FOLDER_NAME = "dev";
  process.env.FILE_STORAGE_CLEANUP_API_KEY = "delete-key";
  const fileId = "22222222-2222-4222-8222-222222222222";
  const calls = [];
  const restores = [
    replace(db.MessageAttachment, "findOne", async ({ where }) => {
      assert.equal(where.uploaderId, 7);
      assert.equal(where.MessageId, null);
      return { fileId };
    }),
    replace(db.MessageAttachment, "update", async () => [1]),
    replace(db.MessageAttachment, "destroy", async () => 1),
    replace(global, "fetch", async (url, options) => {
      calls.push(url);
      assert.equal(options.headers.Authorization, "ApiKey delete-key");
      return new Response(null, { status: 204 });
    }),
  ];
  try {
    await service.discard("44444444-4444-4444-8444-444444444444", 7);
    assert.deepEqual(calls, [
      `https://storage.example.com/api/v1/projects/11111111-1111-4111-8111-111111111111/files/${fileId}`,
      `https://storage.example.com/api/v1/projects/11111111-1111-4111-8111-111111111111/trash/${fileId}`,
    ]);
  } finally {
    restores.reverse().forEach((restore) => restore());
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("pending thumbnail returns a retry response without downloading a large original", async () => {
  const previous = Object.fromEntries(
    [
      "FILE_STORAGE_API_BASE_URL",
      "FILE_STORAGE_PROJECT_ID",
      "FILE_STORAGE_API_KEY",
      "FILE_STORAGE_FOLDER_NAME",
    ].map((key) => [key, process.env[key]]),
  );
  process.env.FILE_STORAGE_API_BASE_URL = "https://storage.example.com/api/v1";
  process.env.FILE_STORAGE_PROJECT_ID = "11111111-1111-4111-8111-111111111111";
  process.env.FILE_STORAGE_API_KEY = "test-key";
  process.env.FILE_STORAGE_FOLDER_NAME = "dev";
  let requests = 0;
  const restore = replace(global, "fetch", async (url) => {
    requests += 1;
    assert.match(url, /\/thumbnail$/);
    return new Response(null, { status: 202, headers: { "Retry-After": "2" } });
  });
  const res = {
    status(code) {
      this.statusCode = code;
      return this;
    },
    set(headers) {
      this.headers = headers;
      return this;
    },
    end() {
      this.ended = true;
      return this;
    },
  };
  try {
    await service.streamContent(
      {
        fileId: "22222222-2222-4222-8222-222222222222",
        contentType: "image/png",
        originalName: "large.png",
        sizeBytes: 512 * 1024 * 1024,
      },
      { query: { preview: "1" }, get: () => undefined },
      res,
    );
    assert.equal(requests, 1);
    assert.equal(res.statusCode, 503);
    assert.equal(res.headers["Retry-After"], "2");
  } finally {
    restore();
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("reuses a private attachment thumbnail and revalidates it after expiry", async () => {
  const keys = [
    "FILE_STORAGE_API_BASE_URL",
    "FILE_STORAGE_PROJECT_ID",
    "FILE_STORAGE_API_KEY",
    "FILE_STORAGE_FOLDER_NAME",
  ];
  const previous = Object.fromEntries(
    keys.map((key) => [key, process.env[key]]),
  );
  process.env.FILE_STORAGE_API_BASE_URL = "https://storage.example.com/api/v1";
  process.env.FILE_STORAGE_PROJECT_ID = "11111111-1111-4111-8111-111111111111";
  process.env.FILE_STORAGE_API_KEY = "test-key";
  process.env.FILE_STORAGE_FOLDER_NAME = "dev";
  const attachment = {
    fileId: "99999999-9999-4999-8999-999999999999",
    contentType: "image/png",
    originalName: "photo.png",
    sizeBytes: 100,
  };
  const originalDateNow = Date.now;
  let requests = 0;
  const restoreFetch = replace(global, "fetch", async (_url, options) => {
    requests += 1;
    if (requests === 2) {
      assert.equal(options.headers["If-None-Match"], '"preview-etag"');
      return new Response(null, { status: 304 });
    }
    return new Response(Buffer.from("small preview"), {
      headers: {
        "Content-Type": "image/webp",
        "Content-Length": "13",
        ETag: '"preview-etag"',
      },
    });
  });
  async function preview() {
    const res = new PassThrough();
    res.status = function (code) {
      this.statusCode = code;
      return this;
    };
    res.set = function (headers) {
      this.headers = headers;
      return this;
    };
    const chunks = [];
    res.on("data", (chunk) => chunks.push(chunk));
    const ended = new Promise((resolve) => res.on("end", resolve));
    await service.streamContent(
      attachment,
      { query: { preview: "1" }, get: () => undefined },
      res,
    );
    await ended;
    return { bytes: Buffer.concat(chunks).toString(), headers: res.headers };
  }
  try {
    const first = await preview();
    const second = await preview();
    assert.equal(first.bytes, "small preview");
    assert.equal(second.bytes, "small preview");
    assert.equal(second.headers["Cache-Control"], "private, no-store");
    assert.equal(requests, 1);
    Date.now = () => originalDateNow() + 5 * 60 * 1000 + 1;
    assert.equal((await preview()).bytes, "small preview");
    assert.equal(requests, 2);
  } finally {
    Date.now = originalDateNow;
    restoreFetch();
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});

test("reuses a small private attachment download but keeps byte ranges on the upstream path", async () => {
  const keys = [
    "FILE_STORAGE_API_BASE_URL",
    "FILE_STORAGE_PROJECT_ID",
    "FILE_STORAGE_API_KEY",
    "FILE_STORAGE_FOLDER_NAME",
  ];
  const previous = Object.fromEntries(
    keys.map((key) => [key, process.env[key]]),
  );
  process.env.FILE_STORAGE_API_BASE_URL = "https://storage.example.com/api/v1";
  process.env.FILE_STORAGE_PROJECT_ID = "11111111-1111-4111-8111-111111111111";
  process.env.FILE_STORAGE_API_KEY = "test-key";
  process.env.FILE_STORAGE_FOLDER_NAME = "dev";
  const attachment = {
    fileId: "88888888-8888-4888-8888-888888888888",
    contentType: "application/pdf",
    originalName: "report.pdf",
    sizeBytes: 4,
  };
  let requests = 0;
  const restoreFetch = replace(global, "fetch", async (_url, options) => {
    requests += 1;
    if (options.headers.Range)
      return new Response(Buffer.from("pdf"), {
        status: 206,
        headers: { "Content-Range": "bytes 0-2/4" },
      });
    return new Response(Buffer.from("pdf!"), {
      headers: { "Content-Length": "4", ETag: '"pdf-etag"' },
    });
  });
  async function read(range) {
    const res = new PassThrough();
    res.status = function (code) {
      this.statusCode = code;
      return this;
    };
    res.set = function (headers) {
      this.headers = headers;
      return this;
    };
    const chunks = [];
    res.on("data", (chunk) => chunks.push(chunk));
    const ended = new Promise((resolve) => res.on("end", resolve));
    await service.streamContent(
      attachment,
      { query: {}, get: (name) => (name === "range" ? range : undefined) },
      res,
    );
    await ended;
    return { status: res.statusCode, bytes: Buffer.concat(chunks).toString() };
  }
  try {
    assert.equal((await read()).bytes, "pdf!");
    assert.equal((await read()).bytes, "pdf!");
    assert.equal(requests, 1);
    assert.deepEqual(await read("bytes=0-2"), { status: 206, bytes: "pdf" });
    assert.equal(requests, 2);
  } finally {
    restoreFetch();
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});

test("streams oversized thumbnails without keeping them in the process cache", async () => {
  const keys = [
    "FILE_STORAGE_API_BASE_URL",
    "FILE_STORAGE_PROJECT_ID",
    "FILE_STORAGE_API_KEY",
    "FILE_STORAGE_FOLDER_NAME",
  ];
  const previous = Object.fromEntries(
    keys.map((key) => [key, process.env[key]]),
  );
  process.env.FILE_STORAGE_API_BASE_URL = "https://storage.example.com/api/v1";
  process.env.FILE_STORAGE_PROJECT_ID = "11111111-1111-4111-8111-111111111111";
  process.env.FILE_STORAGE_API_KEY = "test-key";
  process.env.FILE_STORAGE_FOLDER_NAME = "dev";
  const bytes = Buffer.alloc(1024 * 1024 + 1, 65);
  let requests = 0;
  const restoreFetch = replace(global, "fetch", async () => {
    requests += 1;
    return new Response(bytes, { status: 200 });
  });
  async function preview() {
    const res = new PassThrough();
    res.status = function (code) {
      this.statusCode = code;
      return this;
    };
    res.set = function () {
      return this;
    };
    let received = 0;
    res.on("data", (chunk) => {
      received += chunk.length;
    });
    const ended = new Promise((resolve) => res.on("end", resolve));
    await service.streamContent(
      {
        fileId: "77777777-7777-4777-8777-777777777777",
        contentType: "image/png",
        originalName: "large.png",
        sizeBytes: bytes.length,
      },
      { query: { preview: "1" }, get: () => undefined },
      res,
    );
    await ended;
    return received;
  }
  try {
    assert.equal(await preview(), bytes.length);
    assert.equal(await preview(), bytes.length);
    assert.equal(requests, 2);
  } finally {
    restoreFetch();
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});
