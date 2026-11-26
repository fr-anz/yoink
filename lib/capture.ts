import { classify, urlDedupeKey } from "./classifier/classify";
import { findActiveBy, hardDeleteItem, putBlobDeduped, type VaultDB } from "./db";
import { sha256Hex } from "./media/hash";
import type { ThumbnailResult } from "./media/thumbnail";
import type { CapturePayload, CaptureResult, SavedItem } from "../types/vault";

export interface CaptureDeps {
  vault: VaultDB;
  /** Fetch/decode an image source into a validated, typed Blob. */
  loadImage: (source: string, referer?: string) => Promise<Blob>;
  makeThumbnail: (blob: Blob) => Promise<ThumbnailResult>;
  now?: () => number;
  uuid?: () => string;
}

async function fileIntoCategory(
  vault: VaultDB,
  item: SavedItem,
  categoryId: string | undefined,
  now: number,
): Promise<SavedItem> {
  if (!categoryId || item.categoryIds.includes(categoryId)) return item;
  const categoryIds = [...item.categoryIds, categoryId];
  await vault.items.update(item.id, { categoryIds, updatedAt: now });
  return { ...item, categoryIds, updatedAt: now };
}

/**
 * Classify a payload, store its media locally and persist the item.
 * Duplicates (same image bytes, or same canonical URL for links/posts/videos)
 * are not stored again; the existing item is returned and, if the drop
 * targeted a category, filed into it.
 */
export async function captureItem(
  payload: CapturePayload,
  {
    vault,
    loadImage,
    makeThumbnail,
    now = Date.now,
    uuid = () => crypto.randomUUID(),
  }: CaptureDeps,
): Promise<CaptureResult> {
  try {
    const c = classify(payload);
    if (!c) return { status: "error", error: "Nothing to save in this drop" };
    const { imageSource, imageAlt, ...fields } = c;
    const ts = now();
    const item: SavedItem = {
      ...fields,
      id: uuid(),
      categoryIds: payload.targetCategoryId ? [payload.targetCategoryId] : [],
      isPinned: false,
      deletedAt: null,
      createdAt: ts,
      updatedAt: ts,
    };

    if (!imageSource) {
      const key = urlDedupeKey(item.type, item.url);
      const existing = key ? await findActiveBy(vault, "url", key) : undefined;
      if (existing) {
        return {
          status: "duplicate",
          item: await fileIntoCategory(vault, existing, payload.targetCategoryId, ts),
        };
      }
      await vault.items.add(item);
      return { status: "saved", item };
    }

    const image = await loadImage(imageSource, payload.pageUrl);
    const hash = await sha256Hex(await image.arrayBuffer());
    const existing = await findActiveBy(vault, "primaryMediaHash", hash);
    if (existing) {
      return {
        status: "duplicate",
        item: await fileIntoCategory(vault, existing, payload.targetCategoryId, ts),
      };
    }

    const { width, height, thumbnail } = await makeThumbnail(image);
    const thumbHash = thumbnail ? await sha256Hex(await thumbnail.arrayBuffer()) : undefined;
    item.primaryMediaHash = hash;
    item.thumbnailHash = thumbHash;
    item.imageMeta = {
      width,
      height,
      mimeType: image.type,
      sizeBytes: image.size,
      altText: imageAlt,
    };

    await vault.transaction("rw", vault.items, vault.blobs, async () => {
      await putBlobDeduped(vault, image, { hash, now: ts });
      if (thumbnail && thumbHash)
        await putBlobDeduped(vault, thumbnail, { hash: thumbHash, now: ts });
      await vault.items.add(item);
    });
    return { status: "saved", item };
  } catch (error) {
    return { status: "error", error: error instanceof Error ? error.message : String(error) };
  }
}

/** Undo a fresh capture: the item never existed, so delete it outright (no Trash). */
export async function undoCapture(vault: VaultDB, itemId: string): Promise<boolean> {
  return hardDeleteItem(vault, itemId);
}
