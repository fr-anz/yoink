import { Check, Copy, ExternalLink, FolderPlus, Pin, PinOff } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { db, setCategoryOnItems, updateItem } from "../../lib/db";
import type { Notice } from "../../lib/labels";
import type { SavedItem, UserCategory } from "../../types/vault";
import { copyImage } from "../actions";
import { openInNewTab, openUrlFor } from "../itemMeta";
import { menuItem, popover, tint } from "../ui/styles";

export interface CardSelection {
  /** At least one item is selected: plain clicks select instead of opening. */
  active: boolean;
  isSelected: (id: string) => boolean;
  /** `range` is true for Shift+Click. */
  onSelect: (item: SavedItem, range: boolean) => void;
  /** Ids a drag starting on `item` carries (the whole selection if it is selected). */
  dragIds: (item: SavedItem) => string[];
}

export interface CardContext {
  categories: readonly UserCategory[];
  onOpen: (item: SavedItem) => void;
  notify: (notice: Notice) => void;
  /** Multi-select (Dashboard only). */
  selection?: CardSelection;
}

/** MIME type used to drag saved items onto sidebar categories; the data is newline-separated ids. */
export const ITEM_DRAG_TYPE = "application/x-extdrop-item";

export const readDraggedItemIds = (dt: DataTransfer): string[] =>
  dt.getData(ITEM_DRAG_TYPE).split("\n").filter(Boolean);

/** A button inside the card actions tray: no shape of its own until hovered. */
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
      className={`inline-flex size-7 items-center justify-center rounded-[9px] transition-colors hover:bg-tray-strong hover:text-ink ${
        active ? "text-ink" : "text-ink-2"
      }`}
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
      <IconButton label="Assign category" active={open} onClick={() => setOpen((o) => !o)}>
        <FolderPlus size={14} />
      </IconButton>
      {open && (
        <div
          role="menu"
          className={`absolute top-9 right-0 z-30 max-h-64 w-52 origin-top-right overflow-y-auto ${popover}`}
        >
          {categories.length === 0 ? (
            <p className="px-2 py-1.5 text-xs text-ink-3">No categories yet</p>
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
                  className={menuItem}
                >
                  <CategoryGlyph category={c} />
                  <span className="min-w-0 flex-1 truncate">{c.name}</span>
                  {checked && <Check size={14} className="text-ink" />}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

/** A category's emoji on a tile tinted with its colour: the category's identity everywhere. */
export function CategoryGlyph({
  category,
  size = "sm",
}: {
  category: Pick<UserCategory, "icon" | "color">;
  size?: "sm" | "md";
}) {
  return (
    <span
      aria-hidden
      className={`inline-flex shrink-0 items-center justify-center leading-none ${
        size === "md" ? "size-7 rounded-lg text-sm" : "size-5 rounded-md text-[11px]"
      }`}
      style={{ backgroundColor: tint(category.color) }}
    >
      {category.icon || "📁"}
    </span>
  );
}

/** Hover actions shared by every card, grouped in one floating tray. */
export function CardActions({ item, ctx }: { item: SavedItem; ctx: CardContext }) {
  const hasImage = Boolean(
    item.primaryMediaHash || item.postMeta?.attachmentHashes.length || item.thumbnailHash,
  );
  const url = openUrlFor(item);
  return (
    <div className="flex items-center rounded-xl bg-raised/90 p-0.5 shadow-float backdrop-blur-md">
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

/**
 * Clickable, keyboard-accessible, draggable card wrapper. `variant` sets how
 * the card answers the pointer: cards lift (they can be picked up), rows tint.
 */
export function CardShell({
  item,
  ctx,
  className,
  children,
  variant = "card",
}: {
  item: SavedItem;
  ctx: CardContext;
  className: string;
  children: ReactNode;
  variant?: "card" | "row";
}) {
  const { selection } = ctx;
  const selected = selection?.isSelected(item.id) ?? false;
  const showCheckbox = selection?.active ?? false;
  const row = variant === "row";

  return (
    <article
      tabIndex={0}
      aria-label={item.title}
      aria-selected={selection ? selected : undefined}
      data-item-id={item.id}
      draggable={!item.deletedAt}
      onDragStart={(e) => {
        const ids = selection?.dragIds(item) ?? [item.id];
        e.dataTransfer.setData(ITEM_DRAG_TYPE, ids.join("\n"));
        e.dataTransfer.effectAllowed = "copyMove";
      }}
      onClick={(e) => {
        if (selection && (selection.active || e.shiftKey || e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          selection.onSelect(item, e.shiftKey);
        } else ctx.onOpen(item);
      }}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          if (selection?.active) selection.onSelect(item, e.shiftKey);
          else ctx.onOpen(item);
        }
      }}
      className={`group relative cursor-pointer transition-[transform,box-shadow,background-color] duration-200 ease-out-soft ${
        row ? "" : "hover:-translate-y-0.5 hover:shadow-lift active:translate-y-0"
      } ${
        selected
          ? `ring-2 ring-ink ring-offset-2 ring-offset-sheet ${row ? "bg-raised" : "scale-[0.97] hover:translate-y-0"}`
          : ""
      } ${className}`}
    >
      {children}
      {!item.deletedAt && !showCheckbox && (
        <div
          className={`absolute z-10 opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100 ${
            row ? "top-1/2 right-2 -translate-y-1/2" : "top-2 right-2"
          }`}
        >
          <CardActions item={item} ctx={ctx} />
        </div>
      )}
      {item.isPinned && (
        <span
          aria-label="Pinned"
          className={`absolute z-10 flex items-center justify-center rounded-full bg-raised/90 text-ink shadow-raised backdrop-blur-md transition-opacity ${
            row ? "bottom-1 left-1 size-5" : "top-2 right-2 size-6"
          } ${row ? "" : "group-focus-within:opacity-0 group-hover:opacity-0"} ${showCheckbox ? "opacity-0" : ""}`}
        >
          <Pin size={row ? 10 : 12} className="rotate-45" fill="currentColor" />
        </span>
      )}
      {selection && (
        <button
          type="button"
          role="checkbox"
          aria-checked={selected}
          aria-label={`Select ${item.title}`}
          onClick={(e) => {
            e.stopPropagation();
            selection.onSelect(item, e.shiftKey);
          }}
          className={`absolute z-20 flex size-5 items-center justify-center rounded-md transition-[opacity,background-color,transform] duration-150 ${
            row ? "top-1/2 left-3 -translate-y-1/2" : "top-2.5 left-2.5"
          } ${
            selected
              ? "scale-110 bg-ink text-on-ink shadow-raised"
              : "bg-raised/90 text-transparent shadow-raised backdrop-blur-md hover:text-ink-3"
          } ${showCheckbox ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100"}`}
        >
          <Check size={12} strokeWidth={3} />
        </button>
      )}
    </article>
  );
}
