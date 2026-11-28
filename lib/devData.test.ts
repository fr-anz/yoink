import { expect, test } from "bun:test";

import { DEV_DATA_STATES, devVault, isDevDataState } from "./devData";

test("every dev data state is a consistent vault", () => {
  for (const state of DEV_DATA_STATES) {
    const { categories, items, media } = devVault(state);
    const categoryIds = new Set(categories.map((c) => c.id));
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
    for (const item of items)
      for (const id of item.categoryIds) expect(categoryIds.has(id)).toBe(true);
    expect(new Set(media.map((m) => m.hash)).size).toBe(media.length);
  }
});

test("states cover empty, one and huge", () => {
  expect(devVault("empty").items).toHaveLength(0);
  expect(devVault("one").items).toHaveLength(1);
  expect(devVault("huge").items).toHaveLength(1000);
  expect(devVault("huge").categories).toHaveLength(60);
});

test("the worst case keeps derived titles within the classifier's limit", () => {
  const titles = devVault("worst").items.map((i) => i.title);
  expect(Math.max(...titles.map((t) => t.length))).toBeLessThanOrEqual(140);
  // Some media is deliberately missing (a damaged import).
  const { items, media } = devVault("worst");
  const drawn = new Set(media.map((m) => m.hash));
  expect(items.some((i) => i.primaryMediaHash && !drawn.has(i.primaryMediaHash))).toBe(true);
});

test("isDevDataState accepts only known states", () => {
  expect(isDevDataState("worst")).toBe(true);
  expect(isDevDataState("demo")).toBe(false);
  expect(isDevDataState(null)).toBe(false);
});
