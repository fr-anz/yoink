import { useLiveQuery } from "dexie-react-hooks";
import { BrandMark, Wordmark } from "../../components/Brand";
import { ArrowDownToLine, FileText, Library, SearchX, Settings } from "../../components/icons";
import { useDeferredValue, useMemo, useRef, useState, type DragEvent } from "react";

import { LibraryNav } from "./LibraryNav";

import {
  CategoryGlyph,
  ITEM_DRAG_TYPE,
  type CardContext,
} from "../../components/cards/CardActions";
import { openInNewTab, openUrlFor } from "../../components/itemMeta";
import { SearchInput } from "../../components/SearchInput";
import { StatusBar } from "../../components/StatusBar";
import { EmptyState } from "../../components/ui/EmptyState";
import { button } from "../../components/ui/styles";
import { LibraryCanvas } from "../../components/views/VirtualViews";
import { useCapture } from "../../hooks/useCapture";
import { usePresence } from "../../hooks/usePresence";
import { useItems } from "../../hooks/useItems";
import { useSearch } from "../../hooks/useSearch";
import { useSettings } from "../../hooks/useSettings";
import { db, listCategories } from "../../lib/db";
import { snapshotDataTransfer } from "../../lib/drop";
import {
  countItems,
  emptyCounts,
  filterAndSort,
  inView,
  type LibraryView,
} from "../../lib/library";
import { sendMessage } from "../../lib/messages";
import { TYPE_LABELS } from "../../lib/labels";
import { ITEM_TYPES, type ItemType, type SavedItem, type UserCategory } from "../../types/vault";

const ALL: LibraryView = { kind: "smart", id: "all" };
const NO_CATEGORIES: UserCategory[] = [];

/** Dragging a saved card around the panel is not a new capture. */
const internal = (e: DragEvent) => e.dataTransfer.types.includes(ITEM_DRAG_TYPE);

