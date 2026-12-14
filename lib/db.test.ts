import { afterEach, expect, test } from "bun:test";

import {
  emptyTrash,
  findActiveBy,
  hardDeleteItem,
  hardDeleteItems,
  loadSearchIndex,
  migrateLegacyVault,
  moveItemsToCategory,
  moveToTrash,
  putBlobDeduped,
  releaseBlobRef,
  restoreItem,
  restoreItems,
  saveSearchIndex,
  setPinnedOnItems,
  trashItems,
  updateItem,
  VaultDB,
  watchItems,
} from "./db";
import { countItems } from "./library";
import { sha256Hex } from "./media/hash";
import type { SavedItem } from "../types/vault";

const vaults: VaultDB[] = [];
function freshVault() {
  const vault = new VaultDB(`test-${crypto.randomUUID()}`);
  vaults.push(vault);
  return vault;
}
afterEach(async () => {
  await Promise.all(vaults.splice(0).map((v) => v.delete()));
});

const png = (bytes: number[]) => new Blob([new Uint8Array(bytes)], { type: "image/png" });

test("sha256Hex matches the known digest of 'abc'", async () => {
  expect(await sha256Hex(new TextEncoder().encode("abc"))).toBe(
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  );
});

test("putBlobDeduped stores identical bytes once and counts references", async () => {
  const vault = freshVault();
  const a = await putBlobDeduped(vault, png([1, 2, 3]));
  const b = await putBlobDeduped(vault, png([1, 2, 3]));
  const c = await putBlobDeduped(vault, png([4, 5, 6]));

  expect(a).toEqual({ hash: a.hash, existed: false });
  expect(b).toEqual({ hash: a.hash, existed: true });
  expect(c.hash).not.toBe(a.hash);
  expect(await vault.blobs.count()).toBe(2);
  expect((await vault.blobs.get(a.hash))?.refCount).toBe(2);
});

test("releaseBlobRef deletes the blob only at zero references", async () => {
  const vault = freshVault();
  const { hash } = await putBlobDeduped(vault, png([9]));
  await putBlobDeduped(vault, png([9]));

  await releaseBlobRef(vault, hash);
  expect((await vault.blobs.get(hash))?.refCount).toBe(1);
  await releaseBlobRef(vault, hash);
  expect(await vault.blobs.get(hash)).toBeUndefined();
  await releaseBlobRef(vault, hash);
});

test("hardDeleteItem releases every referenced blob", async () => {
  const vault = freshVault();
  const primary = await putBlobDeduped(vault, png([1]));
  const thumb = await putBlobDeduped(vault, png([2]));
  await putBlobDeduped(vault, png([1]));
  const item: SavedItem = {
    id: "item-1",
    type: "image",
    title: "x",
    url: "https://example.com/a.png",
    categoryIds: [],
    isPinned: false,
    primaryMediaHash: primary.hash,
    thumbnailHash: thumb.hash,
    createdAt: 1,
    updatedAt: 1,
  };
  await vault.items.add(item);

  expect((await findActiveBy(vault, "primaryMediaHash", primary.hash))?.id).toBe("item-1");
  expect(await hardDeleteItem(vault, "item-1")).toBe(true);
  expect(await vault.items.count()).toBe(0);
  expect((await vault.blobs.get(primary.hash))?.refCount).toBe(1);
  expect(await vault.blobs.get(thumb.hash)).toBeUndefined();
  expect(await hardDeleteItem(vault, "item-1")).toBe(false);
});

test("findActiveBy skips trashed items", async () => {
  const vault = freshVault();
  await vault.items.add({
    id: "t",
    type: "link",
    title: "t",
    url: "https://example.com/",
    categoryIds: [],
    isPinned: false,
    deletedAt: 5,
    createdAt: 1,
    updatedAt: 1,
  });
  expect(await findActiveBy(vault, "url", "https://example.com/")).toBeUndefined();
});

