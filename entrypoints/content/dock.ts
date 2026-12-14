import { mapLimit } from "../../lib/async";
import { icon } from "./icons";
import { dragSource, hasFiles, imageFiles, payloadFromDragTarget } from "../../lib/extractors/drag";
import { previewLink } from "../../lib/extractors/video";
import { videoDragUrl } from "../../lib/extractors/video";
import { summarizeResults, type Notice } from "../../lib/labels";
import { blobToDataUrl, MAX_IMAGE_BYTES, readImageInPage } from "../../lib/media/fetcher";
import { sendMessage } from "../../lib/messages";
import { DEFAULT_SETTINGS, getSettings, isDomainBlocked, watchSettings } from "../../lib/settings";
import type { AppSettings, CapturePayload, CaptureResult } from "../../types/vault";

const QUICK_SAVE = "quick";
const TONE_ICONS = { ok: "check", info: "info", error: "alert" } as const;
const TOAST_MS = 5000;
/** Exit length in dock.css (`.toast[data-leaving]`); removal waits for it, plus slack. */
const TOAST_EXIT_MS = 150;
/** `dragover` fires every few hundred ms during any drag; silence means it ended unseen. */
const DRAG_IDLE_MS = 1500;
/** Movement after a press on a video that starts a pointer drag (smaller is a click). */
const POINTER_DRAG_PX = 8;
/** The slot that took a drop settles for this long before the dock leaves (dock.css). */
const ACCEPT_MS = 160;
/** The drag chip's release animation (dock.css `.chip[data-state]`), plus slack. */
const CHIP_EXIT_MS = 200;
/** Where the drag chip sits from the pointer: below-right, clear of the slot under it. */
const CHIP_OFFSET = 14;

interface ActiveDrag {
  payload?: CapturePayload;
  img?: HTMLImageElement;
  files: boolean;
}

export interface Dock {
  /** Show a capture result made elsewhere (context-menu saves). */
  pushToast: (result: CaptureResult) => void;
  destroy: () => void;
}

/** Fallback for drags that started outside this document (other window or frame). */
function payloadFromDataTransfer(dt: DataTransfer, win: Window): CapturePayload | undefined {
  const uri = dt
    .getData("text/uri-list")
    .split(/\r?\n/)
    .find((line) => line && !line.startsWith("#"));
  const text = dt.getData("text/plain").trim();
  const page = {
    source: "dock" as const,
    pageUrl: win.location.href,
    pageTitle: win.document.title,
  };
  if (uri) return { ...page, linkUrl: uri };
  if (/^https?:\/\/\S+$/.test(text)) return { ...page, linkUrl: text };
  return text ? { ...page, text } : undefined;
}

/** Slot id under the pointer; `composedPath` is stable across child elements, unlike enter/leave pairs. */
const slotFromPath = (path: EventTarget[]) =>
  path
    .map((n) => (n as Partial<HTMLElement>).dataset?.slot)
    .find((slot): slot is string => Boolean(slot));

/**
 * The floating dropzone, in plain DOM. It runs on every page, so it avoids a UI
 * framework to keep each tab's memory small. Markup and classes are styled by
 * `dock.css`; everything user-provided is set with `textContent`.
 */
