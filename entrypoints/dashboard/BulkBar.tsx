import {
  ArchiveRestore,
  FolderInput,
  FolderMinus,
  FolderPlus,
  Pin,
  PinOff,
  Trash2,
  X,
  type LucideIcon,
} from "lucide-react";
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

const plural = (n: number) => `${n} item${n === 1 ? "" : "s"}`;

function BarButton({
  icon: Icon,
  label,
  onClick,
  danger = false,
  expanded,
}: {
  icon: LucideIcon;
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
      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
        danger
          ? "text-red-300 hover:bg-red-500/20 hover:text-red-200"
          : "text-neutral-200 hover:bg-white/10 hover:text-white"
      }`}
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
  icon: LucideIcon;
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
          className="absolute bottom-full left-0 mb-2 max-h-72 w-56 overflow-y-auto rounded-lg border border-neutral-200 bg-white p-1 text-sm text-neutral-900 shadow-xl dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100"
        >
          {categories.length === 0 ? (
            <p className="px-2 py-1.5 text-xs text-neutral-500">No categories yet</p>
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
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                <span className="w-5 text-center">{c.icon || "📁"}</span>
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
      className="flex items-center gap-1 rounded-xl bg-neutral-900 p-1.5 pl-3 text-white shadow-2xl ring-1 ring-black/10 dark:bg-neutral-800 dark:ring-white/10"
    >
      <span className="pr-1 text-xs font-semibold whitespace-nowrap tabular-nums">
        {selected.length} selected
      </span>
      {selected.length < total && (
        <button
          type="button"
          onClick={onSelectAll}
          className="rounded-md px-2 py-1.5 text-xs whitespace-nowrap text-blue-300 hover:bg-white/10"
        >
          Select all {total}
        </button>
      )}
      <span className="mx-1 h-5 w-px bg-white/15" />
      {actions}
      <button
        type="button"
        aria-label="Clear selection"
        title="Clear selection (Esc)"
        onClick={onClear}
        className="ml-1 rounded-md p-1.5 text-neutral-400 hover:bg-white/10 hover:text-white"
      >
        <X size={14} />
      </button>
    </div>
  );
}
