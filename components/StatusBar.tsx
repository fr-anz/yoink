import { CircleAlert, CircleCheck, Info, Loader2, Undo2, X } from "./icons";

import { leaving as leavingStyle } from "./ui/styles";
import type { Status } from "../hooks/useCapture";

/** Tone is carried by a shape and a colour together, so it reads without colour vision. */
const TONE_ICONS = {
  busy: <Loader2 size={16} className="animate-spin text-ink-3" />,
  ok: <CircleCheck size={16} className="text-emerald-600 dark:text-emerald-400" />,
  info: <Info size={16} className="text-ink-3" />,
  error: <CircleAlert size={16} className="text-red-600 dark:text-red-400" />,
};

export function StatusBar({
  status,
  onUndo,
  onDismiss,
  leaving = false,
  className = "",
}: {
  status: Status;
  /** Set while `usePresence` keeps it mounted to play its exit. */
  leaving?: boolean;
  onUndo: (id: string) => void;
  onDismiss: () => void;
  className?: string;
}) {
  return (
    // One node for every status: a new one updates it in place instead of remounting, so
    // quick successive saves never restart the entrance (transitions retarget, keyframes don't).
    <div
      role="status"
      aria-live="polite"
      data-leaving={leaving || undefined}
      className={`flex items-center gap-2.5 rounded-2xl bg-raised py-1.5 pr-1.5 pl-3 text-[13px] text-ink shadow-float transition-[opacity,translate] duration-400 ease-[ease] starting:translate-y-2.5 starting:opacity-0 ${leavingStyle} ${className}`}
    >
      <span className="shrink-0">{TONE_ICONS[status.tone]}</span>
      <span className="min-w-0 flex-1 py-1">{status.text}</span>
      {status.undoItemId && (
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 font-semibold text-ink transition-colors hover:bg-tray"
          onClick={() => onUndo(status.undoItemId!)}
        >
          <Undo2 size={13} /> Undo
        </button>
      )}
      <button
        type="button"
        aria-label="Dismiss"
        className="rounded-lg p-1.5 text-ink-3 transition-colors hover:bg-tray hover:text-ink"
        onClick={onDismiss}
      >
        <X size={13} />
      </button>
    </div>
  );
}
