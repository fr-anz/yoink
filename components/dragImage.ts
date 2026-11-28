/**
 * Drag image for a multi-card drag: a small stack of the dragged cards with an ink
 * count badge. The browser's default image shows only the card under the pointer,
 * which hides that the whole selection is moving.
 *
 * Built with plain DOM because the browser snapshots it synchronously during
 * `dragstart`; it is removed on the next task.
 */
const TILE_W = 96;
const TILE_H = 72;
const TILT = [-5, 3, 0];

export function setStackDragImage(e: DragEvent, ids: readonly string[], grabbed: HTMLElement) {
  if (!e.dataTransfer || ids.length < 2) return;
  const doc = grabbed.ownerDocument;
  const grabbedId = grabbed.dataset.itemId;
  // The card under the pointer is on top; up to two more peek out behind it.
  const order = [grabbedId, ...ids.filter((id) => id !== grabbedId)].slice(0, 3);

  const stack = doc.createElement("div");
  Object.assign(stack.style, {
    position: "fixed",
    top: "-1000px",
    left: "-1000px",
    width: `${TILE_W + 24}px`,
    height: `${TILE_H + 24}px`,
    pointerEvents: "none",
  });

  order.toReversed().forEach((id, back) => {
    const card = id ? doc.querySelector<HTMLElement>(`[data-item-id="${CSS.escape(id)}"]`) : null;
    const depth = order.length - 1 - back;
    const tile = doc.createElement("div");
    Object.assign(tile.style, {
      position: "absolute",
      top: "12px",
      left: "4px",
      width: `${TILE_W}px`,
      height: `${TILE_H}px`,
      overflow: "hidden",
      borderRadius: "12px",
      background: "var(--raised)",
      boxShadow: "var(--sh-lift)",
      transform: `translate(${depth * 6}px, ${depth * -4}px) rotate(${TILT[depth] ?? 0}deg)`,
    });
    const src = card?.querySelector("img")?.currentSrc;
    if (src) {
      const img = doc.createElement("img");
      img.src = src;
      Object.assign(img.style, { width: "100%", height: "100%", objectFit: "cover" });
      tile.append(img);
    } else if (card) {
      const title = doc.createElement("span");
      title.textContent = card.getAttribute("aria-label") ?? "";
      Object.assign(title.style, {
        display: "-webkit-box",
        WebkitLineClamp: "3",
        WebkitBoxOrient: "vertical",
        overflow: "hidden",
        padding: "8px 10px",
        font: "500 11px/1.35 ui-sans-serif, system-ui, sans-serif",
        color: "var(--ink)",
      });
      tile.append(title);
    }
    stack.append(tile);
  });

  const badge = doc.createElement("span");
  badge.textContent = String(ids.length);
  Object.assign(badge.style, {
    position: "absolute",
    top: "0",
    right: "0",
    minWidth: "24px",
    height: "24px",
    padding: "0 7px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: "999px",
    background: "var(--ink)",
    color: "var(--on-ink)",
    font: "600 12px/1 ui-sans-serif, system-ui, sans-serif",
    fontVariantNumeric: "tabular-nums",
    boxShadow: "var(--sh-raised)",
  });
  stack.append(badge);

  doc.body.append(stack);
  e.dataTransfer.setDragImage(stack, TILE_W / 2, TILE_H / 2 + 12);
  setTimeout(() => stack.remove(), 0);
}
