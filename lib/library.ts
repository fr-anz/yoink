import { ITEM_TYPES, type CategoryLayout, type ItemType, type SavedItem } from "../types/vault";

/** Not in Trash. */
export const isActive = (item: SavedItem): boolean => item.deletedAt == null;

export const SMART_VIEWS = ["all", "inbox", "pinned", ...ITEM_TYPES, "trash"] as const;
export type SmartView = (typeof SMART_VIEWS)[number];

export type LibraryView = { kind: "smart"; id: SmartView } | { kind: "category"; id: string };

export const SORT_ORDERS = ["newest", "oldest", "title"] as const;
export type SortOrder = (typeof SORT_ORDERS)[number];

export interface LibraryQuery {
  view: LibraryView;
  /** Secondary type chips; empty means every type. */
  types: readonly ItemType[];
  sort: SortOrder;
}

const isType = (id: string): id is ItemType => (ITEM_TYPES as readonly string[]).includes(id);

/** True when the item belongs to the view (before the secondary type chips). */
export function inView(item: SavedItem, view: LibraryView): boolean {
  if (view.kind === "smart" && view.id === "trash") return !isActive(item);
  if (!isActive(item)) return false;
  if (view.kind === "category") return item.categoryIds.includes(view.id);
  if (view.id === "all") return true;
  if (view.id === "inbox") return item.categoryIds.length === 0;
  if (view.id === "pinned") return item.isPinned;
  return isType(view.id) && item.type === view.id;
}

export function matchesQuery(item: SavedItem, { view, types }: LibraryQuery): boolean {
  return inView(item, view) && (types.length === 0 || types.includes(item.type));
}

const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

export function compareItems(sort: SortOrder): (a: SavedItem, b: SavedItem) => number {
  if (sort === "oldest") return (a, b) => a.createdAt - b.createdAt;
  if (sort === "title")
    return (a, b) => collator.compare(a.title, b.title) || b.createdAt - a.createdAt;
  return (a, b) => b.createdAt - a.createdAt;
}

/**
 * Items for a view. With search scores (`rank`), only hits are kept and they
 * are ordered by relevance, newest first on ties, instead of by `query.sort`.
 */
export function filterAndSort(
  items: readonly SavedItem[],
  query: LibraryQuery,
  rank?: ReadonlyMap<string, number>,
): SavedItem[] {
  const newest = compareItems("newest");
  return items
    .filter((item) => (!rank || rank.has(item.id)) && matchesQuery(item, query))
    .toSorted(
      rank
        ? (a, b) => (rank.get(b.id) ?? 0) - (rank.get(a.id) ?? 0) || newest(a, b)
        : compareItems(query.sort),
    );
}

export interface LibraryCounts {
  smart: Record<SmartView, number>;
  /** Active items per category id. */
  categories: Record<string, number>;
}

export function emptyCounts(): LibraryCounts {
  return {
    smart: Object.fromEntries(SMART_VIEWS.map((v) => [v, 0])) as Record<SmartView, number>,
    categories: {},
  };
}

/** Add one item to sidebar counts (single pass over the vault). */
export function tallyItem(counts: LibraryCounts, item: SavedItem): void {
  if (!isActive(item)) {
    counts.smart.trash++;
    return;
  }
  counts.smart.all++;
  counts.smart[item.type]++;
  if (item.isPinned) counts.smart.pinned++;
  if (item.categoryIds.length === 0) counts.smart.inbox++;
  for (const id of item.categoryIds) counts.categories[id] = (counts.categories[id] ?? 0) + 1;
}

/** Sidebar counts for every smart view and category. */
export function countItems(items: readonly SavedItem[]): LibraryCounts {
  const counts = emptyCounts();
  for (const item of items) tallyItem(counts, item);
  return counts;
}

/**
 * Layout a view opens with: Masonry for visual views, card grid for
 * reading-heavy types, compact list for links/videos. Categories use their own default.
 */
export function defaultLayoutFor(view: LibraryView, categoryLayout?: CategoryLayout) {
  if (view.kind === "category") return categoryLayout ?? "masonry";
  switch (view.id) {
    case "post":
    case "quote":
      return "grid";
    case "link":
    case "video":
    case "trash":
      return "list";
    default:
      return "masonry";
  }
}
