import { useEffect, useState } from "react";

import { db, type VaultDB } from "../lib/db";

/**
 * Object URL for a stored blob, revoked on unmount or hash change so scrolling long
 * lists never leaks decoded image memory. Blobs are immutable per hash, so a one-shot
 * read is enough (no live query). `missing` is true once the read finds no blob (a
 * damaged import): callers show a placeholder instead of an empty box.
 */
export function useBlob(
  hash: string | undefined,
  vault: VaultDB = db,
): { url: string | undefined; missing: boolean } {
  const [state, setState] = useState<{ hash: string; url?: string }>();

  useEffect(() => {
    if (!hash) return;
    let objectUrl: string | undefined;
    let cancelled = false;
    void vault.blobs.get(hash).then((record) => {
      if (cancelled) return;
      if (!record) return setState({ hash });
      objectUrl = URL.createObjectURL(record.blob);
      setState({ hash, url: objectUrl });
    });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [hash, vault]);

  // Never return a URL from a previous hash (it has been revoked).
  if (!hash || state?.hash !== hash) return { url: undefined, missing: false };
  return { url: state.url, missing: !state.url };
}

/** Object URL for a stored blob (see `useBlob`). */
export const useBlobUrl = (hash: string | undefined, vault: VaultDB = db) =>
  useBlob(hash, vault).url;
