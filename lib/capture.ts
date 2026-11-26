import { classify, urlDedupeKey, type Classification } from "./classifier/classify";
import { findActiveBy, hardDeleteItem, storeBlobRefs, type VaultDB } from "./db";
import { sha256Hex } from "./media/hash";
import type { ThumbnailResult } from "./media/thumbnail";
import { matchingCategories } from "./rules/engine";
import type { CapturePayload, CaptureResult, SavedItem } from "../types/vault";

export interface CaptureDeps {
  vault: VaultDB;
  /** Fetch/decode an image source into a validated, typed Blob. */
  loadImage: (source: string, referer?: string) => Promise<Blob>;
  makeThumbnail: (blob: Blob) => Promise<ThumbnailResult>;
  now?: () => number;
  uuid?: () => string;
}

/** Post attachments downloaded per capture; more are rarely shown and cost storage. */
export const MAX_ATTACHMENTS = 4;

/** One blob reference to store; the same hash may appear once per item field. */
export interface PendingBlob {
  hash: string;
  blob: Blob;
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

/** Download one image and hash it; `undefined` on any failure (media is best-effort). */
export async function tryLoad(
  source: string | undefined,
  referer: string | undefined,
  loadImage: CaptureDeps["loadImage"],
): Promise<PendingBlob | undefined> {
  if (!source) return undefined;
  try {
    const blob = await loadImage(source, referer);
    return { blob, hash: await sha256Hex(await blob.arrayBuffer()) };
  } catch {
    return undefined;
  }
}

/**
 * A preview must save at least this much over the original to be stored. Small
 * images (icons, memes) re-encode to about their own size; storing both wastes space.
 */
const MAX_PREVIEW_RATIO = 0.9;

/** The preview, if it is clearly smaller than the original; otherwise `undefined`. */
export function worthwhilePreview(original: Blob, preview: Blob | undefined): Blob | undefined {
  return preview && preview.size < original.size * MAX_PREVIEW_RATIO ? preview : undefined;
}

/** WebP thumbnail of an image, or the image itself when that is not smaller or cannot be made. */
export async function thumbnailOf(
  image: PendingBlob,
  makeThumbnail: CaptureDeps["makeThumbnail"],
): Promise<PendingBlob> {
  try {
    const thumbnail = worthwhilePreview(image.blob, (await makeThumbnail(image.blob)).thumbnail);
    if (thumbnail) return { blob: thumbnail, hash: await sha256Hex(await thumbnail.arrayBuffer()) };
  } catch {
    // keep the original
  }
  return image;
}

/** Download post attachments, avatar and preview images for a non-image item. */
async function loadRemoteMedia(
  media: NonNullable<Classification["remoteMedia"]>,
  item: SavedItem,
  referer: string | undefined,
  { loadImage, makeThumbnail }: CaptureDeps,
): Promise<PendingBlob[]> {
  const pending: PendingBlob[] = [];
  const loadPreview = async () =>
    (await tryLoad(media.preview, referer, loadImage)) ??
    tryLoad(media.previewFallback, referer, loadImage);
  const [avatar, preview, ...attachments] = await Promise.all([
    tryLoad(media.avatar, referer, loadImage),
    loadPreview(),
    ...(media.attachments ?? [])
      .slice(0, MAX_ATTACHMENTS)
      .map((url) => tryLoad(url, referer, loadImage)),
  ]);
  const loaded = attachments.filter((a): a is PendingBlob => Boolean(a));
  if (item.postMeta) {
    item.postMeta.attachmentHashes = loaded.map((a) => a.hash);
    pending.push(...loaded);
    if (avatar) {
      item.postMeta.authorAvatarHash = avatar.hash;
      pending.push(avatar);
    }
  }
  const cover = loaded[0] ?? preview;
  if (cover) {
    const thumb = await thumbnailOf(cover, makeThumbnail);
    item.thumbnailHash = thumb.hash;
    pending.push(thumb);
  }
  return pending;
}

/** File the item into every category whose auto-filter rules match. Returns their names. */
async function applyRules(vault: VaultDB, item: SavedItem): Promise<string[] | undefined> {
  const matched = matchingCategories(item, await vault.categories.toArray()).filter(
    (c) => !item.categoryIds.includes(c.id),
  );
  if (!matched.length) return undefined;
  item.categoryIds = [...item.categoryIds, ...matched.map((c) => c.id)];
  return matched.map((c) => c.name);
}

/** Store blob references and the item atomically, keeping `refCount` balanced. */
async function persist(vault: VaultDB, item: SavedItem, pending: PendingBlob[], now: number) {
  await vault.transaction("rw", vault.items, vault.blobs, async () => {
    await storeBlobRefs(vault, pending, now);
    await vault.items.add(item);
  });
}

/**
 * Classify a payload, store its media locally and persist the item.
 * Duplicates (same image bytes, or same canonical URL for links/posts/videos)
 * are not stored again; the existing item is returned and, if the drop
 * targeted a category, filed into it.
 */
export async function captureItem(
  payload: CapturePayload,
  deps: CaptureDeps,
): Promise<CaptureResult> {
  const {
    vault,
    loadImage,
    makeThumbnail,
    now = Date.now,
    uuid = () => crypto.randomUUID(),
  } = deps;
  try {
    const c = classify(payload);
    if (!c) return { status: "error", error: "Nothing to save in this drop" };
    const { imageSource, imageAlt, remoteMedia, ...fields } = c;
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
      const pending = remoteMedia
        ? await loadRemoteMedia(remoteMedia, item, payload.pageUrl, deps)
        : [];
      const autoCategories = await applyRules(vault, item);
      await persist(vault, item, pending, ts);
      return { status: "saved", item, autoCategories };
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

    const { width, height, thumbnail: made } = await makeThumbnail(image);
    // No preview for small images: cards fall back to the original.
    const thumbnail = worthwhilePreview(image, made);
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
    const pending: PendingBlob[] = [{ blob: image, hash }];
    if (thumbnail && thumbHash) pending.push({ blob: thumbnail, hash: thumbHash });
    const autoCategories = await applyRules(vault, item);
    await persist(vault, item, pending, ts);
    return { status: "saved", item, autoCategories };
  } catch (error) {
    return { status: "error", error: error instanceof Error ? error.message : String(error) };
  }
}

/** Undo a fresh capture: the item never existed, so delete it outright (no Trash). */
export async function undoCapture(vault: VaultDB, itemId: string): Promise<boolean> {
  return hardDeleteItem(vault, itemId);
}
