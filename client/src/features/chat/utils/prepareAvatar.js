const MAX_AVATAR_DIMENSION = 256;

export async function prepareAvatar(file) {
  if (typeof createImageBitmap !== "function") return file;

  let image;
  try {
    image = await createImageBitmap(file);
    const scale = Math.min(
      1,
      MAX_AVATAR_DIMENSION / Math.max(image.width, image.height),
    );
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const optimized = await new Promise((resolve) =>
      canvas.toBlob(resolve, "image/webp", 0.82),
    );
    return optimized?.type === "image/webp" && optimized.size < file.size
      ? optimized
      : file;
  } catch {
    return file;
  } finally {
    image?.close();
  }
}
