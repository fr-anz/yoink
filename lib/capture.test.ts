import { afterEach, expect, test } from "bun:test";

import { captureItem, undoCapture, type CaptureDeps } from "./capture";
import { VaultDB } from "./db";
import type { CapturePayload } from "../types/vault";

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const pngBlob = (seed: number) => new Blob([new Uint8Array([...PNG, seed])], { type: "image/png" });

const vaults: VaultDB[] = [];
afterEach(async () => {
  await Promise.all(vaults.splice(0).map((v) => v.delete()));
});

function setup(images: Record<string, Blob> = {}, { largeThumbnails = false } = {}) {
  const vault = new VaultDB(`test-${crypto.randomUUID()}`);
  vaults.push(vault);
  const loads: Array<[string, string | undefined]> = [];
  const deps: CaptureDeps = {
    vault,
    loadImage: async (source, referer) => {
      loads.push([source, referer]);
      const blob = images[source];
      if (!blob) throw new Error("Image request failed (404)");
      return blob;
    },
    // A real WebP preview of a large image is much smaller than the original; of a tiny one, not.
    makeThumbnail: async (blob) => {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      return {
        width: 800,
        height: 600,
        thumbnail: new Blob([largeThumbnails ? new Uint8Array([...bytes, 0]) : bytes.slice(-2)], {
          type: "image/webp",
        }),
      };
    },
    now: () => 1000,
  };
  return { vault, deps, loads };
}

const imageDrag = (imageUrl: string, extra: Partial<CapturePayload> = {}): CapturePayload => ({
  source: "dock",
  imageUrl,
  pageUrl: "https://site.com/page",
  pageTitle: "Page",
  ...extra,
});

test("saves an image with its original blob, thumbnail and dimensions", async () => {
  const { vault, deps, loads } = setup({ "https://cdn.com/a.png": pngBlob(1) });
  const result = await captureItem(imageDrag("https://cdn.com/a.png"), deps);

  expect(result.status).toBe("saved");
  if (result.status !== "saved") return;
  expect(loads).toEqual([["https://cdn.com/a.png", "https://site.com/page"]]);
  expect(result.item).toMatchObject({
    type: "image",
    imageMeta: { width: 800, height: 600, mimeType: "image/png", sizeBytes: 9 },
    deletedAt: null,
    createdAt: 1000,
  });
  const primary = await vault.blobs.get(result.item.primaryMediaHash!);
  const thumb = await vault.blobs.get(result.item.thumbnailHash!);
  expect(primary?.refCount).toBe(1);
  expect(thumb?.mimeType).toBe("image/webp");
  expect(await vault.items.count()).toBe(1);
});

test("same image bytes from another URL is a duplicate and reuses the blob", async () => {
  const { vault, deps } = setup({
    "https://cdn.com/a.png": pngBlob(1),
    "https://mirror.com/copy.png": pngBlob(1),
  });
  const first = await captureItem(imageDrag("https://cdn.com/a.png"), deps);
  const second = await captureItem(
    imageDrag("https://mirror.com/copy.png", { targetCategoryId: "inspo" }),
    deps,
  );

  expect(second.status).toBe("duplicate");
  if (first.status !== "saved" || second.status !== "duplicate") return;
  expect(second.item.id).toBe(first.item.id);
  expect(second.item.categoryIds).toEqual(["inspo"]);
  expect(await vault.items.count()).toBe(1);
  expect(await vault.blobs.count()).toBe(2);
  expect((await vault.blobs.get(first.item.primaryMediaHash!))?.refCount).toBe(1);
  expect((await vault.items.get(first.item.id))?.categoryIds).toEqual(["inspo"]);
});

test("links dedupe on canonical URL", async () => {
  const { vault, deps } = setup();
  const a = await captureItem(
    { source: "dock", linkUrl: "https://blog.dev/p/?utm_source=x" },
    deps,
  );
  const b = await captureItem({ source: "dock", linkUrl: "https://blog.dev/p#top" }, deps);
  expect(a.status).toBe("saved");
  expect(b.status).toBe("duplicate");
  expect(await vault.items.count()).toBe(1);
});

test("quotes never dedupe and need no media", async () => {
  const { vault, deps } = setup();
  const quote: CapturePayload = { source: "dock", text: "hello", pageUrl: "https://a.com/" };
  expect((await captureItem(quote, deps)).status).toBe("saved");
  expect((await captureItem(quote, deps)).status).toBe("saved");
  expect(await vault.items.count()).toBe(2);
  expect(await vault.blobs.count()).toBe(0);
});

test("a trashed duplicate does not block a new save", async () => {
  const { vault, deps } = setup();
  const first = await captureItem({ source: "dock", linkUrl: "https://a.com/x" }, deps);
  if (first.status !== "saved") throw new Error("expected saved");
  await vault.items.update(first.item.id, { deletedAt: 5 });
  expect((await captureItem({ source: "dock", linkUrl: "https://a.com/x" }, deps)).status).toBe(
    "saved",
  );
});

