import { Inbox, Loader2, Sparkles, Undo2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type DragEvent as ReactDragEvent } from "react";

import { hasFiles, imageFiles, payloadFromDragTarget } from "../../lib/extractors/drag";
import { summarizeResults, type Notice } from "../../lib/labels";
import { blobToDataUrl, MAX_IMAGE_BYTES, readImageInPage } from "../../lib/media/fetcher";
import { sendMessage } from "../../lib/messages";
import { DEFAULT_SETTINGS, getSettings, isDomainBlocked, watchSettings } from "../../lib/settings";
import type { AppSettings, CapturePayload, CaptureResult } from "../../types/vault";

const QUICK_SAVE = "quick";
const TOAST_MS = 5000;
/** `dragover` fires every few hundred ms during any drag; silence means it ended unseen. */
const DRAG_IDLE_MS = 1500;

interface ActiveDrag {
  payload?: CapturePayload;
  img?: HTMLImageElement;
  files: boolean;
}

interface Toast extends Notice {
  id: number;
}

let toastSeq = 0;
const toastListeners = new Set<(result: CaptureResult) => void>();

/** Show a capture result from outside React (context-menu saves). */
export function pushToast(result: CaptureResult) {
  for (const listener of toastListeners) listener(result);
}

const isBlocked = (s: AppSettings) =>
  !s.dock.enabled || isDomainBlocked(location.hostname, s.blocklist);

/** Fallback for drags that started outside this document (other window or frame). */
function payloadFromDataTransfer(dt: DataTransfer): CapturePayload | undefined {
  const uri = dt
    .getData("text/uri-list")
    .split(/\r?\n/)
    .find((line) => line && !line.startsWith("#"));
  const text = dt.getData("text/plain").trim();
  const page = { source: "dock" as const, pageUrl: location.href, pageTitle: document.title };
  if (uri) return { ...page, linkUrl: uri };
  if (/^https?:\/\/\S+$/.test(text)) return { ...page, linkUrl: text };
  return text ? { ...page, text } : undefined;
}

