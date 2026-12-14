import { pdfSelection } from "./pdf";
import { bestImageSrc } from "./dom";
import { extractPost } from "./posts";
import { extractVideo, videoDragUrl } from "./video";
import type { CapturePayload } from "../../types/vault";

export { bestImageSrc, pickLargestFromSrcset } from "./dom";

/**
 * Post and video details around a node, read from the live DOM so saves keep
 * author, text and media even for logged-in pages the background cannot fetch.
 * `url` is the dragged link (or the page) the video details should describe.
 */
export function liveContext(
  el: Element,
  url: string,
  doc: Document = document,
): Pick<CapturePayload, "post" | "video"> {
  const post = extractPost(el, doc.location.href);
  const video = extractVideo(el, url, doc);
  return { ...(post && { post }), ...(video && { video }) };
}

const isNode = (target: EventTarget | null | undefined): target is Node =>
  typeof (target as Partial<Node> | null | undefined)?.nodeType === "number";

function elementOf(target: EventTarget | null | undefined): Element | undefined {
  if (!isNode(target)) return undefined;
  return target.nodeType === 1 ? (target as Element) : (target.parentElement ?? undefined);
}

/**
 * The element a native drag really carries. Firefox fires `dragstart` on the
 * link around a pressed image (Chrome on the image), which would save the
 * link (often an HTML page ending in `.jpg`) instead of the image.
 */
export function dragSource(
  target: EventTarget | null | undefined,
  pressed: EventTarget | null | undefined,
): EventTarget | null | undefined {
  const anchor = elementOf(target)?.closest("a[href]");
  const hit = elementOf(pressed);
  return anchor && hit?.tagName === "IMG" && anchor.contains(hit) ? hit : target;
}

/**
 * Build a payload from a `dragstart` target. Only `<img>`, `<a href>`,
 * selected text and videos on video sites are saveable; anything else (Kanban cards, sliders, custom
 * draggables) returns `undefined` so the page's own drag is left alone.
 */
export function payloadFromDragTarget(
  target: EventTarget | null | undefined,
  doc: Document = document,
): { payload: CapturePayload; img?: HTMLImageElement } | undefined {
  const el = elementOf(target);
  if (!el) return undefined;
  const page = { source: "dock" as const, pageUrl: doc.location.href, pageTitle: doc.title };

  const selection = doc.getSelection();
  const text = selection?.toString().trim();
  if (text && isNode(target) && selection?.containsNode(target, true)) {
    const pdf = pdfSelection(doc);
    if (pdf) return { payload: { ...page, ...pdf, text } };
    return { payload: { ...page, text, ...liveContext(el, page.pageUrl, doc) } };
  }

  // A playing video or hover preview (made draggable by the dock): save the video itself.
  if (el.tagName === "VIDEO") {
    const videoUrl = videoDragUrl(el, doc);
    return videoUrl
      ? { payload: { ...page, linkUrl: videoUrl, ...liveContext(el, videoUrl, doc) } }
      : undefined;
  }

  const anchor = el.closest<HTMLAnchorElement>("a[href]");
  const linkUrl = anchor?.href.startsWith("http") ? anchor.href : undefined;
  const img = el.closest("img");
  if (img) {
    const imageUrl = bestImageSrc(img);
    if (!imageUrl) return undefined;
    const context = liveContext(el, linkUrl ?? page.pageUrl, doc);
    return { payload: { ...page, imageUrl, imageAlt: img.alt, linkUrl, ...context }, img };
  }
  if (linkUrl) {
    const linkText = anchor?.textContent?.trim() || undefined;
    return { payload: { ...page, linkUrl, linkText, ...liveContext(el, linkUrl, doc) } };
  }
  return undefined;
}

/** True when an external drag carries files (OS file manager). */
export const hasFiles = (dt: DataTransfer | null) => Boolean(dt?.types.includes("Files"));

export function imageFiles(dt: DataTransfer | null): File[] {
  return Array.from(dt?.files ?? []).filter((f) => f.type.startsWith("image/"));
}
