import { browser } from "wxt/browser";

import { pdfText } from "./extractors/pdf";
import type { CapturePayload } from "../types/vault";

const KEY = "dragContext";
/** A drag older than this cannot belong to the drop being handled. */
export const DRAG_CONTEXT_TTL_MS = 60_000;

interface Buffered {
  payload: CapturePayload;
  at: number;
}

/**
 * Remember the live-DOM payload from a page `dragstart`. Stored in
 * `storage.session` (not worker memory) so it survives worker suspension,
 * and is readable by the Side Panel, which only receives the native drop.
 */
export async function bufferDragContext(payload: CapturePayload, now = Date.now()): Promise<void> {
  await browser.storage.session.set({ [KEY]: { payload, at: now } satisfies Buffered });
}

/**
 * Consume the buffered payload if it is fresh and describes the dropped
 * content (matching URL or text), so a stale drag never enriches a drop.
 */
export async function takeDragContext(
  dropped: { urls: string[]; text?: string },
  now = Date.now(),
): Promise<CapturePayload | undefined> {
  const { [KEY]: buffered } = (await browser.storage.session.get(KEY)) as { [KEY]?: Buffered };
  if (!buffered) return undefined;
  await browser.storage.session.remove(KEY);
  if (now - buffered.at > DRAG_CONTEXT_TTL_MS) return undefined;
  return matchesDrop(buffered.payload, dropped) ? buffered.payload : undefined;
}

export function matchesDrop(payload: CapturePayload, dropped: { urls: string[]; text?: string }) {
  const candidates = new Set([payload.imageUrl, payload.linkUrl].filter(Boolean));
  if (dropped.urls.some((u) => candidates.has(u))) return true;
  const text = dropped.text?.trim();
  if (payload.pdf && text && payload.text) return pdfText(text) === pdfText(payload.text);
  return Boolean(text && payload.text && payload.text.trim() === text);
}
