import {
  ArchiveRestore,
  FolderInput,
  FolderMinus,
  FolderPlus,
  Pin,
  PinOff,
  Trash2,
  X,
  type IconComponent,
} from "../../components/icons";
import { useEffect, useRef, useState, type ReactNode } from "react";

import {
  db,
  hardDeleteItems,
  moveItemsToCategory,
  restoreItems,
  setCategoryOnItems,
  setPinnedOnItems,
  trashItems,
} from "../../lib/db";
import type { Notice } from "../../lib/labels";
import type { SavedItem, UserCategory } from "../../types/vault";
import { CategoryGlyph } from "../../components/cards/CardActions";
import { leaving as leavingStyle, menuItem, popover } from "../../components/ui/styles";

const plural = (n: number) => `${n} item${n === 1 ? "" : "s"}`;

function BarButton({
  icon: Icon,
  label,
  onClick,
  danger = false,
  expanded,
}: {
  icon: IconComponent;
  label: string;
  onClick: () => void;
  danger?: boolean;
  expanded?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={expanded}
      className={`inline-flex h-8 items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium whitespace-nowrap transition-[background-color,color,transform] duration-150 active:scale-95 ${
        danger
          ? "text-red-400 hover:bg-red-500/20 dark:text-red-600 dark:hover:bg-red-500/15"
          : "text-on-ink/80 hover:bg-on-ink/10 hover:text-on-ink"
      } ${expanded ? "bg-on-ink/10 text-on-ink" : ""}`}
    >
      <Icon size={14} /> {label}
    </button>
  );
}

/** Button opening a category list above the bar. */
function CategoryPicker({
  icon,
  label,
  categories,
  onPick,
}: {
  icon: IconComponent;
  label: string;
  categories: readonly UserCategory[];
  onPick: (category: UserCategory) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close, true);
    return () => document.removeEventListener("pointerdown", close, true);
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <BarButton icon={icon} label={label} expanded={open} onClick={() => setOpen((o) => !o)} />
      {open && (
        <div
          role="menu"
          aria-label={label}
          className={`absolute bottom-full left-0 mb-3 max-h-72 w-56 origin-bottom-left overflow-y-auto [--menu-from:4px] ${popover}`}
        >
          {categories.length === 0 ? (
            <p className="px-2 py-1.5 text-xs text-ink-3">No collections yet</p>
          ) : (
            categories.map((c) => (
              <button
                key={c.id}
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  onPick(c);
                }}
                className={menuItem}
              >
                <CategoryGlyph category={c} />
                <span className="min-w-0 flex-1 truncate">{c.name}</span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

interface Props {
  selected: readonly SavedItem[];
  /** Items in the current view (for "Select all"). */
  total: number;
  categories: readonly UserCategory[];
  /** The category being viewed, offered as "Remove from …". */
  currentCategory?: UserCategory;
  inTrash: boolean;
  onSelectAll: () => void;
  onClear: () => void;
  notify: (notice: Notice) => void;
  /** Set while `usePresence` keeps it mounted to play its exit. */
  leaving?: boolean;
}

/** Floating action bar for the Dashboard multi-selection. */
export function BulkBar({
  selected,
  total,
  categories,
  currentCategory,
  inTrash,
  onSelectAll,
  onClear,
  notify,
  leaving = false,
}: Props) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const ids = selected.map((i) => i.id);
  const allPinned = selected.every((i) => i.isPinned);

  /** Run a bulk action, report it, and clear the selection when items leave the view. */
  const run = async (action: () => Promise<number>, text: (n: number) => string, clear = false) => {
    try {
      const n = await action();
      notify({ text: text(n), tone: n ? "ok" : "info" });
      if (clear) onClear();
    } catch (e) {
      notify({ text: `Couldn't update items: ${String(e)}`, tone: "error" });
    }
  };

  let actions: ReactNode;
  if (inTrash) {
    actions = (
      <>
        <BarButton
          icon={ArchiveRestore}
          label="Restore"
          onClick={() =>
            void run(
              () => restoreItems(db, ids),
              (n) => `Restored ${plural(n)}`,
              true,
            )
          }
        />
        <BarButton
          icon={Trash2}
          danger
          label={confirmDelete ? "Click again to delete forever" : "Delete Permanently"}
          onClick={() => {
            if (!confirmDelete) return setConfirmDelete(true);
            setConfirmDelete(false);
            void run(
              () => hardDeleteItems(db, ids),
              (n) => `Deleted ${plural(n)} permanently`,
              true,
            );
          }}
        />
      </>
    );
  } else {
    actions = (
      <>
        <CategoryPicker
          icon={FolderPlus}
          label="Add to"
          categories={categories}
          onPick={(c) =>
            void run(
              () => setCategoryOnItems(db, ids, c.id),
              (n) => (n ? `Added ${plural(n)} to ${c.name}` : `Already in ${c.name}`),
            )
          }
        />
        <CategoryPicker
          icon={FolderInput}
          label="Move to"
          categories={categories}
          onPick={(c) =>
            void run(
              () => moveItemsToCategory(db, ids, c.id),
              (n) => (n ? `Moved ${plural(n)} to ${c.name}` : `Already only in ${c.name}`),
              currentCategory !== undefined && currentCategory.id !== c.id,
            )
          }
        />
        {currentCategory && (
          <BarButton
            icon={FolderMinus}
            label={`Remove from ${currentCategory.name}`}
            onClick={() =>
              void run(
                () => setCategoryOnItems(db, ids, currentCategory.id, { remove: true }),
                (n) => `Removed ${plural(n)} from ${currentCategory.name}`,
                true,
              )
            }
          />
        )}
        <BarButton
          icon={allPinned ? PinOff : Pin}
          label={allPinned ? "Unpin" : "Pin"}
          onClick={() =>
            void run(
              () => setPinnedOnItems(db, ids, !allPinned),
              (n) => `${allPinned ? "Unpinned" : "Pinned"} ${plural(n)}`,
            )
          }
        />
        <BarButton
          icon={Trash2}
          danger
          label="Move to Trash"
          onClick={() =>
            void run(
              () => trashItems(db, ids),
              (n) => `Moved ${plural(n)} to Trash`,
              true,
            )
          }
        />
      </>
    );
  }

  return (
    <div
      role="toolbar"
      aria-label="Selection actions"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setConfirmDelete(false);
      }}
      data-leaving={leaving || undefined}
      className={`flex animate-rise items-center gap-0.5 rounded-2xl bg-ink p-1.5 text-on-ink shadow-float transition-[opacity,translate] ${leavingStyle}`}
    >
      <span className="rounded-[10px] bg-on-ink/10 px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap tabular-nums">
        {selected.length} selected
      </span>
      {selected.length < total && (
        <button
          type="button"
          onClick={onSelectAll}
          className="h-8 rounded-[10px] px-2.5 text-xs whitespace-nowrap text-on-ink/60 transition-colors hover:bg-on-ink/10 hover:text-on-ink"
        >
          Select all {total}
        </button>
      )}
      <span className="mx-1 h-5 w-px bg-on-ink/15" />
      {actions}
      <button
        type="button"
        aria-label="Clear selection"
        title="Clear selection (Esc)"
        onClick={onClear}
        className="ml-1 flex size-8 items-center justify-center rounded-[10px] text-on-ink/60 transition-colors hover:bg-on-ink/10 hover:text-on-ink"
      >
        <X size={14} />
      </button>
    </div>
  );
}
