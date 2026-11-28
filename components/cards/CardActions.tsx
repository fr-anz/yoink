import {
  Check,
  Copy,
  Ellipsis,
  ExternalLink,
  FolderPlus,
  Pencil,
  Pin,
  PinOff,
  Trash2,
} from "../icons";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { db, moveToTrash, setCategoryOnItems, updateItem } from "../../lib/db";
import type { Notice } from "../../lib/labels";
import type { SavedItem, UserCategory } from "../../types/vault";
import { displayTitle } from "../../lib/display";
import { copyImage } from "../actions";
import { setStackDragImage } from "../dragImage";
import { openInNewTab, openUrlFor } from "../itemMeta";
import { field, menuItem, popover, tint } from "../ui/styles";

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
export const ITEM_DRAG_TYPE = "application/x-yoink-item";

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
      className={`inline-flex size-7 items-center justify-center rounded-[9px] transition-[background-color,color,transform] duration-150 ease-out-soft hover:bg-tray-strong hover:text-ink active:scale-90 ${
        active ? "text-ink" : "text-ink-2"
      }`}
    >
      {children}
    </button>
  );
}

/** Room a card menu needs below its button before it opens upward instead. */
const MENU_ROOM = 280;

/** Fixed-position style that hangs a menu off `anchor`, below it or (`up`) above it. */
function placeMenu(anchor: DOMRect, up: boolean): CSSProperties {
  return {
    position: "fixed",
    right: Math.max(8, window.innerWidth - anchor.right),
    ...(up ? { bottom: window.innerHeight - anchor.top + 6 } : { top: anchor.bottom + 6 }),
    transformOrigin: up ? "bottom right" : "top right",
    ["--menu-from" as string]: up ? "4px" : "-4px",
  };
}

/**
 * A menu anchored to a button in a card's actions tray. It renders in a portal
 * with fixed positioning: cards sit in transformed, virtualized wrappers, so an
 * in-place popover would be covered by the next row or clipped by the scroller.
 * It opens upward near the bottom edge, follows its button while the page
 * scrolls, and closes on outside click, Escape, resize, or once its button
 * scrolls out of view.
 */
