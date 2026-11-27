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
): { tops: Float64Array; lanes: Uint16Array; height: number } {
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
    ends[lane] = top + heights[i]!;
    filled[lane] = 1;
  }
  return { tops, lanes, height: heights.length ? Math.max(...ends) : 0 };
}

/** Indices (in order) of cards that overlap the vertical window `[from, to)`. */
export function visibleRange(
  tops: ArrayLike<number>,
  heights: readonly number[],
  from: number,
  to: number,
): number[] {
  const out: number[] = [];
  for (let i = 0; i < heights.length; i++) {
    const top = tops[i]!;
    if (top < to && top + heights[i]! > from) out.push(i);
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
  const before = new Set(prev.map((i) => i.id));
  const after = new Set(next.map((i) => i.id));
  const added = next.map((i) => i.id).filter((id) => !before.has(id));
  let removed = 0;
  for (const id of before) if (!after.has(id)) removed++;
  const changed = added.length + removed;
  return { added, removed, edit: changed > 0 && changed <= EDIT_LIMIT };
}
