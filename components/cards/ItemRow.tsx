import { useBlobUrl } from "../../hooks/useBlobUrl";
import { displayTitle } from "../../lib/display";
import { TYPE_LABELS } from "../../lib/labels";
import type { SavedItem } from "../../types/vault";
import { formatTimestamp, PLATFORM_LABELS, TYPE_ICONS } from "../itemMeta";
import { CardShell, type CardContext } from "./CardActions";
import { Favicon } from "./LinkCard";

export function rowSubtitle(item: SavedItem): string {
  switch (item.type) {
    case "quote":
      return [
        item.quoteMeta?.pdf?.pageNumber && `p. ${item.quoteMeta.pdf.pageNumber}`,
        item.quoteMeta?.text,
      ]
        .filter(Boolean)
        .join(" · ");
    case "post":
      return [
        item.postMeta && PLATFORM_LABELS[item.postMeta.platform],
        item.postMeta?.authorHandle ?? item.postMeta?.authorName,
        item.postMeta?.bodyText,
      ]
        .filter(Boolean)
        .join(" · ");
    case "video":
      return [
        item.videoMeta?.channelName ?? item.domain,
        item.videoMeta?.timestampSeconds &&
          `at ${formatTimestamp(item.videoMeta.timestampSeconds)}`,
      ]
        .filter(Boolean)
        .join(" · ");
    default:
      return [item.domain, item.description ?? TYPE_LABELS[item.type]].filter(Boolean).join(" · ");
  }
}

/** Compact one-line row for any type (Side Panel list). Hover lifts the row onto a card. */
export function ItemRow({ item, ctx }: { item: SavedItem; ctx: CardContext }) {
  const thumb = useBlobUrl(item.thumbnailHash ?? item.primaryMediaHash);
  const Icon = TYPE_ICONS[item.type];
  return (
    <CardShell
      item={item}
      ctx={ctx}
      variant="row"
      className="flex h-full items-center gap-3 rounded-xl px-2 hover:bg-raised hover:shadow-raised"
    >
      <div className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-[10px] bg-tray text-ink-3 shadow-inset">
        {thumb ? (
          <img
            decoding="async"
            src={thumb}
            alt=""
            draggable={false}
            className="h-full w-full object-cover"
          />
        ) : (
          <Icon size={16} />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p dir="auto" className="truncate text-sm font-medium">
          {displayTitle(item)}
        </p>
        <p className="flex items-center gap-1.5 truncate text-xs text-ink-3">
          {item.faviconHash && <Favicon hash={item.faviconHash} className="size-3.5" />}
          <span dir="auto" className="truncate">
            {rowSubtitle(item)}
          </span>
        </p>
      </div>
    </CardShell>
  );
}
