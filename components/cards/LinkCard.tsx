import { Globe, Play } from "lucide-react";

import { useBlobUrl } from "../../hooks/useBlobUrl";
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
      className={`${className} shrink-0 rounded-sm object-contain`}
    />
  ) : (
    <Globe className={`${className} shrink-0 text-neutral-400`} />
  );
}

/** Link or video preview card: thumbnail, local favicon, domain, title and snippet. */
export function LinkCard({ item, ctx }: { item: SavedItem; ctx: CardContext }) {
  const thumb = useBlobUrl(item.thumbnailHash);
  const video = item.type === "video" ? item.videoMeta : undefined;
  return (
    <CardShell
      item={item}
      ctx={ctx}
      className="overflow-hidden rounded-xl border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900"
    >
      {thumb && (
        <div className="relative aspect-video overflow-hidden bg-neutral-100 dark:bg-neutral-800">
          <img
            decoding="async"
            src={thumb}
            alt=""
            draggable={false}
            className="h-full w-full object-cover"
          />
          {video && (
            <>
              <span className="absolute inset-0 m-auto flex size-11 items-center justify-center rounded-full bg-black/60 text-white">
                <Play size={18} className="translate-x-px" fill="currentColor" />
              </span>
              {video.timestampSeconds ? (
                <span className="absolute right-2 bottom-2 rounded bg-black/75 px-1.5 py-0.5 text-[11px] font-medium text-white tabular-nums">
                  {formatTimestamp(video.timestampSeconds)}
                </span>
              ) : null}
            </>
          )}
        </div>
      )}
      <div className="flex flex-col gap-1.5 p-3">
        <div className="flex items-center gap-1.5 text-xs text-neutral-500">
          <Favicon hash={item.faviconHash} />
          <span className="truncate">
            {video
              ? [PLATFORM_LABELS[video.platform], video.channelName].filter(Boolean).join(" · ")
              : item.domain}
          </span>
        </div>
        <p className="line-clamp-2 text-sm leading-snug font-semibold">{item.title}</p>
        {item.description && (
          <p className="line-clamp-2 text-xs leading-relaxed text-neutral-500">
            {item.description}
          </p>
        )}
      </div>
    </CardShell>
  );
}
