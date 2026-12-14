import { Dexie, RangeSet, type ObservabilitySet, type EntityTable } from "dexie";

import { mapLimit } from "./async";
import { pdfKey } from "./extractors/pdf";
import { isActive } from "./library";
import { sha256Hex } from "./media/hash";
import { matchesRules } from "./rules/engine";
import type { SearchIndex, SearchSnapshot } from "./search";
import { storageUsage } from "./usage";
import type {
  AutoFilterRuleGroup,
  ItemType,
  MediaBlob,
  SavedItem,
  UserCategory,
} from "../types/vault";

export { isActive };

export const VAULT_DB_NAME = "yoink-vault";
/** The vault's IndexedDB name before the rename to yoink! (see `migrateLegacyVault`). */
export const LEGACY_VAULT_DB_NAME = "extdrop-vault";

export class VaultDB extends Dexie {
  items!: EntityTable<SavedItem, "id">;
  blobs!: EntityTable<MediaBlob, "hash">;
  categories!: EntityTable<UserCategory, "id">;
  /** Derived caches (search index snapshot); safe to drop at any time. */
  meta!: EntityTable<MetaRecord, "key">;

  constructor(name = VAULT_DB_NAME) {
    // Live-query consumers treat records as immutable. Share Dexie's cached
    // rows instead of cloning every nested item into a second vault on each update.
    super(name, { cache: "immutable" });
    this.version(1).stores({
      items:
        "id, type, *categoryIds, domain, url, primaryMediaHash, isPinned, deletedAt, createdAt",
      blobs: "hash",
      categories: "id, sortOrder",
    });
    this.version(2).stores({ meta: "key" });
    // Sizes are indexed so the storage-limit check can sum media without loading blobs.
    this.version(3).stores({ blobs: "hash, sizeBytes" });
  }
}

export type MetaRecord = { key: "searchIndex"; value: SearchSnapshot };

/** Blobs copied per transaction while migrating, so the whole vault never sits in memory. */
const MIGRATE_BLOB_BATCH = 50;

/**
 * Move a vault saved under the pre-rename database name into `target`, then delete the old
 * database. Copies only while `target` has no items, so it never merges over newer saves;
 * `bulkPut` makes a rerun after an interruption safe. The derived `meta` cache is rebuilt.
 *
 * `target` may be the VIP handle from `db.on("ready")`: it reads tables with `table()`,
 * because the `items`/`blobs` properties would wait for the open that is running this.
 */
export async function migrateLegacyVault(
  target: Dexie,
  legacyName = LEGACY_VAULT_DB_NAME,
): Promise<boolean> {
  if (!(await Dexie.exists(legacyName))) return false;
  const legacy = new VaultDB(legacyName);
  try {
    const items = target.table<SavedItem, string>("items");
    if ((await items.count()) === 0) {
      const hashes = await legacy.blobs.toCollection().primaryKeys();
      const batches = Array.from(
        { length: Math.ceil(hashes.length / MIGRATE_BLOB_BATCH) },
        (_, i) => hashes.slice(i * MIGRATE_BLOB_BATCH, (i + 1) * MIGRATE_BLOB_BATCH),
      );
      await mapLimit(batches, 1, async (keys) => {
        const blobs = (await legacy.blobs.bulkGet(keys)).filter((b) => b !== undefined);
        await target.table<MediaBlob, string>("blobs").bulkPut(blobs);
      });
      await target
        .table<UserCategory, string>("categories")
        .bulkPut(await legacy.categories.toArray());
      // Items last: an item count of zero means the copy has not finished yet.
      await items.bulkPut(await legacy.items.toArray());
    }
  } finally {
    legacy.close();
  }
  await Dexie.delete(legacyName);
  return true;
}

/**
 * Dev builds only: `?data=worst` (or `empty`, `one`, `huge`) on an extension page opens a
 * separate seeded vault, so the "Demo data / Worst case" toggle swaps data at the same
 * boundary real data comes through. Production builds always open the real vault.
 */
export function devVaultName(): string | undefined {
  if (!import.meta.env.DEV || typeof location === "undefined") return undefined;
  const state = new URLSearchParams(location.search).get("data");
  return state && /^[a-z]+$/.test(state) ? `${VAULT_DB_NAME}-dev-${state}` : undefined;
}

