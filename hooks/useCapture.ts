import { useCallback, useEffect, useState } from "react";

import { captureItem, undoCapture, type CaptureDeps } from "../lib/capture";
import { db } from "../lib/db";
import { payloadsFromSnapshot, snapshotDataTransfer } from "../lib/drop";
import { summarizeResults, type Notice } from "../lib/labels";
import { getSettings } from "../lib/settings";
import { loadImageBlob } from "../lib/media/fetcher";
import { makeThumbnail } from "../lib/media/thumbnail";
import { sendMessage } from "../lib/messages";

const deps: CaptureDeps = {
  vault: db,
  loadImage: loadImageBlob,
  makeThumbnail,
  storageLimit: async () => (await getSettings()).storageLimitBytes,
};
const STATUS_MS = 5000;

export interface Status extends Notice {
  id: number;
}

let statusSeq = 0;

type Snapshot = ReturnType<typeof snapshotDataTransfer>;

/**
 * Capture drops and pastes inside an extension page (Side Panel, Dashboard).
 * Saves run in-page; link enrichment is handed to the background worker so it
 * finishes even if this page closes.
 */
export function useCapture({ pasteTarget = true } = {}) {
  const [status, setStatus] = useState<Status | null>(null);
  const show = useCallback((notice: Notice) => setStatus({ ...notice, id: ++statusSeq }), []);

  useEffect(() => {
    if (!status || status.tone === "busy") return;
    const timer = setTimeout(() => setStatus((s) => (s?.id === status.id ? null : s)), STATUS_MS);
    return () => clearTimeout(timer);
  }, [status]);

  const capture = useCallback(
    async (snapshot: Snapshot, source: "sidepanel" | "paste", targetCategoryId?: string) => {
      show({ text: "Saving…", tone: "busy" });
      const { payloads, revoke } = await payloadsFromSnapshot(snapshot, source);
      try {
        if (!payloads.length) {
          show({ text: "Nothing to save in this drop", tone: "error" });
          return;
        }
        const results = await Promise.all(
          payloads.map((p) => captureItem({ ...p, targetCategoryId }, deps)),
        );
        for (const r of results) {
          // A duplicate is enriched again: re-dropping repairs an item whose first lookup failed.
          if (r.status !== "error")
            sendMessage({ type: "ENRICH_ITEM", itemId: r.item.id }).catch(() => {});
        }
        show(summarizeResults(results));
      } finally {
        revoke();
      }
    },
    [show],
  );

  useEffect(() => {
    if (!pasteTarget) return;
    const onPaste = (e: ClipboardEvent) => {
      const { target } = e;
      if (target instanceof Element && target.closest("input, textarea, [contenteditable]")) return;
      e.preventDefault();
      void capture(snapshotDataTransfer(e.clipboardData), "paste");
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [capture, pasteTarget]);

  const undo = useCallback(
    async (itemId: string) => {
      const ok = await undoCapture(db, itemId);
      show({ text: ok ? "Removed" : "Couldn't undo", tone: ok ? "info" : "error" });
    },
    [show],
  );

  return { status, show, capture, undo, dismiss: () => setStatus(null) };
}
