/**
 * Masonry placement as a pure function of card order and heights: each card
 * goes to the currently shortest column (ties go left). Nothing is cached by
 * index, so re-sorting or filtering cannot leave a card in a slot sized for a
 * different one.
 */
export function layoutMasonry(
  heights: readonly number[],
  laneCount: number,
  gap: number,
): { tops: Float64Array; lanes: Uint16Array; height: number; maxHeight: number } {
  let maxHeight = 0;
  const count = Math.max(1, laneCount);
  const ends = new Float64Array(count);
  const filled = new Uint8Array(count);
  const tops = new Float64Array(heights.length);
  const lanes = new Uint16Array(heights.length);
  for (let i = 0; i < heights.length; i++) {
    let lane = 0;
    for (let l = 1; l < count; l++) if (ends[l]! < ends[lane]!) lane = l;
    const top = filled[lane] ? ends[lane]! + gap : 0;
    tops[i] = top;
    lanes[i] = lane;
    maxHeight = Math.max(maxHeight, heights[i]!);
    ends[lane] = top + heights[i]!;
    filled[lane] = 1;
  }
  return { tops, lanes, maxHeight, height: heights.length ? Math.max(...ends) : 0 };
}

/** Indices (in order) of cards that overlap the vertical window `[from, to)`. */
export function visibleRange(
  tops: ArrayLike<number>,
  heights: readonly number[],
  from: number,
  to: number,
  maxHeight = Infinity,
): number[] {
  // Shortest-column placement produces sorted tops. A tall card may start
  // well before the viewport, so seek back by the tallest possible overlap.
  let start = 0;
  let end = heights.length;
  while (start < end) {
    const mid = Math.floor((start + end) / 2);
    if (tops[mid]! + maxHeight <= from) start = mid + 1;
    else end = mid;
  }
  const out: number[] = [];
  for (let i = start; i < heights.length && tops[i]! < to; i++) {
    if (tops[i]! + heights[i]! > from) out.push(i);
  }
  return out;
}

/** At most this many cards may come and go for the rest to slide; beyond it is a re-filter. */
export const EDIT_LIMIT = 6;

/**
 * How the list changed: which ids are new and how many left. A small change is
 * an edit (a capture, a move, a trash) whose neighbours should slide into place;
 * a large one (a filter, a search) just redraws. Reordering alone is neither.
 */
export function diffIds(
  prev: readonly { id: string }[],
  next: readonly { id: string }[],
): { added: string[]; removed: number; edit: boolean } {
  const before = new Set<string>();
  for (const item of prev) before.add(item.id);
  const added: string[] = [];
  for (const item of next) if (!before.delete(item.id)) added.push(item.id);
  const removed = before.size;
  const changed = added.length + removed;
  return { added, removed, edit: changed > 0 && changed <= EDIT_LIMIT };
}