const devName = devVaultName();
export const db = new VaultDB(devName);
// Runs before any other query on the shared vault. On failure the old database is kept,
// so the next start tries again. Never into a dev vault: it would move the real one there.
if (!devName)
  db.on("ready", (vip) =>
    migrateLegacyVault(vip).catch((error: unknown) =>
      console.warn("Could not move the vault from its old database name", error),
    ),
  );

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
      await vault.blobs.put({ ...existing, refCount: existing.refCount + refs });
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
    else await vault.blobs.put({ ...existing, refCount: existing.refCount - count });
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
  return (await hardDeleteItems(vault, [id])) > 0;
}

/**
 * A full-table liveQuery is invalidated by every cross-context capture. Read
 * once, then use Dexie's committed primary-key ranges to fetch just the changed
 * rows. Coalesce writes that arrive during a read, including the initial one.
 * Range deletes, large imports and global invalidations need a fresh snapshot.
 */
export function watchItems(vault: VaultDB, publish: (items: SavedItem[]) => void) {
  const part = `idb://${vault.name}/items/`;
  let rows: SavedItem[] = [];
  const pending = new Set<string>();
  let reload = true;
  let reading = false;
  let stopped = false;

  async function refresh() {
    if (reading || stopped) return;
    reading = true;
    const full = reload;
    const keys = [...pending];
    pending.clear();
    reload = false;
    try {
      if (full) rows = await vault.items.toArray();
      else {
        const changes = await vault.items.bulkGet(keys);
        // Preserve primary-key order (including ties on createdAt) and the
        // identity of unchanged objects used by memoized cards.
        rows = rows.slice();
        keys.forEach((key, i) => {
          let lo = 0;
          let hi = rows.length;
          while (lo < hi) {
            const mid = Math.floor((lo + hi) / 2);
            if (rows[mid]!.id < key) lo = mid + 1;
            else hi = mid;
          }
          const found = rows[lo]?.id === key;
          const item = changes[i];
          if (item) rows.splice(lo, found ? 1 : 0, item);
          else if (found) rows.splice(lo, 1);
        });
      }
      if (!stopped) publish(rows);
    } catch (error) {
      // Retry a failed incremental read with a snapshot. If the database
      // itself is unavailable wait for the next mutation before trying again.
      reload = true;
      if (full) {
        console.error("Cannot read library", error);
        return;
      }
    } finally {
      reading = false;
    }
    if (reload || pending.size) void refresh();
  }

  const changed = (parts: ObservabilitySet) => {
    const range = parts[part];
    if (parts.all) reload = true;
    else if (!range) return;
    else {
      for (const { from, to } of new RangeSet().add(range)) {
        if (typeof from !== "string" || from !== to || pending.size >= 100) {
          reload = true;
          break;
        }
        pending.add(from);
      }
    }
    if (reload || pending.size) Dexie.ignoreTransaction(() => void refresh());
  };
  Dexie.on.storagemutated.subscribe(changed);
  void refresh();
  return () => {
    stopped = true;
    Dexie.on.storagemutated.unsubscribe(changed);
  };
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
  passage?: string,
): Promise<SavedItem | undefined> {
  return vault.items
    .where(field)
    .equals(value)
    .filter((i) => isActive(i) && (field !== "url" || pdfKey(i) === passage))
    .first();
}

// ---------------------------------------------------------------------------
// Search index snapshot

/** Restore the persisted index; callers `sync` it with the vault before searching. */
export async function loadSearchIndex(vault: VaultDB): Promise<SearchIndex> {
  const [{ SearchIndex }, snapshot] = await Promise.all([
    import("./search"),
    vault.meta.get("searchIndex").catch(() => undefined),
  ]);
  return SearchIndex.fromSnapshot(snapshot?.value);
}

