import { ListFilter } from "./icons";

import { TYPE_ICONS } from "./itemMeta";
import { PickerMenu, type PickerOption } from "./ui/PickerMenu";
import { TYPE_LABELS } from "../lib/labels";
import type { ItemType } from "../types/vault";

type Key = ItemType | "everything";

/**
 * "Show": the type filter as a dropdown, one type at a time (or everything). The
 * trigger names the pick, in ink while it narrows the view. `toolbar` draws it
 * like the Sort control next to it ("Show Everything ▾"); the default is the
 * compact Side Panel button with an icon.
 */
export function ShowMenu({
  types,
  value,
  counts,
  onChange,
  toolbar = false,
}: {
  /** Types offered (hidden types are left out unless picked). */
  types: readonly ItemType[];
  /** The picked type; `undefined` shows every type. */
  value: ItemType | undefined;
  /** Items per type in the open folder (and search), before the filter applies. */
  counts: Readonly<Record<ItemType, number>>;
  onChange: (type: ItemType | undefined) => void;
  toolbar?: boolean;
}) {
  const Icon = value ? TYPE_ICONS[value] : ListFilter;
  const options: Array<PickerOption<Key>> = [
    {
      key: "everything",
      label: "Everything",
      icon: <ListFilter size={15} />,
      count: types.reduce((n, t) => n + counts[t], 0),
    },
    ...types.map((t) => {
      const TypeIcon = TYPE_ICONS[t];
      return { key: t, label: TYPE_LABELS[t], icon: <TypeIcon size={15} />, count: counts[t] };
    }),
  ];
  return (
    <PickerMenu
      label="Show"
      options={options}
      value={value ?? "everything"}
      onChange={(k) => onChange(k === "everything" ? undefined : k)}
      triggerLabel={`Show: ${value ? TYPE_LABELS[value] : "Everything"}`}
      className="shrink-0"
      triggerClassName={(open) =>
        `flex items-center gap-1.5 text-xs font-medium transition-[background-color,color,box-shadow] duration-150 ${
          toolbar ? "h-9 rounded-xl px-2.5" : "h-8 rounded-[9px] px-2.5"
        } ${
          value
            ? "bg-ink text-on-ink shadow-raised"
            : open
              ? "bg-raised text-ink shadow-raised"
              : toolbar
                ? "text-ink hover:bg-tray"
                : "text-ink-2 hover:bg-tray-strong hover:text-ink"
        }`
      }
    >
      {toolbar ? (
        <span className={`font-normal ${value ? "opacity-60" : "text-ink-3"}`}>Show</span>
      ) : (
        <Icon size={14} aria-hidden />
      )}
      {toolbar && value && <Icon size={13} aria-hidden />}
      {value ? TYPE_LABELS[value] : "Everything"}
    </PickerMenu>
  );
}
