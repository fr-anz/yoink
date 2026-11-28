import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { flushSync } from "react-dom";

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  /** The selection changed: glide there. Otherwise the layout moved and the thumb follows exactly. */
  slide: boolean;
}

const same = (a: Box | null, b: Box | null) =>
  a === b || (!!a && !!b && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h);

/**
 * One indicator that slides to the `[data-active="true"]` descendant of a
 * container, so a selection change reads as movement from the old choice to
 * the new one. The container must be the indicator's positioning parent
 * (`relative`). It snaps into place on first render and animates later changes.
 *
 * It glides only when the selection changes; when layout moves the active row
 * (a resize), the thumb follows it exactly instead of gliding behind it.
 */
export function useIndicator<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const lastActive = useRef<Element | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [ready, setReady] = useState(false);

  const measure = useCallback(() => {
    const container = ref.current;
    if (!container) return;
    const active = container.querySelector<HTMLElement>("[data-active='true']");
    const slide = active !== lastActive.current;
    lastActive.current = active;
    let next: Box | null = null;
    if (active) {
      const c = container.getBoundingClientRect();
      const r = active.getBoundingClientRect();
      next = {
        x: r.left - c.left - container.clientLeft + container.scrollLeft,
        y: r.top - c.top - container.clientTop + container.scrollTop,
        w: r.width,
        h: r.height,
        slide,
      };
    }
    setBox((prev) => (same(prev, next) ? prev : next));
  }, []);

  // After every commit: the active child or its siblings may have moved.
  useLayoutEffect(measure);

  // Size changes without a React commit (fonts, window, sidebar width). Rendered
  // synchronously so the thumb moves in the same frame as its row.
  useLayoutEffect(() => {
    const container = ref.current;
    if (!container) return;
    const observer = new ResizeObserver(() => flushSync(measure));
    observer.observe(container);
    return () => observer.disconnect();
  }, [measure]);

  // Enable transitions only after the first placement has painted.
  useLayoutEffect(() => {
    if (!box || ready) return;
    const id = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(id);
  }, [box, ready]);

  const style: CSSProperties = box
    ? {
        width: box.w,
        height: box.h,
        transform: `translate(${box.x}px, ${box.y}px)`,
        transition:
          ready && box.slide
            ? "transform 240ms var(--ease-out-soft), width 240ms var(--ease-out-soft), height 240ms var(--ease-out-soft)"
            : "none",
      }
    : { opacity: 0 };

  return [ref, style] as const;
}
