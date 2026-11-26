import type { SavedItem } from "../../types/vault";
import { CardShell, type CardContext } from "./CardActions";

/**
 * Editorial quote on warm paper: the tint is the quote's identity, the text
 * is the content. "Open source" uses the text-fragment deep link.
 */
export function QuoteCard({ item, ctx }: { item: SavedItem; ctx: CardContext }) {
  return (
    <CardShell
      item={item}
      ctx={ctx}
      className="flex flex-col gap-4 overflow-hidden rounded-2xl bg-[#fbf6ea] p-5 shadow-raised dark:bg-[#211d14]"
    >
      <span
        aria-hidden
        className="pointer-events-none absolute -top-3 left-3 font-serif text-[88px] leading-none text-amber-700/10 select-none dark:text-amber-200/10"
      >
        “
      </span>
      <blockquote className="relative line-clamp-[10] pt-3 font-serif text-[15px] leading-relaxed text-neutral-800 dark:text-neutral-100">
        {item.quoteMeta?.text ?? item.title}
      </blockquote>
      <footer className="min-w-0 text-xs">
        <p className="truncate font-medium text-amber-900/80 dark:text-amber-100/80">
          {item.sourcePageTitle ?? item.title}
        </p>
        {item.domain && (
          <p className="truncate text-amber-900/50 dark:text-amber-100/45">{item.domain}</p>
        )}
      </footer>
    </CardShell>
  );
}