function useCardMenu(onOpenChange?: (open: boolean) => void) {
  const [style, setStyle] = useState<CSSProperties | null>(null);
  const trigger = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const up = useRef(false);
  const open = style !== null;
  const close = () => setStyle(null);
  // The card keeps its lift and tray while a menu is open (the pointer is in the menu).
  // `onOpenChange` is a state setter, so it is stable.
  useEffect(() => {
    onOpenChange?.(open);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!open) return;
    let frame = 0;
    const outside = (e: Event) => {
      const t = e.target as Node;
      if (!trigger.current?.contains(t) && !menu.current?.contains(t)) setStyle(null);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setStyle(null);
    const follow = () => {
      frame = 0;
      const r = trigger.current?.getBoundingClientRect();
      if (!r || r.bottom < 0 || r.top > window.innerHeight) return setStyle(null);
      setStyle(placeMenu(r, up.current));
    };
    const onScroll = (e: Event) => {
      if (menu.current?.contains(e.target as Node)) return;
      if (!frame) frame = requestAnimationFrame(follow);
    };
    const onResize = () => setStyle(null);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  const toggle = () => {
    if (open || !trigger.current) return close();
    const r = trigger.current.getBoundingClientRect();
    const below = window.innerHeight - r.bottom;
    up.current = below < MENU_ROOM && r.top > below;
    setStyle(placeMenu(r, up.current));
  };

  const render = (children: ReactNode, label: string) =>
    style &&
    createPortal(
      <div
        ref={menu}
        role="menu"
        aria-label={label}
        style={style}
        // Clicks inside must not reach the card (React portals bubble to it).
        onClick={(e) => e.stopPropagation()}
        className={`z-[70] max-h-64 w-52 overflow-y-auto ${popover}`}
      >
        {children}
      </div>,
      document.body,
    );

  return { open, toggle, close, trigger, render };
}

/** Popover listing collections as toggles for one item. */
export function CategoryMenu({
  item,
  categories,
  notify,
  onOpenChange,
}: {
  item: SavedItem;
  categories: readonly UserCategory[];
  notify: CardContext["notify"];
  onOpenChange?: (open: boolean) => void;
}) {
  const { open, toggle: toggleMenu, trigger, render } = useCardMenu(onOpenChange);
  const toggle = async (category: UserCategory) => {
    const remove = item.categoryIds.includes(category.id);
    await setCategoryOnItems(db, [item.id], category.id, { remove });
    notify({ text: `${remove ? "Removed from" : "Added to"} ${category.name}`, tone: "ok" });
  };

  return (
    <div ref={trigger} onClick={(e) => e.stopPropagation()}>
      <IconButton label="Add to collection" active={open} onClick={toggleMenu}>
        <FolderPlus size={14} />
      </IconButton>
      {render(
        categories.length === 0 ? (
          <p className="px-2 py-1.5 text-xs text-ink-3">No collections yet</p>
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
        ),
        "Collections",
      )}
    </div>
  );
}

/** Everything a card can do that isn't one tap away: rename, copy, open, trash. */
function MoreMenu({
  item,
  ctx,
  onRename,
  onOpenChange,
}: {
  item: SavedItem;
  ctx: CardContext;
  onRename: () => void;
  onOpenChange: (open: boolean) => void;
}) {
  const { open, toggle, close, trigger, render } = useCardMenu(onOpenChange);
  const hasImage = Boolean(
    item.primaryMediaHash || item.postMeta?.attachmentHashes.length || item.thumbnailHash,
  );
  const url = openUrlFor(item);
  const action = (label: string, icon: ReactNode, run: () => void, danger = false) => (
    <button
      type="button"
      role="menuitem"
      onClick={() => {
        close();
        run();
      }}
      className={`${menuItem} ${danger ? "text-ink-2 hover:text-red-600 dark:hover:text-red-400" : ""}`}
    >
      <span aria-hidden className="flex w-4 justify-center text-ink-3">
        {icon}
      </span>
      <span className="flex-1">{label}</span>
    </button>
  );
  return (
    <div ref={trigger} onClick={(e) => e.stopPropagation()}>
      <IconButton label="More actions" active={open} onClick={toggle}>
        <Ellipsis size={14} />
      </IconButton>
      {render(
        <>
          {action("Rename", <Pencil size={13} />, onRename)}
          {hasImage &&
            action(
              "Copy image",
              <Copy size={13} />,
              () =>
                void copyImage(item).then(
                  () => ctx.notify({ text: "Image copied", tone: "ok" }),
                  (e: unknown) =>
                    ctx.notify({ text: `Couldn't copy: ${String(e)}`, tone: "error" }),
                ),
            )}
          {url && action("Open source", <ExternalLink size={13} />, () => openInNewTab(url))}
          {action(
            "Move to Trash",
            <Trash2 size={13} />,
            () =>
              void moveToTrash(db, item.id).then(() =>
                ctx.notify({ text: "Moved to Trash", tone: "info" }),
              ),
            true,
          )}
        </>,
        "More actions",
      )}
    </div>
  );
}

/** Edits a card's title in place: Enter or leaving the field saves, Escape cancels. */
function RenameField({ item, row, onDone }: { item: SavedItem; row: boolean; onDone: () => void }) {
  const [value, setValue] = useState(item.title);
  const cancelled = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  // The user just asked to rename: put the cursor in the field (its text is selected on focus).
  useEffect(() => input.current?.focus(), []);
  const save = () => {
    if (cancelled.current) return;
    const next = value.trim();
    if (next && next !== item.title) void updateItem(db, item.id, { title: next });
    onDone();
  };
  return (
    <input
      ref={input}
      aria-label={`Rename ${item.title}`}
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onFocus={(e) => e.currentTarget.select()}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") e.currentTarget.blur();
        else if (e.key === "Escape") {
          cancelled.current = true;
          onDone();
        }
      }}
      onBlur={save}
      className={`absolute z-30 ${field("sm", "raised")} ${
        row ? "top-1/2 right-2 left-[60px] -translate-y-1/2" : "inset-x-2 top-2"
      }`}
    />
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
        size === "md" ? "size-7 rounded-lg text-sm" : "size-5 rounded-md text-2xs"
      }`}
      style={{ backgroundColor: tint(category.color) }}
    >
      {category.icon || "📁"}
    </span>
  );
}

/**
 * Hover actions shared by every card: the two used most (collection, pin) are one
 * tap away; the rest wait in More, so the tray covers as little of the card as it can.
 */
export function CardActions({
  item,
  ctx,
  onRename,
  onMenuChange,
}: {
  item: SavedItem;
  ctx: CardContext;
  onRename: () => void;
  /** A tray menu opened or closed. */
  onMenuChange: (open: boolean) => void;
}) {
  return (
    <div className="flex items-center rounded-xl bg-raised/90 p-0.5 shadow-float backdrop-blur-md solid:bg-raised">
      <CategoryMenu
        item={item}
        categories={ctx.categories}
        notify={ctx.notify}
        onOpenChange={onMenuChange}
      />
      <IconButton
        label={item.isPinned ? "Unpin" : "Pin"}
        active={item.isPinned}
        onClick={() => void updateItem(db, item.id, { isPinned: !item.isPinned })}
      >
        <span key={String(item.isPinned)} className="flex animate-pop">
          {item.isPinned ? <PinOff size={14} /> : <Pin size={14} />}
        </span>
      </IconButton>
      <MoreMenu item={item} ctx={ctx} onRename={onRename} onOpenChange={onMenuChange} />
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
  const [renaming, setRenaming] = useState(false);
  // Plain state flags instead of `:has()` selectors, which the browser re-evaluates for
  // every card as they mount while scrolling (measured: slower Masonry frames).
  const [menuOpen, setMenuOpen] = useState(false);
  const [pressed, setPressed] = useState(false);
  const [keyboard, setKeyboard] = useState(false);
  const selected = selection?.isSelected(item.id) ?? false;
  const showCheckbox = selection?.active ?? false;
  const row = variant === "row";

  return (
    <article
      tabIndex={0}
      aria-label={displayTitle(item)}
      aria-selected={selection ? selected : undefined}
      data-item-id={item.id}
      data-menu={menuOpen || undefined}
      data-pressed={pressed || undefined}
      data-kbd={keyboard || undefined}
      // Pressing the card settles it; pressing one of its buttons must not, or every
      // tray click would bounce the card.
      onPointerDown={(e) => {
        if (e.button === 0 && !(e.target as Element).closest("button, input")) setPressed(true);
      }}
      onPointerUp={() => setPressed(false)}
      onPointerCancel={() => setPressed(false)}
      onPointerLeave={() => setPressed(false)}
      // The tray shows for keyboard focus inside the card, not for a clicked button
      // that keeps focus (that left the tray, and its pin, stuck on screen).
      onFocus={(e) =>
        setKeyboard(e.target !== e.currentTarget && e.target.matches(":focus-visible"))
      }
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setKeyboard(false);
      }}
      draggable={!item.deletedAt && !renaming}
      onDragStart={(e) => {
        const ids = selection?.dragIds(item) ?? [item.id];
        e.dataTransfer.setData(ITEM_DRAG_TYPE, ids.join("\n"));
        e.dataTransfer.effectAllowed = "copyMove";
        setStackDragImage(e.nativeEvent, ids, e.currentTarget);
      }}
      onClick={(e) => {
        if (selection && (selection.active || e.shiftKey || e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          selection.onSelect(item, e.shiftKey);
        } else ctx.onOpen(item);
      }}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && e.key === "F2" && !item.deletedAt) {
          e.preventDefault();
          setRenaming(true);
        } else if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          if (selection?.active) selection.onSelect(item, e.shiftKey);
          else ctx.onOpen(item);
        }
      }}
      className={`group relative cursor-pointer transition-[transform,filter,background-color] duration-200 ease-out-soft ${
        // Lift on hover and stay lifted while one of its menus is open (the pointer is in
        // the floating menu then); settle quickly while the card itself is pressed. The lift
        // shadow is a drop-shadow filter, which Chrome composites: an animated box-shadow
        // repainted the card every frame, and hover fires on every card scrolled under the
        // pointer. Filters are not clipped by the card's own overflow.
        row
          ? ""
          : "hover:-translate-y-0.5 hover:drop-shadow-lift data-menu:-translate-y-0.5 data-menu:drop-shadow-lift data-pressed:translate-y-0 data-pressed:duration-100"
      } ${
        selected
          ? `ring-2 ring-ink ring-offset-2 ring-offset-sheet ${row ? "bg-raised" : "scale-[0.97] hover:translate-y-0"}`
          : ""
      } ${className}`}
    >
      {children}
      {renaming && <RenameField item={item} row={row} onDone={() => setRenaming(false)} />}
      {!item.deletedAt && !showCheckbox && !renaming && (
        // Shown on hover, on keyboard focus, or while one of its menus is open.
        <div
          data-actions
          className={`absolute z-10 scale-95 opacity-0 transition-[opacity,scale] duration-150 ease-out-soft group-hover:scale-100 group-hover:opacity-100 group-focus-visible:scale-100 group-focus-visible:opacity-100 group-data-kbd:scale-100 group-data-kbd:opacity-100 group-data-menu:scale-100 group-data-menu:opacity-100 ${
            row ? "top-1/2 right-2 origin-right -translate-y-1/2" : "top-2 right-2 origin-top-right"
          }`}
        >
          <CardActions
            item={item}
            ctx={ctx}
            onRename={() => setRenaming(true)}
            onMenuChange={setMenuOpen}
          />
        </div>
      )}
      {item.isPinned && (
        // An indicator only: it sits where the actions tray appears on hover, so it
        // must never take the click meant for "Unpin" underneath it.
        <span
          aria-label="Pinned"
          className={`pointer-events-none absolute z-10 flex items-center justify-center rounded-full bg-raised/90 text-ink shadow-raised backdrop-blur-md solid:bg-raised transition-opacity ${
            row ? "bottom-1 left-1 size-5" : "top-2 right-2 size-6"
          } ${row ? "" : "group-hover:opacity-0 group-focus-visible:opacity-0 group-data-kbd:opacity-0 group-data-menu:opacity-0"} ${showCheckbox ? "opacity-0" : ""}`}
        >
          <Pin size={row ? 10 : 12} className="rotate-45" fill="currentColor" />
        </span>
      )}
      {selection && (
        <button
          type="button"
          role="checkbox"
          aria-checked={selected}
          aria-label={`Select ${displayTitle(item)}`}
          onClick={(e) => {
            e.stopPropagation();
            selection.onSelect(item, e.shiftKey);
          }}
          className={`absolute z-20 flex size-5 items-center justify-center rounded-md transition-[opacity,background-color,transform] duration-150 ${
            row ? "top-1/2 left-3 -translate-y-1/2" : "top-2.5 left-2.5"
          } ${
            selected
              ? "scale-110 bg-ink text-on-ink shadow-raised"
              : "bg-raised/90 text-transparent shadow-raised backdrop-blur-md hover:text-ink-3 solid:bg-raised"
          } ${showCheckbox ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100"}`}
        >
          <Check size={12} strokeWidth={3} />
        </button>
      )}
    </article>
  );
}
