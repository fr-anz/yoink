import { Pencil, Trash2 } from "../../components/icons";
import { useState, type ReactNode } from "react";

import { SearchInput } from "../../components/SearchInput";
import { ShowMenu } from "../../components/ShowMenu";
import { button } from "../../components/ui/styles";
import { SORT_ORDERS, type SortOrder } from "../../lib/library";
import type { ItemType } from "../../types/vault";

const SORT_LABELS: Record<SortOrder, string> = {
  newest: "Newest",
  oldest: "Oldest",
  title: "Title",
};

interface Props {
  title: ReactNode;
  count: number | undefined;
  search: string;
  onSearch: (search: string) => void;
  /** Results are ranked by relevance, so the sort order does not apply. */
  searching: boolean;
  /** "Show": the type filter (empty shows everything; one type at a time). */
  types: readonly ItemType[];
  onTypes: (types: ItemType[]) => void;
  /** Types the Show menu offers (Settings can hide some). */
  offered: readonly ItemType[];
  /** Items per type in this view (and search), before the filter applies. */
  typeCounts: Readonly<Record<ItemType, number>>;
  sort: SortOrder;
  onSort: (sort: SortOrder) => void;
  onEditCategory?: () => void;
  onEmptyTrash?: () => Promise<void>;
  /** The canvas below is scrolled: a hairline separates it from the header. */
  scrolled: boolean;
}

export function TopBar({
  title,
  count,
  search,
  onSearch,
  searching,
  types,
  onTypes,
  offered,
  typeCounts,
  sort,
  onSort,
  onEditCategory,
  onEmptyTrash,
  scrolled,
}: Props) {
  const [confirmEmpty, setConfirmEmpty] = useState(false);

  return (
    <header
      className={`relative z-10 flex flex-col gap-3 px-5 pt-4 pb-3 transition-shadow duration-200 ${
        scrolled ? "shadow-[0_1px_0_var(--line),0_8px_16px_-12px_rgb(0_0_0/0.15)]" : ""
      }`}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="flex min-w-0 items-center gap-2.5 text-[1.0625rem] font-semibold tracking-tight">
          {title}
        </h2>
        {!!count && (
          <span className="text-sm text-ink-3 tabular-nums">{count.toLocaleString()}</span>
        )}
        {onEditCategory && (
          <button type="button" onClick={onEditCategory} className={button("ghost", "sm")}>
            <Pencil size={12} /> Edit
          </button>
        )}
        {/* Wraps instead of pushing Sort past the edge in a narrow window (or at 200% zoom). */}
        <div className="ml-auto flex max-w-full min-w-0 flex-wrap items-center justify-end gap-2">
          {onEmptyTrash && count ? (
            <button
              type="button"
              onClick={() => {
                if (!confirmEmpty) return setConfirmEmpty(true);
                setConfirmEmpty(false);
                void onEmptyTrash();
              }}
              onBlur={() => setConfirmEmpty(false)}
              className={`${button("danger", "sm")} ${confirmEmpty ? "bg-red-500/10" : ""}`}
            >
              <Trash2 size={13} />
              {confirmEmpty ? "Click again to empty" : "Empty Trash"}
            </button>
          ) : null}
          <SearchInput value={search} onChange={onSearch} className="w-64 min-w-0 shrink" />
          <ShowMenu
            toolbar
            types={offered}
            value={types[0]}
            counts={typeCounts}
            onChange={(t) => onTypes(t ? [t] : [])}
          />
          <label
            className="flex h-9 items-center gap-1 rounded-xl pl-2 text-xs text-ink-3 transition-colors hover:bg-tray"
            title={searching ? "Search results are sorted by relevance" : undefined}
          >
            Sort
            <select
              value={searching ? "relevance" : sort}
              disabled={searching}
              onChange={(e) => onSort(e.target.value as SortOrder)}
              className="select h-9 cursor-pointer bg-transparent pl-0.5 text-xs font-medium text-ink outline-none disabled:cursor-default disabled:text-ink-2"
            >
              {searching && <option value="relevance">Relevance</option>}
              {SORT_ORDERS.map((s) => (
                <option key={s} value={s}>
                  {SORT_LABELS[s]}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
    </header>
  );
}
