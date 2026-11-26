import { Loader2, Undo2, X } from "lucide-react";

import type { Status } from "../hooks/useCapture";

const TONES = {
  busy: "border-neutral-300 dark:border-neutral-700",
  ok: "border-green-600",
  info: "border-blue-500",
  error: "border-red-600",
};

export function StatusBar({
  status,
  onUndo,
  onDismiss,
  className = "",
}: {
  status: Status;
  onUndo: (id: string) => void;
  onDismiss: () => void;
  className?: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex items-center gap-2 rounded-lg border-l-4 bg-neutral-50 py-1.5 pr-1.5 pl-3 text-xs shadow-sm dark:bg-neutral-900 ${TONES[status.tone]} ${className}`}
    >
      {status.tone === "busy" && <Loader2 size={14} className="animate-spin" />}
      <span className="min-w-0 flex-1">{status.text}</span>
      {status.undoItemId && (
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded px-2 py-1 font-semibold text-blue-600 hover:bg-neutral-200 dark:text-blue-400 dark:hover:bg-neutral-800"
          onClick={() => onUndo(status.undoItemId!)}
        >
          <Undo2 size={12} /> Undo
        </button>
      )}
      <button
        type="button"
        aria-label="Dismiss"
        className="rounded p-1 text-neutral-500 hover:bg-neutral-200 dark:hover:bg-neutral-800"
        onClick={onDismiss}
      >
        <X size={12} />
      </button>
    </div>
  );
}
