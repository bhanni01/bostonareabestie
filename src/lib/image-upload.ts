// Browser-side image shrinking for the face check. Vercel refuses request bodies over 4.5 MB and
// phone photos are often bigger, so every image is redrawn on a canvas at most `maxSide` pixels on
// its longest side and sent as base64 JPEG. Redrawing also drops EXIF (location, camera) before
// anything leaves the phone. Client only: needs document, canvas and createImageBitmap or Image.

/** Decodes a picked file, applying its EXIF rotation. */
async function decode(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; done: () => void }> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    return { source: bitmap, width: bitmap.width, height: bitmap.height, done: () => bitmap.close() };
  } catch {
    // Older Safari: no createImageBitmap options. An <img> applies EXIF rotation by default.
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
    } catch (err) {
      URL.revokeObjectURL(url);
      throw err;
    }
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, done: () => URL.revokeObjectURL(url) };
  }
}

/** Draws `source` scaled so its longest side is at most `maxSide`, onto a fresh canvas. */
export function drawScaled(source: CanvasImageSource, width: number, height: number, maxSide: number): HTMLCanvasElement {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas unavailable");
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export async function canvasToJpegBase64(canvas: HTMLCanvasElement, quality = 0.85): Promise<string> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  if (!blob) throw new Error("could not encode jpeg");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  // Chunked so a large photo doesn't overflow the argument list.
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** A picked photo as base64 JPEG, at most `maxSide` px. Throws if the browser can't decode it. */
export async function fileToJpegBase64(file: Blob, maxSide: number): Promise<string> {
  const decoded = await decode(file);
  try {
    return await canvasToJpegBase64(drawScaled(decoded.source, decoded.width, decoded.height, maxSide));
  } finally {
    decoded.done();
  }
}
