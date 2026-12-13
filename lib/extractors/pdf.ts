import { parseSourceUrl } from "../classifier/url";
import type { CapturePayload, SavedItem } from "../../types/vault";

export function pdfPage(url: URL) {
  const raw = new URLSearchParams(url.hash.slice(1).split(":~:")[0]).get("page");
  return raw && /^\d+$/.test(raw) && Number.isSafeInteger(+raw) && +raw > 0 ? +raw : undefined;
}

export function pdfText(text: string) {
  return text
    .replace(/\u00ad\s*/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Native viewers may expose only the parent URL, or only the embedded frame. */
export function pdfSource(urls: (string | undefined)[], title?: string) {
  const sources = urls.map(parseSourceUrl).filter((u): u is URL => Boolean(u));
  const source =
    sources.find(
      (u) =>
        /\.pdf$/i.test(u.pathname) ||
        pdfPage(u) ||
        (/\/viewer\.html$/i.test(u.pathname) && u.searchParams.has("file")),
    ) ?? (title && /\.pdf$/i.test(title) ? sources[0] : undefined);
  if (!source) return undefined;
  const withPage = sources.find(
    (u) => u.href.split("#")[0] === source.href.split("#")[0] && pdfPage(u),
  );
  const url = withPage ?? source;
  return { pageUrl: url.href, pdf: { pageNumber: pdfPage(url) } };
}

export type PdfSelection = Pick<CapturePayload, "pdf" | "pageTitle" | "pageUrl" | "text">;

export function pdfSelection(doc: Document): PdfSelection | undefined {
  const selection = doc.getSelection();
  const range = selection?.rangeCount ? selection.getRangeAt(0) : undefined;
  const start = range?.startContainer;
  const element = start?.nodeType === 1 ? (start as Element) : start?.parentElement;
  const layer = element?.closest(".textLayer");
  const page = layer?.closest(".page[data-page-number]");
  const n = Number(page?.getAttribute("data-page-number"));
  const url = parseSourceUrl(doc.location.href);
  if (!url) return undefined;
  if (layer && range && !range.collapsed && Number.isSafeInteger(n) && n > 0) {
    const before = doc.createRange();
    before.selectNodeContents(layer);
    before.setEnd(range.startContainer, range.startOffset);
    return {
      pageUrl: url.href,
      pageTitle: doc.title,
      pdf: { pageNumber: n, textOffset: compact(before.toString()).length },
      text: selection?.toString(),
    };
  }
  if (doc.contentType === "application/pdf") {
    return { pageUrl: url.href, pdf: { pageNumber: pdfPage(url) } };
  }
  const embed = doc.querySelector<HTMLEmbedElement>(
    'body > embed:only-child[type="application/pdf"]',
  );
  const embedded = parseSourceUrl(embed?.src);
  return embedded ? { pageUrl: embedded.href, pdf: { pageNumber: pdfPage(embedded) } } : undefined;
}

/** Use the complete passage, even when its link uses only the first and last words. */
export function pdfKey(item: Pick<SavedItem, "url" | "quoteMeta">) {
  const quote = item.quoteMeta;
  return quote?.pdf && item.url
    ? JSON.stringify([item.url, quote.pdf.pageNumber, quote.pdf.textOffset, pdfText(quote.text)])
    : undefined;
}

const compact = (s: string) => s.replace(/[\s\u00ad]/g, "");
/** Text layers split words across spans and represent some spaces as positioning. */
export function passageRange(layer: Element, text: string, textOffset = 0) {
  const doc = layer.ownerDocument;
  const needle = compact(text);
  if (!needle) return;
  const runs: { node: Node; start: number }[] = [];
  let content = "";
  function appendLayer(current: Element) {
    const walker = doc.createTreeWalker(current, 4 /* SHOW_TEXT */);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      runs.push({ node, start: content.length });
      content += compact(node.textContent ?? "");
    }
  }
  appendLayer(layer);
  // A selection can span pages. Never match solely on a subsequent page.
  const firstLength = content.length;
  let pageNumber = Number(layer.closest(".page")?.getAttribute("data-page-number"));
  while (
    content.length < textOffset + needle.length &&
    Number.isSafeInteger(pageNumber) &&
    pageNumber > 0
  ) {
    const next = doc.querySelector(`.page[data-page-number="${++pageNumber}"] .textLayer`);
    if (!next) break;
    appendLayer(next);
  }
  const index = content.startsWith(needle, textOffset) ? textOffset : content.indexOf(needle);
  if (index < 0 || index >= firstLength) return;
  function point(offset: number): [Node, number] {
    const run = runs.findLast((r) => r.start <= offset)!;
    let i = 0,
      pos = run.start;
    for (const char of (run.node.textContent ?? "").split("")) {
      if (compact(char) && pos++ === offset) break;
      i++;
    }
    return [run.node, i];
  }
  const range = doc.createRange();
  range.setStart(...point(index));
  const [end, offset] = point(index + needle.length - 1);
  range.setEnd(end, offset + 1);
  return range;
}
