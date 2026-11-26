import { db } from "../lib/db";
import { extensionForMime } from "../lib/media/mime";
import type { SavedItem } from "../types/vault";

async function readBlob(hash: string | undefined): Promise<Blob | undefined> {
  return hash ? (await db.blobs.get(hash))?.blob : undefined;
}

/** Re-encode any decodable image (SVG included) as PNG, the one type clipboards accept. */
async function toPng(blob: Blob): Promise<Blob> {
  if (blob.type === "image/png") return blob;
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth || 1024;
    canvas.height = img.naturalHeight || 1024;
    canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Encode failed"))), "image/png"),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Copy the item's original image (or first post attachment) to the clipboard. */
export async function copyImage(item: SavedItem): Promise<void> {
  const blob = await readBlob(
    item.primaryMediaHash ?? item.postMeta?.attachmentHashes[0] ?? item.thumbnailHash,
  );
  if (!blob) throw new Error("No local image");
  await navigator.clipboard.write([new ClipboardItem({ "image/png": toPng(blob) })]);
}

export async function copyText(text: string): Promise<void> {
  await navigator.clipboard.writeText(text);
}

function safeFileName(title: string): string {
  const printable = Array.from(title, (ch) => (ch.charCodeAt(0) < 32 ? " " : ch)).join("");
  return (
    printable
      .replace(/[\\/:*?"<>|]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 80) || "image"
  );
}

/** Hand a generated file to the browser's downloads through a temporary link. */
export function saveFile(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Save a stored blob to disk through a temporary download link. */
export async function downloadBlob(hash: string | undefined, title: string): Promise<void> {
  const blob = await readBlob(hash);
  if (!blob) throw new Error("No local file");
  const name = safeFileName(title);
  const ext = extensionForMime(blob.type);
  saveFile(blob, name.toLowerCase().endsWith(`.${ext}`) ? name : `${name}.${ext}`);
}
