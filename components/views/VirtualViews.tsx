import {
  memo,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";

import { diffIds, layoutMasonry, visibleRange } from "../../lib/masonry";
import type { SavedItem } from "../../types/vault";
import type { CardContext } from "../cards/CardActions";
import { ItemCard } from "../cards/ItemCard";
import { imageRatio } from "../../lib/display";
import { ItemRow } from "../cards/ItemRow";

const Card = memo(ItemCard);
const Row = memo(ItemRow);

const GAP = 14;
const PAD = 20;
const MIN_MASONRY_COL = 220;
const ROW_HEIGHT = 60;

/** Content-box width of an element, kept current with a ResizeObserver. */
function useElementWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.floor(entry.contentRect.width));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

const columnsFor = (width: number, min: number) =>
  Math.max(1, Math.floor((width + GAP) / (min + GAP)));

/** First-guess card height for Masonry; images are exact, others are measured after render. */
function estimateHeight(item: SavedItem, colWidth: number): number {
  switch (item.type) {
    case "image":
      return colWidth * imageRatio(item.imageMeta);
    case "post":
      return 160 + (item.postMeta?.attachmentHashes.length ? colWidth : 0);
    case "quote":
      return 200;
    default:
      return (item.thumbnailHash ? colWidth * 0.5625 : 0) + 100;
  }
}

interface ViewProps {
  items: readonly SavedItem[];
  scrollRef: RefObject<HTMLElement | null>;
  ctx: CardContext;
  /** Narrower columns for compact surfaces like the Side Panel. */
  minColumnWidth?: number;
}

const NO_SIZES: ReadonlyMap<string, number> = new Map();
const NONE: ReadonlySet<string> = new Set();
/** How long cards keep sliding after an edit (a little longer than the slide itself). */
const SLIDE_MS = 420;

/** Extra height rendered above and below the viewport, so fast scrolls do not show blanks. */
const OVERSCAN_PX = 800;
/** The render window moves in steps, so scrolling re-renders only when it crosses one. */
const WINDOW_STEP = 200;

/** The part of the canvas (in its own coordinates) that the scroller shows, stepped. */
function useRenderWindow(
  scrollRef: RefObject<HTMLElement | null>,
  canvasRef: RefObject<HTMLElement | null>,
) {
  const [win, setWin] = useState({ from: 0, to: 2000 });
  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    const canvas = canvasRef.current;
    if (!scroller || !canvas) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const offset = canvas.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
      const top = -offset;
      const from = Math.floor((top - OVERSCAN_PX) / WINDOW_STEP) * WINDOW_STEP;
      const to = Math.ceil((top + scroller.clientHeight + OVERSCAN_PX) / WINDOW_STEP) * WINDOW_STEP;
      setWin((w) => (w.from === from && w.to === to ? w : { from, to }));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    scroller.addEventListener("scroll", schedule, { passive: true });
    const observer = new ResizeObserver(schedule);
    observer.observe(scroller);
    return () => {
      cancelAnimationFrame(frame);
      scroller.removeEventListener("scroll", schedule);
      observer.disconnect();
    };
  }, [scrollRef, canvasRef]);
  return win;
}

/**
 * Virtualized Masonry. Card heights are measured and remembered by item id, and
 * placement is recomputed from them on every change (`layoutMasonry`), so
 * re-sorting, filtering or a new capture never leaves a gap in a column.
 */
