import { expect, test } from "bun:test";

import { mapLimit } from "./async";

test("mapLimit keeps order and never exceeds the concurrency limit", async () => {
  let inFlight = 0;
  let peak = 0;
  const results = await mapLimit([30, 5, 20, 1, 10, 2], 2, async (ms, i) => {
    peak = Math.max(peak, ++inFlight);
    await Bun.sleep(ms);
    inFlight--;
    return i * 10;
  });
  expect(results).toEqual([0, 10, 20, 30, 40, 50]);
  expect(peak).toBe(2);
  expect(await mapLimit([], 4, async () => 1)).toEqual([]);
});

test("mapLimit rejects when any call fails", async () => {
  const error = await mapLimit([1, 2, 3], 2, async (n) => {
    if (n === 2) throw new Error("boom");
    return n;
  }).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(Error);
});
