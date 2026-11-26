/** Multi-select state for the Dashboard. `anchor` is where a Shift+Click range starts. */
export interface Selection {
  ids: ReadonlySet<string>;
  anchor: string | null;
}

export const EMPTY_SELECTION: Selection = { ids: new Set(), anchor: null };

/**
 * Click on `id`: a plain click toggles it and makes it the anchor. A range click
 * (Shift) selects everything from the anchor to `id` in `order`, inclusive,
 * keeping the anchor so the range can be extended or shrunk.
 */
export function clickSelect(
  selection: Selection,
  order: readonly string[],
  id: string,
  range = false,
): Selection {
  const from = selection.anchor ? order.indexOf(selection.anchor) : -1;
  const to = order.indexOf(id);
  if (range && from !== -1 && to !== -1) {
    const [lo, hi] = from < to ? [from, to] : [to, from];
    return { ids: new Set(order.slice(lo, hi + 1)), anchor: selection.anchor };
  }
  const ids = new Set(selection.ids);
  if (ids.has(id)) ids.delete(id);
  else ids.add(id);
  return { ids, anchor: id };
}

/** Drop ids no longer visible (filtered, searched or deleted away). Same object if unchanged. */
export function pruneSelection(selection: Selection, visible: readonly string[]): Selection {
  if (selection.ids.size === 0) return selection;
  const keep = new Set(visible);
  const ids = new Set([...selection.ids].filter((id) => keep.has(id)));
  if (ids.size === selection.ids.size) return selection;
  return { ids, anchor: selection.anchor && keep.has(selection.anchor) ? selection.anchor : null };
}
