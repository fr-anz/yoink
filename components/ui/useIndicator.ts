import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties } from "react";

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const same = (a: Box | null, b: Box | null) =>
  a === b || (!!a && !!b && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h);

/**
 * One indicator that slides to the `[data-active="true"]` descendant of a
 * container, so a selection change reads as movement from the old choice to
 * the new one. The container must be the indicator's positioning parent
 * (`relative`). It snaps into place on first render and animates later changes.
 */
export function useIndicator<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [animate, setAnimate] = useState(false);

  const measure = useCallback(() => {
    const container = ref.current;
    if (!container) return;
    const active = container.querySelector<HTMLElement>("[data-active='true']");
    let next: Box | null = null;
    if (active) {
      const c = container.getBoundingClientRect();
      const r = active.getBoundingClientRect();
      next = {
        x: r.left - c.left - container.clientLeft + container.scrollLeft,
        y: r.top - c.top - container.clientTop + container.scrollTop,
        w: r.width,
        h: r.height,
      };
    }
    setBox((prev) => (same(prev, next) ? prev : next));
  }, []);

  // After every commit: the active child or its siblings may have moved.
  useLayoutEffect(measure);

  // Resizes that happen without a React commit (fonts, window, sidebar width).
  useLayoutEffect(() => {
    const container = ref.current;
    if (!container) return;
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  }, [measure]);

  // Enable transitions only after the first placement has painted.
  useLayoutEffect(() => {
    if (!box || animate) return;
    const id = requestAnimationFrame(() => setAnimate(true));
    return () => cancelAnimationFrame(id);
  }, [box, animate]);

  const style: CSSProperties = box
    ? {
        width: box.w,
        height: box.h,
        transform: `translate(${box.x}px, ${box.y}px)`,
        transition: animate
          ? "transform 320ms var(--ease-spring), width 320ms var(--ease-spring), height 320ms var(--ease-spring)"
          : "none",
      }
    : { opacity: 0 };

  return [ref, style] as const;
}
