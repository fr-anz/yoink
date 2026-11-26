import {
  GripVertical,
  Inbox,
  LayoutGrid,
  Pencil,
  Pin,
  Plus,
  Settings,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { useState, type DragEvent, type ReactNode } from "react";

import { readDraggedItemIds } from "../../components/cards/CardActions";
import { TYPE_ICONS } from "../../components/itemMeta";
import { syncDockCategories } from "../../lib/categories";
import { db, reorderCategories, setCategoryOnItems } from "../../lib/db";
import { TYPE_LABELS, type Notice } from "../../lib/labels";
import type { LibraryCounts, LibraryView, SmartView } from "../../lib/library";
import { ITEM_TYPES, type ItemType, type UserCategory } from "../../types/vault";

const CATEGORY_DRAG_TYPE = "application/x-extdrop-category";

const SMART: Array<{ id: SmartView; label: string; Icon: LucideIcon }> = [
  { id: "all", label: "All", Icon: LayoutGrid },
  { id: "inbox", label: "Inbox", Icon: Inbox },
  { id: "pinned", label: "Pinned", Icon: Pin },
  ...ITEM_TYPES.map((t) => ({ id: t, label: TYPE_LABELS[t], Icon: TYPE_ICONS[t] })),
];

export const smartLabel = (id: SmartView) =>
  id === "trash" ? "Trash" : (SMART.find((s) => s.id === id)?.label ?? id);
export const smartIcon = (id: SmartView) =>
  id === "trash" ? Trash2 : (SMART.find((s) => s.id === id)?.Icon ?? LayoutGrid);

function NavRow({
  active,
  onClick,
  icon,
  label,
  count,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon: ReactNode;
  label: string;
  count?: number;
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-current={active ? "page" : undefined}
      onClick={onClick}
      className={`group flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm transition-colors ${
        active
          ? "bg-neutral-200/70 font-medium text-neutral-950 dark:bg-neutral-800 dark:text-white"
          : "text-neutral-700 hover:bg-neutral-200/40 dark:text-neutral-300 dark:hover:bg-neutral-800/60"
      }`}
    >
      <span className="flex w-4 shrink-0 justify-center text-neutral-500">{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {children}
      {count !== undefined && count > 0 && (
        <span className="text-xs text-neutral-500 tabular-nums">{count}</span>
      )}
    </button>
  );
}

interface Props {
  /** `null` while another page (Settings) is open. */
  view: LibraryView | null;
  onView: (view: LibraryView) => void;
  counts: LibraryCounts;
  categories: readonly UserCategory[];
  /** Built-in types the user hid from navigation (Settings → Sidebar). */
  hiddenTypes: readonly ItemType[];
  settingsOpen: boolean;
  onSettings: () => void;
  onNewCategory: () => void;
  onEditCategory: (category: UserCategory) => void;
  /** Web content or OS files dropped onto a category. */
  onCaptureInto: (e: DragEvent, categoryId: string) => void;
  notify: (notice: Notice) => void;
}

export function Sidebar({
  view,
  onView,
  counts,
  categories,
  hiddenTypes,
  settingsOpen,
  onSettings,
  onNewCategory,
  onEditCategory,
  onCaptureInto,
  notify,
}: Props) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<{ id: string; mode: "before" | "after" | "into" } | null>(null);
  const isActive = (kind: LibraryView["kind"], id: string) => view?.kind === kind && view.id === id;

  const onDragOver = (e: DragEvent<HTMLLIElement>, id: string) => {
    e.preventDefault();
    const reordering = e.dataTransfer.types.includes(CATEGORY_DRAG_TYPE);
    e.dataTransfer.dropEffect = reordering ? "move" : "copy";
    let mode: "before" | "after" | "into" = "into";
    if (reordering) {
      const rect = e.currentTarget.getBoundingClientRect();
      mode = e.clientY < rect.top + rect.height / 2 ? "before" : "after";
    }
    setOver((o) => (o?.id === id && o.mode === mode ? o : { id, mode }));
  };

  const onDrop = async (e: DragEvent<HTMLLIElement>, target: UserCategory) => {
    e.preventDefault();
    const mode = over?.mode;
    setOver(null);
    setDragId(null);
    const itemIds = readDraggedItemIds(e.dataTransfer);
    const movedId = e.dataTransfer.getData(CATEGORY_DRAG_TYPE);
    if (itemIds.length) {
      const added = await setCategoryOnItems(db, itemIds, target.id);
      notify({
        text: !added
          ? `Already in ${target.name}`
          : itemIds.length === 1
            ? `Added to ${target.name}`
            : `Added ${added} item${added === 1 ? "" : "s"} to ${target.name}`,
        tone: added ? "ok" : "info",
      });
    } else if (movedId) {
      if (movedId === target.id) return;
      const ids = categories.map((c) => c.id).filter((id) => id !== movedId);
      const at = ids.indexOf(target.id) + (mode === "after" ? 1 : 0);
      ids.splice(at, 0, movedId);
      await reorderCategories(db, ids);
      await syncDockCategories(db);
    } else {
      onCaptureInto(e, target.id);
    }
  };

  return (
    <nav
      aria-label="Library"
      className="flex w-60 shrink-0 flex-col gap-5 overflow-y-auto border-r border-neutral-200 bg-neutral-50 px-3 py-4 dark:border-neutral-800 dark:bg-neutral-900/50"
    >
      <h1 className="px-2 text-sm font-semibold tracking-tight">ExtDrop Library</h1>

      <section className="flex flex-col gap-0.5">
        <h2 className="px-2 pb-1 text-[11px] font-semibold tracking-wider text-neutral-500 uppercase">
          Smart Views
        </h2>
        {SMART.filter(({ id }) => !(hiddenTypes as readonly string[]).includes(id)).map(
          ({ id, label, Icon }) => (
            <NavRow
              key={id}
              active={isActive("smart", id)}
              onClick={() => onView({ kind: "smart", id })}
              icon={<Icon size={15} />}
              label={label}
              count={counts.smart[id]}
            />
          ),
        )}
        <NavRow
          active={isActive("smart", "trash")}
          onClick={() => onView({ kind: "smart", id: "trash" })}
          icon={<Trash2 size={15} />}
          label="Trash"
          count={counts.smart.trash}
        />
      </section>

      <section className="flex flex-col gap-0.5">
        <div className="flex items-center justify-between px-2 pb-1">
          <h2 className="text-[11px] font-semibold tracking-wider text-neutral-500 uppercase">
            My Categories
          </h2>
          <button
            type="button"
            aria-label="New category"
            title="New category"
            onClick={onNewCategory}
            className="rounded p-0.5 text-neutral-500 hover:bg-neutral-200 hover:text-neutral-900 dark:hover:bg-neutral-800 dark:hover:text-white"
          >
            <Plus size={14} />
          </button>
        </div>
        <ul className="flex flex-col gap-0.5">
          {categories.map((c) => {
            const hint = over?.id === c.id ? over.mode : undefined;
            return (
              <li
                key={c.id}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData(CATEGORY_DRAG_TYPE, c.id);
                  e.dataTransfer.effectAllowed = "move";
                  setDragId(c.id);
                }}
                onDragEnd={() => {
                  setDragId(null);
                  setOver(null);
                }}
                onDragOver={(e) => onDragOver(e, c.id)}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null);
                }}
                onDrop={(e) => void onDrop(e, c)}
                className={`group/cat relative rounded-md ${dragId === c.id ? "opacity-40" : ""} ${
                  hint === "into" ? "ring-2 ring-blue-500" : ""
                }`}
              >
                {hint === "before" && (
                  <span className="absolute inset-x-1 -top-px h-0.5 rounded bg-blue-500" />
                )}
                <NavRow
                  active={isActive("category", c.id)}
                  onClick={() => onView({ kind: "category", id: c.id })}
                  icon={<span className="text-sm leading-none">{c.icon || "📁"}</span>}
                  label={c.name}
                  count={counts.categories[c.id]}
                >
                  {c.pinnedToDropDock && (
                    <Pin size={11} aria-label="Pinned to dock" className="text-neutral-400" />
                  )}
                  <span
                    className="size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: c.color }}
                  />
                  <GripVertical
                    size={12}
                    aria-hidden
                    className="cursor-grab text-neutral-400 opacity-0 group-hover:opacity-100"
                  />
                </NavRow>
                <button
                  type="button"
                  aria-label={`Edit ${c.name}`}
                  title="Edit category"
                  onClick={() => onEditCategory(c)}
                  className="absolute top-1/2 right-1 -translate-y-1/2 rounded bg-neutral-100 p-1 text-neutral-500 opacity-0 group-hover/cat:opacity-100 hover:bg-neutral-200 hover:text-neutral-900 focus-visible:opacity-100 dark:bg-neutral-800 dark:hover:bg-neutral-700 dark:hover:text-white"
                >
                  <Pencil size={12} />
                </button>
                {hint === "after" && (
                  <span className="absolute inset-x-1 -bottom-px h-0.5 rounded bg-blue-500" />
                )}
              </li>
            );
          })}
        </ul>
        <button
          type="button"
          onClick={onNewCategory}
          className="mt-1 flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm text-neutral-500 hover:bg-neutral-200/40 hover:text-neutral-900 dark:hover:bg-neutral-800/60 dark:hover:text-white"
        >
          <Plus size={15} /> New Category
        </button>
      </section>

      <div className="mt-auto">
        <NavRow
          active={settingsOpen}
          onClick={onSettings}
          icon={<Settings size={15} />}
          label="Settings"
        />
      </div>
    </nav>
  );
}