test("fetch failures and empty payloads return errors without writing", async () => {
  const { vault, deps } = setup();
  expect(await captureItem(imageDrag("https://cdn.com/missing.png"), deps)).toEqual({
    status: "error",
    error: "Image request failed (404)",
  });
  expect((await captureItem({ source: "dock" }, deps)).status).toBe("error");
  expect(await vault.items.count()).toBe(0);
  expect(await vault.blobs.count()).toBe(0);
});

test("undoCapture removes the item and its blobs", async () => {
  const { vault, deps } = setup({ "https://cdn.com/a.png": pngBlob(1) });
  const result = await captureItem(imageDrag("https://cdn.com/a.png"), deps);
  if (result.status !== "saved") throw new Error("expected saved");

  expect(await undoCapture(vault, result.item.id)).toBe(true);
  expect(await vault.items.count()).toBe(0);
  expect(await vault.blobs.count()).toBe(0);
});

test("posts download attachments and avatar locally; failed media is skipped", async () => {
  const { vault, deps } = setup({
    "https://pbs.twimg.com/media/A": pngBlob(1),
    "https://pbs.twimg.com/media/B": pngBlob(2),
    "https://pbs.twimg.com/avatar": pngBlob(3),
  });
  const result = await captureItem(
    {
      source: "dock",
      pageUrl: "https://x.com/home",
      post: {
        platform: "x",
        permalink: "https://x.com/jack/status/20",
        authorHandle: "@jack",
        avatarUrl: "https://pbs.twimg.com/avatar",
        bodyText: "hello",
        imageUrls: [
          "https://pbs.twimg.com/media/A",
          "https://pbs.twimg.com/media/gone",
          "https://pbs.twimg.com/media/B",
        ],
      },
    },
    deps,
  );
  if (result.status !== "saved") throw new Error(JSON.stringify(result));
  const { item } = result;
  expect(item.type).toBe("post");
  expect(item.postMeta?.attachmentHashes).toHaveLength(2);
  expect(item.postMeta?.authorAvatarHash).toBeDefined();
  expect(item.thumbnailHash).toBeDefined();
  // 2 attachments + avatar + thumbnail of the first attachment
  expect(await vault.blobs.count()).toBe(4);

  expect(await undoCapture(vault, item.id)).toBe(true);
  expect(await vault.blobs.count()).toBe(0);
});

test("a dragged video thumbnail saves a video; the dragged image backs up a missing canonical thumbnail", async () => {
  const { vault, deps, loads } = setup({ "https://i.ytimg.com/an_webp/x/frame.webp": pngBlob(7) });
  const result = await captureItem(
    imageDrag("https://i.ytimg.com/an_webp/x/frame.webp", {
      pageUrl: "https://www.youtube.com/results?search_query=hi",
      linkUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      video: { platform: "youtube", title: "hi" },
    }),
    deps,
  );
  if (result.status !== "saved") throw new Error(JSON.stringify(result));
  expect(result.item).toMatchObject({ type: "video", title: "hi" });
  expect(result.item.primaryMediaHash).toBeUndefined();
  expect(result.item.thumbnailHash).toBeDefined();
  // hqdefault.jpg 404s in this setup, so the dragged frame is used instead.
  expect(loads.map(([src]) => src)).toEqual([
    "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
    "https://i.ytimg.com/an_webp/x/frame.webp",
  ]);
  expect(await vault.blobs.count()).toBe(1);

  // Dragging the same video again (here from search, with `pp`) is a URL duplicate, not a second image.
  const again = await captureItem(
    imageDrag("https://i.ytimg.com/an_webp/x/frame.webp", {
      linkUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&pp=ygUCaGk%3D",
    }),
    deps,
  );
  expect(again.status).toBe("duplicate");
});

test("a preview that is not clearly smaller than the original is not stored", async () => {
  const { vault, deps } = setup(
    {
      "https://cdn.com/icon.png": pngBlob(1),
      "https://pbs.twimg.com/media/A": pngBlob(2),
    },
    { largeThumbnails: true },
  );
  const image = await captureItem(imageDrag("https://cdn.com/icon.png"), deps);
  if (image.status !== "saved") throw new Error(JSON.stringify(image));
  // Cards fall back to the original, so only one blob is kept.
  expect(image.item.thumbnailHash).toBeUndefined();
  expect(await vault.blobs.count()).toBe(1);

  const post = await captureItem(
    {
      source: "dock",
      post: {
        platform: "x",
        permalink: "https://x.com/jack/status/21",
        bodyText: "hi",
        imageUrls: ["https://pbs.twimg.com/media/A"],
      },
    },
    deps,
  );
  if (post.status !== "saved") throw new Error(JSON.stringify(post));
  // The cover reuses the attachment itself (one more reference, no new bytes).
  expect(post.item.thumbnailHash).toBe(post.item.postMeta!.attachmentHashes[0]!);
  expect(await vault.blobs.count()).toBe(2);
  expect((await vault.blobs.get(post.item.thumbnailHash!))?.refCount).toBe(2);
});

