import { flushSync } from "react-dom";

/**
 * Shared-element motion with the View Transitions API. An element named in the
 * old state and an element with the same name in the new state are animated
 * from one box to the other; the rest of the page crossfades. Where the API is
 * missing (or motion is reduced) the update simply applies.
 */

const named = new Set<HTMLElement>();
const ignore = () => {};

export function nameElement(el: HTMLElement | null | undefined, name: string) {
  if (!el) return;
  el.style.viewTransitionName = name;
  named.add(el);
}

function clearNames() {
  for (const el of named) el.style.viewTransitionName = "";
  named.clear();
}

const motionAllowed = () =>
  "startViewTransition" in document &&
  document.visibilityState === "visible" &&
  !matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Apply a React state update inside a view transition. `before` names elements
 * in the current DOM; `after` runs once the new DOM is committed and names the
 * matching elements there (it may wait briefly, e.g. for an image to decode).
 */
export function morph(
  update: () => void,
  { before, after }: { before?: () => void; after?: () => void | Promise<void> } = {},
) {
  if (!motionAllowed()) return update();
  before?.();
  const transition = document.startViewTransition(async () => {
    flushSync(update);
    await after?.();
  });
  // A skipped transition (e.g. a duplicate name) still applies the update; it is not an error.
  transition.ready.catch(ignore);
  transition.updateCallbackDone.catch(ignore);
  void transition.finished.catch(ignore).then(clearNames);
}

/** View-transition name for a saved item (ids may start with a digit). */
export const itemName = (id: string) => `item-${id.replace(/[^\w-]/g, "_")}`;

/** True when the element's top edge sits inside the scroller's visible area. */
export function inViewport(el: Element, scroller: Element | null) {
  if (!scroller) return false;
  const box = scroller.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  return r.top >= box.top - 1 && r.top < box.bottom && r.bottom > box.top;
}

/** Name every on-screen item card so a layout change can move each one to its new place. */
export function nameVisibleItems(scroller: HTMLElement | null) {
  if (!scroller) return;
  for (const el of scroller.querySelectorAll<HTMLElement>("[data-item-id]")) {
    if (inViewport(el, scroller)) nameElement(el, itemName(el.dataset.itemId ?? ""));
  }
}

/** Resolve with the image once it has decoded, or `null` after `timeout` ms. */
export function whenImageReady(
  find: () => HTMLImageElement | null,
  timeout = 300,
): Promise<HTMLImageElement | null> {
  const deadline = performance.now() + timeout;
  return new Promise((resolve) => {
    const tick = () => {
      const img = find();
      if (img?.complete && img.naturalWidth > 0) return resolve(img);
      if (performance.now() > deadline) return resolve(null);
      setTimeout(tick, 16);
    };
    tick();
  });
}
