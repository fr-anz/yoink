import { expect, test } from "bun:test";

import { pickLargestFromSrcset } from "./drag";

const base = "https://site.com/page";

test("picks the widest w-descriptor candidate", () => {
  expect(pickLargestFromSrcset("/s.jpg 320w, /m.jpg 800w, /l.jpg 1600w", base)).toBe(
    "https://site.com/l.jpg",
  );
});

test("picks the highest density x-descriptor candidate", () => {
  expect(pickLargestFromSrcset("a.jpg, b.jpg 2x, c.jpg 1.5x", base)).toBe("https://site.com/b.jpg");
});

test("keeps commas inside candidate URLs", () => {
  expect(
    pickLargestFromSrcset(
      "https://cdn.com/f_auto,w_200/x.jpg 200w, https://cdn.com/f_auto,w_900/x.jpg 900w",
      base,
    ),
  ).toBe("https://cdn.com/f_auto,w_900/x.jpg");
});

test("returns undefined for an empty srcset", () => {
  expect(pickLargestFromSrcset("", base)).toBeUndefined();
});