test("Trash: move, restore, and empty releases only orphaned blobs", async () => {
  const vault = freshVault();
  const shared = await putBlobDeduped(vault, png([7]));
  await putBlobDeduped(vault, png([7]));
  const solo = await putBlobDeduped(vault, png([8]));
  const base = {
    type: "image" as const,
    title: "x",
    categoryIds: [],
    isPinned: false,
    createdAt: 1,
    updatedAt: 1,
  };
  await vault.items.bulkAdd([
    { ...base, id: "a", primaryMediaHash: shared.hash, thumbnailHash: solo.hash, deletedAt: null },
    { ...base, id: "b", primaryMediaHash: shared.hash, deletedAt: null },
  ]);

  await moveToTrash(vault, "a", 50);
  await moveToTrash(vault, "b", 60);
  expect(await vault.items.where("deletedAt").above(0).primaryKeys()).toEqual(["a", "b"]);
  await restoreItem(vault, "b");
  expect((await vault.items.get("b"))?.deletedAt).toBeNull();
  expect(countItems(await vault.items.toArray()).smart).toMatchObject({ all: 1, trash: 1 });

  expect(await emptyTrash(vault)).toBe(1);
  expect(await vault.items.get("a")).toBeUndefined();
  expect(await vault.blobs.get(solo.hash)).toBeUndefined();
  expect((await vault.blobs.get(shared.hash))?.refCount).toBe(1);
});

test("updateItem marks a manual type change as an override", async () => {
  const vault = freshVault();
  await vault.items.add({
    id: "a",
    type: "image",
    title: "x",
    categoryIds: [],
    isPinned: false,
    deletedAt: null,
    createdAt: 1,
    updatedAt: 1,
  });
  await updateItem(vault, "a", { title: "New" }, 5);
  expect((await vault.items.get("a"))?.typeOverriddenByUser).toBeUndefined();
  await updateItem(vault, "a", { type: "post" }, 6);
  expect(await vault.items.get("a")).toMatchObject({
    type: "post",
    typeOverriddenByUser: true,
    updatedAt: 6,
  });
});

test("the search index snapshot round-trips through IndexedDB", async () => {
  const vault = freshVault();
  const item: SavedItem = {
    id: "a",
    type: "link",
    title: "Typography in interfaces",
    categoryIds: [],
    isPinned: false,
    deletedAt: null,
    createdAt: 1,
    updatedAt: 1,
  };
  expect((await loadSearchIndex(vault)).size).toBe(0);

  const index = await loadSearchIndex(vault);
  index.sync([item]);
  await saveSearchIndex(vault, index);

  const restored = await loadSearchIndex(vault);
  expect(restored.size).toBe(1);
  expect([...restored.search("typography").keys()]).toEqual(["a"]);
  expect(restored.sync([item])).toBe(false);
});

test("bulk actions: pin, category move, trash, restore and delete in one go", async () => {
  const vault = freshVault();
  const blob = await putBlobDeduped(vault, png([9]), { refs: 2 });
  const base = {
    type: "image" as const,
    title: "x",
    isPinned: false,
    deletedAt: null,
    createdAt: 1,
    updatedAt: 1,
  };
  await vault.items.bulkAdd([
    { ...base, id: "a", categoryIds: ["c1", "c2"], primaryMediaHash: blob.hash },
    { ...base, id: "b", categoryIds: [], primaryMediaHash: blob.hash },
    { ...base, id: "c", categoryIds: ["c3"], isPinned: true },
  ]);
  const get = async (id: string) => (await vault.items.get(id))!;

  // Only items that actually change are counted (and get a new updatedAt).
  expect(await setPinnedOnItems(vault, ["a", "b", "c", "missing"], true, 5)).toBe(2);
  expect((await get("c")).updatedAt).toBe(1);

  expect(await moveItemsToCategory(vault, ["a", "b", "c"], "c3", 6)).toBe(2);
  expect((await vault.items.toArray()).map((i) => i.categoryIds)).toEqual([["c3"], ["c3"], ["c3"]]);

  expect(await trashItems(vault, ["a", "b"], 7)).toBe(2);
  expect(await trashItems(vault, ["a"], 8)).toBe(0);
  expect(await restoreItems(vault, ["b", "c"], 9)).toBe(1);
  expect(countItems(await vault.items.toArray()).smart).toMatchObject({ all: 2, trash: 1 });

  expect(await hardDeleteItems(vault, ["a", "b", "missing"])).toBe(2);
  expect(await vault.blobs.get(blob.hash)).toBeUndefined();
  expect(await vault.items.count()).toBe(1);
});

