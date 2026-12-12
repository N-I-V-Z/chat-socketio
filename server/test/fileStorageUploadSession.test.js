const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { uploadSession } = require("../services/fileStorageUploadSession");

const projectId = "11111111-1111-4111-8111-111111111111";
const sessionId = "22222222-2222-4222-8222-222222222222";
const fileId = "33333333-3333-4333-8333-333333333333";
const config = {
  projectRoot: `https://storage.example/api/v1/projects/${projectId}`,
  projectId,
  key: "test-secret",
  folder: "prod",
};
const envelope = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify({ success: true, data }), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
const readyFile = (size) => ({
  id: fileId,
  projectId,
  contentType: "application/pdf",
  sizeBytes: size,
  status: "ready",
  folderId: "44444444-4444-4444-8444-444444444444",
});

test("storage session sends a 50 MiB file in 13 sequential parts with digest and waits for READY", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "storage-session-"));
  const file = path.join(dir, "file.pdf");
  const size = 50 * 1024 * 1024;
  const handle = await fs.open(file, "w");
  await handle.truncate(size);
  await handle.close();
  const originalFetch = global.fetch;
  const calls = [];
  let created = false;
  global.fetch = async (url, init) => {
    const pathname = new URL(url).pathname;
    calls.push(`${init.method} ${pathname}`);
    assert.equal(init.headers.Authorization, "ApiKey test-secret");
    if (init.method === "POST" && pathname.endsWith("/upload-sessions")) {
      assert.deepEqual(JSON.parse(init.body), {
        originalName: "file.pdf",
        contentType: "application/pdf",
        sizeBytes: size,
        folderName: "prod",
      });
      return envelope(
        {
          id: sessionId,
          fileId,
          state: "uploading",
          offsetBytes: 0,
          partSizeBytes: 4194304,
          parts: [],
        },
        201,
      );
    }
    if (init.method === "PUT") {
      assert.equal(created, true);
      const number = Number(pathname.split("/").at(-1));
      const bytes = Buffer.from(await new Response(init.body).arrayBuffer());
      assert.equal(bytes.length, number === 12 ? 2097152 : 4194304);
      assert.equal(init.headers["Content-Length"], String(bytes.length));
      assert.equal(init.headers["Content-Type"], "application/octet-stream");
      assert.equal(
        init.headers["X-Content-SHA256"],
        createHash("sha256").update(bytes).digest("hex"),
      );
      return new Response(null, {
        status: 204,
        headers: {
          "Upload-Offset": String(Math.min(size, (number + 1) * 4194304)),
        },
      });
    }
    if (init.method === "POST" && pathname.endsWith("/complete"))
      return envelope({ state: "processing" }, 202, { "Retry-After": "2" });
    if (init.method === "GET")
      return envelope({
        id: sessionId,
        state: "ready",
        offsetBytes: size,
        file: readyFile(size),
      });
    throw new Error(`Unexpected request ${init.method} ${pathname}`);
  };
  try {
    const options = {
      onCreated: async (id) => {
        assert.equal(id, sessionId);
        created = true;
      },
      shouldCancel: async () => false,
    };
    const first = await uploadSession(
      file,
      "file.pdf",
      "application/pdf",
      size,
      config,
      options,
    );
    assert.equal(first.state, "processing");
    assert.equal(first.retryAfterMs, 2000);
    const result = await uploadSession(
      file,
      "file.pdf",
      "application/pdf",
      size,
      config,
      { ...options, sessionId },
    );
    assert.equal(result.state, "ready");
    assert.equal(result.file.id, fileId);
    assert.equal(calls.filter((call) => call.startsWith("PUT ")).length, 13);
  } finally {
    global.fetch = originalFetch;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("storage session reconciles a lost PUT response using offset and digest", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "storage-reconcile-"));
  const file = path.join(dir, "file.pdf");
  const bytes = Buffer.from("hello");
  await fs.writeFile(file, bytes);
  const hash = createHash("sha256").update(bytes).digest("hex");
  const originalFetch = global.fetch;
  let puts = 0;
  global.fetch = async (url, init) => {
    const pathname = new URL(url).pathname;
    if (init.method === "GET")
      return envelope({
        id: sessionId,
        state: "uploading",
        offsetBytes: 5,
        parts: [{ number: 0, sha256: hash }],
      });
    if (init.method === "PUT") {
      puts += 1;
      throw new Error("response lost");
    }
    if (pathname.endsWith("/complete"))
      return envelope({ state: "processing" }, 202);
    throw new Error("unexpected fetch");
  };
  try {
    const result = await uploadSession(
      file,
      "file.pdf",
      "application/pdf",
      5,
      config,
      {
        sessionId,
        onCreated: async () => assert.fail("must not create session"),
        shouldCancel: async () => false,
      },
    );
    assert.equal(result.state, "processing");
    assert.equal(puts, 0, "already acknowledged part is not resent");
  } finally {
    global.fetch = originalFetch;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("storage session refuses to resume when acknowledged bytes differ", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "storage-mismatch-"));
  const file = path.join(dir, "file.pdf");
  await fs.writeFile(file, "hello");
  const originalFetch = global.fetch;
  global.fetch = async () =>
    envelope({
      id: sessionId,
      state: "uploading",
      offsetBytes: 5,
      parts: [{ number: 0, sha256: "0".repeat(64) }],
    });
  try {
    await assert.rejects(
      uploadSession(file, "file.pdf", "application/pdf", 5, config, {
        sessionId,
        onCreated: async () => {},
        shouldCancel: async () => false,
      }),
      { code: "STORAGE_SESSION_INCONSISTENT" },
    );
  } finally {
    global.fetch = originalFetch;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("storage session checks GET after a PUT response is lost", async () => {
  const dir = await fs.mkdtemp(
    path.join(os.tmpdir(), "storage-lost-response-"),
  );
  const file = path.join(dir, "file.pdf");
  const bytes = Buffer.from("hello");
  await fs.writeFile(file, bytes);
  const hash = createHash("sha256").update(bytes).digest("hex");
  const originalFetch = global.fetch;
  let gets = 0;
  let puts = 0;
  global.fetch = async (url, init) => {
    if (init.method === "GET") {
      gets += 1;
      return envelope({
        id: sessionId,
        state: "uploading",
        offsetBytes: gets === 1 ? 0 : 5,
        parts: gets === 1 ? [] : [{ number: 0, sha256: hash }],
      });
    }
    if (init.method === "PUT") {
      puts += 1;
      throw new Error("lost response");
    }
    if (url.endsWith("/complete"))
      return envelope({ state: "processing" }, 202);
    throw new Error("unexpected fetch");
  };
  try {
    const result = await uploadSession(
      file,
      "file.pdf",
      "application/pdf",
      5,
      config,
      {
        sessionId,
        onCreated: async () => {},
        shouldCancel: async () => false,
      },
    );
    assert.equal(result.state, "processing");
    assert.equal(puts, 1);
    assert.equal(gets, 2);
  } finally {
    global.fetch = originalFetch;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("storage session rejects a changed staged file before sending parts", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "storage-source-size-"));
  const file = path.join(dir, "file.pdf");
  await fs.writeFile(file, "hello");
  const originalFetch = global.fetch;
  let putCalled = false;
  global.fetch = async (_url, init) => {
    if (init.method === "GET")
      return envelope({
        id: sessionId,
        state: "uploading",
        offsetBytes: 0,
        parts: [],
      });
    putCalled = true;
    throw new Error("unexpected part");
  };
  try {
    await assert.rejects(
      uploadSession(file, "file.pdf", "application/pdf", 4, config, {
        sessionId,
        onCreated: async () => {},
        shouldCancel: async () => false,
      }),
      { code: "STORAGE_SESSION_INCONSISTENT" },
    );
    assert.equal(putCalled, false);
  } finally {
    global.fetch = originalFetch;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("storage session verifies every acknowledged part after restart", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "storage-all-parts-"));
  const file = path.join(dir, "file.pdf");
  const size = 4194305;
  await fs.writeFile(
    file,
    Buffer.concat([Buffer.alloc(4194304, 1), Buffer.from([2])]),
  );
  const lastHash = createHash("sha256")
    .update(Buffer.from([2]))
    .digest("hex");
  const originalFetch = global.fetch;
  let completed = false;
  global.fetch = async (url, init) => {
    if (init.method === "GET")
      return envelope({
        id: sessionId,
        state: "uploading",
        offsetBytes: size,
        parts: [
          {
            number: 0,
            sha256: createHash("sha256")
              .update(Buffer.alloc(4194304, 9))
              .digest("hex"),
          },
          { number: 1, sha256: lastHash },
        ],
      });
    completed = true;
    throw new Error(`unexpected request ${url}`);
  };
  try {
    await assert.rejects(
      uploadSession(file, "file.pdf", "application/pdf", size, config, {
        sessionId,
        onCreated: async () => {},
        shouldCancel: async () => false,
      }),
      { code: "STORAGE_SESSION_INCONSISTENT" },
    );
    assert.equal(completed, false);
  } finally {
    global.fetch = originalFetch;
    await fs.rm(dir, { recursive: true, force: true });
  }
});
