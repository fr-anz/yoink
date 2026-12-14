import { useLiveQuery } from "dexie-react-hooks";
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Image as ImageIcon,
  Link as LinkIcon,
  Pin,
  PinOff,
  RotateCcw,
  Trash2,
  X,
  ZoomIn,
} from "./icons";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";

import { copyImage, copyText, downloadBlob } from "./actions";
import { CategoryGlyph } from "./cards/CardActions";
import { Avatar } from "./cards/PostCard";
import {
  formatBytes,
  formatDate,
  formatTimestamp,
  openInNewTab,
  openUrlFor,
  PLATFORM_LABELS,
  sourceUrl,
  TYPE_ICONS,
} from "./itemMeta";
import { button, field, selectField } from "./ui/styles";
import { useBlob, useBlobUrl } from "../hooks/useBlobUrl";
import { displayTitle } from "../lib/display";
import {
  db,
  hardDeleteItem,
  moveToTrash,
  restoreItem,
  setCategoryOnItems,
  updateItem,
} from "../lib/db";
import { TYPE_LABELS, type Notice } from "../lib/labels";
import { clamp, panBounds, resist, zoomScale, type Box } from "../lib/zoom";
import { ITEM_TYPES, type ItemType, type SavedItem, type UserCategory } from "../types/vault";

interface Props {
  itemId: string;
  /** Items in the current view, for ←/→ navigation. */
  siblings: readonly SavedItem[];
  categories: readonly UserCategory[];
  onNavigate: (item: SavedItem) => void;
  /** `instant` skips the shrink-back animation (the item is leaving the view). */
  onClose: (options?: { instant?: boolean }) => void;
  notify: (notice: Notice) => void;
  /** Set while it stays mounted to fade out after a close. */
  leaving?: boolean;
}

interface Zoom {
  scale: number;
  /** Where it was clicked, in the image's own (unscaled) coordinates. */
  origin: { x: number; y: number };
  /** The image and viewport boxes when zoom began (layout does not move while zoomed). */
  image: Box;
  view: Box;
  x: number;
  y: number;
}

const ZOOM_TRANSITION = "transform 240ms var(--ease-out-soft)";
const PAN_THRESHOLD_PX = 4;

const toBox = ({ left, top, width, height }: DOMRect): Box => ({ left, top, width, height });
const boundsOf = (z: Zoom) => panBounds(z.image, z.origin, z.scale, z.view);

/** Write the zoom straight to the element: panning never goes through React state. */
function applyZoom(el: HTMLElement, z: Zoom, x: number, y: number, animate: boolean) {
  z.x = x;
  z.y = y;
  el.style.transition = animate ? ZOOM_TRANSITION : "none";
  el.style.transformOrigin = `${z.origin.x}px ${z.origin.y}px`;
  el.style.transform = `translate(${x}px, ${y}px) scale(${z.scale})`;
}

/**
 * The full-resolution original, loaded on demand (thumbnails are used everywhere
 * else). The thumbnail shows first so the viewer never opens empty, and the box
 * is sized from the stored dimensions so the swap to full resolution does not jump.
 *
 * Click zooms to full resolution from the point clicked, and click again fits it back.
 * While zoomed, dragging pans the image 1:1 with rubber-band resistance past its edges,
 * and it settles back inside on release; the wheel or trackpad pans too.
 */
