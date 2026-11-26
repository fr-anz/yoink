import { Dexie, type EntityTable } from "dexie";

import { sha256Hex } from "./media/hash";
import type { ItemType, MediaBlob, SavedItem, UserCategory } from "../types/vault";

export class VaultDB extends Dexie {
  items!: EntityTable<SavedItem, "id">;
  blobs!: EntityTable<MediaBlob, "hash">;
  categories!: EntityTable<UserCategory, "id">;

  constructor(name = "extdrop-vault") {
    super(name);
    this.version(1).stores({
      items:
        "id, type, *categoryIds, domain, url, primaryMediaHash, isPinned, deletedAt, createdAt",
      blobs: "hash",
      categories: "id, sortOrder",
    });
  }
}

export const db = new VaultDB();

export function isActive(item: SavedItem): boolean {
  return item.deletedAt == null;
}

/**
 * Store a blob keyed by its SHA-256, or bump `refCount` if the same bytes are
 * already stored. Each call must be balanced by one `releaseBlobRef`.
 *
 * Pass a precomputed `hash` when calling inside an outer Dexie transaction:
 * awaiting `crypto.subtle` there would auto-commit the IndexedDB transaction.
 */
export async function putBlobDeduped(
  vault: VaultDB,
  blob: Blob,
  { hash: knownHash, now = Date.now() }: { hash?: string; now?: number } = {},
): Promise<{ hash: string; existed: boolean }> {
  const hash = knownHash ?? (await sha256Hex(await blob.arrayBuffer()));
  return vault.transaction("rw", vault.blobs, async () => {
    const existing = await vault.blobs.get(hash);
    if (existing) {
      await vault.blobs.update(hash, { refCount: existing.refCount + 1 });
      return { hash, existed: true };
    }
    await vault.blobs.add({
      hash,
      blob,
      mimeType: blob.type || "application/octet-stream",
      sizeBytes: blob.size,
      refCount: 1,
      createdAt: now,
    });
    return { hash, existed: false };
  });
}

/** Drop `count` references; the blob is deleted when no item references it. */
export async function releaseBlobRef(vault: VaultDB, hash: string, count = 1): Promise<void> {
  await vault.transaction("rw", vault.blobs, async () => {
    const existing = await vault.blobs.get(hash);
    if (!existing) return;
    if (existing.refCount <= count) await vault.blobs.delete(hash);
    else await vault.blobs.update(hash, { refCount: existing.refCount - count });
  });
}

/** Every blob hash an item holds a reference to. */
export function itemBlobHashes(item: SavedItem): string[] {
  return [
    item.primaryMediaHash,
    item.thumbnailHash,
    item.faviconHash,
    item.postMeta?.authorAvatarHash,
    ...(item.postMeta?.attachmentHashes ?? []),
  ].filter((h): h is string => Boolean(h));
}

/** Remove an item for good and release all of its blob references. */
export async function hardDeleteItem(vault: VaultDB, id: string): Promise<boolean> {
  return vault.transaction("rw", vault.items, vault.blobs, async () => {
    const item = await vault.items.get(id);
    if (!item) return false;
    await vault.items.delete(id);
    // Group by hash: concurrent releases of one hash would race on read-modify-write.
    const counts = new Map<string, number>();
    for (const hash of itemBlobHashes(item)) counts.set(hash, (counts.get(hash) ?? 0) + 1);
    await Promise.all(Array.from(counts, ([hash, n]) => releaseBlobRef(vault, hash, n)));
    return true;
  });
}

/** Newest-first non-trashed items, optionally of one type. */
export function listRecentItems(vault: VaultDB, type: ItemType | undefined, limit: number) {
  return vault.items
    .orderBy("createdAt")
    .reverse()
    .filter((item) => isActive(item) && (!type || item.type === type))
    .limit(limit)
    .toArray();
}

/** First non-trashed item matching an indexed field. */
export async function findActiveBy(
  vault: VaultDB,
  field: "url" | "primaryMediaHash",
  value: string,
): Promise<SavedItem | undefined> {
  return vault.items.where(field).equals(value).filter(isActive).first();
}

/** Ask the browser not to evict the vault under storage pressure. */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}
