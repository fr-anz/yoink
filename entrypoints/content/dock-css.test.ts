import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { splitShadowRootCss } from "wxt/utils/split-shadow-root-css";

const css = readFileSync(new URL("./dock.css", import.meta.url), "utf8");

// WXT moves `@property` / `@font-face` blocks out of shadow-root CSS with a regex
// that ignores comments. Dev builds keep comments, so a stray mention can delete
// real rules and leave the dock unstyled (it then renders off-screen).
test("WXT's shadow-root CSS split leaves the unminified dock stylesheet intact", () => {
  const { shadowCss, documentCss } = splitShadowRootCss(css);
  expect(documentCss).toBe("");
  expect(shadowCss).toBe(css.trim());
});
