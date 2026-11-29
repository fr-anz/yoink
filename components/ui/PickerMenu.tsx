import { Check, ChevronDown } from "../icons";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { menuItem, popover } from "./styles";

export interface PickerOption<K extends string> {
  key: K;
  label: string;
  /** Leave out on every option for a plain list (Sort). */
  icon?: ReactNode;
  /** Shown when above zero; an option with nothing in it is dimmed. */
  count?: number;
}

/**
 * A single-choice dropdown: the trigger names the current pick, the menu lists
 * every option with a check on the picked one. Picking closes the menu and returns
 * focus to the trigger; arrow keys move through options, Escape or a click outside
 * closes it. Used by Show (types), Sort and the Side Panel's collection picker.
 */
export function PickerMenu<K extends string>({
  label,
  options,
  value,
  onChange,
  triggerLabel,
  triggerClassName,
  children,
  align = "right",
  className = "",
  menuWidth = "w-52",
}: {
  /** Names the menu ("Show", "Collections"). */
  label: string;
  options: ReadonlyArray<PickerOption<K>>;
  value: K;
  onChange: (key: K) => void;
  /** Accessible name of the trigger, e.g. "Show: Images". */
  triggerLabel: string;
  /** The trigger's look; it knows whether the menu is open. */
  triggerClassName: (open: boolean) => string;
  /** The trigger's content; the chevron is added after it. */
  children: ReactNode;
  /** Which trigger edge the menu lines up with. */
  align?: "left" | "right";
  className?: string;
  menuWidth?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const items = menu.current?.querySelectorAll<HTMLElement>("[role=menuitemradio]");
    (menu.current?.querySelector<HTMLElement>("[aria-checked=true]") ?? items?.[0])?.focus();
    const close = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close, true);
    return () => document.removeEventListener("pointerdown", close, true);
  }, [open]);

  const dismiss = () => {
    setOpen(false);
    trigger.current?.focus();
  };

  const onMenuKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape" || e.key === "Tab") {
      if (e.key === "Escape") e.preventDefault();
      return dismiss();
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = [...e.currentTarget.querySelectorAll<HTMLElement>("[role=menuitemradio]")];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const step = e.key === "ArrowDown" ? 1 : -1;
    items[(at + step + items.length) % items.length]?.focus();
  };

  return (
    <div ref={ref} className={`relative ${className}`}>
      <button
        ref={trigger}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={triggerLabel}
        onClick={() => setOpen((o) => !o)}
        className={triggerClassName(open)}
      >
        {children}
        <ChevronDown
          size={12}
          aria-hidden
          className={`shrink-0 opacity-60 transition-transform duration-200 ease-out-soft ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <div
          ref={menu}
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKey}
          className={`absolute top-10 z-30 max-h-80 overflow-y-auto ${menuWidth} ${
            align === "left" ? "left-0 origin-top-left" : "right-0 origin-top-right"
          } ${popover}`}
        >
          {options.map((o) => {
            const on = o.key === value;
            return (
              <button
                key={o.key}
                type="button"
                role="menuitemradio"
                aria-checked={on}
                onClick={() => {
                  onChange(o.key);
                  dismiss();
                }}
                className={`${menuItem} ${on ? "font-medium" : o.count === 0 ? "text-ink-3" : ""}`}
              >
                {o.icon !== undefined && (
                  <span
                    aria-hidden
                    className={`flex w-5 shrink-0 justify-center ${on ? "text-ink" : "text-ink-3"}`}
                  >
                    {o.icon}
                  </span>
                )}
                <span dir="auto" className="min-w-0 flex-1 truncate">
                  {o.label}
                </span>
                {!!o.count && (
                  <span className="text-xs text-ink-3 tabular-nums">
                    {o.count.toLocaleString()}
                  </span>
                )}
                <span className="flex w-3.5 shrink-0 justify-center text-ink">
                  {on && <Check size={14} aria-hidden className="animate-pop" />}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
