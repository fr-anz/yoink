import { expect, test } from "bun:test";

import {
  countItems,
  defaultLayoutFor,
  emptyCounts,
  filterAndSort,
  inView,
  tallyItem,
  type LibraryQuery,
} from "./library";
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

const items = [
  item("b-image", { type: "image", categoryIds: ["ui"], createdAt: 3 }),
  item("a-post", { type: "post", isPinned: true, createdAt: 2 }),
  item("c-link", { categoryIds: ["ui"], createdAt: 1 }),
  item("trashed", { type: "image", categoryIds: ["ui"], deletedAt: 9, createdAt: 4 }),
];

const ids = (query: LibraryQuery) => filterAndSort(items, query).map((i) => i.id);

test("smart views select the right items and hide Trash everywhere else", () => {
  const base = { types: [], sort: "newest" } as const;
  expect(ids({ ...base, view: { kind: "smart", id: "all" } })).toEqual([
    "b-image",
    "a-post",
    "c-link",
  ]);
  expect(ids({ ...base, view: { kind: "smart", id: "inbox" } })).toEqual(["a-post"]);
  expect(ids({ ...base, view: { kind: "smart", id: "pinned" } })).toEqual(["a-post"]);
  expect(ids({ ...base, view: { kind: "smart", id: "image" } })).toEqual(["b-image"]);
  expect(ids({ ...base, view: { kind: "smart", id: "trash" } })).toEqual(["trashed"]);
  expect(inView(items[3]!, { kind: "category", id: "ui" })).toBe(false);
});

test("type chips narrow a category view; sort orders apply", () => {
  const view = { kind: "category", id: "ui" } as const;
  expect(ids({ view, types: ["image"], sort: "newest" })).toEqual(["b-image"]);
  expect(ids({ view, types: [], sort: "oldest" })).toEqual(["c-link", "b-image"]);
  expect(ids({ view: { kind: "smart", id: "all" }, types: [], sort: "title" })).toEqual([
    "a-post",
    "b-image",
    "c-link",
  ]);
});

test("search scores keep only hits within the view, ordered by relevance", () => {
  const rank = new Map([
    ["c-link", 5],
    ["b-image", 2],
    ["a-post", 2],
    ["trashed", 9],
  ]);
  const all = { kind: "smart", id: "all" } as const;
  // Relevance beats the sort order; ties fall back to newest first. Trash stays out.
  expect(
    filterAndSort(items, { view: all, types: [], sort: "oldest" }, rank).map((i) => i.id),
  ).toEqual(["c-link", "b-image", "a-post"]);
  expect(
    filterAndSort(
      items,
      { view: { kind: "category", id: "ui" }, types: ["image"], sort: "newest" },
      rank,
    ).map((i) => i.id),
  ).toEqual(["b-image"]);
  expect(filterAndSort(items, { view: all, types: [], sort: "newest" }, new Map())).toEqual([]);
});

test("tallyItem counts every view in one pass", () => {
  const counts = emptyCounts();
  for (const i of items) tallyItem(counts, i);
  expect(counts.smart).toMatchObject({ all: 3, inbox: 1, pinned: 1, image: 1, post: 1, trash: 1 });
  expect(counts.categories).toEqual({ ui: 2 });
  expect(countItems(items)).toEqual(counts);
});

test("default layouts follow content type, categories use their own", () => {
  expect(defaultLayoutFor({ kind: "smart", id: "image" })).toBe("masonry");
  expect(defaultLayoutFor({ kind: "smart", id: "all" })).toBe("masonry");
  expect(defaultLayoutFor({ kind: "smart", id: "post" })).toBe("grid");
  expect(defaultLayoutFor({ kind: "smart", id: "video" })).toBe("list");
  expect(defaultLayoutFor({ kind: "category", id: "x" }, "list")).toBe("list");
});
