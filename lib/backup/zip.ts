import { strToU8, Zip, ZipDeflate, ZipPassThrough } from "fflate";

import { mapLimit } from "../async";
import { itemBlobHashes, listCategories, storeBlobRefs, type VaultDB } from "../db";
import { pdfKey } from "../extractors/pdf";
import { isActive } from "../library";
import { sha256Hex } from "../media/hash";
import { extensionForMime } from "../media/mime";
import type { AppSettings, SavedItem, UserCategory } from "../../types/vault";
import {
  parseVaultFile,
  VAULT_FORMAT,
  VAULT_VERSION,
  type BackupSettings,
  type MediaEntry,
  type VaultFile,
} from "./schema";
import { BackupError, readZipEntries, readZipEntry } from "./zipfile";

export { BackupError };

export interface BackupProgress {
  phase: "media" | "saving";
  done: number;
  total: number;
}

type OnProgress = (progress: BackupProgress) => void;

/** Media files read at once: enough to overlap I/O and hashing, few enough to bound memory. */
const IO_CONCURRENCY = 4;

/** Already-compressed formats are stored as-is: deflating them costs time and saves nothing. */
const STORED_MIME = new Set(["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"]);

export const backupFileName = (now = Date.now()) =>
  `vault-backup-${new Date(now).toISOString().slice(0, 10)}.zip`;

// ---------------------------------------------------------------------------
// Export

/**
 * Build a self-contained backup: `vault.json` (items, categories, settings and
 * a media index) followed by every referenced blob as `media/<hash>.<ext>`.
 * Blobs are read one at a time, so memory holds at most one original at once
 * besides the growing output.
 */
export async function exportVault(
  vault: VaultDB,
  settings: AppSettings,
  { now = Date.now(), onProgress }: { now?: number; onProgress?: OnProgress } = {},
): Promise<Blob> {
  const [items, categories] = await Promise.all([vault.items.toArray(), listCategories(vault)]);
  const hashes = [...new Set(items.flatMap(itemBlobHashes))].toSorted();
  const records = (await vault.blobs.bulkGet(hashes)).filter((r) => r !== undefined);

  const media: MediaEntry[] = records.map(({ hash, mimeType, sizeBytes, createdAt }) => ({
    hash,
    mimeType,
    sizeBytes,
    createdAt,
    path: `media/${hash}.${extensionForMime(mimeType)}`,
  }));
  const { pinnedDockCategories: _derived, ...portable } = settings;
  const manifest: VaultFile = {
    format: VAULT_FORMAT,
    version: VAULT_VERSION,
    exportedAt: now,
    items,
    categories,
    settings: portable,
    media,
  };

  const parts: Uint8Array[] = [];
  let failure: Error | null = null;
  const zip = new Zip((err, chunk) => {
    if (err) failure = err;
    else parts.push(chunk);
  });
  const add = (file: ZipDeflate | ZipPassThrough, data: Uint8Array) => {
    file.mtime = now;
    zip.add(file);
    file.push(data, true);
    if (failure) throw failure;
  };

  add(new ZipDeflate("vault.json", { level: 6 }), strToU8(JSON.stringify(manifest)));
  let done = 0;
  // Each file is added whole as soon as it is read (JS is single-threaded, so
  // entries never interleave); archive order may vary, paths are in vault.json.
  await mapLimit(records, IO_CONCURRENCY, async (record, i) => {
    const { path } = media[i]!;
    const bytes = new Uint8Array(await record.blob.arrayBuffer());
    add(
      STORED_MIME.has(record.mimeType)
        ? new ZipPassThrough(path)
        : new ZipDeflate(path, { level: 6 }),
      bytes,
    );
    onProgress?.({ phase: "media", done: ++done, total: records.length });
  });
  zip.end();
  if (failure) throw failure;
  return new Blob(parts as BlobPart[], { type: "application/zip" });
}

// ---------------------------------------------------------------------------
// Import

export interface ImportSummary {
  itemsAdded: number;
  /** Items already in the vault (same id, or same image / URL); their categories are merged. */
  itemsSkipped: number;
  categoriesAdded: number;
  categoriesSkipped: number;
  mediaAdded: number;
  /** Media missing from the archive or failing its SHA-256 check; affected items keep their metadata. */
  mediaMissing: number;
  /**
   * Settings for the caller to apply. Only set when restoring into an empty
   * vault, except `blocklist`, which is always returned for merging into the current one.
   */
  settings: Partial<BackupSettings>;
}

const MEDIA_FIELDS = ["primaryMediaHash", "thumbnailHash", "faviconHash"] as const;

/** Remove references to media that could not be restored. */
function withoutMissing(item: SavedItem, missing: ReadonlySet<string>): SavedItem {
  if (!itemBlobHashes(item).some((h) => missing.has(h))) return item;
  const next: SavedItem = { ...item };
  for (const field of MEDIA_FIELDS) if (next[field] && missing.has(next[field])) delete next[field];
  if (next.postMeta) {
    const { authorAvatarHash, attachmentHashes } = next.postMeta;
    next.postMeta = {
      ...next.postMeta,
      authorAvatarHash:
        authorAvatarHash && !missing.has(authorAvatarHash) ? authorAvatarHash : undefined,
      attachmentHashes: attachmentHashes.filter((h) => !missing.has(h)),
    };
  }
  return next;
}

/** Read and verify one media file; `undefined` if absent or tampered with. */
async function readMedia(
  file: Blob,
  entries: Awaited<ReturnType<typeof readZipEntries>>,
  media: MediaEntry,
): Promise<Blob | undefined> {
  const entry = entries.get(media.path);
  if (!entry) return undefined;
  try {
    const data = await readZipEntry(file, entry);
    if ((await sha256Hex(await data.arrayBuffer())) !== media.hash) return undefined;
    return new Blob([data], { type: media.mimeType });
  } catch {
    return undefined;
  }
}

