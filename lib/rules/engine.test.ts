import { expect, test } from "bun:test";

import {
  compileRegex,
  fieldValue,
  matchesRules,
  matchingCategories,
  MAX_REGEX_LENGTH,
} from "./engine";
import type { AutoFilterRuleGroup, SavedItem, UserCategory } from "../../types/vault";

const item = (extra: Partial<SavedItem> = {}): SavedItem => ({
  id: "i1",
  type: "link",
  title: "Octocat / Hello World",
  url: "https://github.com/octocat/hello-world",
  domain: "github.com",
  categoryIds: [],
  isPinned: false,
  createdAt: 1,
  updatedAt: 1,
  ...extra,
});

const group = (
  match: AutoFilterRuleGroup["match"],
  ...conditions: AutoFilterRuleGroup["conditions"]
): AutoFilterRuleGroup => ({ match, conditions });

const category = (id: string, rules?: AutoFilterRuleGroup): UserCategory => ({
  id,
  name: id,
  icon: "",
  color: "",
  defaultLayout: "grid",
  pinnedToDropDock: false,
  sortOrder: 0,
  rules,
  createdAt: 1,
});

test("operators are case-insensitive", () => {
  const i = item();
  expect(
    matchesRules(i, group("all", { field: "domain", operator: "equals", value: "GitHub.com" })),
  ).toBe(true);
  expect(
    matchesRules(i, group("all", { field: "title", operator: "contains", value: "hello" })),
  ).toBe(true);
  expect(
    matchesRules(
      i,
      group("all", { field: "url", operator: "startsWith", value: "HTTPS://github" }),
    ),
  ).toBe(true);
  expect(
    matchesRules(i, group("all", { field: "domain", operator: "equals", value: "github" })),
  ).toBe(false);
});

test("Match ALL requires every condition, Match ANY just one", () => {
  const i = item();
  const conditions: AutoFilterRuleGroup["conditions"] = [
    { field: "domain", operator: "contains", value: "github.com" },
    { field: "type", operator: "equals", value: "image" },
  ];
  expect(matchesRules(i, group("all", ...conditions))).toBe(false);
  expect(matchesRules(i, group("any", ...conditions))).toBe(true);
});

test("regex matches, and invalid or oversized patterns never match or throw", () => {
  const i = item();
  expect(
    matchesRules(i, group("all", { field: "url", operator: "regex", value: "octo(cat|dog)" })),
  ).toBe(true);
  expect(compileRegex("([unclosed")).toBeNull();
  expect(
    matchesRules(i, group("any", { field: "url", operator: "regex", value: "([unclosed" })),
  ).toBe(false);
  expect(compileRegex("a".repeat(MAX_REGEX_LENGTH + 1))).toBeNull();
});

test("empty groups and blank conditions never match", () => {
  const i = item();
  expect(matchesRules(i, undefined)).toBe(false);
  expect(matchesRules(i, group("all"))).toBe(false);
  expect(matchesRules(i, group("all", { field: "title", operator: "contains", value: "  " }))).toBe(
    false,
  );
  // A blank condition is ignored rather than failing an ALL group.
  expect(
    matchesRules(
      i,
      group(
        "all",
        { field: "title", operator: "contains", value: "" },
        { field: "domain", operator: "equals", value: "github.com" },
      ),
    ),
  ).toBe(true);
});

test("text and platform fields read post, quote and video metadata", () => {
  const post = item({
    type: "post",
    postMeta: { platform: "reddit", bodyText: "Show HN alternative", attachmentHashes: [] },
  });
  expect(fieldValue(post, "platform")).toBe("reddit");
  expect(fieldValue(post, "text")).toContain("Show HN");
  const video = item({ type: "video", videoMeta: { platform: "youtube" } });
  expect(
    matchesRules(video, group("all", { field: "platform", operator: "equals", value: "youtube" })),
  ).toBe(true);
  const quote = item({ type: "quote", quoteMeta: { text: "Simplicity is prerequisite" } });
  expect(
    matchesRules(quote, group("all", { field: "text", operator: "contains", value: "simplicity" })),
  ).toBe(true);
});

test("a type rule matches text items by their shown name or their stored name", () => {
  const quote = item({ type: "quote", quoteMeta: { text: "Simplicity" } });
  for (const value of ["text", "Text", "quote"]) {
    expect(matchesRules(quote, group("all", { field: "type", operator: "equals", value }))).toBe(
      true,
    );
  }
  expect(
    matchesRules(quote, group("all", { field: "type", operator: "regex", value: "^te" })),
  ).toBe(true);
  const link = item({ type: "link" });
  expect(
    matchesRules(link, group("all", { field: "type", operator: "equals", value: "text" })),
  ).toBe(false);
});

test("matchingCategories returns only categories whose rules match", () => {
  const cats = [
    category("gh", group("all", { field: "domain", operator: "contains", value: "github.com" })),
    category("img", group("all", { field: "type", operator: "equals", value: "image" })),
    category("manual"),
  ];
  expect(matchingCategories(item(), cats).map((c) => c.id)).toEqual(["gh"]);
});
