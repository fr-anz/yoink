import { afterEach, expect, test } from "bun:test";

import { captureItem, undoCapture, type CaptureDeps } from "./capture";
import { VaultDB } from "./db";
import { enrichItem, type EnrichDeps } from "./enrich";
import type { PageMetadata } from "./extractors/og";

const vaults: VaultDB[] = [];
afterEach(async () => {
  await Promise.all(vaults.splice(0).map((v) => v.delete()));
});

const png = (seed: number) => new Blob([new Uint8Array([0x89, 0x50, seed])], { type: "image/png" });

function setup(meta: PageMetadata | undefined, images: Record<string, Blob> = {}) {
  const vault = new VaultDB(`test-${crypto.randomUUID()}`);
  vaults.push(vault);
  const base: CaptureDeps = {
    vault,
    loadImage: async (src) => {
      const blob = images[src];
      if (!blob) throw new Error("404");
      return blob;
    },
    makeThumbnail: async (blob) => ({
      width: 1,
      height: 1,
      thumbnail: new Blob([await blob.arrayBuffer(), "t"], { type: "image/webp" }),
    }),
  };
  const deps: EnrichDeps = { ...base, fetchMetadata: async () => meta, now: () => 99 };
  return { vault, base, deps };
}

async function saveLink(base: CaptureDeps, linkUrl: string, linkText?: string) {
  const r = await captureItem({ source: "dock", linkUrl, linkText }, base);
  if (r.status !== "saved") throw new Error("expected saved");
  return r.item;
}

test("fills fallback title, description, thumbnail and favicon, then applies rules", async () => {
  const { vault, base, deps } = setup(
    {
      title: "Great Article",
      description: "About things",
      imageUrl: "https://blog.dev/og.png",
      faviconUrl: "https://blog.dev/fav.png",
    },
    { "https://blog.dev/og.png": png(1), "https://blog.dev/fav.png": png(2) },
  );
  await vault.categories.add({
    id: "c",
    name: "Articles",
    icon: "",
    color: "",
    defaultLayout: "list",
    pinnedToDropDock: false,
    sortOrder: 0,
    createdAt: 1,
    rules: {
      match: "all",
      conditions: [{ field: "title", operator: "contains", value: "article" }],
    },
  });
  const item = await saveLink(base, "https://blog.dev/p/1");
  expect(item.title).toBe("blog.dev/p/1");

  expect(await enrichItem(item.id, deps)).toBe(true);
  const after = await vault.items.get(item.id);
  expect(after).toMatchObject({
    title: "Great Article",
    description: "About things",
    categoryIds: ["c"],
    updatedAt: 99,
  });
  expect(after?.thumbnailHash).toBeDefined();
  expect(after?.faviconHash).toBeDefined();
  expect(await vault.blobs.count()).toBe(2);

  // Blob references stay balanced: deleting the item frees both blobs.
  await undoCapture(vault, item.id);
  expect(await vault.blobs.count()).toBe(0);
});

test("keeps user-meaningful titles and degrades to a no-op offline", async () => {
  const { vault, base, deps } = setup({ title: "Other" });
  const item = await saveLink(base, "https://blog.dev/p/2", "My link text");
  expect(await enrichItem(item.id, deps)).toBe(false);
  expect((await vault.items.get(item.id))?.title).toBe("My link text");

  const offline = setup(undefined);
  const plain = await saveLink(offline.base, "https://blog.dev/p/3");
  expect(await enrichItem(plain.id, offline.deps)).toBe(false);
});

test("skips items deleted before enrichment finishes", async () => {
  const { vault, base, deps } = setup(
    { imageUrl: "https://blog.dev/og.png" },
    { "https://blog.dev/og.png": png(1) },
  );
  const item = await saveLink(base, "https://blog.dev/p/4");
  const slow: EnrichDeps = {
    ...deps,
    fetchMetadata: async (url) => {
      await undoCapture(vault, item.id);
      return deps.fetchMetadata(url);
    },
  };
  expect(await enrichItem(item.id, slow)).toBe(false);
  expect(await vault.blobs.count()).toBe(0);
});

test("a dragged YouTube link gets its video title and channel", async () => {
  const { vault, base, deps } = setup({ title: "Na Pa Bang (Live)", authorName: "Some Channel" });
  const item = await saveLink(base, "https://www.youtube.com/watch?v=nYxC9j1Bnrw&pp=x");
  expect(item.title).toBe("youtube.com/watch");
  expect(await enrichItem(item.id, deps)).toBe(true);
  const fresh = await vault.items.get(item.id);
  expect(fresh?.title).toBe("Na Pa Bang (Live)");
  expect(fresh?.videoMeta).toEqual({ platform: "youtube", channelName: "Some Channel" });
});
