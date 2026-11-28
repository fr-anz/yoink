import { expect, test } from "bun:test";

import { axisRange, clamp, MAX_ZOOM, MIN_ZOOM, resist, rubberband, zoomScale } from "./zoom";

test("zoomScale shows full resolution, with a floor and a ceiling", () => {
  expect(zoomScale(3000, 1000)).toBe(3);
  expect(zoomScale(1100, 1000)).toBe(MIN_ZOOM);
  expect(zoomScale(500, 1000)).toBe(MIN_ZOOM);
  expect(zoomScale(40_000, 1000)).toBe(MAX_ZOOM);
  expect(zoomScale(1000, 0)).toBe(MIN_ZOOM);
});

test("axisRange lets a larger-than-view image move edge to edge", () => {
  // 100px image at 0, scaled 3x around its centre (50) in a 100px view at 0:
  // scaled start = 0 + 50 - 150 = -100, scaled size 300.
  expect(axisRange(0, 100, 50, 3, 0, 100)).toEqual({ min: -100, max: 100 });
  // Zoomed around the left edge: the left edge already meets the view's left edge.
  expect(axisRange(0, 100, 0, 3, 0, 100)).toEqual({ min: -200, max: 0 });
});

test("axisRange keeps a smaller-than-view image centred", () => {
  // 100px image at 200 in a 1000px view, scaled 2x around 0: scaled start 200, size 200.
  expect(axisRange(200, 100, 0, 2, 0, 1000)).toEqual({ min: 200, max: 200 });
});

test("rubberband resists more the further past the edge", () => {
  const near = rubberband(20, 400);
  const far = rubberband(200, 400);
  expect(near).toBeGreaterThan(0);
  expect(near).toBeLessThan(20);
  expect(far / 200).toBeLessThan(near / 20);
  expect(rubberband(-50, 400)).toBe(-rubberband(50, 400));
  expect(rubberband(50, 0)).toBe(0);
});

test("resist is free inside the range and rubber-banded outside", () => {
  const range = { min: -100, max: 100 };
  expect(resist(40, range, 400)).toBe(40);
  expect(resist(150, range, 400)).toBe(100 + rubberband(50, 400));
  expect(resist(-150, range, 400)).toBe(-100 + rubberband(-50, 400));
  expect(clamp(150, range)).toBe(100);
});
