/**
 * Geometry for zooming an image in place and panning it by drag (the item viewer).
 * Pure: boxes are plain numbers, so it is tested without a DOM.
 */

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Range {
  min: number;
  max: number;
}

/** Zooms below this gain are not worth it: such images zoom to `MIN_ZOOM` instead. */
const MIN_GAIN = 1.25;
export const MIN_ZOOM = 2;
export const MAX_ZOOM = 8;

/** Scale that shows the image at full resolution, within [MIN_ZOOM, MAX_ZOOM]. */
export function zoomScale(naturalWidth: number, shownWidth: number): number {
  const gain = shownWidth > 0 ? naturalWidth / shownWidth : 0;
  if (!(gain >= MIN_GAIN)) return MIN_ZOOM;
  return Math.min(Math.max(gain, MIN_ZOOM), MAX_ZOOM);
}

/**
 * Translation range on one axis for an element at `start` with length `size`, scaled
 * by `scale` around `origin` (element-local), inside a viewport at `viewStart` with
 * length `viewSize`. A scaled image larger than the viewport may move until an edge
 * meets the viewport's edge; a smaller one stays centred (a single value).
 */
export function axisRange(
  start: number,
  size: number,
  origin: number,
  scale: number,
  viewStart: number,
  viewSize: number,
): Range {
  const scaledStart = start + origin - scale * origin;
  const scaledSize = scale * size;
  if (scaledSize <= viewSize) {
    const centred = viewStart + (viewSize - scaledSize) / 2 - scaledStart;
    return { min: centred, max: centred };
  }
  return {
    min: viewStart + viewSize - scaledSize - scaledStart,
    max: viewStart - scaledStart,
  };
}

/** Pan ranges on both axes (see `axisRange`). */
export function panBounds(
  image: Box,
  origin: { x: number; y: number },
  scale: number,
  view: Box,
): { x: Range; y: Range } {
  return {
    x: axisRange(image.left, image.width, origin.x, scale, view.left, view.width),
    y: axisRange(image.top, image.height, origin.y, scale, view.top, view.height),
  };
}

export const clamp = (value: number, { min, max }: Range) => Math.min(Math.max(value, min), max);

/**
 * Past a boundary the image follows less the further it is dragged: resistance, not a
 * wall (Apple's rubber band). `dimension` is the viewport length on that axis.
 */
export function rubberband(overshoot: number, dimension: number, constant = 0.55): number {
  if (dimension <= 0) return 0;
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}

/** Position on one axis while dragging: free inside the range, rubber-banded outside. */
export function resist(value: number, range: Range, dimension: number): number {
  if (value < range.min) return range.min + rubberband(value - range.min, dimension);
  if (value > range.max) return range.max + rubberband(value - range.max, dimension);
  return value;
}
