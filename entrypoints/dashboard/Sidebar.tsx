import {
  Folders,
  Inbox,
  LayoutGrid,
  Pin,
  Settings,
  Trash2,
  type IconComponent,
} from "../../components/icons";
import { useState, type DragEvent, type ReactNode } from "react";

import { dropIntoCollection } from "./CategoriesPage";
import { CategoryGlyph } from "../../components/cards/CardActions";
import { TYPE_ICONS } from "../../components/itemMeta";
import { tint } from "../../components/ui/styles";
import { useIndicator } from "../../components/ui/useIndicator";
import { TYPE_LABELS, type Notice } from "../../lib/labels";
import type { LibraryCounts, LibraryView, SmartView } from "../../lib/library";
import { ITEM_TYPES, type UserCategory } from "../../types/vault";

const ALL = { id: "all", label: "All", Icon: LayoutGrid } as const;
const PINNED = { id: "pinned", label: "Pinned", Icon: Pin } as const;
/** Inbox has no sidebar row (it is the first folder on the Categories page) but still titles its view. */
const INBOX = { id: "inbox", label: "Inbox", Icon: Inbox } as const;
const TYPES = ITEM_TYPES.map((t) => ({ id: t, label: TYPE_LABELS[t], Icon: TYPE_ICONS[t] }));
const SMART: Array<{ id: SmartView; label: string; Icon: IconComponent }> = [
  ALL,
  INBOX,
  PINNED,
  ...TYPES,
];
export const CategoriesIcon = Folders;

export const smartLabel = (id: SmartView) =>
  id === "trash" ? "Trash" : (SMART.find((s) => s.id === id)?.label ?? id);
export const SMART_ICONS = {
  ...Object.fromEntries(SMART.map((s) => [s.id, s.Icon])),
  trash: Trash2,
} as Record<SmartView, IconComponent>;

/** A navigation row. The active row has no fill of its own: the shared indicator slides under it. */
function NavRow({
  active,
  onClick,
  icon,
  label,
  count,
}: {
  active: boolean;
  onClick: () => void;
  icon: ReactNode;
  label: string;
  count?: number;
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
      {count !== undefined && count > 0 && (
        <span className="text-[11px] text-ink-3 tabular-nums">{count}</span>
      )}
    </button>
  );
}

interface Props {
  /** `null` while another page (Settings, the Categories page) is open. */
  view: LibraryView | null;
  onView: (view: LibraryView) => void;
  counts: LibraryCounts;
  page: "library" | "settings" | "categories";
  onSettings: () => void;
  onCategories: () => void;
  collections: readonly UserCategory[];
  /** Web content or files dropped onto a collection. */
  onCaptureInto: (e: DragEvent, categoryId: string) => void;
  notify: (notice: Notice) => void;
}

/**
 * One collection under "Collections": its glyph, name and item count. It is a
 * drop target: cards dragged onto it move there, web content is saved into it.
 */
function CollectionRow({
  collection: c,
  active,
  count,
  onOpen,
  onDropped,
}: {
  collection: UserCategory;
  active: boolean;
  count?: number;
  onOpen: () => void;
  onDropped: (e: DragEvent) => void;
}) {
  const [over, setOver] = useState(false);
  return (
    <li
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        if (!over) setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        onDropped(e);
      }}
      className={`rounded-[10px] transition-[transform,background-color,box-shadow] duration-200 ease-spring ${over ? "scale-[1.03]" : ""}`}
      style={
        over
          ? { backgroundColor: tint(c.color, 22), boxShadow: `inset 0 0 0 1.5px ${c.color}` }
          : undefined
      }
    >
      <NavRow
        active={active}
        onClick={onOpen}
        icon={<CategoryGlyph category={c} />}
        label={c.name}
        count={count}
      />
    </li>
  );
}

/**
 * Where you are. Under "Collections" (which opens the overview page) every
 * collection is listed by name, as a place to go and a place to drop cards.
 */
export function Sidebar({
  view,
  onView,
  counts,
  page,
  onSettings,
  onCategories,
  collections,
  onCaptureInto,
  notify,
}: Props) {
  const [indicatorRef, indicatorStyle] = useIndicator<HTMLDivElement>();
  const isActive = (id: SmartView) => view?.kind === "smart" && view.id === id;
  // A collection's own row shows where you are inside it; the overview and Inbox
  // (which has no row) highlight "Collections".
  const inCategories = page === "categories" || (view?.kind === "smart" && view.id === "inbox");

  const smartRow = ({ id, label, Icon }: { id: SmartView; label: string; Icon: IconComponent }) => (
    <NavRow
      key={id}
      active={isActive(id)}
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

        <section className="flex flex-col gap-px">
          {smartRow(ALL)}
          {smartRow(PINNED)}
          <NavRow
            active={inCategories}
            onClick={onCategories}
            icon={<CategoriesIcon size={15} />}
            label="Collections"
          />
          {collections.length > 0 && (
            <ul aria-label="Collections" className="flex flex-col gap-px pl-3">
              {collections.map((c) => (
                <CollectionRow
                  key={c.id}
                  collection={c}
                  active={view?.kind === "category" && view.id === c.id}
                  count={counts.categories[c.id]}
                  onOpen={() => onView({ kind: "category", id: c.id })}
                  onDropped={(e) => void dropIntoCollection(e, c, notify, onCaptureInto)}
                />
              ))}
            </ul>
          )}
        </section>

        <section className="mt-auto flex flex-col gap-px pt-4">
          {smartRow({ id: "trash", label: "Trash", Icon: Trash2 })}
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
