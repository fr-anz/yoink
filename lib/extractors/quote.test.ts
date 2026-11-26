import { expect, test } from "bun:test";

import { buildTextFragmentUrl } from "./quote";

test("short quotes link the whole text and replace any existing fragment", () => {
  expect(buildTextFragmentUrl("https://ex.com/a#intro", "Hello,  world - again")).toBe(
    "https://ex.com/a#:~:text=Hello%2C%20world%20%2D%20again",
  );
});

test("long quotes use textStart,textEnd", () => {
  const text = "one two three four five six seven eight nine ten eleven twelve";
  expect(buildTextFragmentUrl("https://ex.com/a", text)).toBe(
    "https://ex.com/a#:~:text=one%20two%20three%20four,nine%20ten%20eleven%20twelve",
  );
});

test("non-web pages and empty text return undefined", () => {
  expect(buildTextFragmentUrl("chrome://settings", "hi")).toBeUndefined();
  expect(buildTextFragmentUrl("https://ex.com", "   ")).toBeUndefined();
  expect(buildTextFragmentUrl(undefined, "hi")).toBeUndefined();
});