export function App() {
  const [view, setView] = useState<LibraryView>(ALL);
  const [types, setTypes] = useState<ItemType[]>([]);
  const [dragging, setDragging] = useState(false);
  const scrollRef = useRef<HTMLElement>(null);
  const { status, show, capture, undo, dismiss } = useCapture({ sidePanel: true });
  const toast = usePresence(status);
  const [{ hiddenTypes }] = useSettings();

  const [search, setSearch] = useState("");
  const query = useDeferredValue(search);

  const key = `${view.kind}:${view.id}:${types.join()}`;
  const categories = useLiveQuery(() => listCategories(db), []) ?? NO_CATEGORIES;
  const all = useItems();
  const { rank, prepareSearch } = useSearch(all, query);
  const items = useMemo(
    () => all && filterAndSort(all, { view, types, sort: "newest" }, rank),
    [all, view, types, rank],
  );
  const counts = useMemo(() => (all ? countItems(all) : emptyCounts()), [all]);
  /** Items per type in this folder (and search) before the type filter applies. */
  const typeCounts = useMemo(() => {
    const out = Object.fromEntries(ITEM_TYPES.map((t) => [t, 0])) as Record<ItemType, number>;
    for (const item of all ?? []) {
      if ((!rank || rank.has(item.id)) && inView(item, view)) out[item.type]++;
    }
    return out;
  }, [all, view, rank]);
  const offered = ITEM_TYPES.filter((t) => !hiddenTypes.includes(t) || types.includes(t));
  const atAll = view.kind === "smart" && view.id === "all";

  /** The type filter carries across collections unless `nextTypes` replaces it. */
  const go = (next: LibraryView, nextTypes?: ItemType[]) => {
    setView(next);
    if (nextTypes) setTypes(nextTypes);
    scrollRef.current?.scrollTo({ top: 0 });
  };
  const filterTypes = (next: ItemType[]) => {
    setTypes(next);
    scrollRef.current?.scrollTo({ top: 0 });
  };

  const ctx = useMemo<CardContext>(
    () => ({
      categories,
      onOpen: (item: SavedItem) => openInNewTab(openUrlFor(item), item.quoteMeta),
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
  const empty = types[0]
    ? `No ${TYPE_LABELS[types[0]].toLowerCase()} here.`
    : view.kind === "category"
      ? `Nothing in ${selected?.name ?? "this collection"} yet. Drops here are filed into it.`
      : "Nothing saved yet. Drag something from any page onto the dock or here.";

  return (
    <div
      className="relative flex h-full flex-col bg-sheet"
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <header className="flex items-center gap-1 px-3 pt-3">
        <BrandMark size={24} className="mr-1" />
        <h1>
          <Wordmark height={15} />
        </h1>
        <button
          type="button"
          className={`${button("ghost", "sm")} ml-auto`}
          onClick={() => void sendMessage({ type: "OPEN_DASHBOARD" })}
        >
          <Library size={14} /> Open Full Library
        </button>
        <button
          type="button"
          aria-label="Settings"
          title="Settings"
          className={button("ghost", "icon")}
          onClick={() => void sendMessage({ type: "OPEN_DASHBOARD", page: "settings" })}
        >
          <Settings size={15} />
        </button>
      </header>

      <div className="mx-3 mt-3 flex items-center gap-3 rounded-2xl bg-tray px-3 py-2.5 shadow-inset">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-[10px] bg-raised text-ink-2 shadow-raised">
          <ArrowDownToLine size={15} />
        </span>
        <div className="min-w-0 text-xs leading-snug">
          <p className="truncate font-medium text-ink">
            {selected
              ? `Drop here to save into ${selected.name}`
              : "Drop images, links or text here"}
          </p>
          <p className="truncate text-ink-3">Files work too · or paste with Ctrl/⌘+V</p>
        </div>
      </div>

      <SearchInput
        onFocus={prepareSearch}
        value={search}
        onChange={(q) => {
          setSearch(q);
          scrollRef.current?.scrollTo({ top: 0 });
        }}
        className="mx-3 mt-3"
      />

      <LibraryNav
        view={view}
        filter={types}
        onView={go}
        onFilter={filterTypes}
        counts={counts}
        typeCounts={typeCounts}
        categories={categories}
        types={offered}
      />

      <main ref={scrollRef} className="mt-1 min-h-0 flex-1 overflow-y-auto">
        <div key={key} className="animate-fade">
          {items === undefined ? null : items.length === 0 && rank ? (
            <EmptyState icon={SearchX} compact>
              <p>
                No items match “{search.trim()}”{atAll && !types.length ? "" : " here"}.
              </p>
              {(!atAll || types.length > 0) && (
                <button
                  type="button"
                  onClick={() => go(ALL, [])}
                  className={`${button("secondary", "sm")} mt-2`}
                >
                  Search all items
                </button>
              )}
            </EmptyState>
          ) : items.length === 0 ? (
            <EmptyState icon={FileText} compact>
              <p>{empty}</p>
              {types.length > 0 && (
                <button
                  type="button"
                  onClick={() => filterTypes([])}
                  className={`${button("secondary", "sm")} mt-2`}
                >
                  Show everything
                </button>
              )}
            </EmptyState>
          ) : (
            <LibraryCanvas
              layout={types.length === 1 && types[0] === "image" ? "masonry" : "list"}
              minColumnWidth={140}
              items={items}
              scrollRef={scrollRef}
              ctx={ctx}
            />
          )}
        </div>
      </main>

      {toast.shown && (
        <div className="absolute inset-x-3 bottom-3 z-30">
          <StatusBar
            status={toast.shown}
            leaving={toast.leaving}
            onUndo={(id) => void undo(id)}
            onDismiss={dismiss}
          />
        </div>
      )}

      {dragging && (
        <div className="pointer-events-none absolute inset-2 z-20 flex animate-fade flex-col items-center justify-center gap-3 rounded-3xl border-2 border-dashed border-ink/20 bg-sheet/90 backdrop-blur-sm solid:bg-sheet">
          <span className="flex size-14 items-center justify-center rounded-2xl bg-ink text-on-ink shadow-float">
            <ArrowDownToLine size={22} />
          </span>
          <p className="flex items-center gap-2 text-sm font-medium">
            {selected && <CategoryGlyph category={selected} />}
            {selected ? `Drop to save into ${selected.name}` : "Drop to save"}
          </p>
        </div>
      )}
    </div>
  );
}
