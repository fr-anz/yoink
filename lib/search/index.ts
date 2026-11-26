import MiniSearch, { type AsPlainObject, type Options } from "minisearch";

import type { SavedItem } from "../../types/vault";

/** Bump when fields, boosts or tokenization change: stored snapshots are then rebuilt. */
export const SEARCH_SCHEMA_VERSION = 1;

const FIELDS = {
  title: (i: SavedItem) => i.title,
  userNotes: (i: SavedItem) => i.userNotes,
  bodyText: (i: SavedItem) => i.postMeta?.bodyText,
  quoteText: (i: SavedItem) => i.quoteMeta?.text,
  altText: (i: SavedItem) => i.imageMeta?.altText,
  author: (i: SavedItem) =>
    [i.postMeta?.authorName, i.postMeta?.authorHandle, i.videoMeta?.channelName]
      .filter(Boolean)
      .join(" ") || undefined,
  domain: (i: SavedItem) => i.domain,
  url: (i: SavedItem) => i.url,
} satisfies Record<string, (item: SavedItem) => string | undefined>;

type Field = keyof typeof FIELDS;

const OPTIONS: Options<SavedItem> = {
  fields: Object.keys(FIELDS),
  // Also called for the id field, which is not in FIELDS.
  extractField: (item, field) =>
    field === "id" ? item.id : (FIELDS[field as Field]?.(item) ?? ""),
  searchOptions: {
    boost: { title: 3, userNotes: 2, bodyText: 1.5, quoteText: 1.5, domain: 1.5 },
    prefix: true,
    fuzzy: 0.2,
    combineWith: "AND",
  },
};

/** What is persisted: the MiniSearch index plus the `updatedAt` each document was indexed at. */
export interface SearchSnapshot {
  version: number;
  index: AsPlainObject;
  docs: Array<[id: string, updatedAt: number]>;
}

/**
 * Full-text index over every item (Trash included; views filter afterwards).
 * Kept current by `sync`, which diffs the vault against what is indexed, so
 * every create, edit, restore and delete becomes an incremental add / replace /
 * discard no matter which extension context made the change.
 */
export class SearchIndex {
  private constructor(
    private readonly ms: MiniSearch<SavedItem>,
    private readonly indexed: Map<string, number>,
  ) {}

  static empty(): SearchIndex {
    return new SearchIndex(new MiniSearch(OPTIONS), new Map());
  }

  /** Restore a snapshot; an outdated or corrupt one yields an empty index. */
  static fromSnapshot(snapshot: SearchSnapshot | undefined): SearchIndex {
    if (snapshot?.version !== SEARCH_SCHEMA_VERSION) return SearchIndex.empty();
    try {
      return new SearchIndex(MiniSearch.loadJS(snapshot.index, OPTIONS), new Map(snapshot.docs));
    } catch {
      return SearchIndex.empty();
    }
  }

  get size(): number {
    return this.indexed.size;
  }

  /** Bring the index in line with `items`. Returns true if anything changed. */
  sync(items: readonly SavedItem[]): boolean {
    let changed = false;
    const seen = new Set<string>();
    for (const item of items) {
      seen.add(item.id);
      const at = this.indexed.get(item.id);
      if (at === item.updatedAt) continue;
      if (at === undefined) this.ms.add(item);
      else this.ms.replace(item);
      this.indexed.set(item.id, item.updatedAt);
      changed = true;
    }
    for (const id of this.indexed.keys()) {
      if (seen.has(id)) continue;
      this.ms.discard(id);
      this.indexed.delete(id);
      changed = true;
    }
    return changed;
  }

  /** Relevance score per matching item id; empty for a blank query. */
  search(query: string): Map<string, number> {
    const q = query.trim();
    if (!q) return new Map();
    return new Map(this.ms.search(q).map((r) => [r.id as string, r.score]));
  }

  toSnapshot(): SearchSnapshot {
    return {
      version: SEARCH_SCHEMA_VERSION,
      index: this.ms.toJSON(),
      docs: Array.from(this.indexed),
    };
  }
}
