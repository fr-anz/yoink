import { expect, test } from "bun:test";

import { croppedTall, displayTitle, imageRatio, initialOf } from "./display";

test("initialOf takes the first letter after a handle prefix", () => {
  expect(initialOf("Aleksandra Wiśniewska-Kowalczyk")).toBe("A");
  expect(initialOf("u/rustacean_rachel")).toBe("R");
  expect(initialOf("@layla.design")).toBe("L");
  expect(initialOf("łukasz")).toBe("Ł");
  expect(initialOf("ليلى عبد الرحمن")).toBe("ل");
});

test("initialOf never cuts an emoji in half", () => {
  expect(initialOf("🦊 Jo")).toBe("J");
  expect(initialOf("🧑🏽‍💻")).toBe("🧑🏽‍💻");
  expect(initialOf("")).toBeUndefined();
  expect(initialOf("  ")).toBeUndefined();
  expect(initialOf(undefined)).toBeUndefined();
});

test("displayTitle falls back for pages without a title", () => {
  const base = { type: "link" as const, title: "" };
  expect(displayTitle({ ...base, title: "Hello" })).toBe("Hello");
  expect(displayTitle({ ...base, domain: "intranet.example.com" })).toBe("intranet.example.com");
  expect(displayTitle({ ...base, url: "https://x.test/" })).toBe("https://x.test/");
  expect(displayTitle(base)).toBe("Link");
  expect(displayTitle({ ...base, title: "   ", domain: "a.test" })).toBe("a.test");
});

test("imageRatio crops extreme shapes into the card range", () => {
  expect(imageRatio({ width: 1600, height: 900 })).toBe(0.5625);
  expect(imageRatio({ width: 1440, height: 9800 })).toBe(2.5);
  expect(imageRatio({ width: 6000, height: 800 })).toBe(0.4);
  expect(imageRatio(undefined)).toBe(1);
  expect(croppedTall({ width: 1440, height: 9800 })).toBe(true);
  expect(croppedTall({ width: 1170, height: 2532 })).toBe(false);
});
