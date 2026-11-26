export const THUMBNAIL_WIDTH = 400;
const THUMBNAIL_QUALITY = 0.8;

export interface ThumbnailResult {
  width: number;
  height: number;
  /** Absent when the image cannot be decoded here (e.g. SVG in a worker). */
  thumbnail?: Blob;
}

/** Read intrinsic size from SVG `width`/`height` attributes, falling back to `viewBox`. */
export function svgDimensions(svg: string): { width: number; height: number } {
  const tag = /<svg\b[^>]*>/i.exec(svg)?.[0] ?? "";
  const attr = (name: string) => {
    const value = new RegExp(`\\s${name}\\s*=\\s*["']\\s*([\\d.]+)(px)?\\s*["']`, "i").exec(tag);
    return value ? Number(value[1]) : 0;
  };
  const width = attr("width");
  const height = attr("height");
  if (width && height) return { width, height };
  const box = /\sviewBox\s*=\s*["']([^"']+)["']/i
    .exec(tag)?.[1]
    ?.trim()
    .split(/[\s,]+/)
    .map(Number);
  if (box?.length === 4 && box.every(Number.isFinite)) return { width: box[2]!, height: box[3]! };
  return { width: 0, height: 0 };
}

/**
 * Decode an image off the main thread and render a ~400px-wide WebP thumbnail.
 * Works in MV3 service workers (`createImageBitmap` + `OffscreenCanvas`).
 */
export async function makeThumbnail(blob: Blob): Promise<ThumbnailResult> {
  if (blob.type === "image/svg+xml") return svgDimensions(await blob.text());

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    return { width: 0, height: 0 };
  }
  try {
    const { width, height } = bitmap;
    const scale = Math.min(1, THUMBNAIL_WIDTH / width);
    const canvas = new OffscreenCanvas(
      Math.max(1, Math.round(width * scale)),
      Math.max(1, Math.round(height * scale)),
    );
    const ctx = canvas.getContext("2d");
    if (!ctx) return { width, height };
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const thumbnail = await canvas.convertToBlob({
      type: "image/webp",
      quality: THUMBNAIL_QUALITY,
    });
    return { width, height, thumbnail };
  } finally {
    bitmap.close();
  }
}
