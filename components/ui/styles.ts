/**
 * Class recipes shared by every extension page. One recipe per job:
 * - `primary` (ink) is the single committing action in a surface.
 * - `secondary` sits in a recessed tray tone; `raised` is for buttons placed on a tray;
 *   `ghost` has no shape until hovered.
 * - `danger` is reserved for destructive actions and stays quiet until hovered.
 *
 * Recipes take options instead of being extended with conflicting utilities: two classes
 * that set the same property resolve by stylesheet order, not by their order in the string.
 */
const BUTTON_BASE =
  "inline-flex shrink-0 items-center gap-1.5 font-medium whitespace-nowrap transition-[background-color,color,opacity,transform,box-shadow] duration-150 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40";

const BUTTON_VARIANTS = {
  primary: "bg-ink text-on-ink shadow-raised hover:opacity-90",
  secondary: "bg-tray text-ink hover:bg-tray-strong",
  raised: "bg-raised text-ink shadow-raised hover:shadow-lift",
  ghost: "text-ink-2 hover:bg-tray hover:text-ink",
  danger: "text-red-600 hover:bg-red-500/10 dark:text-red-400",
} as const;

const BUTTON_SIZES = {
  sm: "h-8 rounded-[10px] px-3 text-xs",
  md: "h-9 rounded-xl px-4 text-sm",
  icon: "size-8 rounded-[10px]",
} as const;

export function button(
  variant: keyof typeof BUTTON_VARIANTS = "secondary",
  size: keyof typeof BUTTON_SIZES = "sm",
  align: "center" | "start" = "center",
) {
  return `${BUTTON_BASE} ${BUTTON_VARIANTS[variant]} ${BUTTON_SIZES[size]} ${
    align === "start" ? "justify-start" : "justify-center"
  }`;
}

const FIELD_BASE =
  "text-ink outline-none transition-[background-color,box-shadow] duration-150 placeholder:text-ink-3 focus:bg-raised focus:shadow-raised focus-visible:outline-none";

const FIELD_SIZES = {
  sm: "h-8 rounded-[10px] px-2.5 text-xs",
  md: "h-9 rounded-xl px-3 text-sm",
  /** Multi-line text (no fixed height). */
  area: "rounded-xl px-3 py-2 text-sm",
} as const;

/** Fields are recessed wells; on a tray they are raised instead, so they still stand out. */
const FIELD_SURFACES = {
  tray: "bg-tray shadow-inset",
  raised: "bg-raised shadow-raised",
} as const;

/** Editable field; focus lifts it onto a raised surface. */
export function field(
  size: keyof typeof FIELD_SIZES = "md",
  surface: keyof typeof FIELD_SURFACES = "tray",
) {
  return `${FIELD_BASE} ${FIELD_SIZES[size]} ${FIELD_SURFACES[surface]}`;
}

/** Native select drawn like a field, with room for the chevron. */
export const selectField = (
  size: keyof typeof FIELD_SIZES = "md",
  surface: keyof typeof FIELD_SURFACES = "tray",
) => `${field(size, surface)} select cursor-pointer pr-8`;

/**
 * Exit for floating bars and toasts kept mounted by `usePresence`: set `data-leaving`
 * and include `opacity` and `translate` in the element's transition. Quick and plain.
 */
export const leaving =
  "data-leaving:pointer-events-none data-leaving:translate-y-2 data-leaving:opacity-0 data-leaving:duration-150 data-leaving:ease-out-soft";

/** Floating menus and popovers. */
export const popover = "rounded-xl bg-raised p-1 text-sm text-ink shadow-float animate-menu";

export const menuItem =
  "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-tray";

/** Background tint for a category's identity colour (icon tiles, chips). */
export const tint = (color: string | undefined, amount = 18) =>
  `color-mix(in oklab, ${color || "#8e8e93"} ${amount}%, transparent)`;
