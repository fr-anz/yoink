import { browser, type Browser } from "wxt/browser";
import { defineBackground } from "wxt/utils/define-background";

import { captureItem, undoCapture, type CaptureDeps } from "../lib/capture";
import { db, requestPersistentStorage } from "../lib/db";
import { bufferDragContext } from "../lib/dragContext";
import { canEnrich, enrichItem, type EnrichDeps } from "../lib/enrich";
import { fetchLinkMetadata } from "../lib/extractors/og";
import { pdfSource } from "../lib/extractors/pdf";
import { POST_PAGE_PATTERNS } from "../lib/extractors/posts";
import {
  blobToDataUrl,
  clearStaleRefererRules,
  fetchImageWithReferer,
  loadImageBlob,
} from "../lib/media/fetcher";
import { makeThumbnail } from "../lib/media/thumbnail";
import {
  isMessage,
  sendTabMessage,
  type Message,
  type MessageResponse,
  type MessageType,
} from "../lib/messages";
import { getSettings, watchSettings } from "../lib/settings";
import type { CapturePayload, CaptureResult, DockCategory } from "../types/vault";

const deps: CaptureDeps = {
  vault: db,
  loadImage: loadImageBlob,
  makeThumbnail,
  storageLimit: async () => (await getSettings()).storageLimitBytes,
};
const enrichDeps: EnrichDeps = { ...deps, fetchMetadata: (url) => fetchLinkMetadata(url) };

const MENU = {
  image: "save-image",
  link: "save-link",
  post: "save-post",
  selection: "save-selection",
  page: "save-page",
  category: "save-to-category",
} as const;
const CATEGORY_PREFIX = "category:";

let menuCategoriesKey = "";

const createMenu = (props: Browser.contextMenus.CreateProperties) =>
  browser.contextMenus.create(props, () => void browser.runtime.lastError);

/** (Re)build all context menus; pinned collections become a "Save to Collection" submenu. */
function registerContextMenus(categories: readonly DockCategory[]) {
  menuCategoriesKey = JSON.stringify(categories);
  browser.contextMenus.removeAll(() => {
    createMenu({ id: MENU.image, title: "Save Image", contexts: ["image"] });
    createMenu({ id: MENU.link, title: "Save Link", contexts: ["link"] });
    createMenu({
      id: MENU.post,
      title: "Save Post",
      contexts: ["page", "link", "image", "selection"],
      documentUrlPatterns: POST_PAGE_PATTERNS,
    });
    createMenu({ id: MENU.selection, title: "Save Selection", contexts: ["selection"] });
    createMenu({ id: MENU.page, title: "Save Page", contexts: ["page"] });
    if (!categories.length) return;
    createMenu({
      id: MENU.category,
      title: "Save to Collection",
      contexts: ["page", "link", "image", "selection"],
    });
    for (const c of categories) {
      createMenu({
        id: `${CATEGORY_PREFIX}${c.id}`,
        parentId: MENU.category,
        title: [c.icon, c.name].filter(Boolean).join(" "),
        contexts: ["page", "link", "image", "selection"],
      });
    }
  });
}

const syncMenus = () =>
  void getSettings().then((s) => registerContextMenus(s.pinnedDockCategories));

async function openDashboard({ page }: { page?: "settings" } = {}) {
  const base = browser.runtime.getURL("/dashboard.html");
  // The Dashboard routes on the hash; changing only the hash does not reload an open tab.
  const url = page ? `${base}#${page}` : base;
  const [existing] = await browser.tabs.query({ url: `${base}*` });
  if (existing?.id !== undefined) {
    await browser.tabs.update(existing.id, page ? { active: true, url } : { active: true });
    if (existing.windowId !== undefined)
      await browser.windows.update(existing.windowId, { focused: true });
  } else {
    await browser.tabs.create({ url });
  }
  return { ok: true };
}

/** Message a tab's content script; `undefined` where none runs (chrome://, PDFs, …). */
async function askTab<T extends MessageType>(
  tab: Browser.tabs.Tab | undefined,
  frameId: number,
  message: Message<T>,
): Promise<MessageResponse<T> | undefined> {
  if (tab?.id === undefined) return undefined;
  try {
    return await sendTabMessage(tab.id, message, frameId);
  } catch {
    return undefined;
  }
}

/**
 * Save, then enrich URL-only items in the background without delaying the result.
 * Duplicates are enriched again, so re-saving repairs an item whose first lookup failed.
 */
async function captureAndEnrich(payload: CapturePayload): Promise<CaptureResult> {
  const result = await captureItem(payload, deps);
  if (result.status !== "error" && canEnrich(result.item))
    void enrichItem(result.item.id, enrichDeps).catch(() => {});
  return result;
}

type MenuKind = "image" | "link" | "post" | "selection" | "page";

