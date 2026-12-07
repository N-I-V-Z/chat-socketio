const assert = require("node:assert/strict");
const test = require("node:test");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const {
  hasTrailingMoov,
  prepareVideoForUpload,
} = require("../services/videoFaststart");

function box(type, payload = Buffer.alloc(0)) {
  const bytes = Buffer.alloc(8 + payload.length);
  bytes.writeUInt32BE(bytes.length, 0);
  bytes.write(type, 4, 4, "ascii");
  payload.copy(bytes, 8);
  return bytes;
}

test("detects whether MP4 metadata follows media without reading the whole file", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "chat-faststart-test-"));
  const file = path.join(root, "video.mp4");
  try {
    await fs.writeFile(
      file,
      Buffer.concat([box("ftyp"), box("mdat", Buffer.alloc(100)), box("moov")]),
    );
    assert.equal(await hasTrailingMoov(file), true);
    await fs.writeFile(
      file,
      Buffer.concat([box("ftyp"), box("moov"), box("mdat", Buffer.alloc(100))]),
    );
    assert.equal(await hasTrailingMoov(file), false);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("prepares a trailing-moov MP4 and leaves a ready file untouched", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "chat-faststart-test-"));
  const input = path.join(root, "input.mp4");
  const output = path.join(root, "output.mp4");
  const optimized = Buffer.concat([
    box("ftyp"),
    box("moov"),
    box("mdat", Buffer.alloc(100)),
  ]);
  let remuxes = 0;
  const runFfmpeg = async (_source, destination) => {
    remuxes += 1;
    await fs.writeFile(destination, optimized);
  };
  try {
    await fs.writeFile(
      input,
      Buffer.concat([box("ftyp"), box("mdat", Buffer.alloc(100)), box("moov")]),
    );
    assert.deepEqual(await prepareVideoForUpload(input, output, runFfmpeg), {
      path: output,
      sizeBytes: optimized.length,
    });
    assert.equal(remuxes, 1);
    await fs.writeFile(input, optimized);
    assert.deepEqual(await prepareVideoForUpload(input, output, runFfmpeg), {
      path: input,
      sizeBytes: optimized.length,
    });
    assert.equal(remuxes, 1);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("reports a missing FFmpeg executable without uploading the original", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "chat-faststart-test-"));
  const input = path.join(root, "input.mp4");
  const output = path.join(root, "output.mp4");
  const oldPath = process.env.FFMPEG_PATH;
  process.env.FFMPEG_PATH = path.join(root, "missing-ffmpeg");
  try {
    await fs.writeFile(
      input,
      Buffer.concat([box("ftyp"), box("mdat", Buffer.alloc(100)), box("moov")]),
    );
    await assert.rejects(prepareVideoForUpload(input, output), {
      code: "VIDEO_PROCESSING_UNAVAILABLE",
    });
  } finally {
    if (oldPath === undefined) delete process.env.FFMPEG_PATH;
    else process.env.FFMPEG_PATH = oldPath;
    await fs.rm(root, { recursive: true, force: true });
  }
});

const ffmpegAvailable =
  spawnSync(process.env.FFMPEG_PATH || "ffmpeg", ["-version"], {
    stdio: "ignore",
    windowsHide: true,
  }).status === 0;

test(
  "remuxes a real MP4 so its metadata precedes media",
  { skip: !ffmpegAvailable },
  async () => {
    const root = await fs.mkdtemp(
      path.join(os.tmpdir(), "chat-faststart-test-"),
    );
    const input = path.join(root, "input.mp4");
    const output = path.join(root, "output.mp4");
    try {
      const generated = spawnSync(
        process.env.FFMPEG_PATH || "ffmpeg",
        [
          "-hide_banner",
          "-loglevel",
          "error",
          "-f",
          "lavfi",
          "-i",
          "color=c=black:s=16x16:r=1",
          "-t",
          "1",
          "-c:v",
          "mpeg4",
          input,
        ],
        { stdio: "ignore", windowsHide: true },
      );
      assert.equal(generated.status, 0);
      assert.equal(await hasTrailingMoov(input), true);
      const prepared = await prepareVideoForUpload(input, output);
      assert.equal(prepared.path, output);
      assert.equal(prepared.sizeBytes, (await fs.stat(output)).size);
      assert.equal(await hasTrailingMoov(output), false);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  },
);