/**
 * Merge a backup into the vault without losing existing data. The archive is
 * fully validated and all media is read and hash-checked before a single
 * transaction writes categories, items and blob references; on any error the
 * vault is unchanged.
 */
export async function importVault(
  vault: VaultDB,
  file: Blob,
  { onProgress }: { onProgress?: OnProgress } = {},
): Promise<ImportSummary> {
  const entries = await readZipEntries(file);
  const manifestEntry = entries.get("vault.json");
  if (!manifestEntry) throw new BackupError("This ZIP is not a yoink! backup (no vault.json).");
  let json: unknown;
  try {
    json = JSON.parse(await (await readZipEntry(file, manifestEntry)).text());
  } catch (e) {
    if (e instanceof BackupError) throw e;
    throw new BackupError("vault.json is not valid JSON.");
  }
  const backup = parseVaultFile(json);

  const [existingItems, existingCategories] = await Promise.all([
    vault.items.toArray(),
    vault.categories.toArray(),
  ]);
  const vaultWasEmpty = existingItems.length === 0 && existingCategories.length === 0;

  // Categories: keep existing ones, append new ones after them in their original order.
  const knownCategoryIds = new Set(existingCategories.map((c) => c.id));
  let nextSort = Math.max(-1, ...existingCategories.map((c) => c.sortOrder)) + 1;
  const newCategories: UserCategory[] = [];
  for (const c of backup.categories.toSorted((a, b) => a.sortOrder - b.sortOrder)) {
    if (knownCategoryIds.has(c.id)) continue;
    knownCategoryIds.add(c.id);
    newCategories.push({ ...c, sortOrder: nextSort++ });
  }

  // Items: skip ids we have and active duplicates of the same image or URL (as capture does).
  const byId = new Map(existingItems.map((i) => [i.id, i]));
  const byMedia = new Map<string, SavedItem>();
  const byUrl = new Map<string, SavedItem>();
  for (const item of existingItems.filter(isActive)) {
    if (item.primaryMediaHash) byMedia.set(item.primaryMediaHash, item);
    if (item.url) byUrl.set(pdfKey(item) ?? item.url, item);
  }
  const newItems: SavedItem[] = [];
  const merged = new Map<string, string[]>();
  let itemsSkipped = 0;
  for (const raw of backup.items) {
    const categoryIds = [...new Set(raw.categoryIds)].filter((id) => knownCategoryIds.has(id));
    const twin =
      byId.get(raw.id) ??
      (isActive(raw)
        ? (raw.primaryMediaHash && byMedia.get(raw.primaryMediaHash)) ||
          (raw.url && byUrl.get(pdfKey(raw) ?? raw.url)) ||
          undefined
        : undefined);
    if (twin) {
      itemsSkipped++;
      const current = merged.get(twin.id) ?? twin.categoryIds;
      const union = [...new Set([...current, ...categoryIds])];
      if (union.length !== current.length) merged.set(twin.id, union);
      continue;
    }
    const item = { ...raw, categoryIds };
    byId.set(item.id, item);
    const key = pdfKey(item);
    if (key && isActive(item)) byUrl.set(key, item);
    newItems.push(item);
  }

  // Media: only what new items reference and the vault does not already hold.
  const needed = [...new Set(newItems.flatMap(itemBlobHashes))];
  const present = new Set(
    (await vault.blobs.bulkGet(needed)).filter((b) => b !== undefined).map((b) => b.hash),
  );
  const mediaByHash = new Map(backup.media.map((m) => [m.hash, m]));
  const blobs = new Map<string, Blob>();
  const missing = new Set<string>();
  const toRead = needed.filter((h) => !present.has(h));
  let done = 0;
  await mapLimit(toRead, IO_CONCURRENCY, async (hash) => {
    const entry = mediaByHash.get(hash);
    const blob = entry && (await readMedia(file, entries, entry));
    if (blob) blobs.set(hash, blob);
    else missing.add(hash);
    onProgress?.({ phase: "media", done: ++done, total: toRead.length });
  });
  const finalItems = newItems.map((item) => withoutMissing(item, missing));

  onProgress?.({ phase: "saving", done: 0, total: 1 });
  await vault.transaction("rw", vault.items, vault.blobs, vault.categories, async () => {
    // A blob we planned to reuse may have been deleted meanwhile (Empty Trash in another tab).
    if ((await vault.blobs.bulkGet([...present])).includes(undefined))
      throw new BackupError("The library changed during the import. Please try again.");
    await vault.categories.bulkAdd(newCategories);
    await vault.items.bulkAdd(finalItems);
    await vault.items.bulkUpdate(
      Array.from(merged, ([key, categoryIds]) => ({
        key,
        changes: { categoryIds, updatedAt: Date.now() },
      })),
    );
    // One reference per item field; blobs already in the vault just gain references.
    const placeholder = new Blob([]);
    await storeBlobRefs(
      vault,
      finalItems
        .flatMap(itemBlobHashes)
        .map((hash) => ({ hash, blob: blobs.get(hash) ?? placeholder })),
    );
  });
  onProgress?.({ phase: "saving", done: 1, total: 1 });

  const settings: Partial<BackupSettings> = vaultWasEmpty ? { ...backup.settings } : {};
  if (backup.settings.blocklist) settings.blocklist = backup.settings.blocklist;
  return {
    itemsAdded: finalItems.length,
    itemsSkipped,
    categoriesAdded: newCategories.length,
    categoriesSkipped: backup.categories.length - newCategories.length,
    mediaAdded: blobs.size,
    mediaMissing: missing.size,
    settings,
  };
}
