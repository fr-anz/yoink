import { useLiveQuery } from "dexie-react-hooks";
import { FileText, SearchX, Settings as SettingsIcon, Upload } from "lucide-react";
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from "react";

import { BulkBar } from "./BulkBar";
import { SettingsPage } from "./Settings";
import { smartIcon, smartLabel, Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";
import { CategoryModal } from "../../components/CategoryModal";
import { ITEM_DRAG_TYPE, type CardContext } from "../../components/cards/CardActions";
import { ItemDetailModal } from "../../components/ItemDetailModal";
import { StatusBar } from "../../components/StatusBar";
import { LibraryCanvas } from "../../components/views/VirtualViews";
import { useCapture } from "../../hooks/useCapture";
import { useSearch } from "../../hooks/useSearch";
import { useSettings } from "../../hooks/useSettings";
import { db, emptyTrash, listCategories } from "../../lib/db";
import { snapshotDataTransfer } from "../../lib/drop";
import { TYPE_LABELS } from "../../lib/labels";
import {
  countItems,
  defaultLayoutFor,
  emptyCounts,
  filterAndSort,
  type LibraryView,
  type SortOrder,
} from "../../lib/library";
import { clickSelect, EMPTY_SELECTION, pruneSelection, type Selection } from "../../lib/selection";
import type { CategoryLayout, ItemType, SavedItem, UserCategory } from "../../types/vault";

const viewKey = (v: LibraryView) => `${v.kind}:${v.id}`;

type Page = "library" | "settings";
const pageFromHash = (): Page => (location.hash === "#settings" ? "settings" : "library");
const NO_CATEGORIES: UserCategory[] = [];

/** Item drags (cards) are internal moves, not new captures. */
const isExternalDrag = (e: DragEvent) =>
  !e.dataTransfer.types.some((t) => t === ITEM_DRAG_TYPE || t.startsWith("application/x-extdrop"));

function emptyMessage(view: LibraryView, filtered: boolean): string {
  if (filtered) return "No items match these filters.";
  if (view.kind === "category")
    return "Nothing here yet. Drag items onto this category in the sidebar, or drop content here.";
  switch (view.id) {
    case "all":
      return "Nothing saved yet. Drag something from any page onto the dock, or drop it here.";
    case "inbox":
      return "Inbox zero: every item is filed into a category.";
    case "pinned":
      return "Pin items to keep them here.";
    case "trash":
      return "Trash is empty.";
    default:
      return `No ${TYPE_LABELS[view.id].toLowerCase()} saved yet.`;
  }
}

export function App() {
  const [view, setView] = useState<LibraryView>({ kind: "smart", id: "all" });
  const [types, setTypes] = useState<ItemType[]>([]);
  const [sort, setSort] = useState<SortOrder>("newest");
  const [layouts, setLayouts] = useState<Record<string, CategoryLayout>>({});
  const [openId, setOpenId] = useState<string | null>(null);
  const [categoryModal, setCategoryModal] = useState<{ category?: UserCategory } | null>(null);
  const [dropping, setDropping] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const { status, show, capture, undo, dismiss } = useCapture();
  const [settings, updateSettings] = useSettings();

  // `#settings` routes to the Settings page (the Side Panel gear links there).
  const [page, setPage] = useState<Page>(pageFromHash);
  useEffect(() => {
    const onHash = () => setPage(pageFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const [search, setSearch] = useState("");
  const query = useDeferredValue(search);

  const key = viewKey(view);
  const categories = useLiveQuery(() => listCategories(db), []) ?? NO_CATEGORIES;
  // One live read of the vault feeds the view, the sidebar counts and the search index.
  const allItems = useLiveQuery(() => db.items.toArray(), []);
  const rank = useSearch(allItems, query);
  const counts = useMemo(() => (allItems ? countItems(allItems) : emptyCounts()), [allItems]);
  const items = useMemo(
    () => allItems && filterAndSort(allItems, { view, types, sort }, rank),
    [allItems, view, types, sort, rank],
  );
  const searching = rank !== undefined;
  /** A view or type chips hide some search hits. */
  const narrowed = !(view.kind === "smart" && view.id === "all") || types.length > 0;

  const category = view.kind === "category" ? categories.find((c) => c.id === view.id) : undefined;
  const layout = layouts[key] ?? defaultLayoutFor(view, category?.defaultLayout);

  const [rawSelection, setSelection] = useState<Selection>(EMPTY_SELECTION);
  const order = useMemo(() => items?.map((i) => i.id) ?? [], [items]);
  // Items that leave the view (filtered, searched, trashed) drop out of the selection.
  const selection = useMemo(() => pruneSelection(rawSelection, order), [rawSelection, order]);
  const selectedItems = useMemo(
    () => items?.filter((i) => selection.ids.has(i.id)) ?? [],
    [items, selection],
  );
  const clearSelection = useCallback(() => setSelection(EMPTY_SELECTION), []);
  const selectAll = useCallback(
    () => setSelection({ ids: new Set(order), anchor: order[0] ?? null }),
    [order],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as Element | null;
      if (target?.closest?.("input, textarea, select, [contenteditable]")) return;
      if (document.querySelector("[aria-modal='true']")) return;
      if (e.key === "Escape" && selection.ids.size) clearSelection();
      else if (e.key === "a" && (e.metaKey || e.ctrlKey) && order.length) {
        e.preventDefault();
        selectAll();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [selection, order, clearSelection, selectAll]);

  const selectView = useCallback((next: LibraryView) => {
    setView(next);
    setTypes([]);
    setSelection(EMPTY_SELECTION);
    if (location.hash) history.pushState(null, "", location.pathname);
    setPage("library");
    scrollRef.current?.scrollTo({ top: 0 });
  }, []);

  const ctx = useMemo<CardContext>(
    () => ({
      categories,
      onOpen: (item: SavedItem) => setOpenId(item.id),
      notify: show,
      selection: {
        active: selection.ids.size > 0,
        isSelected: (id) => selection.ids.has(id),
        onSelect: (item, range) => setSelection(clickSelect(selection, order, item.id, range)),
        dragIds: (item) => (selection.ids.has(item.id) ? [...selection.ids] : [item.id]),
      },
    }),
    [categories, show, selection, order],
  );

  const captureInto = (e: DragEvent, categoryId?: string) => {
    void capture(snapshotDataTransfer(e.dataTransfer), "sidepanel", categoryId);
  };

  const title =
    view.kind === "category" ? (
      <>
        <span>{category?.icon}</span>
        <span className="truncate">{category?.name}</span>
      </>
    ) : (
      (() => {
        const Icon = smartIcon(view.id);
        return (
          <>
            <Icon size={18} className="text-neutral-500" />
            {smartLabel(view.id)}
          </>
        );
      })()
    );

  return (
    <div className="flex h-full">
      <Sidebar
        view={page === "library" ? view : null}
        onView={selectView}
        counts={counts}
        categories={categories}
        hiddenTypes={settings.hiddenTypes}
        settingsOpen={page === "settings"}
        onSettings={() => {
          location.hash = "settings";
        }}
        onNewCategory={() => setCategoryModal({})}
        onEditCategory={(c) => setCategoryModal({ category: c })}
        onCaptureInto={captureInto}
        notify={show}
      />

      {page === "settings" ? (
        <main className="flex min-w-0 flex-1 flex-col">
          <header className="flex items-center gap-2 border-b border-neutral-200 px-5 py-4 dark:border-neutral-800">
            <SettingsIcon size={18} className="text-neutral-500" />
            <h2 className="text-lg font-semibold tracking-tight">Settings</h2>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <SettingsPage settings={settings} onChange={updateSettings} notify={show} />
          </div>
        </main>
      ) : (
        <main className="flex min-w-0 flex-1 flex-col">
          <TopBar
            hiddenTypes={settings.hiddenTypes}
            view={view}
            title={title}
            count={items?.length}
            search={search}
            onSearch={(q) => {
              setSearch(q);
              scrollRef.current?.scrollTo({ top: 0 });
            }}
            searching={searching}
            types={types}
            onTypes={setTypes}
            sort={sort}
            onSort={setSort}
            layout={layout}
            onLayout={(l) => setLayouts((all) => ({ ...all, [key]: l }))}
            onEditCategory={category ? () => setCategoryModal({ category }) : undefined}
            onEmptyTrash={
              view.kind === "smart" && view.id === "trash"
                ? async () => {
                    const n = await emptyTrash(db);
                    show({
                      text: `Deleted ${n} item${n === 1 ? "" : "s"} permanently`,
                      tone: "info",
                    });
                  }
                : undefined
            }
          />

          <div
            ref={scrollRef}
            className={`relative min-h-0 flex-1 overflow-y-auto ${selectedItems.length ? "pb-20" : ""}`}
            onDragOver={(e) => {
              if (!isExternalDrag(e)) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "copy";
              if (!dropping) setDropping(true);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false);
            }}
            onDrop={(e) => {
              if (!isExternalDrag(e)) return;
              e.preventDefault();
              setDropping(false);
              captureInto(e, category?.id);
            }}
          >
            {items === undefined ? null : items.length === 0 && searching ? (
              <div className="flex flex-col items-center gap-2 px-6 py-24 text-center text-sm text-neutral-500">
                <SearchX size={28} className="opacity-50" />
                <p>
                  No items match “{search.trim()}”{narrowed ? " in this view" : ""}.
                </p>
                {narrowed ? (
                  <button
                    type="button"
                    onClick={() => selectView({ kind: "smart", id: "all" })}
                    className="rounded-md px-2 py-1 text-xs font-medium text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/40"
                  >
                    Search all items
                  </button>
                ) : (
                  <p className="text-xs">Try fewer or shorter words.</p>
                )}
              </div>
            ) : items.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-6 py-24 text-center text-sm text-neutral-500">
                <FileText size={28} className="opacity-50" />
                {emptyMessage(view, types.length > 0)}
              </div>
            ) : (
              <LibraryCanvas
                key={`${key}:${layout}`}
                layout={layout}
                items={items}
                scrollRef={scrollRef}
                ctx={ctx}
              />
            )}
            {dropping && (
              <div className="pointer-events-none fixed inset-0 left-60 z-20 m-4 flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-blue-500 bg-blue-50/80 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
                <Upload size={24} />
                <p className="text-sm font-medium">
                  Drop to save{category ? ` into ${category.name}` : ""}
                </p>
              </div>
            )}
          </div>
        </main>
      )}

      {page === "library" && selectedItems.length > 0 && (
        <div className="fixed bottom-4 left-[calc(50%+7.5rem)] z-40 max-w-[calc(100%-16rem)] -translate-x-1/2">
          <BulkBar
            selected={selectedItems}
            total={order.length}
            categories={categories}
            currentCategory={category}
            inTrash={view.kind === "smart" && view.id === "trash"}
            onSelectAll={selectAll}
            onClear={clearSelection}
            notify={show}
          />
        </div>
      )}

      {status && (
        <div
          className={`fixed left-[calc(50%+7.5rem)] z-[60] w-[min(28rem,calc(100%-17rem))] -translate-x-1/2 ${
            selectedItems.length ? "bottom-20" : "bottom-4"
          }`}
        >
          <StatusBar status={status} onUndo={(id) => void undo(id)} onDismiss={dismiss} />
        </div>
      )}

      {openId && items && (
        <ItemDetailModal
          itemId={openId}
          siblings={items}
          categories={categories}
          onNavigate={(item) => setOpenId(item.id)}
          onClose={() => setOpenId(null)}
          notify={show}
        />
      )}

      {categoryModal && (
        <CategoryModal
          category={categoryModal.category}
          categories={categories}
          onClose={() => setCategoryModal(null)}
          onDeleted={(id) => {
            if (view.kind === "category" && view.id === id)
              selectView({ kind: "smart", id: "all" });
          }}
          notify={show}
        />
      )}
    </div>
  );
}
