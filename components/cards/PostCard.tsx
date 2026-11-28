import { useBlob, useBlobUrl } from "../../hooks/useBlobUrl";
import { displayTitle, initialOf } from "../../lib/display";
import type { SavedItem } from "../../types/vault";
import { PLATFORM_LABELS } from "../itemMeta";
import { CardShell, type CardContext } from "./CardActions";

/** One attachment tile; a missing blob (a damaged import) leaves no empty square. */
function Attachment({ hash }: { hash: string }) {
  const { url: src, missing } = useBlob(hash);
  if (missing) return null;
  return (
    <div className="aspect-square overflow-hidden rounded-xl bg-tray">
      {src && (
        <img
          decoding="async"
          src={src}
          alt=""
          draggable={false}
          className="h-full w-full object-cover"
        />
      )}
    </div>
  );
}

export function Avatar({ hash, name }: { hash?: string; name?: string }) {
  const src = useBlobUrl(hash);
  return (
    <div className="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-tray text-xs font-semibold text-ink-2 uppercase shadow-inset">
      {src ? (
        <img decoding="async" src={src} alt="" className="h-full w-full object-cover" />
      ) : (
        initialOf(name)
      )}
    </div>
  );
}

/** Social post: author, clean text, the local attachment strip, then platform and date. */
export function PostCard({ item, ctx }: { item: SavedItem; ctx: CardContext }) {
  const meta = item.postMeta;
  // The same image can be attached twice; render each blob once.
  const attachments = Array.from(new Set(meta?.attachmentHashes ?? []));
  const cover = useBlobUrl(attachments.length ? undefined : item.thumbnailHash);
  const author = meta?.authorName ?? meta?.authorHandle;
  // Reddit and HN posts have real headlines; elsewhere the title is derived from the text.
  const showTitle = !meta?.bodyText || meta.platform === "reddit" || meta.platform === "hn";
  return (
    <CardShell
      item={item}
      ctx={ctx}
      className="flex flex-col gap-3 rounded-2xl bg-raised p-4 shadow-raised"
    >
      <header className="flex items-center gap-2.5">
        <Avatar hash={meta?.authorAvatarHash} name={author} />
        <div className="min-w-0 flex-1">
          <p dir="auto" className="truncate text-sm font-semibold">
            {meta?.authorName ?? item.domain}
          </p>
          {meta?.authorHandle && (
            <p dir="auto" className="truncate text-xs text-ink-3">
              {meta.authorHandle}
            </p>
          )}
        </div>
      </header>
      {showTitle && (
        <p dir="auto" className="text-sm leading-snug font-semibold wrap-anywhere">
          {displayTitle(item)}
        </p>
      )}
      {meta?.bodyText && (
        // `wrap-anywhere`: a pasted URL has no break points and ran past the card.
        <p
          dir="auto"
          className="line-clamp-6 text-sm leading-relaxed whitespace-pre-line text-ink-2 wrap-anywhere"
        >
          {meta.bodyText}
        </p>
      )}
      {attachments.length > 0 && (
        <div className={`grid gap-1.5 ${attachments.length === 1 ? "grid-cols-1" : "grid-cols-2"}`}>
          {attachments.slice(0, 4).map((hash) => (
            <Attachment key={hash} hash={hash} />
          ))}
        </div>
      )}
      {cover && (
        <img
          decoding="async"
          src={cover}
          alt=""
          draggable={false}
          className="w-full rounded-xl object-cover"
        />
      )}
      <footer className="flex items-center gap-1.5 truncate text-xs text-ink-3">
        <span className="font-medium text-ink-2">{PLATFORM_LABELS[meta?.platform ?? "other"]}</span>
        <span aria-hidden>·</span>
        <span className="truncate">
          {meta?.publishedAt ? new Date(meta.publishedAt).toLocaleDateString() : item.domain}
        </span>
      </footer>
    </CardShell>
  );
}
