import { useEffect, useState } from "react";

/** How long a floating bar or toast takes to leave (quick and plain, see AGENTS.md → Motion). */
export const EXIT_MS = 150;

/**
 * Keep the last shown value mounted for `exitMs` after `value` goes away, so the
 * element can play its exit before it unmounts. A new value during the exit
 * cancels it. `value` must be referentially stable (state or memoized).
 */
export function usePresence<T>(value: T | null | undefined | false, exitMs = EXIT_MS) {
  const live = value || null;
  const [kept, setKept] = useState<T | null>(live);
  if (live && live !== kept) setKept(live);

  useEffect(() => {
    if (live || kept === null) return;
    const timer = setTimeout(() => setKept(null), exitMs);
    return () => clearTimeout(timer);
  }, [live, kept, exitMs]);

  return { shown: live ?? kept, leaving: !live && kept !== null };
}
