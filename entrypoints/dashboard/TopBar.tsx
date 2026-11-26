import { LayoutGrid, LayoutList, Pencil, Rows3, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";

import { SearchInput } from "../../components/SearchInput";
import { TYPE_LABELS } from "../../lib/labels";
import { SORT_ORDERS, type LibraryView, type SortOrder } from "../../lib/library";
import { ITEM_TYPES, type CategoryLayout, type ItemType } from "../../types/vault";

const SORT_LABELS: Record<SortOrder, string> = {
  newest: "Newest",
  oldest: "Oldest",
  title: "Title",
};

const LAYOUTS: Array<{ id: CategoryLayout; label: string; Icon: typeof LayoutGrid }> = [
  { id: "masonry", label: "Masonry", Icon: LayoutGrid },
  { id: "grid", label: "Grid", Icon: Rows3 },
  { id: "list", label: "List", Icon: LayoutList },
];

interface Props {
  /** Built-in types hidden from navigation also get no type chip. */
  hiddenTypes: readonly ItemType[];
  view: LibraryView;
  title: ReactNode;
  count: number | undefined;
  search: string;
  onSearch: (search: string) => void;
  /** Results are ranked by relevance, so the sort order does not apply. */
  searching: boolean;
  types: readonly ItemType[];
  onTypes: (types: ItemType[]) => void;
  sort: SortOrder;
  onSort: (sort: SortOrder) => void;
  layout: CategoryLayout;
  onLayout: (layout: CategoryLayout) => void;
  onEditCategory?: () => void;
  onEmptyTrash?: () => Promise<void>;
}

export function TopBar({
  hiddenTypes,
  view,
  title,
  count,
  search,
  onSearch,
  searching,
  types,
  onTypes,
  sort,
  onSort,
  layout,
  onLayout,
  onEditCategory,
  onEmptyTrash,
}: Props) {
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  // Type chips filter within a view; inside a single-type view they would be redundant.
  const showChips =
    view.kind === "category" || ["all", "inbox", "pinned", "trash"].includes(view.id);
  const toggle = (t: ItemType) =>
    onTypes(types.includes(t) ? types.filter((x) => x !== t) : [...types, t]);

  return (
    <header className="flex flex-col gap-3 border-b border-neutral-200 px-5 py-3.5 dark:border-neutral-800">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="flex min-w-0 items-center gap-2 text-lg font-semibold tracking-tight">
          {title}
        </h2>
        {count !== undefined && <span className="text-sm text-neutral-500">{count}</span>}
        {onEditCategory && (
          <button
            type="button"
            onClick={onEditCategory}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
          >
            <Pencil size={12} /> Edit
          </button>
        )}
        <div className="ml-auto flex items-center gap-2">
          <SearchInput value={search} onChange={onSearch} className="w-64" />
          {onEmptyTrash && count ? (
            <button
              type="button"
              onClick={() => {
                if (!confirmEmpty) return setConfirmEmpty(true);
                setConfirmEmpty(false);
                void onEmptyTrash();
              }}
              onBlur={() => setConfirmEmpty(false)}
              className="inline-flex items-center gap-1.5 rounded-md border border-red-200 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40"
            >
              <Trash2 size={13} />
              {confirmEmpty ? "Click again to empty" : "Empty Trash"}
            </button>
          ) : null}
          <label
            className="flex items-center gap-1.5 text-xs text-neutral-500"
            title={searching ? "Search results are sorted by relevance" : undefined}
          >
            Sort
            <select
              value={searching ? "relevance" : sort}
              disabled={searching}
              onChange={(e) => onSort(e.target.value as SortOrder)}
              className="rounded-md border border-neutral-200 bg-white px-2 py-1 text-xs text-neutral-800 disabled:opacity-60 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-200"
            >
              {searching && <option value="relevance">Relevance</option>}
              {SORT_ORDERS.map((s) => (
                <option key={s} value={s}>
                  {SORT_LABELS[s]}
                </option>
              ))}
            </select>
          </label>
          <div
            role="group"
            aria-label="Layout"
            className="inline-flex rounded-lg border border-neutral-200 p-0.5 dark:border-neutral-800"
          >
            {LAYOUTS.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                aria-label={label}
                title={label}
                aria-pressed={layout === id}
                onClick={() => onLayout(id)}
                className={`rounded-md p-1.5 ${
                  layout === id
                    ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-900"
                    : "text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                }`}
              >
                <Icon size={14} />
              </button>
            ))}
          </div>
        </div>
      </div>
      {showChips && (
        <div role="group" aria-label="Filter by type" className="flex flex-wrap gap-1.5">
          {ITEM_TYPES.filter((t) => !hiddenTypes.includes(t) || types.includes(t)).map((t) => {
            const on = types.includes(t);
            return (
              <button
                key={t}
                type="button"
                aria-pressed={on}
                onClick={() => toggle(t)}
                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  on
                    ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-900"
                    : "bg-neutral-100 text-neutral-700 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700"
                }`}
              >
                {TYPE_LABELS[t]}
              </button>
            );
          })}
          {types.length > 0 && (
            <button
              type="button"
              onClick={() => onTypes([])}
              className="rounded-full px-2 py-1 text-xs text-neutral-500 hover:text-neutral-900 dark:hover:text-white"
            >
              Clear
            </button>
          )}
        </div>
      )}
    </header>
  );
}
