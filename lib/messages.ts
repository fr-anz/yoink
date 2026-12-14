import { browser } from "wxt/browser";

import type { PdfSelection } from "./extractors/pdf";
import type { CapturePayload, CaptureResult } from "../types/vault";

/** Request → response shapes for every runtime/tab message. */
export interface MessageMap {
  /** content → background: classify, store and persist a drop. */
  CAPTURE_ITEM: { req: { payload: CapturePayload }; res: CaptureResult };
  /** content → background: delete a just-captured item. */
  UNDO_CAPTURE: { req: { itemId: string }; res: { ok: boolean } };
  /** any → background: fetch image bytes with host permissions + Referer rule. */
  FETCH_IMAGE_BLOB: {
    req: { url: string; referer?: string };
    res: { ok: true; dataUrl: string } | { ok: false; error: string };
  };
  /** any → background: open or focus the full-tab library. */
  OPEN_DASHBOARD: { req: { page?: "settings" }; res: { ok: boolean } };
  /** content → background: buffer `dragstart` context for Side Panel drops. */
  DRAG_CONTEXT: { req: { payload: CapturePayload }; res: { ok: boolean } };
  /** background → content: read image bytes with page cookies (context-menu saves). */
  READ_IMAGE: { req: { url: string }; res: { dataUrl?: string } };
  /** background → content: show the save toast for a context-menu capture. */
  SHOW_TOAST: { req: { result: CaptureResult }; res: { ok: boolean } };
  HIGHLIGHT_PDF: {
    req: { url: string; text: string; pageNumber: number; textOffset: number };
    res: { ok: boolean };
  };
  READ_PDF: { req: {}; res: PdfSelection };
  /** background → content: live-DOM post/video around the last right-clicked node. */
  READ_CONTEXT: { req: { url?: string }; res: Pick<CapturePayload, "post" | "video"> };
  /** extension page → background: fetch page metadata for a saved item (async, best-effort). */
  ENRICH_ITEM: { req: { itemId: string }; res: { ok: boolean } };
}

export type MessageType = keyof MessageMap;
export type Message<T extends MessageType = MessageType> = T extends MessageType
  ? { type: T } & MessageMap[T]["req"]
  : never;
export type MessageResponse<T extends MessageType> = MessageMap[T]["res"];

export function sendMessage<T extends MessageType>(
  message: Message<T>,
): Promise<MessageResponse<T>> {
  return browser.runtime.sendMessage(message);
}

export function sendTabMessage<T extends MessageType>(
  tabId: number,
  message: Message<T>,
  frameId?: number,
): Promise<MessageResponse<T>> {
  return browser.tabs.sendMessage(tabId, message, frameId === undefined ? {} : { frameId });
}

export function isMessage(value: unknown): value is Message {
  return typeof value === "object" && value !== null && typeof (value as Message).type === "string";
}
