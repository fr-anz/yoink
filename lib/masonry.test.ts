import { expect, test } from "bun:test";

import { diffIds, layoutMasonry, visibleRange } from "./masonry";

test("each card goes to the shortest column, ties to the leftmost", () => {
  const { tops, lanes, height } = layoutMasonry([100, 50, 80, 30, 40], 3, 10);
  // Row one fills lanes 0, 1, 2. Then lane 1 (ends 50) is shortest; after that it
  // ends at 90, so lane 2 (ends 80) takes the last card.
  expect([...lanes]).toEqual([0, 1, 2, 1, 2]);
  expect([...tops]).toEqual([0, 0, 0, 60, 90]);
  expect(height).toBe(130);
});

test("positions depend only on order and heights, so a re-sort leaves no gaps", () => {
  const heights = [200, 107, 107, 300, 90];
  const sorted = layoutMasonry(heights.toReversed(), 2, 14);
  for (let i = 0; i < 5; i++) {
    const below = [...sorted.tops].findIndex(
      (top, j) => sorted.lanes[j] === sorted.lanes[i] && top > sorted.tops[i]!,
    );
    if (below === -1) continue;
    const gap = sorted.tops[below]! - (sorted.tops[i]! + heights.toReversed()[i]!);
    expect(gap).toBe(14);
  }
});

test("empty input and a single lane", () => {
  expect(layoutMasonry([], 4, 10).height).toBe(0);
  const one = layoutMasonry([10, 20], 1, 5);
  expect([...one.tops]).toEqual([0, 15]);
  expect(one.height).toBe(35);
});

test("visibleRange keeps cards overlapping the window, in order", () => {
  const { tops } = layoutMasonry([100, 100, 100, 100, 100, 100], 2, 0);
  const heights = [100, 100, 100, 100, 100, 100];
  // Rows at 0, 100, 200: a window over 120..180 touches only the middle row.
  expect(visibleRange(tops, heights, 120, 180)).toEqual([2, 3]);
  expect(visibleRange(tops, heights, 0, 1000)).toEqual([0, 1, 2, 3, 4, 5]);
  expect(visibleRange(tops, heights, 400, 500)).toEqual([]);
});

test("seeking deep in a layout includes a tall card and excludes exact boundaries", () => {
  const heights = [1000, ...Array.from({ length: 100 }, () => 10)];
  const { tops, maxHeight } = layoutMasonry(heights, 2, 0);
  expect(visibleRange(tops, heights, 970, 990, maxHeight)).toEqual([0, 98, 99]);
  expect(visibleRange(tops, heights, 1000, 1100, maxHeight)).toEqual([]);
});

const ids = (...xs: string[]) => xs.map((id) => ({ id }));

test("diffIds tells a small edit from a re-filter, and ignores pure reordering", () => {
  expect(diffIds(ids("a", "b", "c"), ids("c", "b", "a"))).toEqual({
    added: [],
    removed: 0,
    edit: false,
  });
  expect(diffIds(ids("a", "b", "c"), ids("n", "a", "c"))).toEqual({
    added: ["n"],
    removed: 1,
    edit: true,
  });
  const many = ids(...Array.from({ length: 20 }, (_, i) => `x${i}`));
  expect(diffIds(many, ids("x0")).edit).toBe(false);
});
