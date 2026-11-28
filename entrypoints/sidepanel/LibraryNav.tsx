import { LayoutGrid } from "../../components/icons";

import { CategoryGlyph } from "../../components/cards/CardActions";
import { ShowMenu } from "../../components/ShowMenu";
import { PickerMenu, type PickerOption } from "../../components/ui/PickerMenu";
import type { LibraryCounts, LibraryView } from "../../lib/library";
import type { ItemType, UserCategory } from "../../types/vault";

const ALL: LibraryView = { kind: "smart", id: "all" };

/**
 * Where you are, and the type filter, in one recessed bar of two pickers: the
 * collection (All or one collection) and Show (Everything or one type).
 */
export function LibraryNav({
  view,
  filter,
  onView,
  onFilter,
  counts,
  typeCounts,
  categories,
  types,
}: {
  view: LibraryView;
  filter: readonly ItemType[];
  onView: (view: LibraryView) => void;
  onFilter: (filter: ItemType[]) => void;
  counts: LibraryCounts;
  typeCounts: Readonly<Record<ItemType, number>>;
  categories: readonly UserCategory[];
  /** Types the panel offers (Settings can hide some). */
  types: readonly ItemType[];
}) {
  const here = view.kind === "category" ? categories.find((c) => c.id === view.id) : undefined;
  const total = here ? (counts.categories[here.id] ?? 0) : counts.smart.all;

  const location = (
    <>
      {here ? (
        <CategoryGlyph category={here} />
      ) : (
        <span className="flex w-5 justify-center text-ink-3">
          <LayoutGrid size={14} aria-hidden />
        </span>
      )}
      <span dir="auto" className="min-w-0 flex-1 truncate text-left">
        {here?.name ?? "All"}
      </span>
      {total > 0 && (
        <span className="text-2xs font-normal text-ink-3 tabular-nums">
          {total.toLocaleString()}
        </span>
      )}
    </>
  );

  const options: Array<PickerOption<string>> = [
    { key: "all", label: "All", icon: <LayoutGrid size={14} />, count: counts.smart.all },
    ...categories.map((c) => ({
      key: c.id,
      label: c.name,
      icon: <CategoryGlyph category={c} />,
      count: counts.categories[c.id] ?? 0,
    })),
  ];

  return (
    <nav
      aria-label="Library"
      className="relative z-20 mx-3 mt-3 flex shrink-0 items-center gap-0.5 rounded-xl bg-tray p-[3px] shadow-inset"
    >
      {/* With no collections the picker would only offer "All": it is just a label then. */}
      {categories.length ? (
        <PickerMenu
          label="Collections"
          options={options}
          value={here?.id ?? "all"}
          onChange={(key) => onView(key === "all" ? ALL : { kind: "category", id: key })}
          triggerLabel={`Collection: ${here?.name ?? "All"}`}
          align="left"
          menuWidth="w-64"
          className="min-w-0 flex-1"
          triggerClassName={(open) =>
            `flex h-8 w-full min-w-0 items-center gap-2 rounded-[9px] bg-raised px-2 text-xs font-medium text-ink shadow-raised transition-shadow duration-150 ${
              open ? "shadow-lift" : "hover:shadow-lift"
            }`
          }
        >
          {location}
        </PickerMenu>
      ) : (
        <p className="flex h-8 min-w-0 flex-1 items-center gap-2 px-2 text-xs font-medium text-ink">
          {location}
        </p>
      )}
      <ShowMenu
        types={types}
        value={filter[0]}
        counts={typeCounts}
        onChange={(t) => onFilter(t ? [t] : [])}
      />
    </nav>
  );
}