function FullImage({
  hash,
  placeholder,
  alt,
  size,
  hero = false,
}: {
  hash?: string;
  placeholder?: string;
  alt: string;
  size?: { width: number; height: number };
  hero?: boolean;
}) {
  const { url: full, missing } = useBlob(hash);
  const thumb = useBlobUrl(full ? undefined : placeholder);
  const src = full ?? thumb;
  const [zoomed, setZoomed] = useState(false);
  const viewport = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLSpanElement>(null);
  const zoom = useRef<Zoom | null>(null);
  const drag = useRef<{
    id: number;
    x: number;
    y: number;
    from: { x: number; y: number };
    moved: boolean;
  } | null>(null);
  const swallowClick = useRef(false);

  // The wheel or trackpad pans while zoomed. A non-passive listener (React's is passive),
  // attached through a ref callback so it follows the element's lifetime.
  const attachViewport = useCallback((view: HTMLDivElement | null) => {
    viewport.current = view;
    if (!view) return;
    const onWheel = (e: WheelEvent) => {
      const z = zoom.current;
      const el = stage.current;
      if (!z || !el) return;
      e.preventDefault();
      const b = boundsOf(z);
      applyZoom(el, z, clamp(z.x - e.deltaX, b.x), clamp(z.y - e.deltaY, b.y), false);
    };
    view.addEventListener("wheel", onWheel, { passive: false });
    return () => view.removeEventListener("wheel", onWheel);
  }, []);

  if (!src)
    return missing ? (
      <p className="flex h-full items-center justify-center gap-2 text-sm text-white/60">
        <ImageIcon size={16} /> This image is missing from your library.
      </p>
    ) : null;
  const fit: CSSProperties | undefined =
    size?.width && size.height
      ? {
          width: `min(100%, calc((100vh - 5rem) * ${size.width / size.height}), ${size.width}px)`,
          aspectRatio: `${size.width} / ${size.height}`,
        }
      : undefined;

  const toggle = (e: MouseEvent) => {
    if (swallowClick.current) {
      swallowClick.current = false;
      return;
    }
    const el = stage.current;
    const view = viewport.current;
    if (!el || !view) return;
    // Enter/Space (detail 0) toggles instantly: keyboard actions do not animate.
    const animate = e.detail !== 0;
    if (zoom.current) {
      zoom.current = null;
      el.style.transition = animate ? ZOOM_TRANSITION : "none";
      el.style.transform = "";
      setZoomed(false);
      return;
    }
    const image = toBox(el.getBoundingClientRect());
    const origin = animate
      ? { x: e.clientX - image.left, y: e.clientY - image.top }
      : { x: image.width / 2, y: image.height / 2 };
    const natural = el.querySelector("img")?.naturalWidth ?? 0;
    const z: Zoom = {
      scale: zoomScale(natural, image.width),
      origin,
      image,
      view: toBox(view.getBoundingClientRect()),
      x: 0,
      y: 0,
    };
    zoom.current = z;
    const b = boundsOf(z);
    applyZoom(el, z, clamp(0, b.x), clamp(0, b.y), animate);
    setZoomed(true);
  };

  const endDrag = (e: PointerEvent, released: boolean) => {
    const d = drag.current;
    const z = zoom.current;
    const el = stage.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (!d.moved || !z || !el) return;
    // The click that follows a pan must not zoom out (a cancel has no click).
    swallowClick.current = released;
    const b = boundsOf(z);
    applyZoom(el, z, clamp(z.x, b.x), clamp(z.y, b.y), true);
  };

  return (
    <div ref={attachViewport} className="relative h-full w-full overflow-hidden">
      <button
        type="button"
        onClick={toggle}
        onPointerDown={(e) => {
          const z = zoom.current;
          if (!z || e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = {
            id: e.pointerId,
            x: e.clientX,
            y: e.clientY,
            from: { x: z.x, y: z.y },
            moved: false,
          };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          const z = zoom.current;
          const el = stage.current;
          if (!d || d.id !== e.pointerId || !z || !el) return;
          const dx = e.clientX - d.x;
          const dy = e.clientY - d.y;
          if (!d.moved && Math.hypot(dx, dy) < PAN_THRESHOLD_PX) return;
          d.moved = true;
          const b = boundsOf(z);
          applyZoom(
            el,
            z,
            resist(d.from.x + dx, b.x, z.view.width),
            resist(d.from.y + dy, b.y, z.view.height),
            false,
          );
        }}
        onPointerUp={(e) => endDrag(e, true)}
        onPointerCancel={(e) => endDrag(e, false)}
        aria-label={zoomed ? "Fit to screen" : "Zoom to full size"}
        className={`flex min-h-full min-w-full items-center justify-center outline-none ${zoomed ? "cursor-grab touch-none active:cursor-grabbing" : "cursor-zoom-in"}`}
      >
        <span ref={stage} className="relative inline-flex max-h-full max-w-full" style={fit}>
          <img
            src={src}
            alt={alt}
            draggable={false}
            data-hero={hero && !zoomed ? "" : undefined}
            className={
              fit
                ? "h-auto w-full rounded-2xl object-cover shadow-[0_30px_80px_-20px_rgb(0_0_0/0.6)]"
                : "max-h-[calc(100vh-5rem)] max-w-full rounded-2xl object-contain shadow-[0_30px_80px_-20px_rgb(0_0_0/0.6)]"
            }
          />
          {!zoomed && (
            <span className="pointer-events-none absolute right-2.5 bottom-2.5 rounded-lg bg-black/45 p-1.5 text-white/85 backdrop-blur-md solid:bg-black/80">
              <ZoomIn size={14} />
            </span>
          )}
        </span>
      </button>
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
  const { url: src, missing } = useBlob(hash);
  if (missing) return null;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`size-14 shrink-0 overflow-hidden rounded-xl ring-2 transition-[opacity,transform] duration-150 ${active ? "scale-105 ring-white" : "opacity-60 ring-transparent hover:opacity-100"}`}
    >
      {src && <img src={src} alt="" className="h-full w-full object-cover" />}
    </button>
  );
}

