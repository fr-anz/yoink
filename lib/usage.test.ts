import { expect, test } from "bun:test";

import { limitShare, storageUsage, usedBytes } from "./usage";
import type { SavedItem } from "../types/vault";

const item = (id: string, extra: Partial<SavedItem> = {}): SavedItem => ({
  id,
  type: "link",
  title: id,
  categoryIds: [],
  isPinned: false,
  deletedAt: null,
  createdAt: 1,
  updatedAt: 1,
  ...extra,
});

const recordBytes = (i: SavedItem) => new TextEncoder().encode(JSON.stringify(i)).byteLength;

test("splits media by item type, shared blobs by reference, and counts Trash apart", () => {
  const photo = item("p", { type: "image", primaryMediaHash: "img", thumbnailHash: "thumb" });
  const linkA = item("a", { faviconHash: "fav" });
  const video = item("v", { type: "video", thumbnailHash: "yt", faviconHash: "fav" });
  const trashed = item("t", { type: "image", primaryMediaHash: "old", deletedAt: 5 });
  const sizes = new Map([
    ["img", 1000],
    ["thumb", 200],
    ["fav", 100],
    ["yt", 400],
    ["old", 3000],
  ]);

  const { byType, trash } = storageUsage([photo, linkA, video, trashed], sizes);

  expect(byType.image).toEqual({ count: 1, bytes: recordBytes(photo) + 1200 });
  // The favicon is shared by the link and the video: half each.
  expect(byType.link).toEqual({ count: 1, bytes: recordBytes(linkA) + 50 });
  expect(byType.video).toEqual({ count: 1, bytes: recordBytes(video) + 450 });
  expect(byType.post).toBeUndefined();
  expect(trash).toEqual({ count: 1, bytes: recordBytes(trashed) + 3000 });
});

test("an empty vault uses nothing", () => {
  expect(storageUsage([], new Map())).toEqual({ byType: {}, trash: { count: 0, bytes: 0 } });
});

test("usedBytes adds every type and Trash; limitShare is undefined without a limit", () => {
  const usage = {
    byType: { image: { count: 2, bytes: 700 }, link: { count: 1, bytes: 100 } },
    trash: { count: 1, bytes: 200 },
  };
  expect(usedBytes(usage)).toBe(1000);
  expect(limitShare(1000, 2000)).toBe(0.5);
  expect(limitShare(1000, null)).toBeUndefined();
});
