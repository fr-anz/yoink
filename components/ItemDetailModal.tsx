import { useLiveQuery } from "dexie-react-hooks";
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Link as LinkIcon,
  Pin,
  RotateCcw,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { copyImage, copyText, downloadBlob } from "./actions";
import { Avatar, PlatformBadge } from "./cards/PostCard";
import {
  formatBytes,
  formatDate,
  formatTimestamp,
  openInNewTab,
  openUrlFor,
  PLATFORM_LABELS,
  sourceUrl,
} from "./itemMeta";
import { useBlobUrl } from "../hooks/useBlobUrl";
import {
  db,
  hardDeleteItem,
  moveToTrash,
  restoreItem,
  setCategoryOnItems,
  updateItem,
} from "../lib/db";
import { TYPE_LABELS, type Notice } from "../lib/labels";
import { ITEM_TYPES, type ItemType, type SavedItem, type UserCategory } from "../types/vault";

interface Props {
  itemId: string;
  /** Items in the current view, for ←/→ navigation. */
  siblings: readonly SavedItem[];
  categories: readonly UserCategory[];
  onNavigate: (item: SavedItem) => void;
  onClose: () => void;
  notify: (notice: Notice) => void;
}

/** Loads the full-resolution original on demand (thumbnails are used everywhere else). */
function FullImage({ hash, alt }: { hash?: string; alt: string }) {
  const src = useBlobUrl(hash);
  const [zoomed, setZoomed] = useState(false);
  if (!src) return null;
  return (
    <div className={`relative h-full w-full ${zoomed ? "overflow-auto" : "overflow-hidden"}`}>
      <button
        type="button"
        onClick={() => setZoomed((z) => !z)}
        aria-label={zoomed ? "Fit to screen" : "Zoom to full size"}
        className={`flex min-h-full min-w-full items-center justify-center ${zoomed ? "cursor-zoom-out" : "cursor-zoom-in"}`}
      >
        <img
          src={src}
          alt={alt}
          className={zoomed ? "max-w-none" : "max-h-[calc(100vh-4rem)] max-w-full object-contain"}
        />
      </button>
      <span className="pointer-events-none absolute right-3 bottom-3 rounded-md bg-black/60 p-1.5 text-white">
        {zoomed ? <ZoomOut size={14} /> : <ZoomIn size={14} />}
      </span>
    </div>
  );
}

function GalleryThumb({
  hash,
  active,
  onClick,
}: {
  hash: string;
  active: boolean;
  onClick: () => void;
}) {
  const src = useBlobUrl(hash);
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`size-14 shrink-0 overflow-hidden rounded-md ring-2 ${active ? "ring-white" : "ring-transparent opacity-70 hover:opacity-100"}`}
    >
      {src && <img src={src} alt="" className="h-full w-full object-cover" />}
    </button>
  );
}

function Media({ item }: { item: SavedItem }) {
  const [index, setIndex] = useState(0);
  const preview = useBlobUrl(item.type === "image" ? undefined : item.thumbnailHash);
  const attachments = Array.from(new Set(item.postMeta?.attachmentHashes ?? []));

  if (item.type === "image") return <FullImage hash={item.primaryMediaHash} alt={item.title} />;
  if (attachments.length) {
    return (
      <div className="flex h-full w-full flex-col">
        <div className="min-h-0 flex-1">
          <FullImage hash={attachments[index]} alt={`Attachment ${index + 1}`} />
        </div>
        {attachments.length > 1 && (
          <div className="flex justify-center gap-2 p-3">
            {attachments.map((hash, i) => (
              <GalleryThumb
                key={hash}
                hash={hash}
                active={i === index}
                onClick={() => setIndex(i)}
              />
            ))}
          </div>
        )}
      </div>
    );
  }
  if (item.type === "quote") {
    return (
      <blockquote className="max-w-2xl p-10 font-serif text-2xl leading-relaxed whitespace-pre-line text-white/90">
        “{item.quoteMeta?.text}”
      </blockquote>
    );
  }
  if (item.type === "post") {
    return (
      <p className="max-w-2xl p-10 text-lg leading-relaxed whitespace-pre-line text-white/90">
        {item.postMeta?.bodyText || item.title}
      </p>
    );
  }
  return preview ? (
    <img src={preview} alt="" className="max-h-[70vh] max-w-full rounded-lg object-contain" />
  ) : (
    <p className="p-10 text-center text-white/60">{item.description ?? item.url}</p>
  );
}

