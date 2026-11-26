import { Check, Copy, ExternalLink, FolderPlus, Pin, PinOff } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { db, setCategoryOnItems, updateItem } from "../../lib/db";
import type { Notice } from "../../lib/labels";
import type { SavedItem, UserCategory } from "../../types/vault";
import { copyImage } from "../actions";
import { openInNewTab, openUrlFor } from "../itemMeta";

export interface CardContext {
  categories: readonly UserCategory[];
  onOpen: (item: SavedItem) => void;
  notify: (notice: Notice) => void;
}

/** MIME type used to drag saved items onto sidebar categories. */
export const ITEM_DRAG_TYPE = "application/x-extdrop-item";

export function IconButton({
  label,
  onClick,
  children,
  active = false,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active || undefined}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={`inline-flex size-7 items-center justify-center rounded-md bg-white/90 text-neutral-700 shadow-sm ring-1 ring-black/5 backdrop-blur transition-colors hover:bg-white hover:text-neutral-950 dark:bg-neutral-900/90 dark:text-neutral-200 dark:ring-white/10 dark:hover:bg-neutral-800 ${active ? "text-blue-600 dark:text-blue-400" : ""}`}
    >
      {children}
    </button>
  );
}

/** Popover listing categories as toggles for one item. */
export function CategoryMenu({
  item,
  categories,
  notify,
}: {
  item: SavedItem;
  categories: readonly UserCategory[];
  notify: CardContext["notify"];
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", close, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const toggle = async (category: UserCategory) => {
    const remove = item.categoryIds.includes(category.id);
    await setCategoryOnItems(db, [item.id], category.id, { remove });
    notify({ text: `${remove ? "Removed from" : "Added to"} ${category.name}`, tone: "ok" });
  };

  return (
    <div ref={ref} className="relative" onClick={(e) => e.stopPropagation()}>
      <IconButton label="Assign category" onClick={() => setOpen((o) => !o)}>
        <FolderPlus size={14} />
      </IconButton>
      {open && (
        <div
          role="menu"
          className="absolute top-8 right-0 z-30 max-h-64 w-52 overflow-y-auto rounded-lg border border-neutral-200 bg-white p-1 text-sm shadow-lg dark:border-neutral-800 dark:bg-neutral-900"
        >
          {categories.length === 0 ? (
            <p className="px-2 py-1.5 text-xs text-neutral-500">No categories yet</p>
          ) : (
            categories.map((c) => {
              const checked = item.categoryIds.includes(c.id);
              return (
                <button
                  key={c.id}
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={checked}
                  onClick={() => void toggle(c)}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800"
                >
                  <span className="w-5 text-center">{c.icon}</span>
                  <span className="min-w-0 flex-1 truncate">{c.name}</span>
                  {checked && <Check size={14} className="text-blue-600" />}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

/** Hover actions shared by every card: copy image, open source, category, pin. */
export function CardActions({ item, ctx }: { item: SavedItem; ctx: CardContext }) {
  const hasImage = Boolean(
    item.primaryMediaHash || item.postMeta?.attachmentHashes.length || item.thumbnailHash,
  );
  const url = openUrlFor(item);
  return (
    <div className="flex gap-1">
      {hasImage && (
        <IconButton
          label="Copy image"
          onClick={() =>
            void copyImage(item).then(
              () => ctx.notify({ text: "Image copied", tone: "ok" }),
              (e: unknown) => ctx.notify({ text: `Couldn't copy: ${String(e)}`, tone: "error" }),
            )
          }
        >
          <Copy size={14} />
        </IconButton>
      )}
      {url && (
        <IconButton label="Open source" onClick={() => openInNewTab(url)}>
          <ExternalLink size={14} />
        </IconButton>
      )}
      <CategoryMenu item={item} categories={ctx.categories} notify={ctx.notify} />
      <IconButton
        label={item.isPinned ? "Unpin" : "Pin"}
        active={item.isPinned}
        onClick={() => void updateItem(db, item.id, { isPinned: !item.isPinned })}
      >
        {item.isPinned ? <PinOff size={14} /> : <Pin size={14} />}
      </IconButton>
    </div>
  );
}

/** Clickable, keyboard-accessible, draggable card wrapper. */
export function CardShell({
  item,
  ctx,
  className,
  children,
  actionsClassName = "absolute top-2 right-2",
}: {
  item: SavedItem;
  ctx: CardContext;
  className: string;
  children: ReactNode;
  actionsClassName?: string;
}) {
  return (
    <article
      tabIndex={0}
      aria-label={item.title}
      draggable={!item.deletedAt}
      onDragStart={(e) => {
        e.dataTransfer.setData(ITEM_DRAG_TYPE, item.id);
        e.dataTransfer.effectAllowed = "copyMove";
      }}
      onClick={() => ctx.onOpen(item)}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          ctx.onOpen(item);
        }
      }}
      className={`group relative cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${className}`}
    >
      {children}
      {!item.deletedAt && (
        <div
          className={`${actionsClassName} z-10 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100`}
        >
          <CardActions item={item} ctx={ctx} />
        </div>
      )}
      {item.isPinned && (
        <Pin
          size={12}
          aria-label="Pinned"
          className="absolute top-2 left-2 z-10 rotate-45 text-blue-600 drop-shadow dark:text-blue-400"
        />
      )}
    </article>
  );
}
