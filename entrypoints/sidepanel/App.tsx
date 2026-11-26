import { useLiveQuery } from "dexie-react-hooks";
import {
  ExternalLink,
  FileText,
  Film,
  Image as ImageIcon,
  Library,
  Link as LinkIcon,
  Loader2,
  MessageSquare,
  Quote,
  Undo2,
  Upload,
  X,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useState, type DragEvent } from "react";

import { payloadsFromSnapshot, snapshotDataTransfer } from "./drop";
import { useBlobUrl } from "../../hooks/useBlobUrl";
import { captureItem, undoCapture, type CaptureDeps } from "../../lib/capture";
import { db, listRecentItems } from "../../lib/db";
import { summarizeResults, TYPE_LABELS } from "../../lib/labels";
import { loadImageBlob } from "../../lib/media/fetcher";
import { makeThumbnail } from "../../lib/media/thumbnail";
import { sendMessage } from "../../lib/messages";
import type { Notice } from "../../lib/labels";
import { ITEM_TYPES, type ItemType, type SavedItem } from "../../types/vault";

const deps: CaptureDeps = { vault: db, loadImage: loadImageBlob, makeThumbnail };
/** Until list virtualization lands (Sprint 2), cap what the compact panel renders. */
const LIST_LIMIT = 300;
const STATUS_MS = 5000;

const TYPE_ICONS: Record<ItemType, LucideIcon> = {
  image: ImageIcon,
  post: MessageSquare,
  link: LinkIcon,
  video: Film,
  quote: Quote,
};

type Filter = "all" | ItemType;

interface Status extends Notice {
  id: number;
}

let statusSeq = 0;

