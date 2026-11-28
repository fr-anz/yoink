import { Globe, Play } from "../icons";

import { useBlobUrl } from "../../hooks/useBlobUrl";
import { displayTitle } from "../../lib/display";
import type { SavedItem } from "../../types/vault";
import { formatTimestamp, PLATFORM_LABELS } from "../itemMeta";
import { CardShell, type CardContext } from "./CardActions";

export function Favicon({ hash, className = "size-4" }: { hash?: string; className?: string }) {
  const src = useBlobUrl(hash);
  return src ? (
    <img
      decoding="async"
      src={src}
      alt=""
      className={`${className} shrink-0 rounded-[4px] object-contain`}
    />
  ) : (
    <Globe className={`${className} shrink-0 text-ink-3`} />
  );
}

/** Link or video preview: the preview image inset in the card, then source, title and snippet. */
export function LinkCard({ item, ctx }: { item: SavedItem; ctx: CardContext }) {
  const thumb = useBlobUrl(item.thumbnailHash);
  const video = item.type === "video" ? item.videoMeta : undefined;
  return (
    <CardShell
      item={item}
      ctx={ctx}
      className="overflow-hidden rounded-2xl bg-raised p-1.5 shadow-raised"
    >
      {thumb && (
        <div className="relative aspect-video overflow-hidden rounded-[11px] bg-tray">
          <img
            decoding="async"
            src={thumb}
            alt=""
            draggable={false}
            className="h-full w-full object-cover"
          />
          {video && (
            <>
              <span className="absolute inset-0 m-auto flex size-11 items-center justify-center rounded-full bg-black/35 text-white ring-1 ring-white/30 backdrop-blur-md solid:bg-black/75 transition-transform duration-200 ease-spring group-hover:scale-110">
                <Play size={17} className="translate-x-px" fill="currentColor" />
              </span>
              {video.timestampSeconds ? (
                <span className="absolute right-2 bottom-2 rounded-md bg-black/60 px-1.5 py-0.5 text-2xs font-medium text-white tabular-nums backdrop-blur-md">
                  {formatTimestamp(video.timestampSeconds)}
                </span>
              ) : null}
            </>
          )}
        </div>
      )}
      <div className="flex flex-col gap-1 px-2 pt-2.5 pb-2">
        <p dir="auto" className="line-clamp-2 text-sm leading-snug font-semibold wrap-anywhere">
          {displayTitle(item)}
        </p>
        {item.description && (
          <p dir="auto" className="line-clamp-2 text-xs leading-relaxed text-ink-2 wrap-anywhere">
            {item.description}
          </p>
        )}
        <div className="mt-1 flex items-center gap-1.5 text-xs text-ink-3">
          <Favicon hash={item.faviconHash} className="size-3.5" />
          <span dir="auto" className="truncate">
            {video
              ? [PLATFORM_LABELS[video.platform], video.channelName].filter(Boolean).join(" · ")
              : item.domain}
          </span>
        </div>
      </div>
    </CardShell>
  );
}