/** `rise` is set only for the item the viewer opened on: paging with ←/→ swaps in place. */
function Media({ item, rise }: { item: SavedItem; rise: boolean }) {
  const enter = rise ? "animate-rise" : "";
  const [index, setIndex] = useState(0);
  const preview = useBlobUrl(item.type === "image" ? undefined : item.thumbnailHash);
  const attachments = Array.from(new Set(item.postMeta?.attachmentHashes ?? []));

  if (item.type === "image")
    return (
      <FullImage
        hash={item.primaryMediaHash}
        placeholder={item.thumbnailHash}
        alt={item.title}
        size={item.imageMeta}
        hero
      />
    );
  if (attachments.length) {
    return (
      <div className="flex h-full w-full flex-col">
        <div className="min-h-0 flex-1">
          <FullImage key={index} hash={attachments[index]} alt={`Attachment ${index + 1}`} />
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
      <blockquote
        dir="auto"
        className={`max-h-full max-w-2xl overflow-y-auto ${enter} p-10 text-2xl leading-relaxed whitespace-pre-line text-white/90 wrap-anywhere`}
      >
        {item.quoteMeta?.text}
      </blockquote>
    );
  }
  if (item.type === "post") {
    return (
      <p
        dir="auto"
        className={`max-h-full max-w-2xl overflow-y-auto ${enter} p-10 text-lg leading-relaxed whitespace-pre-line text-white/90 wrap-anywhere`}
      >
        {item.postMeta?.bodyText || item.title}
      </p>
    );
  }
  return preview ? (
    <img
      src={preview}
      alt=""
      className={`max-h-[70vh] max-w-full ${enter} rounded-2xl object-contain shadow-[0_30px_80px_-20px_rgb(0_0_0/0.6)]`}
    />
  ) : (
    <p
      dir="auto"
      className={`max-h-full max-w-2xl overflow-y-auto ${enter} p-10 text-center text-white/60 wrap-anywhere`}
    >
      {item.description ?? item.url}
    </p>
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
      className={button(tone === "danger" ? "danger" : "secondary", "sm", "start")}
    >
      {icon}
      {label}
    </button>
  );
}

/** A metadata row, omitted when the value is empty. */
const row = (label: string, value: string | number | false | undefined | null) =>
  value ? ([label, String(value)] as [string, string]) : undefined;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-2xs font-medium text-ink-3">{title}</h3>
      {children}
    </section>
  );
}