export function createDock(container: HTMLElement, host: HTMLElement, win: Window = window): Dock {
  const doc = container.ownerDocument;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    return node;
  };

  let settings: AppSettings = DEFAULT_SETTINGS;
  let drag: ActiveDrag | null = null;
  let slotsKey = "";
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  let toastLeaveTimer: ReturnType<typeof setTimeout> | undefined;
  let acceptTimer: ReturnType<typeof setTimeout> | undefined;
  let accepting = false;
  let chip: HTMLElement | null = null;
  let toastEl: HTMLElement | null = null;

  const root = el("div", "root");
  const dock = el("div", "dock");
  dock.dataset.open = "false";
  dock.setAttribute("aria-hidden", "true");
  root.append(dock);
  container.append(root);

  // ---- rendering --------------------------------------------------------------

  let hovered: string | undefined;
  const setHover = (slot: string | undefined) => {
    if (hovered === slot) return;
    hovered = slot;
    for (const node of dock.children as HTMLCollectionOf<HTMLElement>)
      node.dataset.hover = String(node.dataset.slot === slot);
  };

  const setOpen = (open: boolean) => {
    dock.dataset.open = String(open);
    dock.setAttribute("aria-hidden", String(!open));
    if (!open) setHover(undefined);
  };

  function renderSlots() {
    hovered = undefined;
    const slots = [
      { id: QUICK_SAVE, name: "Quick Save", hint: "Auto-sort", icon: "", color: "" },
      ...settings.pinnedDockCategories.map((c) => ({ ...c, hint: "" })),
    ];
    dock.replaceChildren(
      ...slots.map((s) => {
        const slot = el("div", s.id === QUICK_SAVE ? "slot slot--primary" : "slot");
        slot.dataset.slot = s.id;
        slot.dataset.hover = "false";
        if (s.color) slot.style.setProperty("--slot-color", s.color);
        const iconEl = el("span", "slot__icon");
        if (s.id === QUICK_SAVE) iconEl.append(icon(doc, "sparkles", 20));
        else if (s.icon) iconEl.textContent = s.icon;
        else iconEl.append(icon(doc, "inbox", 18));
        const text = el("span", "slot__text");
        const label = el("span", "slot__label");
        label.textContent = s.name;
        // Right-to-left names truncate at their own end.
        label.dir = "auto";
        text.append(label);
        if (s.hint) {
          const hint = el("span", "slot__hint");
          hint.textContent = s.hint;
          text.append(hint);
        }
        slot.append(iconEl, text);
        slot.addEventListener("drop", (e) => onDrop(e, s.id));
        return slot;
      }),
    );
  }

  function applySettings(next: AppSettings) {
    settings = next;
    root.dataset.theme = next.theme;
    dock.className = `dock dock--${next.dock.edge}`;
    dock.dataset.size = next.dock.size;
    const key = JSON.stringify(next.pinnedDockCategories);
    if (key !== slotsKey) {
      slotsKey = key;
      renderSlots();
    }
  }

  function showToast(notice: Notice) {
    clearTimeout(toastTimer);
    clearTimeout(toastLeaveTimer);
    // One node for every notice: a new one ("Saving…" → "Saved") updates it in place, so
    // the toast never blinks out and its entrance (a transition) is never restarted.
    const toast = toastEl ?? el("div");
    toast.className = `toast toast--${notice.tone}`;
    delete toast.dataset.leaving;
    toast.setAttribute("role", "status");
    toast.setAttribute("aria-live", "polite");
    const parts: Node[] = [];
    const toneIcon = el("span", "toast__icon");
    toneIcon.append(
      notice.tone === "busy"
        ? icon(doc, "loader", 16, "spin")
        : icon(doc, TONE_ICONS[notice.tone], 16),
    );
    parts.push(toneIcon);
    const text = el("span", "toast__text");
    text.textContent = notice.text;
    parts.push(text);
    const { undoItemId } = notice;
    if (undoItemId) {
      const undoBtn = el("button", "toast__action");
      undoBtn.type = "button";
      undoBtn.append(icon(doc, "undo", 14), " Undo");
      undoBtn.addEventListener("click", () => void undo(undoItemId));
      parts.push(undoBtn);
    }
    const close = el("button", "toast__close");
    close.type = "button";
    close.setAttribute("aria-label", "Dismiss");
    close.append(icon(doc, "x", 14));
    close.addEventListener("click", hideToast);
    parts.push(close);
    toast.replaceChildren(...parts);
    if (!toastEl) root.append(toast);
    toastEl = toast;
    if (notice.tone !== "busy") toastTimer = setTimeout(hideToast, TOAST_MS);
  }

  /** Leave by the edge it arrived from, then remove (a new notice meanwhile keeps it). */
  function hideToast() {
    clearTimeout(toastTimer);
    const toast = toastEl;
    if (!toast || toast.dataset.leaving) return;
    toast.dataset.leaving = "true";
    const remove = () => {
      clearTimeout(toastLeaveTimer);
      if (!toast.dataset.leaving) return;
      toast.remove();
      if (toastEl === toast) toastEl = null;
    };
    toast.addEventListener("transitionend", remove, { once: true });
    // No transitionend under reduced motion (no transition) or in a hidden tab.
    toastLeaveTimer = setTimeout(remove, TOAST_EXIT_MS + 50);
  }

  /**
   * The slot that took the drop settles (dock.css `[data-accepted]`), so the save reads
   * as caused by the drop, then the dock leaves. `close()` calls during it (the window's
   * drop and dragend listeners) leave the dock open until it ends.
   */
  function accept(slotId: string) {
    const slot = [...(dock.children as HTMLCollectionOf<HTMLElement>)].find(
      (node) => node.dataset.slot === slotId,
    );
    if (!slot) return;
    clearTimeout(acceptTimer);
    accepting = true;
    slot.dataset.accepted = "true";
    acceptTimer = setTimeout(() => {
      accepting = false;
      delete slot.dataset.accepted;
      if (!drag) setOpen(false);
    }, ACCEPT_MS);
  }

  // ---- pointer-drag chip --------------------------------------------------------

  /**
   * A token for pointer drags (videos), which have no native drag image. It follows the
   * pointer 1:1 (transform written per move, never transitioned) and shows the frame
   * being saved when the video exposes one.
   */
  function showChip(video: Element, x: number, y: number) {
    const node = el("div", "chip");
    const v = video as HTMLVideoElement;
    let frame: HTMLCanvasElement | null = null;
    try {
      if (v.videoWidth && v.videoHeight) {
        frame = el("canvas", "chip__frame");
        frame.width = 144;
        frame.height = Math.round(
          Math.min(Math.max((144 * v.videoHeight) / v.videoWidth, 80), 144),
        );
        const ctx = frame.getContext("2d");
        if (ctx) ctx.drawImage(v, 0, 0, frame.width, frame.height);
        else frame = null;
      }
    } catch {
      frame = null;
    }
    if (frame) node.append(frame);
    const badge = el("span", frame ? "chip__badge" : "chip__icon");
    badge.append(icon(doc, "video", frame ? 13 : 20));
    node.append(badge);
    root.append(node);
    chip = node;
    moveChip(x, y);
  }
  const moveChip = (x: number, y: number) => {
    if (chip) chip.style.transform = `translate3d(${x + CHIP_OFFSET}px, ${y + CHIP_OFFSET}px, 0)`;
  };
  /** Release: shrink into the slot it was dropped on, or fade where it was let go. */
  function endChip(dropped: boolean) {
    const node = chip;
    if (!node) return;
    chip = null;
    node.dataset.state = dropped ? "drop" : "cancel";
    setTimeout(() => node.remove(), CHIP_EXIT_MS);
  }

  // ---- drag lifecycle ---------------------------------------------------------

  const close = () => {
    clearTimeout(idleTimer);
    drag = null;
    if (!accepting) setOpen(false);
    endPointerDrag();
  };
  const bump = () => {
    if (!drag) return;
    clearTimeout(idleTimer);
    idleTimer = setTimeout(close, DRAG_IDLE_MS);
  };
  const begin = (next: ActiveDrag) => {
    drag = next;
    clearTimeout(acceptTimer);
    accepting = false;
    setOpen(true);
    bump();
  };
  const allowed = (e: { altKey: boolean }) =>
    settings.dock.enabled &&
    !isDomainBlocked(win.location.hostname, settings.blocklist) &&
    (settings.dock.activation === "drag" || e.altKey);

  // Video players (YouTube's included) cannot be dragged natively: Chrome starts no
  // drag from them even when made `draggable`. So a press directly on a video
  // (never on its controls, which sit above it) followed by a short move runs a
  // pointer-driven drag onto the dock instead. A plain click still reaches the player.
  let press: { x: number; y: number; video: Element } | null = null;
  /** Last pressed node: Firefox starts a linked image's drag on the link, not the image. */
  let pressed: WeakRef<EventTarget> | undefined;
  let pointerDragging = false;
  let swallowUntil = 0;
  let savedCursor = "";
  const slotAt = (x: number, y: number) =>
    [...(dock.children as HTMLCollectionOf<HTMLElement>)].find((slot) => {
      const r = slot.getBoundingClientRect();
      return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    })?.dataset.slot;
  // Most pages never drag a video. Keep the high-frequency pointermove
  // listener off the window until a qualifying press.
  const clearPress = () => {
    if (!press) return;
    press = null;
    win.removeEventListener("pointermove", onPointerMove, true);
  };
  const endPointerDrag = () => {
    clearPress();
    if (!pointerDragging) return;
    pointerDragging = false;
    endChip(false);
    doc.documentElement.style.cursor = savedCursor;
    // The release must not also play/pause the video.
    swallowUntil = Date.now() + 400;
  };
  const onPointerDown = (e: PointerEvent) => {
    clearPress();
    const [hit] = e.composedPath();
    pressed = hit && new WeakRef(hit);
    const video = hit as Element | undefined;
    if (e.button !== 0 || video?.tagName !== "VIDEO" || !allowed(e) || !videoDragUrl(video, doc))
      return;
    press = { x: e.clientX, y: e.clientY, video };
    win.addEventListener("pointermove", onPointerMove, true);
  };
  const onPointerMove = (e: PointerEvent) => {
    if (!press) return;
    if (!pointerDragging) {
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) < POINTER_DRAG_PX) return;
      const found = payloadFromDragTarget(press.video, doc);
      if (!found) {
        clearPress();
        return;
      }
      pointerDragging = true;
      showChip(press.video, e.clientX, e.clientY);
      savedCursor = doc.documentElement.style.cursor;
      doc.documentElement.style.cursor = "grabbing";
      begin({ ...found, files: false });
      // No dragover keeps a pointer drag alive; it ends on release, cancel or Escape.
      clearTimeout(idleTimer);
      sendMessage({ type: "DRAG_CONTEXT", payload: found.payload }).catch(() => {});
    }
    e.preventDefault();
    moveChip(e.clientX, e.clientY);
    setHover(slotAt(e.clientX, e.clientY));
  };
  const onPointerUp = (e: PointerEvent) => {
    if (!pointerDragging) {
      clearPress();
      return;
    }
    const slot = slotAt(e.clientX, e.clientY);
    const current = drag;
    endChip(Boolean(slot && current));
    endPointerDrag();
    e.stopPropagation();
    if (slot && current) void save(slot, current, [], undefined);
    else close();
  };
  const onPointerCancel = () => {
    if (!pointerDragging) {
      clearPress();
      return;
    }
    // A native drag may take over (its dragover keeps the dock open); otherwise it closes.
    endPointerDrag();
    bump();
  };
  /** Swallow the mouseup/click that ends a pointer drag so the player does not react. */
  const swallowAfterDrag = (e: Event) => {
    if (Date.now() > swallowUntil) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "click") swallowUntil = 0;
  };

  // Chrome starts no native drag from a pressed, playing <video>, and a pointer drag cannot
  // leave the page (into the Side Panel or another app). A hover preview sits inside its
  // video link, so presses on it go through to the player beneath: the link then drags
  // natively, and a click still opens the video. Chrome drags no link while Alt is held
  // (Alt+drag selects its text), so then the video takes presses again and the pointer
  // drag above runs instead; that drag reaches the dock only.
  // A feed may discard thousands of previews. Alt needs to visit the live
  // videos, but the dock must never keep detached players (or their trees) alive.
  const passThrough = new WeakSet<HTMLElement>();
  const previews = new Set<WeakRef<HTMLElement>>();
  const collected = new FinalizationRegistry<WeakRef<HTMLElement>>((ref) => previews.delete(ref));
  let altHeld = false;
  const setAltHeld = (held: boolean) => {
    if (held === altHeld) return;
    altHeld = held;
    for (const ref of previews) {
      const video = ref.deref();
      if (!video) continue;
      if (held) video.style.removeProperty("pointer-events");
      else video.style.pointerEvents = "none";
    }
  };
  const onPointerOver = (e: PointerEvent) => {
    setAltHeld(e.altKey);
    const [hit] = e.composedPath() as HTMLElement[];
    if (hit?.tagName !== "VIDEO" || passThrough.has(hit) || !settings.dock.enabled) return;
    if (isDomainBlocked(win.location.hostname, settings.blocklist) || !previewLink(hit, doc))
      return;
    // A link marked `draggable="false"` cannot drag either: keep the pointer drag there.
    if (hit.closest("a[href]")?.getAttribute("draggable") === "false") return;
    passThrough.add(hit);
    const ref = new WeakRef(hit);
    previews.add(ref);
    collected.register(hit, ref);
    if (!altHeld) hit.style.pointerEvents = "none";
  };
  const onAltKey = (e: KeyboardEvent) => {
    if (e.key === "Alt") setAltHeld(e.type === "keydown");
  };
  // A released Alt is missed while another window has focus.
  const onBlur = () => setAltHeld(false);

  const onDragStart = (e: DragEvent) => {
    const path = e.composedPath();
    if (!allowed(e) || path.includes(host)) return;
    const found = payloadFromDragTarget(dragSource(path[0], pressed?.deref()), doc);
    if (!found) return;
    // A dragged video carries no data of its own; give drops elsewhere (Side Panel, other apps) the URL.
    const { linkUrl } = found.payload;
    if (linkUrl && e.dataTransfer && !e.dataTransfer.types.includes("text/uri-list")) {
      e.dataTransfer.setData("text/uri-list", linkUrl);
      e.dataTransfer.setData("text/plain", linkUrl);
    }
    clearPress();
    begin({ ...found, files: false });
    sendMessage({ type: "DRAG_CONTEXT", payload: found.payload }).catch(() => {});
  };
  const onDragEnter = (e: DragEvent) => {
    if (!drag && hasFiles(e.dataTransfer) && allowed(e)) begin({ files: true });
  };
  const onDragLeave = (e: DragEvent) => {
    const leftWindow =
      e.relatedTarget === null &&
      (e.clientX <= 0 ||
        e.clientY <= 0 ||
        e.clientX >= win.innerWidth ||
        e.clientY >= win.innerHeight);
    if (drag?.files && leftWindow) close();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape" && drag) close();
  };

  dock.addEventListener("dragover", (e) => {
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    setHover(slotFromPath(e.composedPath()));
  });
  dock.addEventListener("dragleave", (e) => {
    if (!dock.contains(e.relatedTarget as Node | null)) setHover(undefined);
  });

  function onDrop(e: DragEvent, slot: string) {
    e.preventDefault();
    // DataTransfer is only readable synchronously inside the drop event.
    const current = drag;
    const files = imageFiles(e.dataTransfer);
    const fallback =
      current?.payload || !e.dataTransfer
        ? undefined
        : payloadFromDataTransfer(e.dataTransfer, win);
    void save(slot, current, files, fallback);
  }

  /** Save a finished drag (native drop or pointer release) into `slot`. */
  async function save(
    slot: string,
    current: ActiveDrag | null,
    files: File[],
    fallback: CapturePayload | undefined,
  ) {
    const categoryId = slot === QUICK_SAVE ? undefined : slot;
    const categoryName = settings.pinnedDockCategories.find((c) => c.id === categoryId)?.name;
    accept(slot);
    close();

    showToast({ text: "Saving…", tone: "busy" });
    try {
      let results: CaptureResult[] = [];
      if (files.length) {
        // Encode and send in the same bounded job. A large drop should never
        // keep every file's base64 string and decoded bitmap alive together.
        results = await mapLimit(
          files.filter((file) => file.size <= MAX_IMAGE_BYTES),
          3,
          async (file) =>
            sendMessage({
              type: "CAPTURE_ITEM",
              payload: {
                source: "dock",
                imageDataUrl: await blobToDataUrl(file),
                fileName: file.name,
                targetCategoryId: categoryId,
              },
            }),
        );
      } else {
        const source = current?.payload ?? fallback;
        if (source) {
          const payload = { ...source, targetCategoryId: categoryId };
          if (payload.imageUrl)
            payload.imageDataUrl = await readImageInPage(payload.imageUrl, current?.img);
          results.push(await sendMessage({ type: "CAPTURE_ITEM", payload }));
        }
      }
      if (!results.length) results.push({ status: "error", error: "Nothing to save in this drop" });
      showToast(summarizeResults(results, categoryName));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      showToast(summarizeResults([{ status: "error", error: message }]));
    }
  }

  async function undo(itemId: string) {
    const { ok } = await sendMessage({ type: "UNDO_CAPTURE", itemId }).catch(() => ({ ok: false }));
    showToast({ text: ok ? "Removed" : "Couldn't undo", tone: ok ? "info" : "error" });
  }

  // ---- wiring -----------------------------------------------------------------

  applySettings(DEFAULT_SETTINGS);
  void getSettings().then(applySettings);
  const unwatch = watchSettings(applySettings);

  const listeners: Array<[string, EventListener, boolean]> = [
    ["dragstart", onDragStart as EventListener, true],
    ["dragenter", onDragEnter as EventListener, true],
    ["dragover", bump, true],
    ["dragleave", onDragLeave as EventListener, true],
    ["dragend", close, true],
    // Bubble phase: runs after the dock's own drop handler has read the drag.
    ["drop", close, false],
    ["keydown", onKeyDown as EventListener, true],
    ["keydown", onAltKey as EventListener, true],
    ["keyup", onAltKey as EventListener, true],
    ["blur", onBlur, false],
    ["pointerover", onPointerOver as EventListener, true],
    ["pointerdown", onPointerDown as EventListener, true],
    ["pointerup", onPointerUp as EventListener, true],
    ["pointercancel", onPointerCancel, true],
    ["mouseup", swallowAfterDrag, true],
    ["click", swallowAfterDrag, true],
  ];
  for (const [type, fn, capture] of listeners) win.addEventListener(type, fn, capture);

  return {
    pushToast: (result) => showToast(summarizeResults([result])),
    destroy() {
      for (const [type, fn, capture] of listeners) win.removeEventListener(type, fn, capture);
      for (const ref of previews) ref.deref()?.style.removeProperty("pointer-events");
      unwatch();
      endPointerDrag();
      clearTimeout(idleTimer);
      clearTimeout(toastTimer);
      clearTimeout(toastLeaveTimer);
      clearTimeout(acceptTimer);
      root.remove();
    },
  };
}
