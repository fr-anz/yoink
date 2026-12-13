import { afterEach, expect, test } from "bun:test";
import { strToU8, unzipSync, zipSync } from "fflate";

import { putBlobDeduped, VaultDB } from "../db";
import { sha256Hex } from "../media/hash";
import { DEFAULT_SETTINGS } from "../settings";
import type { AppSettings, MediaBlob, SavedItem, UserCategory } from "../../types/vault";
import { BackupError, backupFileName, exportVault, importVault } from "./zip";

const vaults: VaultDB[] = [];
function freshVault() {
  const vault = new VaultDB(`test-${crypto.randomUUID()}`);
  vaults.push(vault);
  return vault;
}
afterEach(async () => {
  await Promise.all(vaults.splice(0).map((v) => v.delete()));
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const SVG = strToU8('<svg xmlns="http://www.w3.org/2000/svg"><rect width="4" height="4"/></svg>');
const WEBP = strToU8("RIFF\0\0\0\0WEBPVP8 thumb");

const SETTINGS: AppSettings = {
  ...DEFAULT_SETTINGS,
  dock: { enabled: true, edge: "left", activation: "alt", size: "large" },
  blocklist: ["figma.com"],
  theme: "dark",
  hiddenTypes: ["video"],
  pinnedDockCategories: [{ id: "c1", name: "Design", icon: "🎨", color: "#f00" }],
  storageLimitBytes: 1024 ** 3,
};

const base = { categoryIds: [], isPinned: false, deletedAt: null, createdAt: 1, updatedAt: 1 };

/** A vault with shared and per-item blobs, a multi-image post, a trashed item and rule-based categories. */
async function seed(vault: VaultDB) {
  const png = await putBlobDeduped(vault, new Blob([PNG], { type: "image/png" }), { refs: 3 });
  const svg = await putBlobDeduped(vault, new Blob([SVG], { type: "image/svg+xml" }));
  const webp = await putBlobDeduped(vault, new Blob([WEBP], { type: "image/webp" }));
  const categories: UserCategory[] = [
    {
      id: "c1",
      name: "Design",
      icon: "🎨",
      color: "#f00",
      defaultLayout: "masonry",
      pinnedToDropDock: true,
      sortOrder: 0,
      createdAt: 1,
      rules: {
        match: "any",
        conditions: [{ field: "domain", operator: "contains", value: "dribbble" }],
      },
    },
    {
      id: "c2",
      name: "Reading",
      icon: "📚",
      color: "#00f",
      defaultLayout: "list",
      pinnedToDropDock: false,
      sortOrder: 1,
      createdAt: 2,
    },
  ];
  const items: SavedItem[] = [
    {
      ...base,
      id: "img",
      type: "image",
      title: "Shot",
      categoryIds: ["c1"],
      primaryMediaHash: png.hash,
      thumbnailHash: webp.hash,
      imageMeta: { width: 4, height: 4, mimeType: "image/png", sizeBytes: PNG.length },
    },
    {
      ...base,
      id: "post",
      type: "post",
      title: "Thread",
      url: "https://x.com/a/status/1",
      categoryIds: ["c1", "c2"],
      postMeta: { platform: "x", bodyText: "hello", attachmentHashes: [png.hash, png.hash] },
    },
    { ...base, id: "logo", type: "image", title: "Logo", primaryMediaHash: svg.hash, deletedAt: 5 },
    { ...base, id: "q", type: "quote", title: "Quote", quoteMeta: { text: "Less is more" } },
  ];
  await vault.categories.bulkAdd(categories);
  await vault.items.bulkAdd(items);
  return { png, svg, webp };
}

const blobSnapshot = async (vault: VaultDB) =>
  Promise.all(
    (await vault.blobs.toArray()).map(
      async ({ hash, mimeType, sizeBytes, refCount, blob }: MediaBlob) => ({
        hash,
        mimeType,
        sizeBytes,
        refCount,
        type: blob.type,
        bytes: [...new Uint8Array(await blob.arrayBuffer())],
      }),
    ),
  );

test("export → wipe → import restores items, categories, rules and blobs exactly", async () => {
  const source = freshVault();
  await seed(source);
  const progress: number[] = [];
  const zip = await exportVault(source, SETTINGS, {
    now: Date.UTC(2026, 10, 27),
    onProgress: (p) => progress.push(p.done),
  });
  expect(zip.type).toBe("application/zip");
  expect(progress).toEqual([1, 2, 3]);

  const files = unzipSync(new Uint8Array(await zip.arrayBuffer()));
  expect(Object.keys(files).toSorted()).toEqual(
    [
      "vault.json",
      `media/${await sha256Hex(PNG)}.png`,
      `media/${await sha256Hex(SVG)}.svg`,
      `media/${await sha256Hex(WEBP)}.webp`,
    ].toSorted(),
  );

  const target = freshVault();
  const summary = await importVault(target, zip);
  expect(summary).toMatchObject({
    itemsAdded: 4,
    itemsSkipped: 0,
    categoriesAdded: 2,
    mediaAdded: 3,
    mediaMissing: 0,
  });
  // Restoring into an empty vault brings settings back (pinned dock slots are re-derived).
  expect(summary.settings).toEqual({
    dock: SETTINGS.dock,
    blocklist: ["figma.com"],
    theme: "dark",
    hiddenTypes: ["video"],
    storageLimitBytes: 1024 ** 3,
  });

  expect(await target.items.orderBy("id").toArray()).toEqual(
    await source.items.orderBy("id").toArray(),
  );
  expect(await target.categories.orderBy("id").toArray()).toEqual(
    await source.categories.orderBy("id").toArray(),
  );
  const sorted = (b: Awaited<ReturnType<typeof blobSnapshot>>) =>
    b.toSorted((x, y) => x.hash.localeCompare(y.hash));
  expect(sorted(await blobSnapshot(target))).toEqual(sorted(await blobSnapshot(source)));
});

test("importing into a vault that already has the data skips duplicates and keeps refCounts", async () => {
  const vault = freshVault();
  const { png } = await seed(vault);
  const zip = await exportVault(vault, SETTINGS);
  const before = await blobSnapshot(vault);

  const summary = await importVault(vault, zip);
  expect(summary).toMatchObject({
    itemsAdded: 0,
    itemsSkipped: 4,
    categoriesAdded: 0,
    categoriesSkipped: 2,
  });
  // Not a fresh restore: only the blocklist is offered for merging.
  expect(summary.settings).toEqual({ blocklist: ["figma.com"] });
  expect(await blobSnapshot(vault)).toEqual(before);
  expect((await vault.blobs.get(png.hash))?.refCount).toBe(3);
});

test("a duplicate saved under another id merges its categories instead of duplicating", async () => {
  const source = freshVault();
  await seed(source);
  const zip = await exportVault(source, SETTINGS);

  const target = freshVault();
  await target.items.add({
    ...base,
    id: "mine",
    type: "post",
    title: "Mine",
    url: "https://x.com/a/status/1",
  });
  const summary = await importVault(target, zip);
  expect(summary.itemsAdded).toBe(3);
  expect(summary.itemsSkipped).toBe(1);
  expect((await target.items.get("mine"))?.categoryIds).toEqual(["c1", "c2"]);
  expect(await target.items.get("post")).toBeUndefined();
});

/** Rebuild a backup with `edit` applied to its files. */
async function tamper(zip: Blob, edit: (files: Record<string, Uint8Array>) => void) {
  const files = unzipSync(new Uint8Array(await zip.arrayBuffer()));
  edit(files);
  return new Blob([zipSync(files)]);
}

test("media failing its SHA-256 check is skipped; the item keeps its metadata", async () => {
  const source = freshVault();
  const { webp } = await seed(source);
  const zip = await tamper(await exportVault(source, SETTINGS), (files) => {
    files[`media/${webp.hash}.webp`] = strToU8("not the original bytes");
  });

  const target = freshVault();
  const summary = await importVault(target, zip);
  expect(summary).toMatchObject({ itemsAdded: 4, mediaAdded: 2, mediaMissing: 1 });
  const img = await target.items.get("img");
  expect(img?.thumbnailHash).toBeUndefined();
  expect(img?.primaryMediaHash).toBeDefined();
  expect(await target.blobs.get(webp.hash)).toBeUndefined();
});

test("invalid archives are rejected with a readable error and change nothing", async () => {
  const source = freshVault();
  await seed(source);
  const good = await exportVault(source, SETTINGS);
  const target = freshVault();
  const reject = async (file: Blob, message: RegExp) => {
    const error = await importVault(target, file).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BackupError);
    expect((error as Error).message).toMatch(message);
  };

  await reject(new Blob(["just text"]), /not a ZIP/);
  await reject(new Blob([zipSync({ "notes.txt": strToU8("hi") })]), /no vault\.json/);
  await reject(
    await tamper(good, (f) => {
      f["vault.json"] = strToU8("{oops");
    }),
    /not valid JSON/,
  );
  await reject(
    await tamper(good, (f) => {
      const json = JSON.parse(new TextDecoder().decode(f["vault.json"]));
      json.version = 99;
      f["vault.json"] = strToU8(JSON.stringify(json));
    }),
    /newer version/,
  );
  await reject(
    await tamper(good, (f) => {
      const json = JSON.parse(new TextDecoder().decode(f["vault.json"]));
      json.items[1].primaryMediaHash = "../../etc/passwd";
      f["vault.json"] = strToU8(JSON.stringify(json));
    }),
    /invalid item \(#2\)/,
  );
  await reject(good.slice(0, good.size - 30), /not a ZIP|truncated|corrupt/);

  expect(await target.items.count()).toBe(0);
  expect(await target.blobs.count()).toBe(0);
  expect(await target.categories.count()).toBe(0);
});

test("backups made before the rename to yoink! still import", async () => {
  const source = freshVault();
  await seed(source);
  const legacy = await tamper(await exportVault(source, SETTINGS), (f) => {
    const json = JSON.parse(new TextDecoder().decode(f["vault.json"]));
    expect(json.format).toBe("yoink-vault");
    json.format = "extdrop-vault";
    f["vault.json"] = strToU8(JSON.stringify(json));
  });
  const target = freshVault();
  await importVault(target, legacy);
  expect(await target.items.count()).toBe(await source.items.count());
});

test("backup file names carry the export date", () => {
  expect(backupFileName(Date.UTC(2026, 10, 27, 12))).toBe("vault-backup-2026-11-27.zip");
});

const quote = (id: string, text: string): SavedItem => ({
  ...base,
  id,
  type: "quote",
  title: "Book",
  url: "file:///book.pdf",
  quoteMeta: { text, pdf: { pageNumber: 3 } },
});

test("PDF import preserves different passages and rejects unsafe destinations", async () => {
  const source = freshVault(),
    target = freshVault();
  await source.items.bulkAdd([quote("a", "First"), quote("b", "Second")]);
  await target.items.add(quote("existing", "First"));
  const zip = await exportVault(source, SETTINGS);
  expect(await importVault(target, zip)).toMatchObject({ itemsAdded: 1, itemsSkipped: 1 });
  expect((await target.items.get("b"))?.quoteMeta?.pdf?.pageNumber).toBe(3);
  const malicious = await tamper(zip, (f) => {
    const json = JSON.parse(new TextDecoder().decode(f["vault.json"]));
    json.items[0].quoteMeta.textFragmentUrl = "javascript:alert(1)";
    f["vault.json"] = strToU8(JSON.stringify(json));
  });
  await expect(importVault(target, malicious)).rejects.toThrow(/invalid item/);
});
