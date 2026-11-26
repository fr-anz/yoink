import { useBlobUrl } from "../../hooks/useBlobUrl";
import { TYPE_LABELS } from "../../lib/labels";
import type { SavedItem } from "../../types/vault";
import { formatTimestamp, PLATFORM_LABELS, TYPE_ICONS } from "../itemMeta";
import { CardShell, type CardContext } from "./CardActions";
import { Favicon } from "./LinkCard";

export function rowSubtitle(item: SavedItem): string {
  switch (item.type) {
    case "quote":
      return item.quoteMeta?.text ?? "";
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

/** Compact one-line row for any type (List layout, Side Panel). */
export function ItemRow({ item, ctx }: { item: SavedItem; ctx: CardContext }) {
  const thumb = useBlobUrl(item.thumbnailHash ?? item.primaryMediaHash);
  const Icon = TYPE_ICONS[item.type];
  return (
    <CardShell
      item={item}
      ctx={ctx}
      actionsClassName="absolute top-1/2 right-2 -translate-y-1/2"
      className="flex h-full items-center gap-3 rounded-lg px-2 hover:bg-neutral-100 dark:hover:bg-neutral-900"
    >
      <div className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-md bg-neutral-100 text-neutral-500 dark:bg-neutral-800">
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
        <p className="truncate text-sm font-medium">{item.title}</p>
        <p className="flex items-center gap-1.5 truncate text-xs text-neutral-500">
          {item.faviconHash && <Favicon hash={item.faviconHash} className="size-3.5" />}
          <span className="truncate">{rowSubtitle(item)}</span>
        </p>
      </div>
    </CardShell>
  );
}
