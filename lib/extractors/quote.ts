import { pdfPage } from "./pdf";
import { parseSourceUrl } from "../classifier/url";

/** Quotes up to this many words are linked whole; longer ones use `start,end`. */
const MAX_EXACT_WORDS = 10;
const EDGE_WORDS = 4;

/** Percent-encode a text directive term; `-`, `,` and `&` are syntax inside `:~:text=`. */
export function encodeFragmentTerm(term: string): string {
  return encodeURIComponent(term).replace(/-/g, "%2D").replace(/,/g, "%2C");
}

/**
 * Text Fragment deep link (`url#:~:text=…`) that scrolls to and highlights
 * the quote. Long quotes use `textStart,textEnd`, which also matches across
 * paragraph boundaries. Returns `undefined` for non-web pages or empty text.
 */
export function buildTextFragmentUrl(
  pageUrl: string | undefined,
  text: string,
  pageNumber?: number,
): string | undefined {
  const url = parseSourceUrl(pageUrl);
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (!url || !words.length) return undefined;
  const page = pageNumber ?? pdfPage(url);
  url.hash = "";
  const directive =
    words.length <= MAX_EXACT_WORDS
      ? encodeFragmentTerm(words.join(" "))
      : `${encodeFragmentTerm(words.slice(0, EDGE_WORDS).join(" "))},${encodeFragmentTerm(
          words.slice(-EDGE_WORDS).join(" "),
        )}`;
  return `${url.href}#${page ? `page=${page}` : ""}:~:text=${directive}`;
}
