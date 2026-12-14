import { Pencil, Trash2 } from "../../components/icons";
import { useState, type ReactNode } from "react";

import { SearchInput } from "../../components/SearchInput";
import { ShowMenu } from "../../components/ShowMenu";
import { PickerMenu } from "../../components/ui/PickerMenu";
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
  onSearchFocus: () => void;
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
  onSearchFocus,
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
          <SearchInput
            onFocus={onSearchFocus}
            value={search}
            onChange={onSearch}
            className="w-64 min-w-0 shrink"
          />
          <ShowMenu
            toolbar
            types={offered}
            value={types[0]}
            counts={typeCounts}
            onChange={(t) => onTypes(t ? [t] : [])}
          />
          {searching ? (
            // Search ranks by relevance, so there is nothing to pick: a label, not a control.
            <span
              role="status"
              aria-label="Sort: Relevance"
              title="Search results are sorted by relevance"
              className="flex h-9 shrink-0 items-center gap-1.5 px-2.5 text-xs font-medium text-ink-2"
            >
              <span className="font-normal text-ink-3">Sort</span>
              Relevance
            </span>
          ) : (
            <PickerMenu
              label="Sort"
              options={SORT_ORDERS.map((s) => ({ key: s, label: SORT_LABELS[s] }))}
              value={sort}
              onChange={onSort}
              triggerLabel={`Sort: ${SORT_LABELS[sort]}`}
              menuWidth="w-40"
              className="shrink-0"
              triggerClassName={(open) =>
                `flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium transition-[background-color,color,box-shadow] duration-150 ${
                  open ? "bg-raised text-ink shadow-raised" : "text-ink hover:bg-tray"
                }`
              }
            >
              <span className="font-normal text-ink-3">Sort</span>
              {SORT_LABELS[sort]}
            </PickerMenu>
          )}
        </div>
      </div>
    </header>
  );
}