/** What a click saves: fixed for plain items, inferred from the click for category items. */
function menuKind(info: Browser.contextMenus.OnClickData): MenuKind | undefined {
  switch (info.menuItemId) {
    case MENU.image:
      return "image";
    case MENU.link:
      return "link";
    case MENU.post:
      return "post";
    case MENU.selection:
      return "selection";
    case MENU.page:
      return "page";
  }
  if (!String(info.menuItemId).startsWith(CATEGORY_PREFIX)) return undefined;
  if (info.srcUrl && info.mediaType === "image") return "image";
  if (info.selectionText) return "selection";
  return info.linkUrl ? "link" : "page";
}

async function onContextMenu(info: Browser.contextMenus.OnClickData, tab?: Browser.tabs.Tab) {
  const kind = menuKind(info);
  if (!kind) return;
  const id = String(info.menuItemId);
  const targetCategoryId = id.startsWith(CATEGORY_PREFIX)
    ? id.slice(CATEGORY_PREFIX.length)
    : undefined;
  const frameId = info.frameId ?? 0;
  const pageUrl = info.pageUrl || tab?.url;
  const base: CapturePayload = {
    source: "contextMenu",
    pageUrl,
    pageTitle: tab?.title,
    targetCategoryId,
  };
  const targetUrl = kind === "link" || kind === "image" ? info.linkUrl : pageUrl;
  const context =
    kind === "selection"
      ? {}
      : ((await askTab(tab, frameId, { type: "READ_CONTEXT", url: targetUrl })) ?? {});

  let payload: CapturePayload;
  switch (kind) {
    case "image": {
      const read = info.srcUrl
        ? await askTab(tab, frameId, { type: "READ_IMAGE", url: info.srcUrl })
        : undefined;
      payload = {
        ...base,
        ...context,
        imageUrl: info.srcUrl,
        imageDataUrl: read?.dataUrl,
        linkUrl: info.linkUrl,
      };
      break;
    }
    case "link":
      payload = { ...base, ...context, linkUrl: info.linkUrl, linkText: info.selectionText };
      break;
    case "post":
      // No link: the classifier saves the extracted post (or the page if none was found).
      payload = { ...base, ...context };
      break;
    case "selection": {
      let selected = await askTab(tab, frameId, { type: "READ_PDF" });
      // PDFium's inner frame is privileged. Its outer document can still report the MIME type.
      if (!selected?.pdf && frameId !== 0) selected = await askTab(tab, 0, { type: "READ_PDF" });
      payload = {
        ...base,
        ...pdfSource([info.frameUrl, info.pageUrl, tab?.url], tab?.title),
        ...selected,
        text: info.selectionText || selected?.text,
      };
      break;
    }
    case "page":
      payload = { ...base, ...context };
      break;
  }
  const result = await captureAndEnrich(payload);
  if (tab?.id !== undefined) {
    sendTabMessage(tab.id, { type: "SHOW_TOAST", result }, frameId).catch(() => {});
  }
}

type Handlers = {
  [T in MessageType]?: (msg: Message<T>) => Promise<MessageResponse<T>>;
};

const handlers: Handlers = {
  CAPTURE_ITEM: ({ payload }) => captureAndEnrich(payload),
  UNDO_CAPTURE: async ({ itemId }) => ({ ok: await undoCapture(db, itemId) }),
  FETCH_IMAGE_BLOB: async ({ url, referer }) => {
    try {
      return { ok: true, dataUrl: await blobToDataUrl(await fetchImageWithReferer(url, referer)) };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  },
  OPEN_DASHBOARD: openDashboard,
  DRAG_CONTEXT: async ({ payload }) => {
    await bufferDragContext(payload);
    return { ok: true };
  },
  ENRICH_ITEM: async ({ itemId }) => ({ ok: await enrichItem(itemId, enrichDeps) }),
};

export default defineBackground(() => {
  // Chromium: toolbar icon opens the Side Panel. Firefox: toggle `sidebar_action` instead.
  browser.sidePanel?.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  const { sidebarAction } = browser as unknown as { sidebarAction?: { toggle(): Promise<void> } };
  if (sidebarAction) {
    (browser.action ?? browser.browserAction).onClicked.addListener(
      () => void sidebarAction.toggle(),
    );
  }

  // Runs on every worker start (install, browser start, wake after idle termination).
  void clearStaleRefererRules();

  browser.runtime.onInstalled.addListener(() => {
    syncMenus();
    void requestPersistentStorage();
  });
  // Chrome persists menus across restarts; Firefox does not, so rebuild them (idempotent).
  browser.runtime.onStartup.addListener(() => {
    syncMenus();
    void requestPersistentStorage();
  });
  // Pinned categories are mirrored into settings by the dashboard; keep the submenu in sync.
  watchSettings((s) => {
    if (JSON.stringify(s.pinnedDockCategories) !== menuCategoriesKey)
      registerContextMenus(s.pinnedDockCategories);
  });
  browser.contextMenus.onClicked.addListener((info, tab) => void onContextMenu(info, tab));

  browser.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!isMessage(message)) return false;
    const handler = handlers[message.type] as ((m: Message) => Promise<unknown>) | undefined;
    if (!handler) return false;
    handler(message).then(sendResponse, (error: unknown) =>
      sendResponse({ status: "error", ok: false, error: String(error) }),
    );
    return true; // keep the channel open for the async response
  });
});