test("migrateLegacyVault moves an old-name vault into an empty one and deletes it", async () => {
  const legacyName = `legacy-${crypto.randomUUID()}`;
  const legacy = new VaultDB(legacyName);
  const blob = new Blob(["cat"], { type: "text/plain" });
  const { hash } = await putBlobDeduped(legacy, blob);
  await legacy.categories.add({ id: "c1", name: "Recipes" } as never);
  await legacy.items.add({ id: "i1", type: "image", primaryMediaHash: hash } as never);
  legacy.close();

  const target = freshVault();
  expect(await migrateLegacyVault(target, legacyName)).toBe(true);
  expect((await target.items.toArray()).map((i) => i.id)).toEqual(["i1"]);
  expect((await target.categories.toArray()).map((c) => c.name)).toEqual(["Recipes"]);
  expect((await target.blobs.get(hash))?.refCount).toBe(1);
  expect(await VaultDB.exists(legacyName)).toBe(false);
  // Nothing left to move.
  expect(await migrateLegacyVault(target, legacyName)).toBe(false);
});

test("migrateLegacyVault never merges over a vault that already has items", async () => {
  const legacyName = `legacy-${crypto.randomUUID()}`;
  const legacy = new VaultDB(legacyName);
  await legacy.items.add({ id: "old", type: "link" } as never);
  legacy.close();

  const target = freshVault();
  await target.items.add({ id: "new", type: "link" } as never);
  await migrateLegacyVault(target, legacyName);
  expect((await target.items.toArray()).map((i) => i.id)).toEqual(["new"]);
});

test("live library patches individual keys, preserves order and reloads on clear", async () => {
  const vault = freshVault();
  const base = {
    type: "link" as const,
    title: "x",
    categoryIds: [],
    isPinned: false,
    createdAt: 1,
    updatedAt: 1,
  };
  await vault.items.bulkAdd([
    { ...base, id: "c" },
    { ...base, id: "a" },
  ]);
  let next = Promise.withResolvers<SavedItem[]>();
  const stop = watchItems(vault, (rows) => next.resolve(rows));
  try {
    const initial = await next.promise;
    expect(initial.map((i) => i.id)).toEqual(["a", "c"]);
    next = Promise.withResolvers();
    await vault.transaction("rw", vault.items, async () => {
      await vault.items.add({ ...base, id: "b" });
      await updateItem(vault, "c", { title: "changed" }, 2);
    });
    const edited = await next.promise;
    expect(edited.map((i) => i.id)).toEqual(["a", "b", "c"]);
    expect(edited[0]).toBe(initial[0]);
    expect(edited[2]?.title).toBe("changed");
    expect(initial[1]?.title).toBe("x");
    next = Promise.withResolvers();
    await vault.items.delete("b");
    expect((await next.promise).map((i) => i.id)).toEqual(["a", "c"]);
    next = Promise.withResolvers();
    await vault.items.clear();
    expect(await next.promise).toEqual([]);
  } finally {
    stop();
  }
});

test("deletion batches release each reference exactly once across shared media", async () => {
  const vault = freshVault();
  const { hash } = await putBlobDeduped(vault, png([1]), { refs: 104 });
  const items = Array.from({ length: 52 }, (_, i) => ({
    id: String(i),
    title: "image",
    type: "image" as const,
    categoryIds: [],
    isPinned: false,
    createdAt: 1,
    updatedAt: 1,
    primaryMediaHash: hash,
    thumbnailHash: hash,
  }));
  await vault.items.bulkAdd(items);
  expect(await hardDeleteItems(vault, [...items.slice(1).map((i) => i.id), "1", "missing"])).toBe(
    51,
  );
  expect((await vault.blobs.get(hash))?.refCount).toBe(2);
  expect(await vault.items.count()).toBe(1);
});
