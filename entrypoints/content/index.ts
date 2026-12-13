import { browser } from "wxt/browser";
import { createShadowRootUi } from "wxt/utils/content-script-ui/shadow-root";
import { defineContentScript } from "wxt/utils/define-content-script";

import { createDock, type Dock } from "./dock";
import "./dock.css";
import { passageRange, pdfSelection } from "../../lib/extractors/pdf";
import { liveContext } from "../../lib/extractors/drag";
import { readImageInPage } from "../../lib/media/fetcher";
import { sendMessage, isMessage, type MessageResponse } from "../../lib/messages";

function findImage(url: string): HTMLImageElement | undefined {
  for (const img of document.images) if (img.currentSrc === url || img.src === url) return img;
}

export default defineContentScript({
  matches: ["<all_urls>"],
  allFrames: true,
  cssInjectionMode: "ui",
  async main(ctx) {
    if (window !== window.top) {
      // Embedded viewers can supply context without mounting another dock in every iframe.
      browser.runtime.onMessage.addListener((message, _sender, reply) => {
        if (isMessage(message) && message.type === "READ_PDF") reply(pdfSelection(document) ?? {});
        return false;
      });
      ctx.addEventListener(
        window,
        "dragstart",
        () => {
          const pdf = pdfSelection(document);
          if (pdf?.text)
            void sendMessage({ type: "DRAG_CONTEXT", payload: { source: "dock", ...pdf } }).catch(
              () => {},
            );
        },
        true,
      );
      return;
    }
    const ui = await createShadowRootUi<Dock>(ctx, {
      name: "yoink-dock",
      position: "inline",
      anchor: "html",
      // Keep page keyboard shortcuts from firing while interacting with the toast.
      isolateEvents: true,
      onMount: (container, _shadow, host) => createDock(container, host),
      onRemove: (dock) => dock?.destroy(),
    });
    ui.mount();

    // Remember what was right-clicked so "Save Post" can read the post around it.
    let contextTarget: WeakRef<Element> | undefined;
    const onContextMenu = (e: MouseEvent) => {
      const [target] = e.composedPath();
      contextTarget = target instanceof Element ? new WeakRef(target) : undefined;
    };
    window.addEventListener("contextmenu", onContextMenu, true);
    ctx.onInvalidated(() => window.removeEventListener("contextmenu", onContextMenu, true));

    browser.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!isMessage(message)) return false;
      if (message.type === "SHOW_TOAST") {
        ui.mounted?.pushToast(message.result);
        sendResponse({ ok: true } satisfies MessageResponse<"SHOW_TOAST">);
        return false;
      }
      if (message.type === "HIGHLIGHT_PDF") {
        const page =
          location.href.split("#")[0] === message.url
            ? document.querySelector(`.page[data-page-number="${message.pageNumber}"]`)
            : null;
        const layer = page?.querySelector(".textLayer");
        if (!layer) page?.scrollIntoView({ block: "center" });
        const range = layer && passageRange(layer, message.text, message.textOffset);
        if (range) {
          const selection = document.getSelection();
          selection?.removeAllRanges();
          selection?.addRange(range);
          range.startContainer.parentElement?.scrollIntoView({ block: "center" });
        }
        sendResponse({ ok: Boolean(range) });
        return false;
      }
      if (message.type === "READ_PDF") {
        sendResponse(pdfSelection(document) ?? {});
        return false;
      }
      if (message.type === "READ_CONTEXT") {
        const target = contextTarget?.deref();
        const context = target ? liveContext(target, message.url ?? location.href) : {};
        sendResponse(context satisfies MessageResponse<"READ_CONTEXT">);
        return false;
      }
      if (message.type === "READ_IMAGE") {
        void readImageInPage(message.url, findImage(message.url)).then((dataUrl) =>
          sendResponse({ dataUrl } satisfies MessageResponse<"READ_IMAGE">),
        );
        return true;
      }
      return false;
    });
  },
});