export function App() {
  const [filter, setFilter] = useState<Filter>("all");
  const [dragging, setDragging] = useState(false);
  const [status, setStatus] = useState<Status | null>(null);

  const items = useLiveQuery(
    () => listRecentItems(db, filter === "all" ? undefined : filter, LIST_LIMIT),
    [filter],
  );

  useEffect(() => {
    if (!status || status.tone === "busy") return;
    const timer = setTimeout(() => setStatus((s) => (s?.id === status.id ? null : s)), STATUS_MS);
    return () => clearTimeout(timer);
  }, [status]);

  const capture = useCallback(
    async (snapshot: ReturnType<typeof snapshotDataTransfer>, source: "sidepanel" | "paste") => {
      setStatus({ id: ++statusSeq, text: "Saving…", tone: "busy" });
      const { payloads, revoke } = await payloadsFromSnapshot(snapshot, source);
      try {
        if (!payloads.length) {
          setStatus({ id: ++statusSeq, text: "Nothing to save in this drop", tone: "error" });
          return;
        }
        const results = await Promise.all(payloads.map((p) => captureItem(p, deps)));
        setStatus({ id: ++statusSeq, ...summarizeResults(results) });
      } finally {
        revoke();
      }
    },
    [],
  );

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const { target } = e;
      if (target instanceof Element && target.closest("input, textarea, [contenteditable]")) return;
      e.preventDefault();
      void capture(snapshotDataTransfer(e.clipboardData), "paste");
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [capture]);

  const onDragOver = (e: DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    if (!dragging) setDragging(true);
  };
  const onDragLeave = (e: DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    void capture(snapshotDataTransfer(e.dataTransfer), "sidepanel");
  };

  const undo = async (itemId: string) => {
    const ok = await undoCapture(db, itemId);
    setStatus({
      id: ++statusSeq,
      text: ok ? "Removed" : "Couldn't undo",
      tone: ok ? "info" : "error",
    });
  };

  return (
    <div
      className="flex h-full flex-col"
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <header className="flex items-center justify-between px-3 pt-3">
        <h1 className="text-sm font-semibold tracking-tight">ExtDrop</h1>
        <button
          type="button"
          className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
          onClick={() => void sendMessage({ type: "OPEN_DASHBOARD" })}
        >
          <Library size={14} /> Open Full Library
        </button>
      </header>

      <div
        className={`mx-3 mt-3 flex flex-col items-center gap-1 rounded-xl border-2 border-dashed px-3 py-5 text-center transition-colors ${
          dragging
            ? "border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300"
            : "border-neutral-300 text-neutral-500 dark:border-neutral-700"
        }`}
      >
        <Upload size={20} />
        <p className="text-sm font-medium">Drop images, links or text here</p>
        <p className="text-xs opacity-80">
          Files from your computer work too · or paste with Ctrl/⌘+V
        </p>
      </div>

      {status && <StatusBar status={status} onUndo={undo} onDismiss={() => setStatus(null)} />}

      <nav className="flex gap-1.5 overflow-x-auto px-3 py-3" aria-label="Filter by type">
        {(["all", ...ITEM_TYPES] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
            className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition-colors ${
              filter === value
                ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-900"
                : "bg-neutral-100 text-neutral-700 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700"
            }`}
          >
            {value === "all" ? "All" : TYPE_LABELS[value]}
          </button>
        ))}
      </nav>

      <main className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {items === undefined ? null : items.length === 0 ? (
          <EmptyState filter={filter} />
        ) : filter === "image" ? (
          <div className="columns-2 gap-2">
            {items.map((item) => (
              <ImageTile key={item.id} item={item} />
            ))}
          </div>
        ) : (
          <ul className="flex flex-col gap-1">
            {items.map((item) => (
              <ItemRow key={item.id} item={item} />
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}

function StatusBar({
  status,
  onUndo,
  onDismiss,
}: {
  status: Status;
  onUndo: (id: string) => void;
  onDismiss: () => void;
}) {
  const tone = {
    busy: "border-neutral-300 dark:border-neutral-700",
    ok: "border-green-600",
    info: "border-blue-500",
    error: "border-red-600",
  }[status.tone];
  return (
    <div
      role="status"
      aria-live="polite"
      className={`mx-3 mt-2 flex items-center gap-2 rounded-lg border-l-4 bg-neutral-50 py-1.5 pr-1.5 pl-3 text-xs dark:bg-neutral-900 ${tone}`}
    >
      {status.tone === "busy" && <Loader2 size={14} className="animate-spin" />}
      <span className="min-w-0 flex-1">{status.text}</span>
      {status.undoItemId && (
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded px-2 py-1 font-semibold text-blue-600 hover:bg-neutral-200 dark:text-blue-400 dark:hover:bg-neutral-800"
          onClick={() => onUndo(status.undoItemId!)}
        >
          <Undo2 size={12} /> Undo
        </button>
      )}
      <button
        type="button"
        aria-label="Dismiss"
        className="rounded p-1 text-neutral-500 hover:bg-neutral-200 dark:hover:bg-neutral-800"
        onClick={onDismiss}
      >
        <X size={12} />
      </button>
    </div>
  );
}

function EmptyState({ filter }: { filter: Filter }) {
  return (
    <div className="flex flex-col items-center gap-2 py-12 text-center text-sm text-neutral-500">
      <FileText size={24} className="opacity-60" />
      {filter === "all"
        ? "Nothing saved yet. Drag something from any page onto the dock or here."
        : `No ${TYPE_LABELS[filter].toLowerCase()} saved yet.`}
    </div>
  );
}

function openUrl(url: string | undefined) {
  if (url) window.open(url, "_blank", "noopener");
}

function ImageTile({ item }: { item: SavedItem }) {
  const src = useBlobUrl(item.thumbnailHash ?? item.primaryMediaHash);
  const { width = 0, height = 0 } = item.imageMeta ?? {};
  return (
    <button
      type="button"
      title={item.title}
      onClick={() => openUrl(item.url ?? item.sourcePageUrl)}
      className="mb-2 block w-full overflow-hidden rounded-lg bg-neutral-100 dark:bg-neutral-800"
      style={width && height ? { aspectRatio: `${width} / ${height}` } : undefined}
    >
      {/* SVGs render through <img> only, so embedded scripts can never run. */}
      {src && (
        <img src={src} alt={item.imageMeta?.altText ?? ""} className="h-full w-full object-cover" />
      )}
    </button>
  );
}

function ItemRow({ item }: { item: SavedItem }) {
  const thumb = useBlobUrl(item.thumbnailHash ?? item.primaryMediaHash);
  const Icon = TYPE_ICONS[item.type];
  const url = item.url ?? item.sourcePageUrl;
  const subtitle =
    item.type === "quote"
      ? item.quoteMeta?.text
      : [item.domain, TYPE_LABELS[item.type]].filter(Boolean).join(" · ");
  return (
    <li className="group flex items-center gap-2.5 rounded-lg p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-900">
      <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-neutral-100 text-neutral-500 dark:bg-neutral-800">
        {thumb ? (
          <img src={thumb} alt="" className="h-full w-full object-cover" />
        ) : (
          <Icon size={16} />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{item.title}</p>
        <p className="truncate text-xs text-neutral-500">{subtitle}</p>
      </div>
      {url && (
        <button
          type="button"
          aria-label="Open source"
          title="Open source"
          className="rounded p-1.5 text-neutral-500 opacity-0 group-hover:opacity-100 hover:bg-neutral-200 focus-visible:opacity-100 dark:hover:bg-neutral-800"
          onClick={() => openUrl(url)}
        >
          <ExternalLink size={14} />
        </button>
      )}
    </li>
  );
}
