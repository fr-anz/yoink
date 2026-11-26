import { takeDragContext } from "../../lib/dragContext";
import { imageFiles, pickLargestFromSrcset } from "../../lib/extractors/drag";
import type { CapturePayload } from "../../types/vault";

const noop = () => {};

interface DropSnapshot {
  files: File[];
  uris: string[];
  text: string;
  html: string;
}

/** Copy everything needed out of a DataTransfer; it is unreadable after the event returns. */
export function snapshotDataTransfer(dt: DataTransfer | null): DropSnapshot {
  return {
    files: imageFiles(dt),
    uris: (dt?.getData("text/uri-list") ?? "")
      .split(/\r?\n/)
      .filter((line) => line && !line.startsWith("#")),
    text: dt?.getData("text/plain").trim() ?? "",
    html: dt?.getData("text/html") ?? "",
  };
}

/**
 * Extract the dragged `<img>`/`<a>` from `text/html`. DOMParser documents are
 * inert (no script execution, no resource loads), and nothing is inserted.
 */
function parseDraggedHtml(html: string): Partial<CapturePayload> {
  if (!html) return {};
  const doc = new DOMParser().parseFromString(html, "text/html");
  const img = doc.querySelector("img");
  const anchor = doc.querySelector<HTMLAnchorElement>("a[href]");
  const src = img?.getAttribute("src") ?? undefined;
  const srcset = img?.getAttribute("srcset");
  return {
    imageUrl: (srcset && src ? pickLargestFromSrcset(srcset, src) : undefined) ?? src,
    imageAlt: img?.getAttribute("alt") ?? undefined,
    linkUrl: anchor?.getAttribute("href") ?? undefined,
    linkText: anchor?.textContent?.trim() || undefined,
  };
}

/** Turn a native drop/paste into capture payloads, preferring buffered live-DOM context. */
export async function payloadsFromSnapshot(
  snap: DropSnapshot,
  source: "sidepanel" | "paste",
): Promise<{ payloads: CapturePayload[]; revoke: () => void }> {
  if (snap.files.length) {
    const urls = snap.files.map((f) => URL.createObjectURL(f));
    return {
      payloads: snap.files.map((file, i) => ({
        source,
        imageDataUrl: urls[i],
        fileName: file.name,
      })),
      revoke: () => urls.forEach((u) => URL.revokeObjectURL(u)),
    };
  }

  const buffered =
    source === "sidepanel"
      ? await takeDragContext({ urls: snap.uris, text: snap.text })
      : undefined;
  if (buffered) return { payloads: [{ ...buffered, source }], revoke: noop };

  const fromHtml = parseDraggedHtml(snap.html);
  const uri = snap.uris[0] ?? (/^https?:\/\/\S+$/.test(snap.text) ? snap.text : undefined);
  const payload: CapturePayload = {
    source,
    ...fromHtml,
    linkUrl: fromHtml.linkUrl ?? (fromHtml.imageUrl === uri ? undefined : uri),
    text: !uri && !fromHtml.imageUrl ? snap.text || undefined : undefined,
  };
  const empty = !payload.imageUrl && !payload.linkUrl && !payload.text;
  return { payloads: empty ? [] : [payload], revoke: noop };
}
