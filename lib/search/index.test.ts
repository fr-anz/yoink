import { expect, test } from "bun:test";

import { SEARCH_SCHEMA_VERSION, SearchIndex } from ".";
import type { SavedItem } from "../../types/vault";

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

const ids = (index: SearchIndex, q: string) => [...index.search(q).keys()];

const vault = [
  item("title", { title: "Brutalist landing pages" }),
  item("notes", { title: "Untitled", userNotes: "brutalist reference for the pitch" }),
  item("post", {
    type: "post",
    title: "Thread",
    postMeta: {
      platform: "x",
      authorName: "Ada Lovelace",
      authorHandle: "@ada",
      bodyText: "Notes on the analytical engine",
      attachmentHashes: [],
    },
  }),
  item("quote", {
    type: "quote",
    quoteMeta: { text: "Simplicity is prerequisite for reliability" },
  }),
  item("image", {
    type: "image",
    imageMeta: { width: 1, height: 1, mimeType: "image/png", sizeBytes: 1, altText: "Red bicycle" },
  }),
  item("link", { url: "https://github.com/oven-sh/bun", domain: "github.com" }),
];

test("searches every indexed field, including nested post, quote and image text", () => {
  const index = SearchIndex.empty();
  index.sync(vault);
  expect(ids(index, "analytical")).toEqual(["post"]);
  expect(ids(index, "ada")).toEqual(["post"]);
  expect(ids(index, "simplicity")).toEqual(["quote"]);
  expect(ids(index, "bicycle")).toEqual(["image"]);
  expect(ids(index, "github")).toEqual(["link"]);
  expect(ids(index, "oven")).toEqual(["link"]);
});

test("title matches outrank notes matches", () => {
  const index = SearchIndex.empty();
  index.sync(vault);
  expect(ids(index, "brutalist")).toEqual(["title", "notes"]);
});

test("prefix and typo-tolerant matching; all words must match", () => {
  const index = SearchIndex.empty();
  index.sync(vault);
  expect(ids(index, "brutal")).toEqual(["title", "notes"]);
  expect(ids(index, "simplicty")).toEqual(["quote"]);
  expect(ids(index, "brutalist pitch")).toEqual(["notes"]);
  expect(ids(index, "  ")).toEqual([]);
});

test("sync adds, replaces and discards incrementally", () => {
  const index = SearchIndex.empty();
  expect(index.sync([item("a", { title: "alpha" })])).toBe(true);
  expect(index.sync([item("a", { title: "alpha" })])).toBe(false);

  expect(index.sync([item("a", { title: "omega", updatedAt: 2 })])).toBe(true);
  expect(ids(index, "alpha")).toEqual([]);
  expect(ids(index, "omega")).toEqual(["a"]);

  expect(index.sync([])).toBe(true);
  expect(ids(index, "omega")).toEqual([]);
  expect(index.size).toBe(0);
});

test("snapshots restore the index; outdated or corrupt snapshots start empty", () => {
  const index = SearchIndex.empty();
  index.sync(vault);
  const snapshot = structuredClone(index.toSnapshot());

  const restored = SearchIndex.fromSnapshot(snapshot);
  expect(ids(restored, "bicycle")).toEqual(["image"]);
  expect(restored.sync(vault)).toBe(false);

  expect(SearchIndex.fromSnapshot({ ...snapshot, version: SEARCH_SCHEMA_VERSION + 1 }).size).toBe(
    0,
  );
  expect(SearchIndex.fromSnapshot({ ...snapshot, index: {} as never }).size).toBe(0);
  expect(SearchIndex.fromSnapshot(undefined).size).toBe(0);
});
