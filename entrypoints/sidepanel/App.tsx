import { useLiveQuery } from "dexie-react-hooks";
import { FileText, Library, SearchX, Settings, Upload } from "lucide-react";
import { useDeferredValue, useMemo, useRef, useState, type DragEvent, type ReactNode } from "react";

import { ITEM_DRAG_TYPE, type CardContext } from "../../components/cards/CardActions";
import { openInNewTab, openUrlFor } from "../../components/itemMeta";
import { SearchInput } from "../../components/SearchInput";
import { StatusBar } from "../../components/StatusBar";
import { LibraryCanvas } from "../../components/views/VirtualViews";
import { useCapture } from "../../hooks/useCapture";
import { useSearch } from "../../hooks/useSearch";
import { useSettings } from "../../hooks/useSettings";
import { db, listCategories } from "../../lib/db";
import { snapshotDataTransfer } from "../../lib/drop";
import { TYPE_LABELS } from "../../lib/labels";
import { filterAndSort, type LibraryView } from "../../lib/library";
import { sendMessage } from "../../lib/messages";
import { ITEM_TYPES, type ItemType, type SavedItem, type UserCategory } from "../../types/vault";

const ALL: LibraryView = { kind: "smart", id: "all" };
const NO_CATEGORIES: UserCategory[] = [];

/** Dragging a saved card around the panel is not a new capture. */
const internal = (e: DragEvent) => e.dataTransfer.types.includes(ITEM_DRAG_TYPE);

function Pill({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition-colors ${
        active
          ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-900"
          : "bg-neutral-100 text-neutral-700 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700"
      }`}
    >
      {children}
    </button>
  );
}

export function App() {
  const [view, setView] = useState<LibraryView>(ALL);
  const [dragging, setDragging] = useState(false);
  const scrollRef = useRef<HTMLElement>(null);
  const { status, show, capture, undo, dismiss } = useCapture();
  const [{ hiddenTypes }] = useSettings();

  const [search, setSearch] = useState("");
  const query = useDeferredValue(search);

  const key = `${view.kind}:${view.id}`;
  const categories = useLiveQuery(() => listCategories(db), []) ?? NO_CATEGORIES;
  const all = useLiveQuery(() => db.items.toArray(), []);
  const rank = useSearch(all, query);
  const items = useMemo(
    () => all && filterAndSort(all, { view, types: [], sort: "newest" }, rank),
    [all, view, rank],
  );
  const isActive = (v: LibraryView) => v.kind === view.kind && v.id === view.id;

  const ctx = useMemo<CardContext>(
    () => ({
      categories,
      onOpen: (item: SavedItem) => openInNewTab(openUrlFor(item)),
      notify: show,
    }),
    [categories, show],
  );

  const onDragOver = (e: DragEvent) => {
    if (internal(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    if (!dragging) setDragging(true);
  };
  const onDragLeave = (e: DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
  };
  const onDrop = (e: DragEvent) => {
    if (internal(e)) return;
    e.preventDefault();
    setDragging(false);
    const targetCategoryId = view.kind === "category" ? view.id : undefined;
    void capture(snapshotDataTransfer(e.dataTransfer), "sidepanel", targetCategoryId);
  };

  const selected = view.kind === "category" ? categories.find((c) => c.id === view.id) : undefined;
  const empty =
    view.kind === "category"
      ? `Nothing in ${selected?.name ?? "this category"} yet. Drops here are filed into it.`
      : view.id === "all"
        ? "Nothing saved yet. Drag something from any page onto the dock or here."
        : `No ${TYPE_LABELS[view.id as ItemType].toLowerCase()} saved yet.`;

  return (
    <div
      className="flex h-full flex-col"
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <header className="flex items-center justify-between px-3 pt-3">
        <h1 className="text-sm font-semibold tracking-tight">ExtDrop</h1>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
            onClick={() => void sendMessage({ type: "OPEN_DASHBOARD" })}
          >
            <Library size={14} /> Open Full Library
          </button>
          <button
            type="button"
            aria-label="Settings"
            title="Settings"
            className="rounded-md p-1.5 text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
            onClick={() => void sendMessage({ type: "OPEN_DASHBOARD", page: "settings" })}
          >
            <Settings size={14} />
          </button>
        </div>
      </header>

      <div
        className={`mx-3 mt-3 flex flex-col items-center gap-1 rounded-xl border-2 border-dashed px-3 py-5 text-center transition-colors ${
          dragging
            ? "border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300"
            : "border-neutral-300 text-neutral-500 dark:border-neutral-700"
        }`}
      >
        <Upload size={20} />
        <p className="text-sm font-medium">
          {selected ? `Drop here to save into ${selected.name}` : "Drop images, links or text here"}
        </p>
        <p className="text-xs opacity-80">
          Files from your computer work too · or paste with Ctrl/⌘+V
        </p>
      </div>

      {status && (
        <StatusBar
          className="mx-3 mt-2"
          status={status}
          onUndo={(id) => void undo(id)}
          onDismiss={dismiss}
        />
      )}

      <SearchInput
        value={search}
        onChange={(q) => {
          setSearch(q);
          scrollRef.current?.scrollTo({ top: 0 });
        }}
        className="mx-3 mt-3"
      />

      <nav className="flex gap-1.5 overflow-x-auto px-3 py-3" aria-label="Filter">
        <Pill active={isActive(ALL)} onClick={() => setView(ALL)}>
          All
        </Pill>
        {ITEM_TYPES.filter(
          (t) => !hiddenTypes.includes(t) || isActive({ kind: "smart", id: t }),
        ).map((t) => (
          <Pill
            key={t}
            active={isActive({ kind: "smart", id: t })}
            onClick={() => setView({ kind: "smart", id: t })}
          >
            {TYPE_LABELS[t]}
          </Pill>
        ))}
        {categories.map((c) => (
          <Pill
            key={c.id}
            active={isActive({ kind: "category", id: c.id })}
            onClick={() => setView({ kind: "category", id: c.id })}
          >
            {c.icon} {c.name}
          </Pill>
        ))}
      </nav>

      <main ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
        {items === undefined ? null : items.length === 0 && rank ? (
          <div className="flex flex-col items-center gap-2 px-3 py-12 text-center text-sm text-neutral-500">
            <SearchX size={24} className="opacity-60" />
            <p>
              No items match “{search.trim()}”{isActive(ALL) ? "" : " here"}.
            </p>
            {!isActive(ALL) && (
              <button
                type="button"
                onClick={() => setView(ALL)}
                className="rounded-md px-2 py-1 text-xs font-medium text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/40"
              >
                Search all items
              </button>
            )}
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-3 py-12 text-center text-sm text-neutral-500">
            <FileText size={24} className="opacity-60" />
            {empty}
          </div>
        ) : (
          <LibraryCanvas
            key={key}
            layout={view.kind === "smart" && view.id === "image" ? "masonry" : "list"}
            minColumnWidth={140}
            items={items}
            scrollRef={scrollRef}
            ctx={ctx}
          />
        )}
      </main>
    </div>
  );
}
