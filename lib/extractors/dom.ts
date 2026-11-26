/**
 * DOM helpers shared by the live-DOM extractors. They avoid global DOM
 * constructors (`instanceof HTMLElement`, …) so they work on nodes from any
 * document/realm, including the test DOM.
 */

const TEXT_NODE = 3;
const ELEMENT_NODE = 1;
const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "BUTTON", "SVG", "VIDEO"]);
const BLOCK = new Set([
  "P",
  "DIV",
  "LI",
  "UL",
  "OL",
  "BLOCKQUOTE",
  "PRE",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "TR",
  "SECTION",
  "ARTICLE",
]);

/**
 * Readable text of an element: keeps paragraph and `<br>` line breaks
 * (unlike `textContent`), includes emoji `<img alt>`, skips controls and
 * scripts. Plain text only: no markup is ever stored or rendered as HTML.
 */
export function readableText(el: Element | null | undefined): string {
  if (!el) return "";
  let out = "";
  const walk = (node: Node) => {
    if (node.nodeType === TEXT_NODE) {
      out += node.textContent ?? "";
      return;
    }
    if (node.nodeType !== ELEMENT_NODE) return;
    const e = node as Element;
    const tag = e.tagName.toUpperCase();
    if (SKIP.has(tag) || e.getAttribute("aria-hidden") === "true") return;
    if (tag === "BR") {
      out += "\n";
      return;
    }
    if (tag === "IMG") {
      out += e.getAttribute("alt") ?? "";
      return;
    }
    const block = BLOCK.has(tag);
    if (block) out += "\n";
    for (const child of Array.from(e.childNodes)) walk(child);
    if (block) out += "\n";
  };
  walk(el);
  return out
    .split("\n")
    .map((line) => line.replace(/[ \t\u00a0]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Single-line trimmed text, or `undefined` when empty. */
export function lineText(el: Element | null | undefined): string | undefined {
  return el?.textContent?.replace(/\s+/g, " ").trim() || undefined;
}

/** Resolve an attribute URL against the document, http(s) only. */
export function absUrl(value: string | null | undefined, base: string): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value, base);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}

/** Epoch ms from an ISO timestamp, or `undefined`. */
export function parseTime(value: string | null | undefined): number | undefined {
  if (!value) return undefined;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : undefined;
}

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
export function bestImageSrc(img: Element): string | undefined {
  const base = img.ownerDocument?.baseURI ?? "";
  const sets = [img.getAttribute("srcset") ?? ""];
  const parent = img.parentElement;
  if (parent?.tagName.toUpperCase() === "PICTURE") {
    for (const source of parent.querySelectorAll("source[srcset]")) {
      const type = source.getAttribute("type");
      if (!type || type.startsWith("image/")) sets.push(source.getAttribute("srcset") ?? "");
    }
  }
  const fromSets = sets
    .filter(Boolean)
    .map((s) => pickLargestFromSrcset(s, base))
    .find(Boolean);
  const live = img as Partial<HTMLImageElement>;
  return fromSets ?? absUrl(live.currentSrc || img.getAttribute("src"), base);
}

/** Unique http(s) image URLs, in document order, capped to `max`. */
export function imageUrls(
  imgs: Iterable<Element>,
  { max = 4, upgrade = (u: string) => u }: { max?: number; upgrade?: (url: string) => string } = {},
): string[] {
  const urls = new Set<string>();
  for (const img of imgs) {
    const src = bestImageSrc(img);
    if (src) urls.add(upgrade(src));
    if (urls.size >= max) break;
  }
  return Array.from(urls);
}
