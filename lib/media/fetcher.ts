import { browser } from "wxt/browser";

import { asImageBlob } from "./mime";

/** Hard cap so one huge drop cannot exhaust memory or the 64 MiB message limit. */
export const MAX_IMAGE_BYTES = 40 * 1024 * 1024;

function assertSize(blob: Blob): Blob {
  if (blob.size === 0) throw new Error("Image is empty");
  if (blob.size > MAX_IMAGE_BYTES) throw new Error("Image is larger than 40 MB");
  return blob;
}

const isInlineUrl = (url: string) => url.startsWith("data:") || url.startsWith("blob:");

export async function blobFromDataUrl(dataUrl: string): Promise<Blob> {
  return (await fetch(dataUrl)).blob();
}

export async function blobToDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const prefix = `data:${blob.type || "application/octet-stream"};base64,`;
  if (typeof bytes.toBase64 === "function") return prefix + bytes.toBase64();
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return prefix + btoa(binary);
}

/**
 * Tier 2 (content script): read image bytes with the page's own cookies and
 * origin. Only same-origin and inline URLs are attempted (cross-origin would
 * hit page CORS); the decoded `<img>` is drawn to a canvas as a fallback.
 * Returns `undefined` so the caller can fall through to the background fetch.
 */
export async function readImageInPage(
  url: string,
  img?: HTMLImageElement,
): Promise<string | undefined> {
  try {
    if (isInlineUrl(url) || new URL(url, location.href).origin === location.origin) {
      const res = await fetch(url, { credentials: "include" });
      if (res.ok) return await blobToDataUrl(assertSize(await asImageBlob(await res.blob())));
    }
  } catch {
    // fall through to canvas / background fetch
  }
  if (!img?.complete || !img.naturalWidth) return undefined;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    canvas.getContext("2d")?.drawImage(img, 0, 0);
    return canvas.toDataURL("image/png");
  } catch {
    return undefined; // tainted canvas: cross-origin image without CORS
  }
}

/**
 * Session rules are shared by every extension context. The background uses ids
 * below `PAGE_RULE_BASE`, pages (Side Panel, Dashboard) ids above it, so the
 * background's startup cleanup never touches a rule an open page is still using.
 */
const PAGE_RULE_BASE = 1_000_000_000;
const randomId = () => Math.floor(Math.random() * 1_000_000) + 1;
let nextRuleId = PAGE_RULE_BASE + randomId();
/** Startup cleanup; new rules wait for it so it can never remove a live one. */
let cleanup: Promise<void> = Promise.resolve();

/**
 * Remove the background's Referer rules left behind when it was terminated
 * mid-fetch (the `finally` below never ran). Call once when the background
 * starts (and only there; it also moves this context to the background id
 * range): no fetch from a previous instance can still be in flight.
 */
export function clearStaleRefererRules(): Promise<void> {
  nextRuleId = randomId();
  cleanup = (async () => {
    const dnr = browser.declarativeNetRequest;
    if (!dnr?.getSessionRules) return;
    const stale = (await dnr.getSessionRules()).filter((r) => r.id < PAGE_RULE_BASE);
    if (stale.length) await dnr.updateSessionRules({ removeRuleIds: stale.map((r) => r.id) });
  })().catch(() => {});
  return cleanup;
}

/**
 * Add a session-scoped DNR rule that sets `Referer` for requests to exactly
 * `url` made by this extension, so hotlink-protected CDNs serve the image.
 * Session rules (unlike dynamic rules) cannot outlive a browser restart if
 * cleanup is skipped by a crash.
 */
async function withRefererRule<T>(url: string, referer: string, run: () => Promise<T>) {
  const dnr = browser.declarativeNetRequest;
  // `*`, `^` and `|` are urlFilter syntax; skip the rule rather than mis-match.
  if (!dnr?.updateSessionRules || /[*^|]/.test(url)) return run();
  await cleanup;
  const id = nextRuleId++;
  await dnr.updateSessionRules({
    addRules: [
      {
        id,
        priority: 1,
        action: {
          type: "modifyHeaders",
          requestHeaders: [{ header: "Referer", operation: "set", value: referer }],
        },
        condition: {
          urlFilter: `|${url}|`,
          resourceTypes: ["xmlhttprequest", "other"],
          // Chrome: the extension id. Firefox: the moz-extension UUID (runtime.id is the add-on id there).
          initiatorDomains: [new URL(browser.runtime.getURL("/")).hostname],
        },
      },
    ],
  });
  try {
    return await run();
  } finally {
    await dnr.updateSessionRules({ removeRuleIds: [id] });
  }
}

/** Tier 3 (extension context): host-permission fetch with a scoped `Referer` override. */
export async function fetchImageWithReferer(url: string, referer?: string): Promise<Blob> {
  const request = async () => {
    const res = await fetch(url, { credentials: "include", referrerPolicy: "no-referrer" });
    if (!res.ok) throw new Error(`Image request failed (${res.status})`);
    return res.blob();
  };
  const blob = referer?.startsWith("http")
    ? await withRefererRule(url, referer, request)
    : await request();
  return assertSize(await asImageBlob(blob));
}

/**
 * Resolve any image source to a validated, correctly typed Blob:
 * tier 1 inline `data:`/`blob:` URLs are decoded directly; anything else
 * goes through the referer-aware extension fetch.
 */
export async function loadImageBlob(source: string, referer?: string): Promise<Blob> {
  if (isInlineUrl(source)) return assertSize(await asImageBlob(await blobFromDataUrl(source)));
  return fetchImageWithReferer(source, referer);
}
