import { useEffect, useMemo, useRef, useState } from "react";

import { db, loadSearchIndex, saveSearchIndex } from "../lib/db";
import { SearchIndex } from "../lib/search";
import type { SavedItem } from "../types/vault";

const PERSIST_DELAY_MS = 2000;

/**
 * Full-text search over the live vault. The index snapshot is restored from
 * IndexedDB once, synced incrementally with every `items` update, and saved
 * back shortly after it changes.
 *
 * Returns relevance scores per item id, `undefined` for a blank query, and
 * no hits while the index is still loading.
 */
export function useSearch(
  items: readonly SavedItem[] | undefined,
  query: string,
): ReadonlyMap<string, number> | undefined {
  const [index, setIndex] = useState<SearchIndex>();
  const saveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    let cancelled = false;
    void loadSearchIndex(db)
      .catch(() => SearchIndex.empty())
      .then((loaded) => {
        if (!cancelled) setIndex(loaded);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Syncing is idempotent and cheap (an id/updatedAt diff over the vault).
  const synced = useMemo(
    () => (index && items ? { index, changed: index.sync(items) } : undefined),
    [index, items],
  );

  const rank = useMemo(() => {
    if (!query.trim()) return undefined;
    return synced ? synced.index.search(query) : new Map<string, number>();
  }, [synced, query]);

  // Throttled save: the snapshot is written at most once per delay, with the latest state.
  useEffect(() => {
    if (!synced?.changed || saveTimer.current) return;
    saveTimer.current = setTimeout(() => {
      saveTimer.current = undefined;
      void saveSearchIndex(db, synced.index);
    }, PERSIST_DELAY_MS);
  }, [synced]);
  useEffect(() => () => clearTimeout(saveTimer.current), []);

  return rank;
}
