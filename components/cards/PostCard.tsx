import { useBlobUrl } from "../../hooks/useBlobUrl";
import type { SavedItem } from "../../types/vault";
import { PLATFORM_LABELS } from "../itemMeta";
import { CardShell, type CardContext } from "./CardActions";

function Attachment({ hash }: { hash: string }) {
  const src = useBlobUrl(hash);
  return (
    <div className="aspect-square overflow-hidden rounded-lg bg-neutral-100 dark:bg-neutral-800">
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
    <div className="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-neutral-200 text-xs font-semibold text-neutral-600 uppercase dark:bg-neutral-800 dark:text-neutral-300">
      {src ? (
        <img decoding="async" src={src} alt="" className="h-full w-full object-cover" />
      ) : (
        name?.replace(/^[@ur/]+/, "")[0]
      )}
    </div>
  );
}

export function PlatformBadge({ label }: { label: string }) {
  return (
    <span className="shrink-0 rounded-full bg-neutral-100 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-neutral-600 uppercase dark:bg-neutral-800 dark:text-neutral-300">
      {label}
    </span>
  );
}

/** Social post: platform badge, author, clean text and the local attachment strip. */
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
      className="flex flex-col gap-3 rounded-xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900"
    >
      <header className="flex items-center gap-2 pr-28">
        <Avatar hash={meta?.authorAvatarHash} name={author} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{meta?.authorName ?? item.domain}</p>
          {meta?.authorHandle && (
            <p className="truncate text-xs text-neutral-500">{meta.authorHandle}</p>
          )}
        </div>
      </header>
      <div className="absolute top-4 right-4 group-hover:invisible group-focus-within:invisible">
        <PlatformBadge label={PLATFORM_LABELS[meta?.platform ?? "other"]} />
      </div>
      {showTitle && <p className="text-sm leading-snug font-semibold">{item.title}</p>}
      {meta?.bodyText && (
        <p className="line-clamp-6 text-sm leading-relaxed whitespace-pre-line text-neutral-700 dark:text-neutral-300">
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
          className="w-full rounded-lg object-cover"
        />
      )}
      <footer className="truncate text-xs text-neutral-500">
        {meta?.publishedAt ? new Date(meta.publishedAt).toLocaleDateString() : item.domain}
      </footer>
    </CardShell>
  );
}
