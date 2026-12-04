import { prepareAvatar } from "./prepareAvatar";

test("shrinks a large avatar before upload when WebP is smaller", async () => {
  const originalCreateImageBitmap = global.createImageBitmap;
  const originalGetContext = HTMLCanvasElement.prototype.getContext;
  const originalToBlob = HTMLCanvasElement.prototype.toBlob;
  const close = jest.fn();
  const drawImage = jest.fn();
  global.createImageBitmap = jest.fn(async () => ({
    width: 1200,
    height: 600,
    close,
  }));
  HTMLCanvasElement.prototype.getContext = jest.fn(() => ({ drawImage }));
  HTMLCanvasElement.prototype.toBlob = jest.fn((callback) => {
    callback(new Blob(["small"], { type: "image/webp" }));
  });

  try {
    const file = new File(["a much larger original image"], "avatar.png", {
      type: "image/png",
    });
    const result = await prepareAvatar(file);
    expect(result.type).toBe("image/webp");
    expect(result.size).toBeLessThan(file.size);
    const canvas = HTMLCanvasElement.prototype.toBlob.mock.instances[0];
    expect(canvas.width).toBe(256);
    expect(canvas.height).toBe(128);
    expect(drawImage).toHaveBeenCalled();
    expect(close).toHaveBeenCalled();
  } finally {
    global.createImageBitmap = originalCreateImageBitmap;
    HTMLCanvasElement.prototype.getContext = originalGetContext;
    HTMLCanvasElement.prototype.toBlob = originalToBlob;
  }
});
