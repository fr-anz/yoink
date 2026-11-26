import { Quote } from "lucide-react";

import type { SavedItem } from "../../types/vault";
import { CardShell, type CardContext } from "./CardActions";

/** Editorial quote with source attribution; "Open source" uses the text-fragment deep link. */
export function QuoteCard({ item, ctx }: { item: SavedItem; ctx: CardContext }) {
  return (
    <CardShell
      item={item}
      ctx={ctx}
      className="flex flex-col gap-3 rounded-xl border border-amber-200/70 bg-amber-50/60 p-5 dark:border-amber-900/40 dark:bg-amber-950/20"
    >
      <Quote size={18} className="text-amber-600/70 dark:text-amber-400/70" />
      <blockquote className="line-clamp-[10] font-serif text-base leading-relaxed text-neutral-800 dark:text-neutral-100">
        {item.quoteMeta?.text ?? item.title}
      </blockquote>
      <footer className="min-w-0 text-xs text-neutral-500">
        <p className="truncate font-medium text-neutral-700 dark:text-neutral-300">
          {item.sourcePageTitle ?? item.title}
        </p>
        {item.domain && <p className="truncate">{item.domain}</p>}
      </footer>
    </CardShell>
  );
}
