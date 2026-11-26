import { useEffect, useState } from "react";

import { db, type VaultDB } from "../lib/db";

/**
 * Object URL for a stored blob, revoked on unmount or hash change so
 * scrolling long lists never leaks decoded image memory. Blobs are immutable
 * per hash, so a one-shot read is enough (no live query).
 */
export function useBlobUrl(hash: string | undefined, vault: VaultDB = db): string | undefined {
  const [state, setState] = useState<{ hash: string; url: string }>();

  useEffect(() => {
    if (!hash) return;
    let objectUrl: string | undefined;
    let cancelled = false;
    void vault.blobs.get(hash).then((record) => {
      if (cancelled || !record) return;
      objectUrl = URL.createObjectURL(record.blob);
      setState({ hash, url: objectUrl });
    });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [hash, vault]);

  // Never return a URL from a previous hash (it has been revoked).
  return state && state.hash === hash ? state.url : undefined;
}
