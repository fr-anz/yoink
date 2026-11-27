import type { IconComponent } from "../icons";
import type { ReactNode } from "react";

import { useIndicator } from "./useIndicator";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: IconComponent;
  /** Show only the icon; the label stays as the accessible name and tooltip. */
  iconOnly?: boolean;
  /** Extra content before the label (e.g. a category emoji); hidden from assistive tech. */
  prefix?: ReactNode;
}

/**
 * Single choice in a recessed tray. The raised thumb slides to the chosen
 * option. `radio` exposes a radiogroup; `toggle` exposes pressed buttons
 * (for view switches whose options read as buttons).
 */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  mode = "radio",
  disabled = false,
  size = "sm",
  className = "",
}: {
  label: string;
  value: T;
  options: ReadonlyArray<SegmentedOption<T>>;
  onChange: (value: T) => void;
  mode?: "radio" | "toggle";
  disabled?: boolean;
  size?: "sm" | "md";
  className?: string;
}) {
  const [ref, style] = useIndicator<HTMLDivElement>();
  const radio = mode === "radio";
  return (
    <div
      ref={ref}
      role={radio ? "radiogroup" : "group"}
      aria-label={label}
      aria-disabled={disabled || undefined}
      className={`relative inline-flex shrink-0 items-center rounded-xl bg-tray p-[3px] shadow-inset ${
        disabled ? "pointer-events-none opacity-45" : ""
      } ${className}`}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute top-0 left-0 rounded-[9px] bg-raised shadow-raised"
        style={style}
      />
      {options.map(({ value: v, label: text, icon: Icon, iconOnly, prefix }) => {
        const active = v === value;
        return (
          <button
            key={v}
            type="button"
            role={radio ? "radio" : undefined}
            aria-checked={radio ? active : undefined}
            aria-pressed={radio ? undefined : active}
            aria-label={iconOnly ? text : undefined}
            title={iconOnly ? text : undefined}
            disabled={disabled}
            data-active={active}
            onClick={() => onChange(v)}
            className={`relative inline-flex shrink-0 items-center justify-center gap-1.5 rounded-[9px] font-medium whitespace-nowrap transition-colors duration-150 ${
              size === "md"
                ? `h-8 text-[13px] ${iconOnly ? "w-8" : "px-3.5"}`
                : `h-7 text-xs ${iconOnly ? "w-7" : "px-2.5"}`
            } ${active ? "text-ink" : "text-ink-2 hover:text-ink"}`}
          >
            {prefix && <span aria-hidden>{prefix}</span>}
            {Icon && <Icon size={14} strokeWidth={active ? 2.25 : 2} />}
            {!iconOnly && text}
          </button>
        );
      })}
    </div>
  );
}
