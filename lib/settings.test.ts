import { expect, test } from "bun:test";

import { DEFAULT_SETTINGS, isDomainBlocked, normalizeHost, normalizeSettings } from "./settings";

test("normalizeHost accepts hostnames and URLs", () => {
  expect(normalizeHost("WWW.Figma.com")).toBe("figma.com");
  expect(normalizeHost("https://app.notion.so/page?x=1")).toBe("app.notion.so");
  expect(normalizeHost("  ")).toBe("");
});

test("isDomainBlocked matches exact hosts and subdomains only", () => {
  const blocklist = ["figma.com", "trello.com"];
  expect(isDomainBlocked("www.figma.com", blocklist)).toBe(true);
  expect(isDomainBlocked("design.figma.com", blocklist)).toBe(true);
  expect(isDomainBlocked("notfigma.com", blocklist)).toBe(false);
  expect(isDomainBlocked("example.com", blocklist)).toBe(false);
  expect(isDomainBlocked("example.com", [""])).toBe(false);
});

test("normalizeSettings fills defaults and caps dock categories", () => {
  const categories = Array.from({ length: 7 }, (_, i) => ({
    id: `${i}`,
    name: `c${i}`,
    icon: "*",
    color: "#000",
  }));
  const settings = normalizeSettings({
    dock: { edge: "left" } as never,
    pinnedDockCategories: categories,
  });
  expect(settings.dock).toEqual({ ...DEFAULT_SETTINGS.dock, edge: "left" });
  expect(settings.pinnedDockCategories).toHaveLength(5);
  expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS);
});
