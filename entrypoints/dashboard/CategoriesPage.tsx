import { Plus, SearchX } from "../../components/icons";
import { useEffect, useRef, useState, type DragEvent } from "react";

import { readDraggedItemIds } from "../../components/cards/CardActions";
import { FolderTile } from "../../components/FolderTile";
import { EmptyState } from "../../components/ui/EmptyState";
import { morph, nameElement } from "../../components/ui/motion";
import { button } from "../../components/ui/styles";
import { matchesCollectionName, syncDockCategories } from "../../lib/categories";
import { db, moveItemsToCategory, reorderCategories } from "../../lib/db";
import type { Notice } from "../../lib/labels";
import type { LibraryCounts, LibraryView } from "../../lib/library";
import type { SavedItem, UserCategory } from "../../types/vault";

const MAX_PAPERS = 3;
/** A folder being dragged to a new place (the order is the dock's slot order too). */
const CATEGORY_DRAG_TYPE = "application/x-yoink-category";

/**
 * Entrance delay for the folder at `index` when the page opens: one stagger for the
 * grid, quick at first and easing off, done by 320ms so it never feels like waiting.
 */
const staggerMs = (index: number) => Math.min(320, Math.round(45 * index ** 0.8));
/** After this the page has arrived: folders added later rise in on their own, at once. */
const ENTRANCE_MS = 700;

/** View-transition name for a folder (ids may start with a digit). */
const folderName = (id: string) => `folder-${id.replace(/[^\w-]/g, "_")}`;

/** Name the folders on screen, so a reorder slides each one to its new place. */
function nameVisibleFolders(grid: HTMLElement | null) {
  for (const el of grid?.querySelectorAll<HTMLElement>("[data-folder-id]") ?? []) {
    const r = el.getBoundingClientRect();
    if (r.bottom > 0 && r.top < innerHeight) nameElement(el, folderName(el.dataset.folderId ?? ""));
  }
}

/** Resolve once the grid shows folders in `ids` order, or after `timeout` ms. */
function whenOrdered(grid: HTMLElement | null, ids: readonly string[], timeout = 400) {
  const deadline = performance.now() + timeout;
  const want = ids.join();
  return new Promise<void>((resolve) => {
    const tick = () => {
      const now = [...(grid?.querySelectorAll<HTMLElement>("[data-folder-id]") ?? [])]
        .map((el) => el.dataset.folderId)
        .join();
      if (now === want || performance.now() > deadline) return resolve();
      setTimeout(tick, 16);
    };
    tick();
  });
}

/** Newest preview hashes per category id (plus `inbox` for unfiled items). */
export function folderPreviews(items: readonly SavedItem[]): Map<string, string[]> {
  const newest = items
    .filter((i) => i.deletedAt == null && (i.thumbnailHash || i.primaryMediaHash))
    .toSorted((a, b) => b.createdAt - a.createdAt);
  const out = new Map<string, string[]>();
  for (const item of newest) {
    const hash = item.thumbnailHash ?? item.primaryMediaHash!;
    for (const key of item.categoryIds.length ? item.categoryIds : ["inbox"]) {
      const list = out.get(key) ?? [];
      if (list.length < MAX_PAPERS) out.set(key, [...list, hash]);
    }
  }
  return out;
}

/**
 * Drop onto a collection: saved cards move there (they leave every other
 * collection); web content and files are captured into it. Shared by the
 * sidebar's collection list and the folders on this page.
 */
export async function dropIntoCollection(
  e: DragEvent,
  target: UserCategory,
  notify: (notice: Notice) => void,
  onCaptureInto: (e: DragEvent, categoryId: string) => void,
) {
  const itemIds = readDraggedItemIds(e.dataTransfer);
  if (!itemIds.length) return onCaptureInto(e, target.id);
  const moved = await moveItemsToCategory(db, itemIds, target.id);
  notify({
    text: !moved
      ? `Already in ${target.name}`
      : itemIds.length === 1
        ? `Moved to ${target.name}`
        : `Moved ${moved} item${moved === 1 ? "" : "s"} to ${target.name}`,
    tone: moved ? "ok" : "info",
  });
}

function Folder({
  name,
  meta,
  onOpen,
  onDrop,
  reorderId,
  onReorder,
  enterDelay,
  ...tile
}: {
  name: string;
  meta?: string;
  onOpen: () => void;
  onDrop?: (e: DragEvent) => void;
  /** Set on user categories: the folder can be dragged, and others dropped beside it. */
  reorderId?: string;
  onReorder?: (movedId: string, side: "before" | "after") => void;
  /** Entrance delay (ms) while the page is arriving. */
  enterDelay?: number;
} & Parameters<typeof FolderTile>[0]) {
  // "into": content is dropped into the folder; "before"/"after": a folder lands beside it.
  const [over, setOver] = useState<"into" | "before" | "after" | null>(null);
  const [dragging, setDragging] = useState(false);
  return (
    <button
      type="button"
      onClick={onOpen}
      data-folder-id={reorderId}
      style={enterDelay ? { animationDelay: `${enterDelay}ms` } : undefined}
      draggable={Boolean(reorderId)}
      onDragStart={(e) => {
        if (!reorderId) return;
        e.dataTransfer.setData(CATEGORY_DRAG_TYPE, reorderId);
        e.dataTransfer.effectAllowed = "move";
        setDragging(true);
      }}
      onDragEnd={() => setDragging(false)}
      onDragOver={(e) => {
        const moving = e.dataTransfer.types.includes(CATEGORY_DRAG_TYPE);
        if (moving ? !onReorder || dragging : !onDrop) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = moving ? "move" : "copy";
        const rect = e.currentTarget.getBoundingClientRect();
        const next = !moving ? "into" : e.clientX < rect.left + rect.width / 2 ? "before" : "after";
        if (over !== next) setOver(next);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null);
      }}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        const side = over;
        setOver(null);
        const movedId = e.dataTransfer.getData(CATEGORY_DRAG_TYPE);
        if (movedId) {
          if (side === "before" || side === "after") onReorder?.(movedId, side);
        } else onDrop?.(e);
      }}
      className={`group relative flex animate-rise flex-col items-center gap-3 rounded-3xl p-2 text-center outline-offset-4 transition-opacity ${dragging ? "opacity-40" : ""}`}
    >
      {(over === "before" || over === "after") && (
        <span
          aria-hidden
          className={`absolute top-2 bottom-2 w-1 animate-fade rounded-full bg-ink ${over === "before" ? "-left-2.5" : "-right-2.5"}`}
        />
      )}
      <FolderTile {...tile} over={over === "into"} />
      <span className="flex max-w-full flex-col gap-0.5">
        <span dir="auto" className="truncate text-sm font-semibold">
          {name}
        </span>
        {meta && <span className="truncate text-xs text-ink-3">{meta}</span>}
      </span>
    </button>
  );
}

