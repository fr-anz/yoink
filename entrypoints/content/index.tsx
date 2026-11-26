import { createRoot, type Root } from "react-dom/client";
import { browser } from "wxt/browser";
import { createShadowRootUi } from "wxt/utils/content-script-ui/shadow-root";
import { defineContentScript } from "wxt/utils/define-content-script";

import { FloatingDock, pushToast } from "./FloatingDock";
import "./dock.css";
import { liveContext } from "../../lib/extractors/drag";
import { readImageInPage } from "../../lib/media/fetcher";
import { isMessage, type MessageResponse } from "../../lib/messages";

function findImage(url: string): HTMLImageElement | undefined {
  return Array.from(document.images).find((img) => img.currentSrc === url || img.src === url);
}

export default defineContentScript({
  matches: ["<all_urls>"],
  cssInjectionMode: "ui",
  async main(ctx) {
    const ui = await createShadowRootUi<Root>(ctx, {
      name: "extdrop-dock",
      position: "inline",
      anchor: "html",
      // Keep page keyboard shortcuts from firing while interacting with the toast.
      isolateEvents: true,
      onMount(container, _shadow, host) {
        const root = createRoot(container);
        root.render(<FloatingDock host={host} />);
        return root;
      },
      onRemove(root) {
        root?.unmount();
      },
    });
    ui.mount();

    // Remember what was right-clicked so "Save Post" can read the post around it.
    let contextTarget: Element | undefined;
    const onContextMenu = (e: MouseEvent) => {
      const [target] = e.composedPath();
      contextTarget = target instanceof Element ? target : undefined;
    };
    window.addEventListener("contextmenu", onContextMenu, true);
    ctx.onInvalidated(() => window.removeEventListener("contextmenu", onContextMenu, true));

    browser.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!isMessage(message)) return false;
      if (message.type === "SHOW_TOAST") {
        pushToast(message.result);
        sendResponse({ ok: true } satisfies MessageResponse<"SHOW_TOAST">);
        return false;
      }
      if (message.type === "READ_CONTEXT") {
        const context = contextTarget
          ? liveContext(contextTarget, message.url ?? location.href)
          : {};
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
