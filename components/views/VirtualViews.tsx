import { useVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

import type { CategoryLayout, SavedItem } from "../../types/vault";
import type { CardContext } from "../cards/CardActions";
import { ItemCard } from "../cards/ItemCard";
import { imageRatio } from "../cards/ImageCard";
import { ItemRow } from "../cards/ItemRow";

const GAP = 14;
const PAD = 20;
const MIN_MASONRY_COL = 220;
const MIN_GRID_COL = 300;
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
      return Math.round(colWidth * imageRatio(item));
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

/** Virtualized Masonry: each card goes to the shortest column (lane). */
function MasonryView({ items, scrollRef, ctx, minColumnWidth = MIN_MASONRY_COL }: ViewProps) {
  const ref = useRef<HTMLDivElement>(null);
  const width = useElementWidth(ref);
  const lanes = columnsFor(width, minColumnWidth);
  const colWidth = width ? (width - GAP * (lanes - 1)) / lanes : minColumnWidth;
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) => (items[i] ? estimateHeight(items[i], colWidth) : 200),
    getItemKey: (i) => items[i]?.id ?? i,
    lanes,
    gap: GAP,
    paddingStart: PAD,
    paddingEnd: PAD,
    overscan: 6,
  });
  useEffect(() => virtualizer.measure(), [virtualizer, colWidth]);

  return (
    <div ref={ref} className="relative mx-5" style={{ height: virtualizer.getTotalSize() }}>
      {virtualizer.getVirtualItems().map((v) => {
        const item = items[v.index];
        if (!item) return null;
        return (
          <div
            key={v.key}
            ref={virtualizer.measureElement}
            data-index={v.index}
            className="absolute top-0"
            style={{
              width: colWidth,
              left: v.lane * (colWidth + GAP),
              transform: `translateY(${v.start}px)`,
            }}
          >
            <ItemCard item={item} ctx={ctx} />
          </div>
        );
      })}
    </div>
  );
}

/** Virtualized card grid: rows of equal-width columns, row heights measured. */
function GridView({ items, scrollRef, ctx, minColumnWidth = MIN_GRID_COL }: ViewProps) {
  const ref = useRef<HTMLDivElement>(null);
  const width = useElementWidth(ref);
  const cols = columnsFor(width, minColumnWidth);
  const rows = Math.ceil(items.length / cols);
  const virtualizer = useVirtualizer({
    count: rows,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 260,
    getItemKey: (i) => `${cols}:${items[i * cols]?.id ?? i}`,
    gap: GAP,
    paddingStart: PAD,
    paddingEnd: PAD,
    overscan: 3,
  });

  return (
    <div ref={ref} className="relative mx-5" style={{ height: virtualizer.getTotalSize() }}>
      {virtualizer.getVirtualItems().map((v) => (
        <div
          key={v.key}
          ref={virtualizer.measureElement}
          data-index={v.index}
          className="absolute top-0 grid w-full items-start"
          style={{
            gap: GAP,
            gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
            transform: `translateY(${v.start}px)`,
          }}
        >
          {items.slice(v.index * cols, v.index * cols + cols).map((item) => (
            <ItemCard key={item.id} item={item} ctx={ctx} />
          ))}
        </div>
      ))}
    </div>
  );
}

/** Virtualized compact list with fixed row height. */
function ListView({ items, scrollRef, ctx }: ViewProps) {
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    getItemKey: (i) => items[i]?.id ?? i,
    paddingStart: PAD / 2,
    paddingEnd: PAD,
    overscan: 10,
  });
  return (
    <div className="relative mx-3" style={{ height: virtualizer.getTotalSize() }}>
      {virtualizer.getVirtualItems().map((v) => {
        const item = items[v.index];
        if (!item) return null;
        return (
          <div
            key={v.key}
            className="absolute top-0 w-full py-0.5"
            style={{ height: ROW_HEIGHT, transform: `translateY(${v.start}px)` }}
          >
            <ItemRow item={item} ctx={ctx} />
          </div>
        );
      })}
    </div>
  );
}

export function LibraryCanvas({ layout, ...props }: ViewProps & { layout: CategoryLayout }) {
  if (layout === "list") return <ListView {...props} />;
  if (layout === "grid") return <GridView {...props} />;
  return <MasonryView {...props} />;
}