/**
 * Every category as a folder, with Inbox first for what is not filed yet.
 * Folders are drop targets: drag cards onto one to move them there, or web content to save it there.
 * Drag a folder beside another to reorder (the dock uses this order).
 * `query` narrows the folders by name; reordering still works among the ones shown.
 */
export function CategoriesPage({
  categories,
  query,
  onSearchItems,
  counts,
  previews,
  onView,
  onNewCategory,
  onCaptureInto,
  notify,
}: {
  categories: readonly UserCategory[];
  /** Collections search (names); empty shows every folder. */
  query: string;
  /** Run the same words as an item search in the library. */
  onSearchItems: (query: string) => void;
  counts: LibraryCounts;
  previews: ReadonlyMap<string, readonly string[]>;
  onView: (view: LibraryView) => void;
  onNewCategory: () => void;
  onCaptureInto: (e: DragEvent, categoryId?: string) => void;
  notify: (notice: Notice) => void;
}) {
  const inbox = counts.smart.inbox;
  const grid = useRef<HTMLDivElement>(null);
  const [arriving, setArriving] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setArriving(false), ENTRANCE_MS);
    return () => clearTimeout(timer);
  }, []);
  /** Save the new order; every folder on screen slides to its new place (View Transitions). */
  const move = (movedId: string, targetId: string, side: "before" | "after") => {
    if (movedId === targetId) return;
    const ids = categories.map((c) => c.id).filter((id) => id !== movedId);
    ids.splice(ids.indexOf(targetId) + (side === "after" ? 1 : 0), 0, movedId);
    const saved = reorderCategories(db, ids).then(() => syncDockCategories(db));
    morph(() => {}, {
      before: () => nameVisibleFolders(grid.current),
      after: async () => {
        await saved;
        await whenOrdered(grid.current, ids);
        nameVisibleFolders(grid.current);
      },
    });
    return saved;
  };
  const searching = query.trim() !== "";
  const shown = searching
    ? categories.filter((c) => matchesCollectionName(c.name, query))
    : categories;
  const showInbox = matchesCollectionName("Inbox", query);
  if (searching && !shown.length && !showInbox) {
    return (
      <EmptyState icon={SearchX} title="No collections">
        <p>No collection names match “{query.trim()}”.</p>
        <button
          type="button"
          onClick={() => onSearchItems(query.trim())}
          className={`${button("secondary", "sm")} mt-2`}
        >
          Search items instead
        </button>
      </EmptyState>
    );
  }
  return (
    <div
      ref={grid}
      className="grid grid-cols-[repeat(auto-fill,minmax(184px,1fr))] gap-x-4 gap-y-6 px-5 pt-2 pb-10"
    >
      {showInbox && (
        <Folder
          name="Inbox"
          meta={inbox ? "Not filed yet" : "Everything is filed"}
          count={inbox}
          thumbs={previews.get("inbox") ?? []}
          icon="📥"
          color="#8e8e93"
          onOpen={() => onView({ kind: "smart", id: "inbox" })}
          onDrop={(e) => {
            // Inbox takes new captures only; saved items keep their categories.
            if (!readDraggedItemIds(e.dataTransfer).length) onCaptureInto(e);
          }}
        />
      )}
      {shown.map((c, i) => (
        <Folder
          key={c.id}
          enterDelay={arriving ? staggerMs(i + 1) : undefined}
          name={c.name}
          meta={c.rules?.conditions.length ? "Auto-files new saves" : undefined}
          count={counts.categories[c.id] ?? 0}
          thumbs={previews.get(c.id) ?? []}
          icon={c.icon}
          color={c.color}
          pinned={c.pinnedToDropDock}
          onOpen={() => onView({ kind: "category", id: c.id })}
          onDrop={(e) => void dropIntoCollection(e, c, notify, onCaptureInto)}
          reorderId={c.id}
          onReorder={(movedId, side) => void move(movedId, c.id, side)}
        />
      ))}
      {!searching && (
        <button
          type="button"
          onClick={onNewCategory}
          className="group flex flex-col items-center gap-3 rounded-3xl p-2 text-center"
        >
          <span className="flex aspect-[6/5] w-full items-center justify-center rounded-[18px] border-2 border-dashed border-tray-strong text-ink-3 transition-colors group-hover:border-ink-3 group-hover:bg-tray group-hover:text-ink">
            <Plus size={22} />
          </span>
          <span className="text-sm font-medium text-ink-2 group-hover:text-ink">
            New collection
          </span>
        </button>
      )}
    </div>
  );
}
