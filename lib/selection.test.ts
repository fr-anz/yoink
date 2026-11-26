import { expect, test } from "bun:test";

import { clickSelect, EMPTY_SELECTION, pruneSelection } from "./selection";

const order = ["a", "b", "c", "d", "e"];
const ids = (s: { ids: ReadonlySet<string> }) => [...s.ids].toSorted();

test("plain clicks toggle and move the anchor", () => {
  let s = clickSelect(EMPTY_SELECTION, order, "b");
  s = clickSelect(s, order, "d");
  expect(ids(s)).toEqual(["b", "d"]);
  expect(s.anchor).toBe("d");
  s = clickSelect(s, order, "b");
  expect(ids(s)).toEqual(["d"]);
});

test("Shift+Click selects the range from the anchor, in either direction", () => {
  let s = clickSelect(EMPTY_SELECTION, order, "b");
  s = clickSelect(s, order, "d", true);
  expect(ids(s)).toEqual(["b", "c", "d"]);
  // Re-ranging from the same anchor replaces the range.
  s = clickSelect(s, order, "a", true);
  expect(ids(s)).toEqual(["a", "b"]);
  expect(s.anchor).toBe("b");
});

test("Shift+Click without an anchor acts like a plain click", () => {
  expect(ids(clickSelect(EMPTY_SELECTION, order, "c", true))).toEqual(["c"]);
});

test("pruneSelection drops hidden ids and keeps identity when nothing changes", () => {
  const s = clickSelect(clickSelect(EMPTY_SELECTION, order, "a"), order, "c");
  expect(pruneSelection(s, order)).toBe(s);
  const pruned = pruneSelection(s, ["a", "b"]);
  expect(ids(pruned)).toEqual(["a"]);
  expect(pruned.anchor).toBeNull();
});