function DetailPanel({
  item,
  categories,
  onClose,
  notify,
  rise,
}: {
  item: SavedItem;
  categories: readonly UserCategory[];
  onClose: Props["onClose"];
  notify: Props["notify"];
  rise: boolean;
}) {
  const [title, setTitle] = useState(item.title);
  const [notes, setNotes] = useState(item.userNotes ?? "");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const trashed = item.deletedAt != null;
  const url = sourceUrl(item);
  const mediaHash = item.primaryMediaHash ?? item.postMeta?.attachmentHashes[0];
  const TypeIcon = TYPE_ICONS[item.type];

  const run = (label: string, action: () => Promise<unknown>) =>
    void action().then(
      () => notify({ text: label, tone: "ok" }),
      (e: unknown) =>
        notify({ text: `Failed: ${e instanceof Error ? e.message : String(e)}`, tone: "error" }),
    );

  const video = item.videoMeta;
  const meta = [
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
    row("Page", item.quoteMeta?.pdf?.pageNumber?.toString()),
    row("Saved", formatDate(item.createdAt)),
    row(
      "Found on",
      item.sourcePageUrl !== item.url && (item.sourcePageTitle ?? item.sourcePageUrl),
    ),
  ].filter((r): r is [string, string] => Boolean(r));

  return (
    <aside
      className={`m-2 ml-0 flex w-full max-w-[360px] shrink-0 ${rise ? "animate-rise" : ""} transition-[translate] duration-150 ease-out-soft group-data-leaving/viewer:translate-y-1.5 flex-col overflow-hidden rounded-[22px] bg-raised text-ink shadow-float`}
    >
      <div className="flex items-center justify-between gap-2 px-4 pt-4 pb-2">
        <div className="flex min-w-0 items-center gap-2.5">
          {item.postMeta ? (
            <>
              <Avatar
                hash={item.postMeta.authorAvatarHash}
                name={item.postMeta.authorName ?? item.postMeta.authorHandle}
              />
              <div className="min-w-0 text-sm">
                <p className="truncate font-semibold">{item.postMeta.authorName}</p>
                <p className="truncate text-xs text-ink-3">{item.postMeta.authorHandle}</p>
              </div>
            </>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-tray px-2.5 py-1 text-xs font-medium text-ink-2">
              <TypeIcon size={12} />
              {TYPE_LABELS[item.type].replace(/s$/, "")}
            </span>
          )}
        </div>
        <button
          type="button"
          aria-label="Close"
          onClick={() => onClose()}
          className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-tray text-ink-2 transition-colors hover:bg-tray-strong hover:text-ink"
        >
          <X size={15} />
        </button>
      </div>

      {/* Children keep their height and the column scrolls: shrinking them clipped a long
          title mid-glyph. */}
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 pt-1 pb-4 *:shrink-0">
        <textarea
          aria-label="Title"
          dir="auto"
          placeholder={displayTitle(item)}
          // Fallback height where `field-sizing: content` is unsupported (Firefox).
          rows={Math.min(3, Math.ceil(title.length / 30) || 1)}
          className="field-sizing-content -mx-2 resize-none rounded-lg bg-transparent px-2 py-1 text-lg leading-snug font-semibold outline-none transition-colors hover:bg-tray focus:bg-tray"
          value={title}
          onChange={(e) => setTitle(e.target.value.replace(/\n/g, " "))}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
          onBlur={() => {
            const next = title.trim();
            if (next && next !== item.title) void updateItem(db, item.id, { title: next });
            else setTitle(item.title);
          }}
        />

        {(url || mediaHash || !trashed) && (
          <div className="flex flex-col gap-2">
            {url && (
              <button
                type="button"
                onClick={() => openInNewTab(openUrlFor(item), item.quoteMeta)}
                className={`${button("primary", "md")} w-full`}
              >
                <ExternalLink size={14} /> Open Source
              </button>
            )}
            <div className="grid grid-cols-2 gap-1.5">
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
                    onClick={() =>
                      run("Download started", () => downloadBlob(mediaHash, item.title))
                    }
                  />
                </>
              )}
              {url && (
                <ActionButton
                  icon={<LinkIcon size={13} />}
                  label="Copy URL"
                  onClick={() => run("URL copied", () => copyText(url))}
                />
              )}
              {!trashed && (
                <ActionButton
                  icon={item.isPinned ? <PinOff size={13} /> : <Pin size={13} />}
                  label={item.isPinned ? "Unpin" : "Pin"}
                  onClick={() => void updateItem(db, item.id, { isPinned: !item.isPinned })}
                />
              )}
            </div>
          </div>
        )}

        <Section title="Collections">
          {categories.length === 0 ? (
            <p className="text-xs text-ink-3">Create a collection on the Collections page first.</p>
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
                    title={c.name}
                    className={`inline-flex h-7 max-w-full items-center gap-1.5 rounded-full pr-2.5 pl-1 text-xs font-medium transition-[background-color,color,transform] duration-150 active:scale-95 ${
                      on ? "text-white shadow-raised" : "bg-tray text-ink-2 hover:bg-tray-strong"
                    }`}
                    style={on ? { backgroundColor: c.color || "#525252" } : undefined}
                  >
                    {on ? (
                      <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-white/20 text-2xs">
                        {c.icon || "📁"}
                      </span>
                    ) : (
                      <CategoryGlyph category={c} />
                    )}
                    <span dir="auto" className="min-w-0 truncate">
                      {c.name}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </Section>

        <Section title="Notes">
          <textarea
            aria-label="Notes"
            className={`${field("area")} min-h-24 resize-y leading-relaxed`}
            placeholder="Add a personal note…"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            onBlur={() => {
              if (notes !== (item.userNotes ?? ""))
                void updateItem(db, item.id, { userNotes: notes });
            }}
          />
        </Section>

        <Section title="Details">
          <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 text-xs">
            <dt className="text-ink-3">Type</dt>
            <dd className="min-w-0">
              <select
                aria-label="Type"
                className={`${selectField("sm")} w-full`}
                value={item.type}
                onChange={(e) => void updateItem(db, item.id, { type: e.target.value as ItemType })}
              >
                {ITEM_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {TYPE_LABELS[t]}
                    {t === item.type && item.typeOverriddenByUser ? " (set manually)" : ""}
                  </option>
                ))}
              </select>
            </dd>
            {meta.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-ink-3">{label}</dt>
                <dd className="min-w-0 truncate text-ink-2" title={value}>
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        </Section>
      </div>

      <div className="flex flex-wrap gap-1.5 border-t border-line px-3 py-3">
        {trashed ? (
          <>
            <button
              type="button"
              className={button("secondary", "sm")}
              onClick={() => run("Restored", () => restoreItem(db, item.id))}
            >
              <RotateCcw size={13} /> Restore
            </button>
            <button
              type="button"
              className={`${button("danger", "sm")} ${confirmDelete ? "bg-red-500/10" : ""}`}
              onClick={() => {
                if (!confirmDelete) return setConfirmDelete(true);
                onClose({ instant: true });
                run("Deleted permanently", () => hardDeleteItem(db, item.id));
              }}
            >
              <Trash2 size={13} />
              {confirmDelete ? "Click again to delete forever" : "Delete Permanently"}
            </button>
          </>
        ) : (
          <button
            type="button"
            className={button("danger", "sm")}
            onClick={() => {
              onClose({ instant: true });
              run("Moved to Trash", () => moveToTrash(db, item.id));
            }}
          >
            <Trash2 size={13} /> Move to Trash
          </button>
        )}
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
  leaving = false,
}: Props) {
  // `null` = gone, `undefined` = still loading.
  const item = useLiveQuery(async () => (await db.items.get(itemId)) ?? null, [itemId]);
  const closeRef = useRef<HTMLButtonElement>(null);
  const index = siblings.findIndex((s) => s.id === itemId);
  const prev = index > 0 ? siblings[index - 1] : undefined;
  const next = index >= 0 ? siblings[index + 1] : undefined;
  // The viewer rises in once, for the item it opened on. Paging (often by keyboard,
  // many times in a row) swaps content in place: replaying the entrance on every
  // step made the whole panel jump.
  const [openedOn] = useState(itemId);
  const [paged, setPaged] = useState(false);
  const rise = !paged && item?.id === openedOn;
  const navigate = useCallback(
    (target: SavedItem) => {
      setPaged(true);
      onNavigate(target);
    },
    [onNavigate],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (leaving) return;
      // A keyboard close snaps; the shrink-back into the card is for pointer closes.
      if (e.key === "Escape") return onClose({ instant: true });
      const typing = e.target instanceof Element && e.target.closest("input, textarea, select");
      if (typing) return;
      if (e.key === "ArrowLeft" && prev) navigate(prev);
      if (e.key === "ArrowRight" && next) navigate(next);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, navigate, prev, next, leaving]);

  useEffect(() => closeRef.current?.focus(), []);

  // Deleted elsewhere (e.g. undo in the Side Panel).
  useEffect(() => {
    if (item === null) onClose({ instant: true });
  }, [item, onClose]);
  if (!item) return null;

  const nav = (target: SavedItem | undefined, label: string, icon: ReactNode, side: string) =>
    target && (
      <button
        type="button"
        aria-label={label}
        onClick={() => navigate(target)}
        className={`absolute top-1/2 ${side} z-10 flex size-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white ring-1 ring-white/15 backdrop-blur-md solid:bg-neutral-700 transition-[background-color,transform] duration-150 hover:bg-white/20 active:scale-95`}
      >
        {icon}
      </button>
    );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={displayTitle(item)}
      data-leaving={leaving || undefined}
      className={`group/viewer fixed inset-0 z-50 flex animate-fade bg-neutral-950/85 transition-opacity duration-150 ease-out-soft solid:bg-neutral-950 data-leaving:pointer-events-none data-leaving:opacity-0`}
    >
      <div
        className="relative flex min-w-0 flex-1 items-center justify-center px-16 py-6"
        onClick={(e) => e.target === e.currentTarget && onClose()}
      >
        <button ref={closeRef} type="button" className="sr-only" onClick={() => onClose()}>
          Close
        </button>
        {nav(prev, "Previous item", <ChevronLeft size={20} />, "left-4")}
        <Media key={item.id} item={item} rise={rise} />
        {nav(next, "Next item", <ChevronRight size={20} />, "right-4")}
        {siblings.length > 1 && index >= 0 && (
          <span className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full bg-white/10 px-2.5 py-1 text-2xs font-medium text-white/70 tabular-nums backdrop-blur-md solid:bg-neutral-800 solid:text-white">
            {index + 1} / {siblings.length}
          </span>
        )}
      </div>
      <DetailPanel
        key={item.id}
        item={item}
        categories={categories}
        onClose={onClose}
        notify={notify}
        rise={rise}
      />
    </div>
  );
}
