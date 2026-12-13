import { Search, X } from "./icons";
import { useEffect, useRef } from "react";

import { field } from "./ui/styles";

const isEditable = (target: EventTarget | null) =>
  target instanceof Element &&
  Boolean(target.closest("input, textarea, select, [contenteditable]"));

/** Search box. `/` focuses it from anywhere on the page; Escape clears it. */
export function SearchInput({
  value,
  onChange,
  onFocus,
  label = "Search library",
  className = "",
}: {
  value: string;
  onChange: (value: string) => void;
  onFocus?: () => void;
  /** Accessible name: what the box searches. */
  label?: string;
  className?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || isEditable(e.target)) return;
      // Leave the shortcut to an open modal (it owns the keyboard).
      if (document.querySelector("[aria-modal='true']")) return;
      e.preventDefault();
      ref.current?.focus();
      ref.current?.select();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className={`relative ${className}`}>
      <Search
        size={14}
        className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-3"
      />
      <input
        ref={ref}
        type="search"
        onFocus={onFocus}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Escape" || !value) return;
          e.preventDefault();
          e.stopPropagation();
          onChange("");
        }}
        placeholder="Search"
        aria-label={label}
        aria-keyshortcuts="/"
        spellCheck={false}
        className={`${field()} w-full pr-8 pl-9 [&::-webkit-search-cancel-button]:hidden`}
      />
      {value ? (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            onChange("");
            ref.current?.focus();
          }}
          className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded-lg p-1 text-ink-3 transition-colors hover:bg-tray hover:text-ink"
        >
          <X size={14} />
        </button>
      ) : (
        <kbd className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded-md bg-raised px-1.5 py-px font-sans text-3xs text-ink-3 shadow-raised">
          /
        </kbd>
      )}
    </div>
  );
}
