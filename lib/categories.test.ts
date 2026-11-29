import { afterEach, beforeEach, expect, test } from "bun:test";
import { fakeBrowser } from "wxt/testing/fake-browser";

import { canPin, matchesCollectionName, syncDockCategories } from "./categories";
import {
  addCategory,
  applyRulesToExisting,
  countRuleMatches,
  deleteCategory,
  listCategories,
  reorderCategories,
  setCategoryOnItems,
  updateCategory,
  VaultDB,
  type CategoryInput,
} from "./db";
import { getSettings } from "./settings";
import type { SavedItem } from "../types/vault";

const vaults: VaultDB[] = [];
beforeEach(() => fakeBrowser.reset());
afterEach(async () => {
  await Promise.all(vaults.splice(0).map((v) => v.delete()));
});

function makeVault() {
  const vault = new VaultDB(`test-${crypto.randomUUID()}`);
  vaults.push(vault);
  return vault;
}

const input = (name: string, extra: Partial<CategoryInput> = {}): CategoryInput => ({
  name,
  icon: "🎨",
  color: "#2563eb",
  defaultLayout: "masonry",
  pinnedToDropDock: false,
  ...extra,
});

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

test("new categories append to the end and reorder persists", async () => {
  const vault = makeVault();
  const a = await addCategory(vault, input("A"));
  const b = await addCategory(vault, input("B"));
  expect([a.sortOrder, b.sortOrder]).toEqual([0, 1]);
  await reorderCategories(vault, [b.id, a.id]);
  expect((await listCategories(vault)).map((c) => c.name)).toEqual(["B", "A"]);
});

test("deleting a category strips its id from items but keeps the items", async () => {
  const vault = makeVault();
  const cat = await addCategory(vault, input("Design"));
  const other = await addCategory(vault, input("Other"));
  await vault.items.bulkAdd([
    item("1", { categoryIds: [cat.id, other.id] }),
    item("2", { categoryIds: [cat.id] }),
  ]);
  await deleteCategory(vault, cat.id);
  expect(await vault.categories.get(cat.id)).toBeUndefined();
  const items = await vault.items.toArray();
  expect(items.map((i) => i.categoryIds)).toEqual([[other.id], []]);
});

test("pinned categories sync to settings in sidebar order, capped at 5", async () => {
  const vault = makeVault();
  const cats = await Promise.all(
    ["A", "B", "C", "D", "E", "F"].map((n) =>
      addCategory(vault, input(n, { pinnedToDropDock: n !== "B" })),
    ),
  );
  await reorderCategories(vault, cats.map((c) => c.id).toReversed());

  const synced = await syncDockCategories(vault);
  expect(synced.map((c) => c.name)).toEqual(["F", "E", "D", "C", "A"]);
  expect((await getSettings()).pinnedDockCategories).toEqual(synced);

  expect(canPin(await listCategories(vault))).toBe(false);
  expect(canPin(await listCategories(vault), cats[0]!.id)).toBe(true);

  await updateCategory(vault, cats[5]!.id, { pinnedToDropDock: false });
  await deleteCategory(vault, cats[4]!.id);
  expect((await syncDockCategories(vault)).map((c) => c.name)).toEqual(["D", "C", "A"]);
});

test("rule preview counts and retroactive apply skip trashed and already-filed items", async () => {
  const vault = makeVault();
  const cat = await addCategory(vault, input("GitHub"));
  await vault.items.bulkAdd([
    item("1", { domain: "github.com" }),
    item("2", { domain: "github.com", categoryIds: [cat.id] }),
    item("3", { domain: "github.com", deletedAt: 5 }),
    item("4", { domain: "example.com" }),
  ]);
  const rules = {
    match: "all" as const,
    conditions: [{ field: "domain" as const, operator: "contains" as const, value: "github.com" }],
  };
  expect(await countRuleMatches(vault, rules)).toBe(2);
  expect(await applyRulesToExisting(vault, cat.id, rules)).toBe(1);
  expect((await vault.items.get("1"))?.categoryIds).toEqual([cat.id]);
  expect((await vault.items.get("3"))?.categoryIds).toEqual([]);
});

test("setCategoryOnItems adds and removes without duplicates", async () => {
  const vault = makeVault();
  await vault.items.bulkAdd([item("1"), item("2", { categoryIds: ["c"] })]);
  expect(await setCategoryOnItems(vault, ["1", "2"], "c")).toBe(1);
  expect((await vault.items.get("2"))?.categoryIds).toEqual(["c"]);
  expect(await setCategoryOnItems(vault, ["1", "2"], "c", { remove: true })).toBe(2);
  expect((await vault.items.get("1"))?.categoryIds).toEqual([]);
});

test("collection search ignores case, accents and word order", () => {
  expect(matchesCollectionName("Café Reading", "cafe")).toBe(true);
  expect(matchesCollectionName("Café Reading", "READ caf")).toBe(true);
  expect(matchesCollectionName("Design Inspo", "  ")).toBe(true);
  expect(matchesCollectionName("Design Inspo", "recipes")).toBe(false);
  expect(matchesCollectionName("Design Inspo", "design recipes")).toBe(false);
});