function ActionButton({
  icon,
  label,
  onClick,
  tone = "default",
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
  tone?: "default" | "danger";
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
        tone === "danger"
          ? "border-red-200 text-red-700 hover:bg-red-50 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40"
          : "border-neutral-200 hover:bg-neutral-100 dark:border-neutral-800 dark:hover:bg-neutral-800"
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

/** A metadata row, omitted when the value is empty. */
const row = (label: string, value: string | number | false | undefined | null) =>
  value ? ([label, String(value)] as [string, string]) : undefined;

const fieldClass =
  "w-full rounded-md border border-neutral-200 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-neutral-800 dark:bg-neutral-950";

function DetailPanel({
  item,
  categories,
  onClose,
  notify,
}: {
  item: SavedItem;
  categories: readonly UserCategory[];
  onClose: () => void;
  notify: Props["notify"];
}) {
  const [title, setTitle] = useState(item.title);
  const [notes, setNotes] = useState(item.userNotes ?? "");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const trashed = item.deletedAt != null;
  const url = sourceUrl(item);
  const mediaHash = item.primaryMediaHash ?? item.postMeta?.attachmentHashes[0];

  const run = (label: string, action: () => Promise<unknown>) =>
    void action().then(
      () => notify({ text: label, tone: "ok" }),
      (e: unknown) =>
        notify({ text: `Failed: ${e instanceof Error ? e.message : String(e)}`, tone: "error" }),
    );

  const video = item.videoMeta;
  const meta = [
    row("Type", TYPE_LABELS[item.type] + (item.typeOverriddenByUser ? " (set manually)" : "")),
    row("Domain", item.domain),
    row("Platform", item.postMeta && PLATFORM_LABELS[item.postMeta.platform]),
    row(
      "Video",
      video &&
        [
          PLATFORM_LABELS[video.platform],
          video.channelName,
          video.timestampSeconds && `at ${formatTimestamp(video.timestampSeconds)}`,
        ]
          .filter(Boolean)
          .join(" · "),
    ),
    row(
      "Resolution",
      item.imageMeta?.width && `${item.imageMeta.width} × ${item.imageMeta.height}`,
    ),
    row("Size", item.imageMeta && formatBytes(item.imageMeta.sizeBytes)),
    row("Published", item.postMeta?.publishedAt && formatDate(item.postMeta.publishedAt)),
    row("Saved", formatDate(item.createdAt)),
    row(
      "Found on",
      item.sourcePageUrl !== item.url && (item.sourcePageTitle ?? item.sourcePageUrl),
    ),
  ].filter((r): r is [string, string] => Boolean(r));

  return (
    <aside className="flex w-full max-w-sm shrink-0 flex-col overflow-y-auto border-l border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
      <div className="flex items-center justify-between gap-2 border-b border-neutral-200 px-4 py-3 dark:border-neutral-800">
        <div className="flex min-w-0 items-center gap-2">
          {item.postMeta && (
            <>
              <Avatar
                hash={item.postMeta.authorAvatarHash}
                name={item.postMeta.authorName ?? item.postMeta.authorHandle}
              />
              <div className="min-w-0 text-sm">
                <p className="truncate font-semibold">{item.postMeta.authorName}</p>
                <p className="truncate text-xs text-neutral-500">{item.postMeta.authorHandle}</p>
              </div>
            </>
          )}
          {!item.postMeta && <PlatformBadge label={TYPE_LABELS[item.type]} />}
        </div>
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
        >
          <X size={16} />
        </button>
      </div>

      <div className="flex flex-col gap-4 p-4">
        <label className="flex flex-col gap-1 text-xs font-medium text-neutral-500">
          Title
          <input
            className={fieldClass}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => {
              const next = title.trim();
              if (next && next !== item.title) void updateItem(db, item.id, { title: next });
              else setTitle(item.title);
            }}
          />
        </label>

        <label className="flex flex-col gap-1 text-xs font-medium text-neutral-500">
          Type
          <select
            className={fieldClass}
            value={item.type}
            onChange={(e) => void updateItem(db, item.id, { type: e.target.value as ItemType })}
          >
            {ITEM_TYPES.map((t) => (
              <option key={t} value={t}>
                {TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs font-medium text-neutral-500">
          Notes
          <textarea
            className={`${fieldClass} min-h-24 resize-y`}
            placeholder="Add a personal note…"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            onBlur={() => {
              if (notes !== (item.userNotes ?? ""))
                void updateItem(db, item.id, { userNotes: notes });
            }}
          />
        </label>

        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-neutral-500">Categories</span>
          {categories.length === 0 ? (
            <p className="text-xs text-neutral-500">Create a category in the sidebar first.</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {categories.map((c) => {
                const on = item.categoryIds.includes(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => void setCategoryOnItems(db, [item.id], c.id, { remove: on })}
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs transition-colors ${
                      on
                        ? "border-transparent text-white"
                        : "border-neutral-200 text-neutral-700 hover:bg-neutral-100 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800"
                    }`}
                    style={on ? { backgroundColor: c.color || "#2563eb" } : undefined}
                  >
                    <span>{c.icon}</span>
                    {c.name}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-xs">
          {meta.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-neutral-500">{label}</dt>
              <dd className="min-w-0 truncate" title={value}>
                {value}
              </dd>
            </div>
          ))}
        </dl>

        <div className="flex flex-wrap gap-1.5">
          {mediaHash && (
            <>
              <ActionButton
                icon={<Copy size={13} />}
                label="Copy Image"
                onClick={() => run("Image copied", () => copyImage(item))}
              />
              <ActionButton
                icon={<Download size={13} />}
                label="Download Original"
                onClick={() => run("Download started", () => downloadBlob(mediaHash, item.title))}
              />
            </>
          )}
          {url && (
            <>
              <ActionButton
                icon={<LinkIcon size={13} />}
                label="Copy URL"
                onClick={() => run("URL copied", () => copyText(url))}
              />
              <ActionButton
                icon={<ExternalLink size={13} />}
                label="Open Source"
                onClick={() => openInNewTab(openUrlFor(item))}
              />
            </>
          )}
          {!trashed && (
            <ActionButton
              icon={<Pin size={13} />}
              label={item.isPinned ? "Unpin" : "Pin"}
              onClick={() => void updateItem(db, item.id, { isPinned: !item.isPinned })}
            />
          )}
        </div>

        <div className="flex flex-wrap gap-1.5 border-t border-neutral-200 pt-4 dark:border-neutral-800">
          {trashed ? (
            <>
              <ActionButton
                icon={<RotateCcw size={13} />}
                label="Restore"
                onClick={() => run("Restored", () => restoreItem(db, item.id))}
              />
              <ActionButton
                tone="danger"
                icon={<Trash2 size={13} />}
                label={confirmDelete ? "Click again to delete forever" : "Delete Permanently"}
                onClick={() => {
                  if (!confirmDelete) return setConfirmDelete(true);
                  onClose();
                  run("Deleted permanently", () => hardDeleteItem(db, item.id));
                }}
              />
            </>
          ) : (
            <ActionButton
              tone="danger"
              icon={<Trash2 size={13} />}
              label="Move to Trash"
              onClick={() => {
                onClose();
                run("Moved to Trash", () => moveToTrash(db, item.id));
              }}
            />
          )}
        </div>
      </div>
    </aside>
  );
}

export function ItemDetailModal({
  itemId,
  siblings,
  categories,
  onNavigate,
  onClose,
  notify,
}: Props) {
  // `null` = gone, `undefined` = still loading.
  const item = useLiveQuery(async () => (await db.items.get(itemId)) ?? null, [itemId]);
  const closeRef = useRef<HTMLButtonElement>(null);
  const index = siblings.findIndex((s) => s.id === itemId);
  const prev = index > 0 ? siblings[index - 1] : undefined;
  const next = index >= 0 ? siblings[index + 1] : undefined;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return onClose();
      const typing = e.target instanceof Element && e.target.closest("input, textarea, select");
      if (typing) return;
      if (e.key === "ArrowLeft" && prev) onNavigate(prev);
      if (e.key === "ArrowRight" && next) onNavigate(next);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, onNavigate, prev, next]);

  useEffect(() => closeRef.current?.focus(), []);

  // Deleted elsewhere (e.g. undo in the Side Panel).
  useEffect(() => {
    if (item === null) onClose();
  }, [item, onClose]);
  if (!item) return null;

  const nav = (target: SavedItem | undefined, label: string, icon: ReactNode, side: string) =>
    target && (
      <button
        type="button"
        aria-label={label}
        onClick={() => onNavigate(target)}
        className={`absolute top-1/2 ${side} z-10 -translate-y-1/2 rounded-full bg-black/50 p-2 text-white hover:bg-black/70`}
      >
        {icon}
      </button>
    );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={item.title}
      className="fixed inset-0 z-50 flex bg-black/80 backdrop-blur-sm"
    >
      <div
        className="relative flex min-w-0 flex-1 items-center justify-center"
        onClick={(e) => e.target === e.currentTarget && onClose()}
      >
        <button ref={closeRef} type="button" className="sr-only" onClick={onClose}>
          Close
        </button>
        {nav(prev, "Previous item", <ChevronLeft size={20} />, "left-3")}
        <Media key={item.id} item={item} />
        {nav(next, "Next item", <ChevronRight size={20} />, "right-3")}
      </div>
      <DetailPanel
        key={item.id}
        item={item}
        categories={categories}
        onClose={onClose}
        notify={notify}
      />
    </div>
  );
}
