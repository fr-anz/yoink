import {
  storageLimitShare,
  thumbnailOf,
  tryLoad,
  type CaptureDeps,
  type PendingBlob,
} from "./capture";
import { fallbackTitle } from "./classifier/classify";
import { parseHttpUrl } from "./classifier/url";
import { storeBlobRefs } from "./db";
import type { PageMetadata } from "./extractors/og";
import { matchingCategories } from "./rules/engine";
import type { SavedItem } from "../types/vault";

export interface EnrichDeps extends Pick<
  CaptureDeps,
  "vault" | "loadImage" | "makeThumbnail" | "storageLimit"
> {
  fetchMetadata: (url: string) => Promise<PageMetadata | undefined>;
  now?: () => number;
}

export const canEnrich = (item: SavedItem) =>
  Boolean(item.url) && (item.type === "link" || item.type === "video" || item.type === "post");

/**
 * Fill in what a URL-only save lacks: page title, description, video
 * channel, preview thumbnail and favicon (both stored locally as blobs). Runs after the item
 * is saved so capture never waits on the network, and is a no-op on any
 * failure. Newly known fields also re-run the auto-filter rules.
 * Returns `true` if the item changed.
 */
export async function enrichItem(itemId: string, deps: EnrichDeps): Promise<boolean> {
  const { vault, loadImage, makeThumbnail, fetchMetadata, now = Date.now } = deps;
  const item = await vault.items.get(itemId);
  const url = parseHttpUrl(item?.url);
  if (!item || !url || !canEnrich(item)) return false;

  const meta = (await fetchMetadata(url.href)) ?? {};
  // At the storage limit, only text is filled in.
  const full = ((await storageLimitShare(deps)) ?? 0) >= 1;
  const [preview, favicon] = await Promise.all([
    item.thumbnailHash || full ? undefined : tryLoad(meta.imageUrl, url.href, loadImage),
    item.faviconHash || full
      ? undefined
      : tryLoad(meta.faviconUrl ?? new URL("/favicon.ico", url).href, url.href, loadImage),
  ]);
  const thumb = preview && (await thumbnailOf(preview, makeThumbnail));

  return vault.transaction("rw", vault.items, vault.blobs, vault.categories, async () => {
    // Re-read: the item may have been undone, trashed or edited meanwhile.
    const fresh = await vault.items.get(itemId);
    if (!fresh) return false;
    const patch: Partial<SavedItem> = {};
    const pending: PendingBlob[] = [];
    if (thumb && !fresh.thumbnailHash) {
      patch.thumbnailHash = thumb.hash;
      pending.push(thumb);
    }
    if (favicon && !fresh.faviconHash) {
      patch.faviconHash = favicon.hash;
      pending.push(favicon);
    }
    if (meta.title && (fresh.title === fallbackTitle(url) || fresh.title === fresh.url)) {
      patch.title = meta.title;
    }
    if (meta.description && !fresh.description) patch.description = meta.description;
    if (meta.authorName && fresh.videoMeta && !fresh.videoMeta.channelName) {
      patch.videoMeta = { ...fresh.videoMeta, channelName: meta.authorName };
    }
    if (fresh.postMeta && !fresh.postMeta.bodyText && meta.description) {
      patch.postMeta = { ...fresh.postMeta, bodyText: meta.description };
    }
    if (!Object.keys(patch).length) return false;

    const next = { ...fresh, ...patch };
    const matched = matchingCategories(next, await vault.categories.toArray())
      .map((c) => c.id)
      .filter((id) => !next.categoryIds.includes(id));
    if (matched.length) patch.categoryIds = [...next.categoryIds, ...matched];

    const ts = now();
    await storeBlobRefs(vault, pending, ts);
    await vault.items.update(itemId, { ...patch, updatedAt: ts });
    return true;
  });
}
