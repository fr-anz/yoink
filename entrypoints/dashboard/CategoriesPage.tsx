import { Plus } from "lucide-react";
import { useState, type DragEvent } from "react";

import { readDraggedItemIds } from "../../components/cards/CardActions";
import { FolderTile } from "../../components/FolderTile";
import type { Notice } from "../../lib/labels";
import type { LibraryCounts, LibraryView } from "../../lib/library";
import type { SavedItem, UserCategory } from "../../types/vault";
import { dropOnCategory } from "./Sidebar";

const MAX_PAPERS = 3;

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

function Folder({
  name,
  meta,
  onOpen,
  onDrop,
  ...tile
}: {
  name: string;
  meta?: string;
  onOpen: () => void;
  onDrop?: (e: DragEvent) => void;
} & Parameters<typeof FolderTile>[0]) {
  const [over, setOver] = useState(false);
  return (
    <button
      type="button"
      onClick={onOpen}
      onDragOver={(e) => {
        if (!onDrop) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        if (!over) setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(e) => {
        if (!onDrop) return;
        e.preventDefault();
        e.stopPropagation();
        setOver(false);
        onDrop(e);
      }}
      className="group flex animate-rise flex-col items-center gap-3 rounded-3xl p-2 text-center outline-offset-4"
    >
      <FolderTile {...tile} over={over} />
      <span className="flex max-w-full flex-col gap-0.5">
        <span className="truncate text-sm font-semibold">{name}</span>
        {meta && <span className="truncate text-xs text-ink-3">{meta}</span>}
      </span>
    </button>
  );
}

/**
 * Every category as a folder, with Inbox first for what is not filed yet.
 * Folders are drop targets: drag cards or web content onto one to file it there.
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
          onDrop={(e) => void dropOnCategory(e, c, notify, onCaptureInto)}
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
        <span className="text-sm font-medium text-ink-2 group-hover:text-ink">Add a category</span>
      </button>
    </div>
  );
}
