const { spawn } = require("node:child_process");
const fs = require("node:fs/promises");
const httpError = require("../utils/httpError");

const MAX_VIDEO_BYTES = 512 * 1024 * 1024;
const FFMPEG_TIMEOUT_MS = 20 * 60 * 1000;

function invalidVideo() {
  return httpError(422, "INVALID_VIDEO", "Invalid MP4 video");
}

async function hasTrailingMoov(filePath) {
  const size = (await fs.stat(filePath)).size;
  const file = await fs.open(filePath, "r");
  let offset = 0;
  let sawMedia = false;
  try {
    while (offset < size) {
      const header = Buffer.alloc(16);
      const { bytesRead } = await file.read(header, 0, 16, offset);
      if (bytesRead < 8) throw invalidVideo();
      const type = header.toString("ascii", 4, 8);
      const shortSize = header.readUInt32BE(0);
      const headerSize = shortSize === 1 ? 16 : 8;
      if (bytesRead < headerSize) throw invalidVideo();
      const boxSize =
        shortSize === 0
          ? size - offset
          : shortSize === 1
            ? Number(header.readBigUInt64BE(8))
            : shortSize;
      if (
        !Number.isSafeInteger(boxSize) ||
        boxSize < headerSize ||
        offset + boxSize > size
      )
        throw invalidVideo();
      if (type === "moov") return sawMedia;
      if (type === "mdat") sawMedia = true;
      offset += boxSize;
    }
    throw invalidVideo();
  } finally {
    await file.close();
  }
}

async function runFfmpeg(inputPath, outputPath) {
  await fs.writeFile(outputPath, Buffer.alloc(0), {
    flag: "wx",
    mode: 0o600,
  });
  await new Promise((resolve, reject) => {
    const child = spawn(
      process.env.FFMPEG_PATH || "ffmpeg",
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-nostdin",
        "-y",
        "-i",
        inputPath,
        "-map",
        "0",
        "-c",
        "copy",
        "-movflags",
        "+faststart",
        "-f",
        "mp4",
        outputPath,
      ],
      { stdio: "ignore", windowsHide: true },
    );
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, FFMPEG_TIMEOUT_MS);
    child.once("error", () => {
      clearTimeout(timer);
      reject(
        httpError(
          503,
          "VIDEO_PROCESSING_UNAVAILABLE",
          "Video processing is unavailable",
        ),
      );
    });
    child.once("close", (code) => {
      clearTimeout(timer);
      if (timedOut)
        reject(
          httpError(
            503,
            "VIDEO_PROCESSING_TIMEOUT",
            "Video processing timed out",
          ),
        );
      else if (code !== 0) reject(invalidVideo());
      else resolve();
    });
  });
  await fs.chmod(outputPath, 0o600);
}

async function prepareVideoForUpload(inputPath, outputPath, remux = runFfmpeg) {
  const originalSize = (await fs.stat(inputPath)).size;
  if (!(await hasTrailingMoov(inputPath)))
    return { path: inputPath, sizeBytes: originalSize };
  await remux(inputPath, outputPath);
  const outputSize = (await fs.stat(outputPath)).size;
  if (outputSize < 1 || outputSize > MAX_VIDEO_BYTES)
    throw httpError(413, "FILE_TOO_LARGE", "Video exceeds storage limit");
  if (await hasTrailingMoov(outputPath)) throw invalidVideo();
  return { path: outputPath, sizeBytes: outputSize };
}

module.exports = { hasTrailingMoov, prepareVideoForUpload };
