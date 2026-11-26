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

import { CategoryGlyph, readDraggedItemIds } from "../../components/cards/CardActions";
import { TYPE_ICONS } from "../../components/itemMeta";
import { tint } from "../../components/ui/styles";
import { useIndicator } from "../../components/ui/useIndicator";
import { syncDockCategories } from "../../lib/categories";
import { db, reorderCategories, setCategoryOnItems } from "../../lib/db";
import { TYPE_LABELS, type Notice } from "../../lib/labels";
import type { LibraryCounts, LibraryView, SmartView } from "../../lib/library";
import { ITEM_TYPES, type ItemType, type UserCategory } from "../../types/vault";

const CATEGORY_DRAG_TYPE = "application/x-extdrop-category";

const LIBRARY: Array<{ id: SmartView; label: string; Icon: LucideIcon }> = [
  { id: "all", label: "All", Icon: LayoutGrid },
  { id: "inbox", label: "Inbox", Icon: Inbox },
  { id: "pinned", label: "Pinned", Icon: Pin },
];
const TYPES = ITEM_TYPES.map((t) => ({ id: t, label: TYPE_LABELS[t], Icon: TYPE_ICONS[t] }));
const SMART = [...LIBRARY, ...TYPES];

export const smartLabel = (id: SmartView) =>
  id === "trash" ? "Trash" : (SMART.find((s) => s.id === id)?.label ?? id);
export const SMART_ICONS = {
  ...Object.fromEntries(SMART.map((s) => [s.id, s.Icon])),
  trash: Trash2,
} as Record<SmartView, LucideIcon>;

/** A navigation row. The active row has no fill of its own: the shared indicator slides under it. */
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
      data-active={active}
      onClick={onClick}
      className={`group relative flex h-8 w-full items-center gap-2.5 rounded-[10px] px-2 text-left text-[13px] transition-colors duration-150 ${
        active ? "font-medium text-ink" : "text-ink-2 hover:bg-tray hover:text-ink"
      }`}
    >
      <span
        className={`flex w-5 shrink-0 justify-center transition-colors ${active ? "text-ink" : "text-ink-3 group-hover:text-ink-2"}`}
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {children}
      {count !== undefined && count > 0 && (
        <span className="text-[11px] text-ink-3 tabular-nums">{count}</span>
      )}
    </button>
  );
}

function SectionLabel({ children }: { children: ReactNode }) {
  return <h2 className="px-2 pt-4 pb-1 text-[11px] font-medium text-ink-3">{children}</h2>;
}

interface Props {
  /** `null` while another page (Settings, the category overview) is open. */
  view: LibraryView | null;
  onView: (view: LibraryView) => void;
  counts: LibraryCounts;
  categories: readonly UserCategory[];
  /** Built-in types the user hid from navigation (Settings → Sidebar). */
  hiddenTypes: readonly ItemType[];
  page: "library" | "settings" | "categories";
  onSettings: () => void;
  onOverview: () => void;
  onNewCategory: () => void;
  onEditCategory: (category: UserCategory) => void;
  /** Web content or OS files dropped onto a category. */
  onCaptureInto: (e: DragEvent, categoryId: string) => void;
  notify: (notice: Notice) => void;
}

/** Drop items or web content onto a category: shared by sidebar rows and overview folders. */
export async function dropOnCategory(
  e: DragEvent,
  target: UserCategory,
  notify: (notice: Notice) => void,
  onCaptureInto: (e: DragEvent, categoryId: string) => void,
): Promise<boolean> {
  const itemIds = readDraggedItemIds(e.dataTransfer);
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
    return true;
  }
  if (e.dataTransfer.types.includes(CATEGORY_DRAG_TYPE)) return false;
  onCaptureInto(e, target.id);
  return true;
}

