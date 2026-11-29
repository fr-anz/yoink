import type { AutoFilterRuleGroup, SavedItem, UserCategory } from "../../types/vault";

export type RuleCondition = AutoFilterRuleGroup["conditions"][number];
export type RuleField = RuleCondition["field"];
export type RuleOperator = RuleCondition["operator"];

export const RULE_FIELDS: readonly RuleField[] = [
  "type",
  "domain",
  "url",
  "title",
  "text",
  "platform",
];
export const RULE_OPERATORS: readonly RuleOperator[] = [
  "equals",
  "contains",
  "startsWith",
  "regex",
];

/** Longer patterns are rejected: they are rarely intended and raise backtracking risk. */
export const MAX_REGEX_LENGTH = 200;
/** Regexes only see this many characters of a field, bounding worst-case backtracking. */
const MAX_REGEX_INPUT = 2000;

const regexCache = new Map<string, RegExp | null>();

/** Compile a user pattern case-insensitively; `null` when invalid or too long. */
export function compileRegex(pattern: string): RegExp | null {
  const cached = regexCache.get(pattern);
  if (cached !== undefined) return cached;
  let re: RegExp | null = null;
  if (pattern.length <= MAX_REGEX_LENGTH) {
    try {
      re = new RegExp(pattern, "i");
    } catch {
      re = null;
    }
  }
  if (regexCache.size > 500) regexCache.clear();
  regexCache.set(pattern, re);
  return re;
}

/** Text the `field` refers to for an item (empty string when absent). */
export function fieldValue(item: SavedItem, field: RuleField): string {
  switch (field) {
    case "type":
      return item.type;
    case "domain":
      return item.domain ?? "";
    case "url":
      return item.url ?? item.sourcePageUrl ?? "";
    case "title":
      return item.title;
    case "text":
      return [
        item.postMeta?.bodyText,
        item.quoteMeta?.text,
        item.description,
        item.imageMeta?.altText,
      ]
        .filter(Boolean)
        .join("\n");
    case "platform":
      return item.postMeta?.platform ?? item.videoMeta?.platform ?? "";
  }
}

/**
 * Other names a `type` rule may use for a type. Users see `quote` as "Text", so a rule
 * can say either; rules saved before the rename keep working.
 */
const TYPE_ALIASES: Partial<Record<SavedItem["type"], string>> = { quote: "text" };

export function matchesCondition(item: SavedItem, condition: RuleCondition): boolean {
  const alias = condition.field === "type" ? TYPE_ALIASES[item.type] : undefined;
  return (
    matchesValue(fieldValue(item, condition.field), condition) ||
    (alias !== undefined && matchesValue(alias, condition))
  );
}

function matchesValue(actual: string, { operator, value }: RuleCondition): boolean {
  if (operator === "regex") {
    const re = compileRegex(value);
    return re ? re.test(actual.slice(0, MAX_REGEX_INPUT)) : false;
  }
  const a = actual.toLowerCase();
  const v = value.trim().toLowerCase();
  if (operator === "equals") return a === v;
  if (operator === "contains") return a.includes(v);
  return a.startsWith(v);
}

/** Conditions with an empty value are incomplete (still being edited) and are ignored. */
export function activeConditions(group: AutoFilterRuleGroup | undefined): RuleCondition[] {
  return (group?.conditions ?? []).filter((c) => c.value.trim() !== "");
}

/** True when the item satisfies the rule group. A group without usable conditions never matches. */
export function matchesRules(item: SavedItem, group: AutoFilterRuleGroup | undefined): boolean {
  const conditions = activeConditions(group);
  if (!conditions.length) return false;
  return group?.match === "any"
    ? conditions.some((c) => matchesCondition(item, c))
    : conditions.every((c) => matchesCondition(item, c));
}

/** IDs of categories whose rules match the item, in category order. */
export function matchingCategories(item: SavedItem, categories: readonly UserCategory[]) {
  return categories.filter((c) => matchesRules(item, c.rules));
}
