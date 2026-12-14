import type { SavedItem } from "../../types/vault";
import { CardShell, type CardContext } from "./CardActions";

/**
 * Editorial quote on warm paper: the tint is the quote's identity, the text
 * is the content. "Open source" uses the text-fragment deep link.
 */
export function QuoteCard({ item, ctx }: { item: SavedItem; ctx: CardContext }) {
  const page = item.quoteMeta?.pdf?.pageNumber;
  return (
    <CardShell
      item={item}
      ctx={ctx}
      className="flex flex-col gap-4 overflow-hidden rounded-2xl bg-[#fbf6ea] p-5 shadow-raised dark:bg-[#211d14]"
    >
      <blockquote
        dir="auto"
        className="relative line-clamp-[10] text-[0.9375rem] leading-relaxed text-neutral-800 wrap-anywhere dark:text-neutral-100"
      >
        {item.quoteMeta?.text ?? item.title}
      </blockquote>
      {/* The source, when known. The item title is derived from the quote, so falling
          back to it repeated the quote under itself. */}
      {(item.sourcePageTitle || item.domain || page) && (
        <footer className="min-w-0 text-xs">
          {item.sourcePageTitle && (
            <p dir="auto" className="truncate font-medium text-amber-900/80 dark:text-amber-100/80">
              {item.sourcePageTitle}
            </p>
          )}
          {(item.domain || page) && (
            <p className="truncate text-amber-900/50 dark:text-amber-100/45">
              {[item.domain, page && `p. ${page}`].filter(Boolean).join(" · ")}
            </p>
          )}
        </footer>
      )}
    </CardShell>
  );
}
