import { useEffect, useMemo, useState } from "react";

import { db, loadSearchIndex, saveSearchIndex } from "../lib/db";
import type { SearchIndex } from "../lib/search";
import type { SavedItem } from "../types/vault";

const PERSIST_DELAY_MS = 2000;
const RELEASE_DELAY_MS = 30_000;

/** Warm the index on focus, including when / focuses the search input.
 * Programmatic searches (e.g. from Collections) also start a load. */
export function useSearch(items: readonly SavedItem[] | undefined, query: string) {
  const [index, setIndex] = useState<SearchIndex>();
  const [requested, setRequested] = useState(false);
  const searching = Boolean(query.trim());
  const needed = requested || searching;
  useEffect(() => {
    if (!needed || index) return;
    let cancelled = false;
    void loadSearchIndex(db).then((loaded) => {
      if (!cancelled) setIndex(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [needed, index]);

  useEffect(() => {
    if (!index || searching) return;
    const timer = setTimeout(() => {
      setRequested(false);
      setIndex(undefined);
    }, RELEASE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [index, searching]);

  // Keep the current view visible during a cold load. Always reconcile the
  // snapshot against the latest live rows before returning any hits.
  const synced = useMemo(
    () => (index && items ? { index, changed: index.sync(items) } : undefined),
    [index, items],
  );
  const rank = useMemo(
    () => (searching ? synced?.index.search(query) : undefined),
    [synced, query, searching],
  );

  useEffect(() => {
    if (!synced?.changed) return;
    const timer = setTimeout(() => {
      void saveSearchIndex(db, synced.index).catch(() => {
        // The snapshot is disposable. A later search can rebuild it from the vault.
      });
    }, PERSIST_DELAY_MS);
    return () => clearTimeout(timer);
  }, [synced]);

  return { rank, prepareSearch: () => setRequested(true) };
}
