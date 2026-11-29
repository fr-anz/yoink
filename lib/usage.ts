/**
 * Where the vault's storage goes, by item type, for the Settings storage panel.
 * Pure: the caller passes items and blob sizes.
 */
import { itemBlobHashes } from "./db";
import { isActive } from "./library";
import type { ItemType, SavedItem } from "../types/vault";

export interface UsageShare {
  count: number;
  bytes: number;
}

export interface StorageUsage {
  /** Saved items by type, excluding Trash. Types with no items are left out. */
  byType: Partial<Record<ItemType, UsageShare>>;
  /** Items in Trash, whatever their type: what emptying Trash frees. */
  trash: UsageShare;
}

const encoder = new TextEncoder();

/** Approximate stored size of an item record (its fields as JSON). */
const recordBytes = (item: SavedItem) => encoder.encode(JSON.stringify(item)).byteLength;

/**
 * Bytes each item type uses: its records plus its media. A blob that several
 * items share (a site's favicon, a re-saved image) is split between them by
 * reference, so the shares add up to the stored media once.
 */
export function storageUsage(
  items: readonly SavedItem[],
  blobSizes: ReadonlyMap<string, number>,
): StorageUsage {
  const refs = new Map<string, number>();
  for (const item of items) {
    for (const hash of itemBlobHashes(item)) refs.set(hash, (refs.get(hash) ?? 0) + 1);
  }

  const byType: StorageUsage["byType"] = {};
  const trash: UsageShare = { count: 0, bytes: 0 };
  for (const item of items) {
    let bytes = recordBytes(item);
    for (const hash of itemBlobHashes(item)) {
      bytes += (blobSizes.get(hash) ?? 0) / (refs.get(hash) ?? 1);
    }
    const share = isActive(item) ? (byType[item.type] ??= { count: 0, bytes: 0 }) : trash;
    share.count++;
    share.bytes += bytes;
  }
  for (const share of [...Object.values(byType), trash]) share.bytes = Math.round(share.bytes);
  return { byType, trash };
}

/** Bytes counted against the storage limit: every item's share, Trash included. */
export const usedBytes = ({ byType, trash }: StorageUsage) =>
  Object.values(byType).reduce((sum, share) => sum + share.bytes, trash.bytes);

const MB = 1024 * 1024;
/** Limits offered in Settings; `null` is no limit. */
export const STORAGE_LIMITS = [null, 500 * MB, 1024 * MB, 2048 * MB, 5120 * MB] as const;

/** Share of the limit at which saves start to warn. */
export const STORAGE_WARN_AT = 0.9;

export const STORAGE_FULL_MESSAGE =
  "Storage limit reached. Empty Trash or delete items to save more.";

/** Share of `limit` in use (0–1+), or `undefined` when there is no limit. */
export function limitShare(used: number, limit: number | null | undefined): number | undefined {
  return limit ? used / limit : undefined;
}
