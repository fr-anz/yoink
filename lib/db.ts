import { Dexie, type EntityTable } from "dexie";

import { emptyCounts, filterAndSort, isActive, tallyItem, type LibraryQuery } from "./library";
import { sha256Hex } from "./media/hash";
import { matchesRules } from "./rules/engine";
import type {
  AutoFilterRuleGroup,
  ItemType,
  MediaBlob,
  SavedItem,
  UserCategory,
} from "../types/vault";

export { isActive };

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
  {
    hash: knownHash,
    now = Date.now(),
    refs = 1,
  }: { hash?: string; now?: number; refs?: number } = {},
): Promise<{ hash: string; existed: boolean }> {
  const hash = knownHash ?? (await sha256Hex(await blob.arrayBuffer()));
  return vault.transaction("rw", vault.blobs, async () => {
    const existing = await vault.blobs.get(hash);
    if (existing) {
      await vault.blobs.update(hash, { refCount: existing.refCount + refs });
      return { hash, existed: true };
    }
    await vault.blobs.add({
      hash,
      blob,
      mimeType: blob.type || "application/octet-stream",
      sizeBytes: blob.size,
      refCount: refs,
      createdAt: now,
    });
    return { hash, existed: false };
  });
}

/**
 * Store one reference per entry (an item field). Entries sharing a hash are
 * grouped so concurrent puts never race on the same `refCount`.
 * Hashes must be precomputed; safe inside an outer transaction.
 */
export async function storeBlobRefs(
  vault: VaultDB,
  entries: ReadonlyArray<{ hash: string; blob: Blob }>,
  now = Date.now(),
): Promise<void> {
  const grouped = new Map<string, { blob: Blob; refs: number }>();
  for (const { hash, blob } of entries) {
    const g = grouped.get(hash);
    if (g) g.refs++;
    else grouped.set(hash, { blob, refs: 1 });
  }
  await Promise.all(
    Array.from(grouped, ([hash, { blob, refs }]) =>
      putBlobDeduped(vault, blob, { hash, now, refs }),
    ),
  );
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

// ---------------------------------------------------------------------------
// Library queries

/** Items for a dashboard view, filtered by type chips and sorted. */
export async function queryLibrary(vault: VaultDB, query: LibraryQuery): Promise<SavedItem[]> {
  const { view } = query;
  const candidates =
    view.kind === "category"
      ? await vault.items.where("categoryIds").equals(view.id).toArray()
      : view.id === "trash"
        ? // `deletedAt: null` is not a valid index key, so only trashed items are indexed.
          await vault.items.where("deletedAt").above(0).toArray()
        : await vault.items.toArray();
  return filterAndSort(candidates, query);
}

/** Live sidebar counts for every smart view and category. */
export async function libraryCounts(vault: VaultDB) {
  const counts = emptyCounts();
  await vault.items.each((item) => tallyItem(counts, item));
  return counts;
}

// ---------------------------------------------------------------------------
// Item editing & Trash

export type ItemPatch = Partial<
  Pick<SavedItem, "title" | "userNotes" | "categoryIds" | "isPinned" | "type">
>;

/** Edit user-facing fields. Changing `type` marks it as a manual override. */
export async function updateItem(vault: VaultDB, id: string, patch: ItemPatch, now = Date.now()) {
  const changes: Partial<SavedItem> = { ...patch, updatedAt: now };
  if (patch.type) changes.typeOverriddenByUser = true;
  return vault.items.update(id, changes);
}

export function moveToTrash(vault: VaultDB, id: string, now = Date.now()) {
  return vault.items.update(id, { deletedAt: now, updatedAt: now });
}

export function restoreItem(vault: VaultDB, id: string, now = Date.now()) {
  return vault.items.update(id, { deletedAt: null, updatedAt: now });
}

/** Permanently delete everything in Trash, releasing orphaned blobs. Returns the count. */
export async function emptyTrash(vault: VaultDB): Promise<number> {
  const ids = await vault.items.where("deletedAt").above(0).primaryKeys();
  // Each delete is its own rw transaction; IndexedDB serializes them, so shared blobs are safe.
  await Promise.all(ids.map((id) => hardDeleteItem(vault, id)));
  return ids.length;
}

/** Add (or with `remove`, take away) a category on several items. */
export async function setCategoryOnItems(
  vault: VaultDB,
  itemIds: readonly string[],
  categoryId: string,
  { remove = false, now = Date.now() } = {},
): Promise<number> {
  return vault.transaction("rw", vault.items, async () => {
    const updates = (await vault.items.bulkGet([...itemIds]))
      .filter((item): item is SavedItem =>
        Boolean(item && item.categoryIds.includes(categoryId) === remove),
      )
      .map((item) => ({
        key: item.id,
        changes: {
          categoryIds: remove
            ? item.categoryIds.filter((c) => c !== categoryId)
            : [...item.categoryIds, categoryId],
          updatedAt: now,
        },
      }));
    return vault.items.bulkUpdate(updates);
  });
}

// ---------------------------------------------------------------------------
// Categories

export function listCategories(vault: VaultDB): Promise<UserCategory[]> {
  return vault.categories.orderBy("sortOrder").toArray();
}

export type CategoryInput = Omit<UserCategory, "id" | "sortOrder" | "createdAt">;

export async function addCategory(
  vault: VaultDB,
  input: CategoryInput,
  { now = Date.now(), uuid = () => crypto.randomUUID() } = {},
): Promise<UserCategory> {
  return vault.transaction("rw", vault.categories, async () => {
    const last = await vault.categories.orderBy("sortOrder").last();
    const category: UserCategory = {
      ...input,
      id: uuid(),
      sortOrder: (last?.sortOrder ?? -1) + 1,
      createdAt: now,
    };
    await vault.categories.add(category);
    return category;
  });
}

export function updateCategory(vault: VaultDB, id: string, patch: Partial<CategoryInput>) {
  return vault.categories.update(id, patch);
}

/** Delete a category and strip it from every item. Items themselves are kept. */
export async function deleteCategory(vault: VaultDB, id: string, now = Date.now()) {
  await vault.transaction("rw", vault.items, vault.categories, async () => {
    await vault.categories.delete(id);
    await vault.items
      .where("categoryIds")
      .equals(id)
      .modify((item) => {
        item.categoryIds = item.categoryIds.filter((c) => c !== id);
        item.updatedAt = now;
      });
  });
}

/** Persist a new order: `ids[0]` gets `sortOrder` 0, and so on. */
export async function reorderCategories(vault: VaultDB, ids: readonly string[]) {
  await vault.transaction("rw", vault.categories, async () => {
    await Promise.all(ids.map((id, sortOrder) => vault.categories.update(id, { sortOrder })));
  });
}

/** Active items a rule group would match (live preview in the rule builder). */
export async function countRuleMatches(vault: VaultDB, rules: AutoFilterRuleGroup) {
  return vault.items.filter((item) => isActive(item) && matchesRules(item, rules)).count();
}

/** File every matching active item into the category ("Apply to existing items"). */
export async function applyRulesToExisting(
  vault: VaultDB,
  categoryId: string,
  rules: AutoFilterRuleGroup,
  now = Date.now(),
): Promise<number> {
  return vault.items
    .filter(
      (item) =>
        isActive(item) && !item.categoryIds.includes(categoryId) && matchesRules(item, rules),
    )
    .modify((item) => {
      item.categoryIds = [...item.categoryIds, categoryId];
      item.updatedAt = now;
    });
}

/** Ask the browser not to evict the vault under storage pressure. */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}
