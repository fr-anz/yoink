import { Plus } from "../../components/icons";
import { useState, type DragEvent } from "react";

import { readDraggedItemIds } from "../../components/cards/CardActions";
import { FolderTile } from "../../components/FolderTile";
import { syncDockCategories } from "../../lib/categories";
import { db, moveItemsToCategory, reorderCategories } from "../../lib/db";
import type { Notice } from "../../lib/labels";
import type { LibraryCounts, LibraryView } from "../../lib/library";
import type { SavedItem, UserCategory } from "../../types/vault";

const MAX_PAPERS = 3;
/** A folder being dragged to a new place (the order is the dock's slot order too). */
const CATEGORY_DRAG_TYPE = "application/x-extdrop-category";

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
  ...tile
}: {
  name: string;
  meta?: string;
  onOpen: () => void;
  onDrop?: (e: DragEvent) => void;
  /** Set on user categories: the folder can be dragged, and others dropped beside it. */
  reorderId?: string;
  onReorder?: (movedId: string, side: "before" | "after") => void;
} & Parameters<typeof FolderTile>[0]) {
  // "into": content is dropped into the folder; "before"/"after": a folder lands beside it.
  const [over, setOver] = useState<"into" | "before" | "after" | null>(null);
  const [dragging, setDragging] = useState(false);
  return (
    <button
      type="button"
      onClick={onOpen}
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
        <span className="truncate text-sm font-semibold">{name}</span>
        {meta && <span className="truncate text-xs text-ink-3">{meta}</span>}
      </span>
    </button>
  );
}

/**
 * Every category as a folder, with Inbox first for what is not filed yet.
 * Folders are drop targets: drag cards onto one to move them there, or web content to save it there.
 * Drag a folder beside another to reorder (the dock uses this order).
 */
export function CategoriesPage({
  categories,
  counts,
  previews,
  onView,
  onNewCategory,
  onCaptureInto,
  notify,
}: {
  categories: readonly UserCategory[];
  counts: LibraryCounts;
  previews: ReadonlyMap<string, readonly string[]>;
  onView: (view: LibraryView) => void;
  onNewCategory: () => void;
  onCaptureInto: (e: DragEvent, categoryId?: string) => void;
  notify: (notice: Notice) => void;
}) {
  const inbox = counts.smart.inbox;
  const move = async (movedId: string, targetId: string, side: "before" | "after") => {
    if (movedId === targetId) return;
    const ids = categories.map((c) => c.id).filter((id) => id !== movedId);
    ids.splice(ids.indexOf(targetId) + (side === "after" ? 1 : 0), 0, movedId);
    await reorderCategories(db, ids);
    await syncDockCategories(db);
  };
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(184px,1fr))] gap-x-4 gap-y-6 px-5 pt-2 pb-10">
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
      {categories.map((c) => (
        <Folder
          key={c.id}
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
      <button
        type="button"
        onClick={onNewCategory}
        className="group flex flex-col items-center gap-3 rounded-3xl p-2 text-center"
      >
        <span className="flex aspect-[6/5] w-full items-center justify-center rounded-[18px] border-2 border-dashed border-tray-strong text-ink-3 transition-colors group-hover:border-ink-3 group-hover:bg-tray group-hover:text-ink">
          <Plus size={22} />
        </span>
        <span className="text-sm font-medium text-ink-2 group-hover:text-ink">New collection</span>
      </button>
    </div>
  );
}