export function FloatingDock({ host }: { host: HTMLElement }) {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const settingsRef = useRef(settings);
  const dragRef = useRef<ActiveDrag | null>(null);
  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);

  useEffect(() => {
    const apply = (s: AppSettings) => {
      settingsRef.current = s;
      setSettings(s);
    };
    void getSettings().then(apply);
    return watchSettings(apply);
  }, []);

  const showToast = useCallback((notice: Notice) => setToast({ ...notice, id: ++toastSeq }), []);

  useEffect(() => {
    if (!toast || toast.tone === "busy") return;
    const timer = setTimeout(() => setToast((t) => (t?.id === toast.id ? null : t)), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const listener = (result: CaptureResult) => showToast(summarizeResults([result]));
    toastListeners.add(listener);
    return () => void toastListeners.delete(listener);
  }, [showToast]);

  useEffect(() => {
    let idleTimer: ReturnType<typeof setTimeout> | undefined;
    const close = () => {
      clearTimeout(idleTimer);
      dragRef.current = null;
      setOpen(false);
      setHover(null);
    };
    const bump = () => {
      if (!dragRef.current) return;
      clearTimeout(idleTimer);
      idleTimer = setTimeout(close, DRAG_IDLE_MS);
    };
    const begin = (drag: ActiveDrag) => {
      dragRef.current = drag;
      setOpen(true);
      bump();
    };
    const allowed = (e: DragEvent) => {
      const s = settingsRef.current;
      return !isBlocked(s) && (s.dock.activation === "drag" || e.altKey);
    };

    const onDragStart = (e: DragEvent) => {
      const path = e.composedPath();
      if (!allowed(e) || path.includes(host)) return;
      const found = payloadFromDragTarget(path[0]);
      if (!found) return;
      begin({ ...found, files: false });
      sendMessage({ type: "DRAG_CONTEXT", payload: found.payload }).catch(() => {});
    };
    const onDragEnter = (e: DragEvent) => {
      if (!dragRef.current && hasFiles(e.dataTransfer) && allowed(e)) begin({ files: true });
    };
    const onDragLeave = (e: DragEvent) => {
      const leftWindow =
        e.relatedTarget === null &&
        (e.clientX <= 0 || e.clientY <= 0 || e.clientX >= innerWidth || e.clientY >= innerHeight);
      if (dragRef.current?.files && leftWindow) close();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && dragRef.current) close();
    };

    window.addEventListener("dragstart", onDragStart, true);
    window.addEventListener("dragenter", onDragEnter, true);
    window.addEventListener("dragover", bump, true);
    window.addEventListener("dragleave", onDragLeave, true);
    window.addEventListener("dragend", close, true);
    // Bubble phase: runs after the dock's own drop handler has read the drag.
    window.addEventListener("drop", close);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      clearTimeout(idleTimer);
      window.removeEventListener("dragstart", onDragStart, true);
      window.removeEventListener("dragenter", onDragEnter, true);
      window.removeEventListener("dragover", bump, true);
      window.removeEventListener("dragleave", onDragLeave, true);
      window.removeEventListener("dragend", close, true);
      window.removeEventListener("drop", close);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [host]);

  const onDockDragOver = (e: ReactDragEvent<HTMLElement>) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    // composedPath is stable across child elements, unlike enter/leave pairs.
    const slot = e.nativeEvent
      .composedPath()
      .find((n): n is HTMLElement => n instanceof HTMLElement && Boolean(n.dataset.slot))
      ?.dataset.slot;
    setHover((prev) => (prev === (slot ?? null) ? prev : (slot ?? null)));
  };

  const onDockDragLeave = (e: ReactDragEvent<HTMLElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHover(null);
  };

  const onDrop = async (e: ReactDragEvent<HTMLElement>, slot: string) => {
    e.preventDefault();
    const categoryId = slot === QUICK_SAVE ? undefined : slot;
    const categoryName = settings.pinnedDockCategories.find((c) => c.id === categoryId)?.name;
    // DataTransfer is only readable synchronously inside the drop event.
    const drag = dragRef.current;
    const files = imageFiles(e.dataTransfer);
    const fallback = drag?.payload ? undefined : payloadFromDataTransfer(e.dataTransfer);
    dragRef.current = null;
    setOpen(false);
    setHover(null);

    showToast({ text: "Saving…", tone: "busy" });
    try {
      let payloads: CapturePayload[];
      if (files.length) {
        payloads = await Promise.all(
          files
            .filter((file) => file.size <= MAX_IMAGE_BYTES)
            .map(async (file) => ({
              source: "dock" as const,
              imageDataUrl: await blobToDataUrl(file),
              fileName: file.name,
              targetCategoryId: categoryId,
            })),
        );
      } else if (drag?.payload) {
        const p: CapturePayload = { ...drag.payload, targetCategoryId: categoryId };
        if (p.imageUrl) p.imageDataUrl = await readImageInPage(p.imageUrl, drag.img);
        payloads = [p];
      } else {
        payloads = fallback ? [{ ...fallback, targetCategoryId: categoryId }] : [];
      }
      const results = payloads.length
        ? await Promise.all(
            payloads.map((payload) => sendMessage({ type: "CAPTURE_ITEM", payload })),
          )
        : [{ status: "error" as const, error: "Nothing to save in this drop" }];
      showToast(summarizeResults(results, categoryName));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      showToast(summarizeResults([{ status: "error", error: message }]));
    }
  };

  const undo = async (itemId: string) => {
    const { ok } = await sendMessage({ type: "UNDO_CAPTURE", itemId }).catch(() => ({ ok: false }));
    showToast({ text: ok ? "Removed" : "Couldn't undo", tone: ok ? "info" : "error" });
  };

  const slots = [
    { id: QUICK_SAVE, name: "Quick Save", hint: "Auto-sort", icon: null, color: undefined },
    ...settings.pinnedDockCategories.map((c) => ({ ...c, hint: undefined })),
  ];

  return (
    <div className="root" data-theme={settings.theme}>
      <div
        className={`dock dock--${settings.dock.edge}`}
        data-open={open}
        aria-hidden={!open}
        onDragOver={onDockDragOver}
        onDragLeave={onDockDragLeave}
      >
        {slots.map((slot) => (
          <div
            key={slot.id}
            className={`slot${slot.id === QUICK_SAVE ? " slot--primary" : ""}`}
            data-slot={slot.id}
            data-hover={hover === slot.id}
            style={slot.color ? { borderColor: slot.color } : undefined}
            onDrop={(e) => void onDrop(e, slot.id)}
          >
            <span className="slot__icon">
              {slot.id === QUICK_SAVE ? <Sparkles size={20} /> : slot.icon || <Inbox size={18} />}
            </span>
            <span className="slot__label">{slot.name}</span>
            {slot.hint && <span className="slot__hint">{slot.hint}</span>}
          </div>
        ))}
      </div>

      {toast && (
        <div className={`toast toast--${toast.tone}`} role="status" aria-live="polite">
          {toast.tone === "busy" && <Loader2 size={16} className="spin" />}
          <span className="toast__text">{toast.text}</span>
          {toast.undoItemId && (
            <button
              type="button"
              className="toast__action"
              onClick={() => void undo(toast.undoItemId!)}
            >
              <Undo2 size={14} /> Undo
            </button>
          )}
          <button
            type="button"
            className="toast__close"
            aria-label="Dismiss"
            onClick={() => setToast(null)}
          >
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
