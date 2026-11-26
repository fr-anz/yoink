import { LayoutGrid, LayoutList, Pencil, Rows3, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";

import { SearchInput } from "../../components/SearchInput";
import { Segmented } from "../../components/ui/Segmented";
import { button } from "../../components/ui/styles";
import { TYPE_LABELS } from "../../lib/labels";
import { SORT_ORDERS, type SortOrder } from "../../lib/library";
import { ITEM_TYPES, type CategoryLayout, type ItemType } from "../../types/vault";

const SORT_LABELS: Record<SortOrder, string> = {
  newest: "Newest",
  oldest: "Oldest",
  title: "Title",
};

const LAYOUTS = [
  { value: "masonry", label: "Masonry", icon: LayoutGrid, iconOnly: true },
  { value: "grid", label: "Grid", icon: Rows3, iconOnly: true },
  { value: "list", label: "List", icon: LayoutList, iconOnly: true },
] as const;

interface Props {
  title: ReactNode;
  count: number | undefined;
  search: string;
  onSearch: (search: string) => void;
  /** Results are ranked by relevance, so the sort order does not apply. */
  searching: boolean;
  /** Items per type in this view before the chips apply; chips only exist for types present. */
  typeCounts: Readonly<Record<ItemType, number>>;
  /** Type chips only exist where they can narrow the view (not inside a single-type view). */
  showChips: boolean;
  types: readonly ItemType[];
  onTypes: (types: ItemType[]) => void;
  sort: SortOrder;
  onSort: (sort: SortOrder) => void;
  layout: CategoryLayout;
  onLayout: (layout: CategoryLayout) => void;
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
  typeCounts,
  showChips,
  types,
  onTypes,
  sort,
  onSort,
  layout,
  onLayout,
  onEditCategory,
  onEmptyTrash,
  scrolled,
}: Props) {
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const toggle = (t: ItemType) =>
    onTypes(types.includes(t) ? types.filter((x) => x !== t) : [...types, t]);
  // A chip that matches nothing, or the only type present, would not change the result.
  const chipTypes = ITEM_TYPES.filter((t) => typeCounts[t] > 0 || types.includes(t));
  const chips = showChips && (chipTypes.length > 1 || types.length > 0);

  return (
    <header
      className={`relative z-10 flex flex-col gap-3 px-5 pt-4 pb-3 transition-shadow duration-200 ${
        scrolled ? "shadow-[0_1px_0_var(--line),0_8px_16px_-12px_rgb(0_0_0/0.15)]" : ""
      }`}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="flex min-w-0 items-center gap-2.5 text-[17px] font-semibold tracking-tight">
          {title}
        </h2>
        {count !== undefined && <span className="text-sm text-ink-3 tabular-nums">{count}</span>}
        {onEditCategory && (
          <button type="button" onClick={onEditCategory} className={button("ghost", "sm")}>
            <Pencil size={12} /> Edit
          </button>
        )}
        <div className="ml-auto flex items-center gap-2">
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
          <SearchInput value={search} onChange={onSearch} className="w-64" />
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
          <Segmented
            label="Layout"
            mode="toggle"
            size="md"
            value={layout}
            options={LAYOUTS}
            onChange={onLayout}
          />
        </div>
      </div>
      {chips && (
        <div
          role="group"
          aria-label="Filter by type"
          className="flex flex-wrap items-center gap-1.5"
        >
          {chipTypes.map((t) => {
            const on = types.includes(t);
            return (
              <button
                key={t}
                type="button"
                aria-pressed={on}
                onClick={() => toggle(t)}
                className={`inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-[background-color,color,transform] duration-150 active:scale-95 ${
                  on
                    ? "bg-ink text-on-ink shadow-raised"
                    : "bg-tray text-ink-2 hover:bg-tray-strong hover:text-ink"
                }`}
              >
                {TYPE_LABELS[t]}
                <span aria-hidden className="tabular-nums opacity-55">
                  {typeCounts[t]}
                </span>
              </button>
            );
          })}
          {types.length > 0 && (
            <button type="button" onClick={() => onTypes([])} className={button("ghost", "sm")}>
              Clear
            </button>
          )}
        </div>
      )}
    </header>
  );
}
