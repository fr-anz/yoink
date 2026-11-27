import type { IconComponent } from "../icons";
import type { ReactNode } from "react";

/** Centered explanation for an empty view: what is missing and the one thing to do next. */
export function EmptyState({
  icon: Icon,
  title,
  children,
  compact = false,
}: {
  icon: IconComponent;
  title?: string;
  children?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div
      className={`flex animate-fade flex-col items-center gap-3 px-6 text-center ${
        compact ? "py-12" : "py-24"
      }`}
    >
      <span className="flex size-12 items-center justify-center rounded-2xl bg-tray text-ink-3 shadow-inset">
        <Icon size={20} />
      </span>
      <div className="flex max-w-xs flex-col items-center gap-1.5 text-sm text-ink-2">
        {title && <p className="font-medium text-ink">{title}</p>}
        {children}
      </div>
    </div>
  );
}
