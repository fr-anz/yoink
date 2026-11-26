import { browser, type Browser } from "wxt/browser";
import { defineBackground } from "wxt/utils/define-background";

import { captureItem, undoCapture, type CaptureDeps } from "../lib/capture";
import { db, requestPersistentStorage } from "../lib/db";
import { bufferDragContext } from "../lib/dragContext";
import { blobToDataUrl, fetchImageWithReferer, loadImageBlob } from "../lib/media/fetcher";
import { makeThumbnail } from "../lib/media/thumbnail";
import {
  isMessage,
  sendTabMessage,
  type Message,
  type MessageResponse,
  type MessageType,
} from "../lib/messages";
import type { CapturePayload } from "../types/vault";

const deps: CaptureDeps = { vault: db, loadImage: loadImageBlob, makeThumbnail };

const MENU = {
  image: "save-image",
  link: "save-link",
  selection: "save-selection",
  page: "save-page",
} as const;

function registerContextMenus() {
  browser.contextMenus.removeAll(() => {
    browser.contextMenus.create({ id: MENU.image, title: "Save Image", contexts: ["image"] });
    browser.contextMenus.create({ id: MENU.link, title: "Save Link", contexts: ["link"] });
    browser.contextMenus.create({
      id: MENU.selection,
      title: "Save Selection",
      contexts: ["selection"],
    });
    browser.contextMenus.create({ id: MENU.page, title: "Save Page", contexts: ["page"] });
  });
}

async function openDashboard() {
  const url = browser.runtime.getURL("/dashboard.html");
  const [existing] = await browser.tabs.query({ url });
  if (existing?.id !== undefined) {
    await browser.tabs.update(existing.id, { active: true });
    if (existing.windowId !== undefined)
      await browser.windows.update(existing.windowId, { focused: true });
  } else {
    await browser.tabs.create({ url });
  }
  return { ok: true };
}

/** Prefer the page's own cookies (content script) before the extension fetch. */
async function readImageViaTab(tab: Browser.tabs.Tab | undefined, frameId: number, url: string) {
  if (tab?.id === undefined) return undefined;
  try {
    return (await sendTabMessage(tab.id, { type: "READ_IMAGE", url }, frameId)).dataUrl;
  } catch {
    return undefined; // no content script on this page (e.g. chrome:// or PDF)
  }
}

async function onContextMenu(info: Browser.contextMenus.OnClickData, tab?: Browser.tabs.Tab) {
  const page = { pageUrl: info.pageUrl || tab?.url, pageTitle: tab?.title };
  const frameId = info.frameId ?? 0;
  let payload: CapturePayload;
  switch (info.menuItemId) {
    case MENU.image:
      payload = {
        source: "contextMenu",
        ...page,
        imageUrl: info.srcUrl,
        imageDataUrl: info.srcUrl ? await readImageViaTab(tab, frameId, info.srcUrl) : undefined,
        linkUrl: info.linkUrl,
      };
      break;
    case MENU.link:
      payload = {
        source: "contextMenu",
        ...page,
        linkUrl: info.linkUrl,
        linkText: info.selectionText,
      };
      break;
    case MENU.selection:
      payload = { source: "contextMenu", ...page, text: info.selectionText };
      break;
    case MENU.page:
      payload = { source: "contextMenu", ...page };
      break;
    default:
      return;
  }
  const result = await captureItem(payload, deps);
  if (tab?.id !== undefined) {
    sendTabMessage(tab.id, { type: "SHOW_TOAST", result }, frameId).catch(() => {});
  }
}

type Handlers = {
  [T in MessageType]?: (msg: Message<T>) => Promise<MessageResponse<T>>;
};

const handlers: Handlers = {
  CAPTURE_ITEM: ({ payload }) => captureItem(payload, deps),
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

  browser.runtime.onInstalled.addListener(() => {
    registerContextMenus();
    void requestPersistentStorage();
  });
  browser.runtime.onStartup.addListener(() => void requestPersistentStorage());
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
