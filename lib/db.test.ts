import { afterEach, expect, test } from "bun:test";

import { findActiveBy, hardDeleteItem, putBlobDeduped, releaseBlobRef, VaultDB } from "./db";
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
