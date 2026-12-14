import { useLiveQuery } from "dexie-react-hooks";
import { FileText, SearchX, Settings as SettingsIcon, Upload } from "../../components/icons";
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type ReactNode,
} from "react";

import { BulkBar } from "./BulkBar";
import { CategoriesPage, folderPreviews } from "./CategoriesPage";
import { SettingsPage } from "./Settings";
import { CategoriesIcon, SMART_ICONS, smartLabel, Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";
import { CategoryModal } from "../../components/CategoryModal";
import { SearchInput } from "../../components/SearchInput";
import {
  CategoryGlyph,
  ITEM_DRAG_TYPE,
  type CardContext,
} from "../../components/cards/CardActions";
import { ItemDetailModal } from "../../components/ItemDetailModal";
import { StatusBar } from "../../components/StatusBar";
import { EmptyState } from "../../components/ui/EmptyState";
import {
  inViewport,
  morph,
  nameElement,
  nameVisibleItems,
  whenImageReady,
} from "../../components/ui/motion";
import { button } from "../../components/ui/styles";
import { LibraryCanvas } from "../../components/views/VirtualViews";
import { useCapture } from "../../hooks/useCapture";
import { EXIT_MS, usePresence } from "../../hooks/usePresence";
import { useItems } from "../../hooks/useItems";
import { useSearch } from "../../hooks/useSearch";
import { useSettings } from "../../hooks/useSettings";
import { db, emptyTrash, listCategories } from "../../lib/db";
import { snapshotDataTransfer } from "../../lib/drop";
import { TYPE_LABELS } from "../../lib/labels";
import {
  countItems,
  emptyCounts,
  filterAndSort,
  inView,
  type LibraryView,
  type SortOrder,
} from "../../lib/library";
import { clickSelect, EMPTY_SELECTION, pruneSelection, type Selection } from "../../lib/selection";
import { ITEM_TYPES, type ItemType, type SavedItem, type UserCategory } from "../../types/vault";

const viewKey = (v: LibraryView) => `${v.kind}:${v.id}`;

type Page = "library" | "settings" | "categories";
const pageFromHash = (): Page =>
  location.hash === "#settings"
    ? "settings"
    : location.hash === "#categories"
      ? "categories"
      : "library";
const NO_CATEGORIES: UserCategory[] = [];

/** Item drags (cards) are internal moves, not new captures. */
const isExternalDrag = (e: DragEvent) =>
  !e.dataTransfer.types.some((t) => t === ITEM_DRAG_TYPE || t.startsWith("application/x-yoink"));

/** The thumbnail of a card, the element the viewer grows from and shrinks back into. */
const cardHero = (id: string) =>
  document.querySelector<HTMLImageElement>(`[data-item-id="${CSS.escape(id)}"] img[data-hero]`);
const viewerHero = () => document.querySelector<HTMLImageElement>("[role=dialog] img[data-hero]");

function emptyMessage(view: LibraryView, shown?: ItemType): { title: string; body: string } {
  if (shown) return { title: "No matches", body: `No ${TYPE_LABELS[shown].toLowerCase()} here.` };
  if (view.kind === "category")
    return {
      title: "Nothing here yet",
      body: "Drop content here, or drag cards onto this collection on the Collections page.",
    };
  switch (view.id) {
    case "all":
      return {
        title: "Your library is empty",
        body: "Nothing saved yet. Drag something from any page onto the dock, or drop it here.",
      };
    case "inbox":
      return { title: "Inbox zero", body: "Every item is in a collection." };
    case "pinned":
      return { title: "No pins", body: "Pin items to keep them here." };
    case "trash":
      return { title: "Trash is empty", body: "Deleted items wait here before they are gone." };
    default:
      return {
        title: `No ${TYPE_LABELS[view.id].toLowerCase()}`,
        body: `No ${TYPE_LABELS[view.id].toLowerCase()} saved yet.`,
      };
  }
}

function PageHeader({
  icon,
  title,
  count,
  children,
}: {
  icon: ReactNode;
  title: string;
  count?: number;
  /** Controls on the right (the Collections search). */
  children?: ReactNode;
}) {
  return (
    <header className="flex items-center gap-2.5 px-5 pt-4 pb-3">
      <h2 className="flex items-center gap-2.5 text-[1.0625rem] font-semibold tracking-tight">
        <span className="text-ink-3">{icon}</span>
        {title}
      </h2>
      {!!count && <span className="text-sm text-ink-3 tabular-nums">{count.toLocaleString()}</span>}
      {children && <div className="ml-auto flex min-w-0 items-center gap-2">{children}</div>}
    </header>
  );
}

export function App() {
  const [view, setView] = useState<LibraryView>({ kind: "smart", id: "all" });
  const [types, setTypes] = useState<ItemType[]>([]);
  const [sort, setSort] = useState<SortOrder>("newest");
  const [openId, setOpenId] = useState<string | null>(null);
  const [categoryModal, setCategoryModal] = useState<{ category?: UserCategory } | null>(null);
  const [dropping, setDropping] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const { status, show, capture, undo, dismiss } = useCapture();
  const toast = usePresence(status);
  const [settings, updateSettings] = useSettings();

  // `#settings` and `#categories` route to their pages (the Side Panel gear links to settings).
  const [page, setPage] = useState<Page>(pageFromHash);
  useEffect(() => {
    const onHash = () => setPage(pageFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const [search, setSearch] = useState("");
  /** Collections page search (folder names); it starts empty each time the page opens. */
  const [collectionSearch, setCollectionSearch] = useState("");
  const [searchedPage, setSearchedPage] = useState(page);
  if (searchedPage !== page) {
    setSearchedPage(page);
    setCollectionSearch("");
  }
  const query = useDeferredValue(search);

  const key = viewKey(view);
  const categories = useLiveQuery(() => listCategories(db), []) ?? NO_CATEGORIES;
  // One live read of the vault feeds the view, the sidebar counts and the search index.
  const allItems = useItems();
  const { rank, prepareSearch } = useSearch(allItems, query);
  const counts = useMemo(() => (allItems ? countItems(allItems) : emptyCounts()), [allItems]);
  const items = useMemo(
    () => allItems && filterAndSort(allItems, { view, types, sort }, rank),
    [allItems, view, types, sort, rank],
  );
  /** Items per type in this view (and search) before the type chips apply. */
  const typeCounts = useMemo(() => {
    const out = Object.fromEntries(ITEM_TYPES.map((t) => [t, 0])) as Record<ItemType, number>;
    for (const item of allItems ?? []) {
      if ((!rank || rank.has(item.id)) && inView(item, view)) out[item.type]++;
    }
    return out;
  }, [allItems, view, rank]);
  const editing = categoryModal?.category?.id;
  const previews = useMemo(
    () =>
      (page === "categories" || editing) && allItems
        ? folderPreviews(allItems)
        : new Map<string, string[]>(),
    [page, editing, allItems],
  );
  const searching = rank !== undefined;
  /** A view or type chips hide some search hits. */
  const narrowed = !(view.kind === "smart" && view.id === "all") || types.length > 0;

  const category = view.kind === "category" ? categories.find((c) => c.id === view.id) : undefined;

  const [rawSelection, setSelection] = useState<Selection>(EMPTY_SELECTION);
  const order = useMemo(() => items?.map((i) => i.id) ?? [], [items]);
  // Items that leave the view (filtered, searched, trashed) drop out of the selection.
  const selection = useMemo(() => pruneSelection(rawSelection, order), [rawSelection, order]);
  const selectedItems = useMemo(
    () => (selection.ids.size ? (items?.filter((i) => selection.ids.has(i.id)) ?? []) : []),
    [items, selection],
  );
  const bulkVisible = page === "library" && selectedItems.length > 0;
  const bulk = usePresence(bulkVisible && selectedItems);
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

  const goTo = useCallback((next: Page) => {
    if (next === "library") {
      if (location.hash) history.pushState(null, "", location.pathname);
      setPage("library");
    } else location.hash = next;
  }, []);

  /** The type filter lives in the sidebar and carries across views unless `nextTypes` replaces it. */
  const selectView = useCallback(
    (next: LibraryView, nextTypes?: ItemType[]) => {
      setView(next);
      if (nextTypes) setTypes(nextTypes);
      setSelection(EMPTY_SELECTION);
      goTo("library");
      scrollRef.current?.scrollTo({ top: 0 });
      setScrolled(false);
    },
    [goTo],
  );

  /** Filters narrow the library, so changing one from another page returns to it. */
  const changeTypes = useCallback(
    (next: ItemType[]) => {
      setTypes(next);
      goTo("library");
      scrollRef.current?.scrollTo({ top: 0 });
    },
    [goTo],
  );

  /** Every on-screen card moves to its place in the new order. */
  const changeSort = (next: SortOrder) => {
    if (next === sort) return;
    morph(() => setSort(next), {
      before: () => nameVisibleItems(scrollRef.current),
      after: () => nameVisibleItems(scrollRef.current),
    });
  };

  // The viewer stays mounted for its exit after a pointer close that has no card to return to.
  const [leavingId, setLeavingId] = useState<string | null>(null);
  useEffect(() => {
    if (!leavingId) return;
    const timer = setTimeout(() => setLeavingId(null), EXIT_MS);
    return () => clearTimeout(timer);
  }, [leavingId]);
  const viewerId = openId ?? leavingId;

  /** Images grow from their card into the viewer; other types open in place. */
  const openItem = useCallback((item: SavedItem) => {
    setLeavingId(null);
    const from = item.type === "image" ? cardHero(item.id) : null;
    if (!from) return setOpenId(item.id);
    morph(() => setOpenId(item.id), {
      before: () => nameElement(from, "hero"),
      after: async () => {
        from.style.viewTransitionName = "";
        nameElement(await whenImageReady(viewerHero), "hero");
      },
    });
  }, []);

  /**
   * The viewer shrinks back into the card it came from, when that card is on screen.
   * Otherwise it fades out (quick and plain); `instant` (Escape, the item left the
   * view) closes at once.
   */
  const closeItem = useCallback(
    ({ instant = false }: { instant?: boolean } = {}) => {
      const id = openId;
      const from = viewerHero();
      const to = id ? cardHero(id) : null;
      if (instant || !id) return setOpenId(null);
      if (!from || !to || !inViewport(to, scrollRef.current)) {
        setLeavingId(id);
        return setOpenId(null);
      }
      morph(() => setOpenId(null), {
        before: () => nameElement(from, "hero"),
        after: () => nameElement(cardHero(id!), "hero"),
      });
    },
    [openId],
  );

  const ctx = useMemo<CardContext>(
    () => ({
      categories,
      onOpen: openItem,
      notify: show,
      selection: {
        active: selection.ids.size > 0,
        isSelected: (id) => selection.ids.has(id),
        onSelect: (item, range) => setSelection(clickSelect(selection, order, item.id, range)),
        dragIds: (item) => (selection.ids.has(item.id) ? [...selection.ids] : [item.id]),
      },
    }),
    [categories, openItem, show, selection, order],
  );

  const captureInto = (e: DragEvent, categoryId?: string) => {
    void capture(snapshotDataTransfer(e.dataTransfer), "sidepanel", categoryId || undefined);
  };

  const SmartIcon = SMART_ICONS[view.kind === "smart" ? view.id : "all"];
  const title =
    view.kind === "category" ? (
      <>
        {category && <CategoryGlyph category={category} size="md" />}
        <span className="truncate">{category?.name}</span>
      </>
    ) : (
      <>
        <SmartIcon size={18} className="text-ink-3" />
        {smartLabel(view.id)}
      </>
    );

  const empty = emptyMessage(view, types[0]);
  const inTrash = view.kind === "smart" && view.id === "trash";

  return (
    <div className="flex h-full">
      <Sidebar
        view={page === "library" ? view : null}
        onView={selectView}
        counts={counts}
        page={page}
        onSettings={() => goTo("settings")}
        onCategories={() => goTo("categories")}
        collections={categories}
        onCaptureInto={captureInto}
        notify={show}
      />

      <main className="relative my-2 mr-2 flex min-w-0 flex-1 flex-col overflow-hidden rounded-[22px] bg-sheet shadow-raised">
        {page === "settings" ? (
          <>
            <PageHeader icon={<SettingsIcon size={18} />} title="Settings" />
            <div key="settings" className="min-h-0 flex-1 animate-fade overflow-y-auto">
              <SettingsPage settings={settings} onChange={updateSettings} notify={show} />
            </div>
          </>
        ) : page === "categories" ? (
          <>
            <PageHeader icon={<CategoriesIcon size={18} />} title="Collections">
              {categories.length > 0 && (
                <SearchInput
                  value={collectionSearch}
                  onChange={setCollectionSearch}
                  label="Search collections"
                  className="w-64 min-w-0 shrink"
                />
              )}
            </PageHeader>
            <div key="categories" className="min-h-0 flex-1 overflow-y-auto">
              <CategoriesPage
                categories={categories}
                query={collectionSearch}
                onSearchItems={(q) => {
                  setSearch(q);
                  selectView({ kind: "smart", id: "all" }, []);
                }}
                counts={counts}
                previews={previews}
                onView={selectView}
                onNewCategory={() => setCategoryModal({})}
                onCaptureInto={captureInto}
                notify={show}
              />
            </div>
          </>
        ) : (
          <>
            <TopBar
              onSearchFocus={prepareSearch}
              title={title}
              count={items?.length}
              search={search}
              onSearch={(q) => {
                setSearch(q);
                scrollRef.current?.scrollTo({ top: 0 });
              }}
              searching={searching}
              types={types}
              onTypes={changeTypes}
              offered={ITEM_TYPES.filter(
                (t) => !settings.hiddenTypes.includes(t) || types.includes(t),
              )}
              typeCounts={typeCounts}
              sort={sort}
              onSort={changeSort}
              onEditCategory={category ? () => setCategoryModal({ category }) : undefined}
              onEmptyTrash={
                inTrash
                  ? async () => {
                      const n = await emptyTrash(db);
                      show({
                        text: `Deleted ${n} item${n === 1 ? "" : "s"} permanently`,
                        tone: "info",
                      });
                    }
                  : undefined
              }
              scrolled={scrolled}
            />

            <div
              ref={scrollRef}
              className={`relative min-h-0 flex-1 overflow-y-auto ${selectedItems.length ? "pb-24" : ""}`}
              onScroll={(e) => {
                const next = e.currentTarget.scrollTop > 2;
                if (next !== scrolled) setScrolled(next);
              }}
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
              <div key={key} className="animate-fade">
                {items === undefined ? null : items.length === 0 && searching ? (
                  <EmptyState icon={SearchX} title="No results">
                    <p>
                      No items match “{search.trim()}”{narrowed ? " in this view" : ""}.
                    </p>
                    {narrowed ? (
                      <button
                        type="button"
                        onClick={() => selectView({ kind: "smart", id: "all" }, [])}
                        className={`${button("secondary", "sm")} mt-2`}
                      >
                        Search all items
                      </button>
                    ) : (
                      <p className="text-xs text-ink-3">Try fewer or shorter words.</p>
                    )}
                  </EmptyState>
                ) : items.length === 0 ? (
                  <EmptyState icon={inTrash ? SmartIcon : FileText} title={empty.title}>
                    <p>{empty.body}</p>
                    {types.length > 0 && (
                      <button
                        type="button"
                        onClick={() => changeTypes([])}
                        className={`${button("secondary", "sm")} mt-2`}
                      >
                        Show everything
                      </button>
                    )}
                  </EmptyState>
                ) : (
                  <LibraryCanvas layout="masonry" items={items} scrollRef={scrollRef} ctx={ctx} />
                )}
              </div>
            </div>

            {dropping && (
              <div className="pointer-events-none absolute inset-2 z-30 flex animate-fade flex-col items-center justify-center gap-3 rounded-[18px] border-2 border-dashed border-ink/20 bg-sheet/85 backdrop-blur-sm solid:bg-sheet">
                <span className="flex size-14 items-center justify-center rounded-2xl bg-ink text-on-ink shadow-float">
                  <Upload size={22} />
                </span>
                <p className="flex items-center gap-2 text-sm font-medium">
                  {category && <CategoryGlyph category={category} />}
                  Drop to save{category ? ` into ${category.name}` : ""}
                </p>
              </div>
            )}
          </>
        )}

        {bulk.shown && (
          <div className="absolute bottom-4 left-1/2 z-40 max-w-[calc(100%-2rem)] -translate-x-1/2">
            <BulkBar
              leaving={bulk.leaving}
              selected={bulk.shown}
              total={order.length}
              categories={categories}
              currentCategory={category}
              inTrash={inTrash}
              onSelectAll={selectAll}
              onClear={clearSelection}
              notify={show}
            />
          </div>
        )}

        {toast.shown && (
          // Feedback never covers controls: with a dialog open it moves to the top edge
          // (over the viewer's media area, beside its detail panel). Above the bulk bar it
          // lifts with a transform, not by animating `bottom` (layout).
          <div
            className={`z-[60] w-[min(28rem,calc(100%-2rem))] -translate-x-1/2 ${
              openId
                ? "fixed top-4 left-[calc((100%-368px)/2)]"
                : categoryModal
                  ? "fixed top-4 left-1/2"
                  : `absolute bottom-4 left-1/2 transition-[translate] duration-240 ease-out-soft ${bulkVisible ? "-translate-y-16" : ""}`
            }`}
          >
            <StatusBar
              status={toast.shown}
              leaving={toast.leaving}
              onUndo={(id) => void undo(id)}
              onDismiss={dismiss}
            />
          </div>
        )}
      </main>

      {viewerId && items && (
        <ItemDetailModal
          itemId={viewerId}
          leaving={!openId}
          siblings={items}
          categories={categories}
          onNavigate={(item) => setOpenId(item.id)}
          onClose={closeItem}
          notify={show}
        />
      )}

      {categoryModal && (
        <CategoryModal
          category={categoryModal.category}
          itemCount={editing ? counts.categories[editing] : 0}
          thumbs={editing ? previews.get(editing) : undefined}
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
