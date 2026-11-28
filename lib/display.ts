/**
 * How stored values are shown, for values that real data gets wrong: empty titles,
 * handles with prefixes, emoji-first names, extreme image shapes. Pure, so it is tested
 * without a DOM.
 */
import { TYPE_LABELS } from "./labels";
import type { SavedItem } from "../types/vault";

/** A title to show: pages without a `<title>` fall back to the domain, then the URL. */
export const displayTitle = (item: Pick<SavedItem, "title" | "domain" | "url" | "type">) =>
  item.title.trim() || item.domain || item.url || TYPE_LABELS[item.type].replace(/s$/, "");

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const LETTER = /[\p{L}\p{N}]/u;

/**
 * Avatar initial: the first letter, after a handle prefix (`@`, `u/`, `r/`). Whole
 * graphemes, so an emoji or an accented letter is never cut in half; an emoji is
 * skipped when a letter follows ("🦊 Jo" → "J"), and kept when there is none.
 */
export function initialOf(name: string | undefined): string | undefined {
  const bare = name?.trim().replace(/^(?:@|[ur]\/)/i, "");
  if (!bare) return undefined;
  const graphemes = Array.from(segmenter.segment(bare), (s) => s.segment).filter((g) => g.trim());
  const letter = graphemes.find((g) => LETTER.test(g));
  return (letter ?? graphemes[0])?.toLocaleUpperCase();
}

/** Card height / width for images. Extreme shapes are cropped into this range. */
export const MIN_IMAGE_RATIO = 0.4;
export const MAX_IMAGE_RATIO = 2.5;

/**
 * Card shape for an image (height / width), square when unknown. A full-page screenshot
 * would otherwise fill a whole column and a panorama shrink to a sliver; the viewer
 * still shows the whole image.
 */
export function imageRatio(size: { width?: number; height?: number } | undefined): number {
  const { width = 0, height = 0 } = size ?? {};
  if (!width || !height) return 1;
  return Math.min(Math.max(height / width, MIN_IMAGE_RATIO), MAX_IMAGE_RATIO);
}

/** True when the image is taller than its card shows (crop it from the top, not the middle). */
export const croppedTall = (size: { width?: number; height?: number } | undefined) =>
  Boolean(size?.width && size.height && size.height / size.width > MAX_IMAGE_RATIO);