export async function saveSearchIndex(vault: VaultDB, index: SearchIndex): Promise<void> {
  await vault.meta.put({ key: "searchIndex", value: index.toSnapshot() });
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

/** Permanently delete items, releasing orphaned blobs. Returns how many existed. */
export async function hardDeleteItems(vault: VaultDB, ids: readonly string[]): Promise<number> {
  // One transaction per batch, and one release per distinct hash within
  // it. Bound outstanding blob reads even when emptying a large Trash.
  const unique = [...new Set(ids)];
  const batches = Array.from({ length: Math.ceil(unique.length / 50) }, (_, i) =>
    unique.slice(i * 50, (i + 1) * 50),
  );
  const deleted = await mapLimit(batches, 1, (keys) =>
    vault.transaction("rw", vault.items, vault.blobs, async () => {
      const items = (await vault.items.bulkGet(keys)).filter((item) => item !== undefined);
      const counts = new Map<string, number>();
      for (const item of items) {
        for (const hash of itemBlobHashes(item)) counts.set(hash, (counts.get(hash) ?? 0) + 1);
      }
      await vault.items.bulkDelete(items.map((item) => item.id));
      await mapLimit([...counts], 8, ([hash, n]) => releaseBlobRef(vault, hash, n));
      return items.length;
    }),
  );
  return deleted.reduce((total, n) => total + n, 0);
}

/** Permanently delete everything in Trash, releasing orphaned blobs. Returns the count. */
export async function emptyTrash(vault: VaultDB): Promise<number> {
  return hardDeleteItems(vault, await vault.items.where("deletedAt").above(0).primaryKeys());
}

/**
 * Apply `change` to several items in one transaction. Items for which it
 * returns `undefined` are left untouched. Returns the number updated.
 */
async function patchItems(
  vault: VaultDB,
  ids: readonly string[],
  change: (item: SavedItem) => Partial<SavedItem> | undefined,
  now: number,
): Promise<number> {
  return vault.transaction("rw", vault.items, async () => {
    const updates = (await vault.items.bulkGet([...ids])).flatMap((item) => {
      const changes = item && change(item);
      return changes ? [{ key: item.id, changes: { ...changes, updatedAt: now } }] : [];
    });
    return updates.length ? vault.items.bulkUpdate(updates) : 0;
  });
}

/** Add (or with `remove`, take away) a category on several items. */
export function setCategoryOnItems(
  vault: VaultDB,
  itemIds: readonly string[],
  categoryId: string,
  { remove = false, now = Date.now() } = {},
): Promise<number> {
  return patchItems(
    vault,
    itemIds,
    (item) =>
      item.categoryIds.includes(categoryId) === remove
        ? {
            categoryIds: remove
              ? item.categoryIds.filter((c) => c !== categoryId)
              : [...item.categoryIds, categoryId],
          }
        : undefined,
    now,
  );
}

/** File items into exactly one category, removing every other category. */
export function moveItemsToCategory(
  vault: VaultDB,
  itemIds: readonly string[],
  categoryId: string,
  now = Date.now(),
): Promise<number> {
  return patchItems(
    vault,
    itemIds,
    (item) =>
      item.categoryIds.length === 1 && item.categoryIds[0] === categoryId
        ? undefined
        : { categoryIds: [categoryId] },
    now,
  );
}

export function setPinnedOnItems(
  vault: VaultDB,
  itemIds: readonly string[],
  isPinned: boolean,
  now = Date.now(),
): Promise<number> {
  return patchItems(
    vault,
    itemIds,
    (item) => (item.isPinned === isPinned ? undefined : { isPinned }),
    now,
  );
}

/** Move active items to Trash. */
export function trashItems(vault: VaultDB, itemIds: readonly string[], now = Date.now()) {
  return patchItems(
    vault,
    itemIds,
    (item) => (isActive(item) ? { deletedAt: now } : undefined),
    now,
  );
}

/** Restore trashed items. */
export function restoreItems(vault: VaultDB, itemIds: readonly string[], now = Date.now()) {
  return patchItems(
    vault,
    itemIds,
    (item) => (isActive(item) ? undefined : { deletedAt: null }),
    now,
  );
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

/** Delete every item, blob, category and cache. Irreversible. */
export async function clearVault(vault: VaultDB): Promise<void> {
  await vault.transaction("rw", vault.items, vault.blobs, vault.categories, vault.meta, () =>
    Promise.all([
      vault.items.clear(),
      vault.blobs.clear(),
      vault.categories.clear(),
      vault.meta.clear(),
    ]),
  );
}

/** Total bytes of stored media, read from the size index (no blob or item is loaded). */
export async function mediaBytes(vault: VaultDB): Promise<number> {
  const sizes = await vault.blobs.orderBy("sizeBytes").keys();
  return sizes.reduce<number>((sum, size) => sum + Number(size), 0);
}

/** Storage used by each item type (and by Trash), for the Settings storage panel. */
export async function vaultStats(vault: VaultDB) {
  const blobSizes = new Map<string, number>();
  await vault.blobs.each((b) => {
    blobSizes.set(b.hash, b.sizeBytes);
  });
  return storageUsage(await vault.items.toArray(), blobSizes);
}

/** Ask the browser not to evict the vault under storage pressure. */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}
