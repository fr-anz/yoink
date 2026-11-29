import { expect, test } from "bun:test";

import { ICONS } from "./icons";

// CSS can't import the icon set, so the stylesheet carries copies of these paths as data
// URIs. After `bun run icons` changes one, update its copy in assets/tailwind.css.
test("icons drawn in CSS match the generated set", async () => {
  const css = await Bun.file(new URL("../assets/tailwind.css", import.meta.url)).text();
  for (const name of ["check", "chevronDown"] as const) {
    expect(css).toContain(`d='${ICONS[name]}'`);
  }
});