export function Sidebar({
  view,
  onView,
  counts,
  categories,
  hiddenTypes,
  page,
  onSettings,
  onOverview,
  onNewCategory,
  onEditCategory,
  onCaptureInto,
  notify,
}: Props) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<{ id: string; mode: "before" | "after" | "into" } | null>(null);
  const isActive = (kind: LibraryView["kind"], id: string) => view?.kind === kind && view.id === id;
  const types = TYPES.filter(({ id }) => !hiddenTypes.includes(id));
  const [indicatorRef, indicatorStyle] = useIndicator<HTMLDivElement>();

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
    // DataTransfer is only readable synchronously inside the drop event.
    const movedId = e.dataTransfer.getData(CATEGORY_DRAG_TYPE);
    if (await dropOnCategory(e, target, notify, onCaptureInto)) return;
    if (!movedId || movedId === target.id) return;
    const ids = categories.map((c) => c.id).filter((id) => id !== movedId);
    const at = ids.indexOf(target.id) + (mode === "after" ? 1 : 0);
    ids.splice(at, 0, movedId);
    await reorderCategories(db, ids);
    await syncDockCategories(db);
  };

  const smartRow = ({ id, label, Icon }: (typeof SMART)[number]) => (
    <NavRow
      key={id}
      active={isActive("smart", id)}
      onClick={() => onView({ kind: "smart", id })}
      icon={<Icon size={15} />}
      label={label}
      count={counts.smart[id]}
    />
  );

  return (
    <nav aria-label="Library" className="flex w-60 shrink-0 flex-col overflow-y-auto px-3 py-4">
      <div className="flex items-center gap-2 px-2 pb-3">
        <span className="flex size-6 items-center justify-center rounded-lg bg-ink text-[11px] font-bold text-on-ink shadow-raised">
          E
        </span>
        <h1 className="text-sm font-semibold tracking-tight">ExtDrop</h1>
      </div>

      <div ref={indicatorRef} className="relative flex flex-1 flex-col">
        <span
          aria-hidden
          className="pointer-events-none absolute top-0 left-0 rounded-[10px] bg-raised shadow-raised"
          style={indicatorStyle}
        />

        <section className="flex flex-col gap-px">{LIBRARY.map(smartRow)}</section>

        {types.length > 0 && (
          <section className="flex flex-col gap-px">
            <SectionLabel>Types</SectionLabel>
            {types.map(smartRow)}
          </section>
        )}

        <section className="flex flex-col gap-px">
          <SectionLabel>Categories</SectionLabel>
          {categories.length > 0 && (
            <NavRow
              active={page === "categories"}
              onClick={onOverview}
              icon={<LayoutGrid size={15} />}
              label="Overview"
            />
          )}
          <ul className="flex flex-col gap-px">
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
                  className={`group/cat relative rounded-[10px] transition-[transform,background-color,box-shadow] duration-200 ease-spring ${
                    dragId === c.id ? "opacity-40" : ""
                  } ${hint === "into" ? "scale-[1.03]" : ""}`}
                  style={
                    hint === "into"
                      ? {
                          backgroundColor: tint(c.color, 22),
                          boxShadow: `inset 0 0 0 1.5px ${c.color}`,
                        }
                      : undefined
                  }
                >
                  {hint === "before" && (
                    <span className="absolute inset-x-2 -top-px z-20 h-0.5 rounded-full bg-ink" />
                  )}
                  <NavRow
                    active={isActive("category", c.id)}
                    onClick={() => onView({ kind: "category", id: c.id })}
                    icon={<CategoryGlyph category={c} />}
                    label={c.name}
                    count={counts.categories[c.id]}
                  >
                    {c.pinnedToDropDock && (
                      <Pin
                        size={11}
                        aria-label="Pinned to dock"
                        className="shrink-0 rotate-45 text-ink-3"
                      />
                    )}
                    <GripVertical
                      size={12}
                      aria-hidden
                      className="shrink-0 cursor-grab text-ink-3 opacity-0 transition-opacity group-hover:opacity-100"
                    />
                  </NavRow>
                  <button
                    type="button"
                    aria-label={`Edit ${c.name}`}
                    title="Edit category"
                    onClick={() => onEditCategory(c)}
                    className="absolute top-1/2 right-1 z-10 -translate-y-1/2 rounded-lg bg-raised p-1 text-ink-2 opacity-0 shadow-raised transition-opacity group-hover/cat:opacity-100 hover:text-ink focus-visible:opacity-100"
                  >
                    <Pencil size={12} />
                  </button>
                  {hint === "after" && (
                    <span className="absolute inset-x-2 -bottom-px z-20 h-0.5 rounded-full bg-ink" />
                  )}
                </li>
              );
            })}
          </ul>
          <button
            type="button"
            onClick={onNewCategory}
            className="relative flex h-8 items-center gap-2.5 rounded-[10px] px-2 text-[13px] text-ink-3 transition-colors hover:bg-tray hover:text-ink"
          >
            <span className="flex w-5 justify-center">
              <Plus size={15} />
            </span>
            New Category
          </button>
        </section>

        <section className="mt-auto flex flex-col gap-px pt-4">
          <NavRow
            active={isActive("smart", "trash")}
            onClick={() => onView({ kind: "smart", id: "trash" })}
            icon={<Trash2 size={15} />}
            label="Trash"
            count={counts.smart.trash}
          />
          <NavRow
            active={page === "settings"}
            onClick={onSettings}
            icon={<Settings size={15} />}
            label="Settings"
          />
        </section>
      </div>
    </nav>
  );
}
