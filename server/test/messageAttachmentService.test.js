const assert = require("node:assert/strict");
const test = require("node:test");
const { Readable, PassThrough } = require("node:stream");
const db = require("../models");
const service = require("../services/messageAttachmentService");

function replace(target, key, value) {
  const original = target[key];
  target[key] = value;
  return () => {
    target[key] = original;
  };
}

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
    conversationId: 8,
    contentType: "video/mp4",
    originalName: "clip.mp4",
    sizeBytes: 100,
  };
  let member = true;
  let active = true;
  const restores = [
    replace(db.MessageAttachment, "findByPk", async () => attachment),
    replace(db.Users, "findByPk", async () => ({
      userId: 7,
      isActive: active,
    })),
    replace(db.ConversationParticipant, "findOne", async () =>
      member ? { userId: 7 } : null,
    ),
    replace(global, "fetch", async (_url, options) => {
      assert.equal(options.headers.Range, "bytes=10-19");
      return new Response(Buffer.from("0123456789"), {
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
    const chunks = [];
    res.on("data", (chunk) => chunks.push(chunk));
    const ended = new Promise((resolve) => res.on("end", resolve));
    await service.streamContent(
      attachment,
      {
        query: {},
        get: (name) => (name === "range" ? "bytes=10-19" : undefined),
      },
      res,
    );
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
