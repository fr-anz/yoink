import type { CapturePayload } from "../../types/vault";

/** Largest candidate of a `srcset` (by `w`, else by `x` density), resolved against `base`. */
export function pickLargestFromSrcset(srcset: string, base: string): string | undefined {
  let best: { url: string; w: number; x: number } | undefined;
  // Candidate URLs may contain commas (e.g. CDN transforms), so split on ", " boundaries.
  for (const candidate of srcset.split(/,\s+/)) {
    const [rawUrl, descriptor = "1x"] = candidate.trim().split(/\s+/);
    if (!rawUrl) continue;
    const value = Number.parseFloat(descriptor);
    const w = descriptor.endsWith("w") ? value : 0;
    const x = descriptor.endsWith("x") ? value : 0;
    if (!best || w > best.w || (w === best.w && x > best.x)) {
      try {
        best = { url: new URL(rawUrl.replace(/,$/, ""), base).href, w, x };
      } catch {
        // skip unparsable candidate
      }
    }
  }
  return best?.url;
}

/** Highest-resolution URL for an `<img>`, including `<picture><source>` candidates. */
export function bestImageSrc(img: HTMLImageElement): string | undefined {
  const base = img.ownerDocument.baseURI;
  const sets = [img.srcset];
  if (img.parentElement instanceof HTMLPictureElement) {
    for (const source of img.parentElement.querySelectorAll("source[srcset]")) {
      if (!source.getAttribute("type") || source.getAttribute("type")?.startsWith("image/")) {
        sets.push(source.getAttribute("srcset") ?? "");
      }
    }
  }
  const fromSets = sets
    .filter(Boolean)
    .map((s) => pickLargestFromSrcset(s, base))
    .find(Boolean);
  return fromSets ?? (img.currentSrc || img.src || undefined);
}

function elementOf(target: EventTarget | null | undefined): Element | undefined {
  if (target instanceof Element) return target;
  if (target instanceof Node) return target.parentElement ?? undefined;
  return undefined;
}

/**
 * Build a payload from a `dragstart` target. Only `<img>`, `<a href>` and
 * selected text are saveable; anything else (Kanban cards, sliders, custom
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
  if (text && target instanceof Node && selection?.containsNode(target, true)) {
    return { payload: { ...page, text } };
  }

  const anchor = el.closest<HTMLAnchorElement>("a[href]");
  const linkUrl = anchor?.href.startsWith("http") ? anchor.href : undefined;
  const img = el.closest("img");
  if (img) {
    const imageUrl = bestImageSrc(img);
    if (!imageUrl) return undefined;
    return { payload: { ...page, imageUrl, imageAlt: img.alt, linkUrl }, img };
  }
  if (linkUrl) {
    return { payload: { ...page, linkUrl, linkText: anchor?.textContent?.trim() || undefined } };
  }
  return undefined;
}

/** True when an external drag carries files (OS file manager). */
export const hasFiles = (dt: DataTransfer | null) => Boolean(dt?.types.includes("Files"));

export function imageFiles(dt: DataTransfer | null): File[] {
  return Array.from(dt?.files ?? []).filter((f) => f.type.startsWith("image/"));
}