test("auto-filter rules file new captures and report the category names", async () => {
  const { vault, deps } = setup();
  await vault.categories.add({
    id: "gh",
    name: "GitHub",
    icon: "",
    color: "",
    defaultLayout: "list",
    pinnedToDropDock: false,
    sortOrder: 0,
    createdAt: 1,
    rules: {
      match: "all",
      conditions: [{ field: "domain", operator: "contains", value: "github.com" }],
    },
  });
  const result = await captureItem(
    { source: "dock", linkUrl: "https://github.com/a/b", targetCategoryId: "manual" },
    deps,
  );
  expect(result).toMatchObject({ status: "saved", autoCategories: ["GitHub"] });
  if (result.status === "saved") expect(result.item.categoryIds).toEqual(["manual", "gh"]);
  const other = await captureItem({ source: "dock", linkUrl: "https://gitlab.com/a" }, deps);
  expect(other).toMatchObject({ status: "saved", autoCategories: undefined });
});

test("at the storage limit new images are refused; duplicates and links still save", async () => {
  const { vault, deps } = setup({
    "https://cdn.com/a.png": pngBlob(1),
    "https://cdn.com/b.png": pngBlob(2),
    "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg": pngBlob(3),
  });
  let limit: number | null = null;
  const limited: CaptureDeps = { ...deps, storageLimit: async () => limit };

  const first = await captureItem(imageDrag("https://cdn.com/a.png"), limited);
  expect(first).toMatchObject({ status: "saved", storageWarning: undefined });

  limit = 1; // already past it
  expect(await captureItem(imageDrag("https://cdn.com/b.png"), limited)).toEqual({
    status: "error",
    error: "Storage limit reached. Empty Trash or delete items to save more.",
  });
  expect(await captureItem(imageDrag("https://cdn.com/a.png"), limited)).toMatchObject({
    status: "duplicate",
  });
  const video = await captureItem(
    { source: "dock", linkUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" },
    limited,
  );
  expect(video.status).toBe("saved");
  if (video.status === "saved") expect(video.item.thumbnailHash).toBeUndefined();
  expect(await vault.items.count()).toBe(2);
});

test("saves past the warning level report how full storage is", async () => {
  const { deps } = setup({ "https://cdn.com/a.png": pngBlob(1) });
  const quote: CapturePayload = { source: "dock", text: "hello", pageUrl: "https://site.com/" };
  await captureItem(imageDrag("https://cdn.com/a.png"), deps);
  const roomy = await captureItem(quote, { ...deps, storageLimit: async () => 1024 ** 2 });
  expect(roomy).toMatchObject({ status: "saved", storageWarning: undefined });
  // Media alone is near this limit, so the vault is measured exactly: past 90%.
  const tight = await captureItem(quote, { ...deps, storageLimit: async () => 12 });
  expect(tight.status).toBe("saved");
  if (tight.status === "saved") expect(tight.storageWarning).toBeGreaterThanOrEqual(0.9);
});

test("far below the limit, only media is counted (records are not loaded)", async () => {
  const { deps } = setup();
  const quote: CapturePayload = { source: "dock", text: "hello", pageUrl: "https://site.com/" };
  // Records alone exceed this limit, but with no media the check stays on the fast path.
  await captureItem(quote, deps);
  const result = await captureItem(quote, { ...deps, storageLimit: async () => 100 });
  expect(result).toMatchObject({ status: "saved", storageWarning: undefined });
});

test("PDF duplicates use full text and page, independently of links to the document", async () => {
  const { deps } = setup();
  const payload: CapturePayload = {
    source: "contextMenu",
    pageUrl: "https://ex.org/book.pdf#page=2",
    text: "one two three four five six seven eight nine ten eleven",
  };
  expect((await captureItem(payload, deps)).status).toBe("saved");
  expect(
    (await captureItem({ ...payload, text: payload.text!.replace("five", "FIVE") }, deps)).status,
  ).toBe("saved");
  expect(
    (await captureItem({ ...payload, pageUrl: "https://ex.org/book.pdf#page=3" }, deps)).status,
  ).toBe("saved");
  expect(
    await captureItem(
      { ...payload, text: payload.text!.replace("five", "\nfive"), targetCategoryId: "read" },
      deps,
    ),
  ).toMatchObject({ status: "duplicate", item: { categoryIds: ["read"] } });
  expect(
    (await captureItem({ source: "dock", linkUrl: "https://ex.org/book.pdf" }, deps)).status,
  ).toBe("saved");
});