function MasonryView({ items, scrollRef, ctx, minColumnWidth = MIN_MASONRY_COL }: ViewProps) {
  const ref = useRef<HTMLDivElement>(null);
  const width = useElementWidth(ref);
  const lanes = columnsFor(width, minColumnWidth);
  const colWidth = width ? (width - GAP * (lanes - 1)) / lanes : minColumnWidth;
  const win = useRenderWindow(scrollRef, ref);

  // Measured heights by item id. They only hold for the width they were measured at.
  const [measured, setMeasured] = useState({ width: colWidth, sizes: new Map<string, number>() });
  const sizes = measured.width === colWidth ? measured.sizes : NO_SIZES;
  // The width cards are rendered at; ResizeObserver reports after this commit.
  const renderedWidth = useRef(colWidth);
  useLayoutEffect(() => {
    renderedWidth.current = colWidth;
  }, [colWidth]);
  // Created on first use: card refs attach before this component's own effects run,
  // so an observer made in an effect would miss the first batch of cards. Each card
  // unobserves itself in its ref cleanup, so nothing outlives the view.
  const observer = useRef<ResizeObserver | null>(null);
  const measure = useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    const ro = (observer.current ??= new ResizeObserver((entries) => {
      const at = renderedWidth.current;
      setMeasured((prev) => {
        let next = at === prev.width ? prev.sizes : new Map<string, number>();
        for (const entry of entries) {
          const id = (entry.target as HTMLElement).dataset.id;
          const height = entry.borderBoxSize[0]?.blockSize ?? entry.contentRect.height;
          if (!id || !height || next.get(id) === height) continue;
          if (next === prev.sizes) next = new Map(prev.sizes);
          next.set(id, height);
        }
        return next === prev.sizes && at === prev.width ? prev : { width: at, sizes: next };
      });
    }));
    ro.observe(el);
    return () => ro.unobserve(el);
  }, []);

  // After a small edit (capture, move, trash, unpin in Pinned) the other cards slide to
  // their new places and new cards rise in. Re-filters and re-sorts redraw instead.
  const [prevItems, setPrevItems] = useState(items);
  const [motion, setMotion] = useState({ sliding: false, entering: NONE });
  if (prevItems !== items) {
    setPrevItems(items);
    const change = diffIds(prevItems, items);
    if (change.edit) setMotion({ sliding: true, entering: new Set(change.added) });
  }
  useLayoutEffect(() => {
    if (!motion.sliding) return;
    const timer = setTimeout(() => setMotion({ sliding: false, entering: NONE }), SLIDE_MS);
    return () => clearTimeout(timer);
  }, [motion]);

  const heights = useMemo(
    () => items.map((item) => sizes.get(item.id) ?? estimateHeight(item, colWidth)),
    [items, colWidth, sizes],
  );
  const layout = useMemo(() => layoutMasonry(heights, lanes, GAP), [heights, lanes]);
  const visible = visibleRange(
    layout.tops,
    heights,
    win.from - PAD,
    win.to - PAD,
    layout.maxHeight,
  );

  return (
    <div ref={ref} className="relative mx-5" style={{ height: layout.height + PAD * 2 }}>
      {visible.map((i) => {
        const item = items[i]!;
        return (
          <div
            key={item.id}
            ref={item.type === "image" ? undefined : measure}
            data-id={item.id}
            data-index={i}
            className="absolute top-0 left-0"
            style={{
              width: colWidth,
              transform: `translate(${layout.lanes[i]! * (colWidth + GAP)}px, ${PAD + layout.tops[i]!}px)`,
              transition: motion.sliding ? "transform 320ms var(--ease-out-soft)" : undefined,
            }}
          >
            {/* The rise runs on an inner box: the wrapper's transform is its position. */}
            <div className={motion.entering.has(item.id) ? "animate-rise" : undefined}>
              <Card item={item} ctx={ctx} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Virtualized compact list with fixed row height. */
function ListView({ items, scrollRef, ctx }: ViewProps) {
  const ref = useRef<HTMLDivElement>(null);
  const { from, to } = useRenderWindow(scrollRef, ref);
  const inset = PAD / 2;
  const first = Math.max(0, Math.floor((from - inset) / ROW_HEIGHT));
  const end = Math.max(first, Math.ceil((to - inset) / ROW_HEIGHT));
  return (
    <div
      ref={ref}
      className="relative mx-3"
      style={{ height: inset + items.length * ROW_HEIGHT + PAD }}
    >
      {items.slice(first, end).map((item, i) => (
        <div
          key={item.id}
          className="absolute top-0 w-full py-0.5"
          style={{
            height: ROW_HEIGHT,
            transform: `translateY(${inset + (first + i) * ROW_HEIGHT}px)`,
          }}
        >
          <Row item={item} ctx={ctx} />
        </div>
      ))}
    </div>
  );
}

/** Masonry of native cards (Dashboard, Side Panel images) or a compact list (Side Panel). */
export function LibraryCanvas({ layout, ...props }: ViewProps & { layout: "masonry" | "list" }) {
  return layout === "list" ? <ListView {...props} /> : <MasonryView {...props} />;
}
