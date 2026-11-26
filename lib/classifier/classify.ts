import { looksLikeImageUrl, matchPostPlatform, matchVideoPlatform } from "./registry";
import { canonicalizeUrl, domainOf, parseHttpUrl } from "./url";
import type { CapturePayload, ItemType, SavedItem } from "../../types/vault";

/** Item fields derived from a payload alone (no media bytes, ids or timestamps). */
export type Classification = Pick<
  SavedItem,
  | "type"
  | "title"
  | "url"
  | "domain"
  | "sourcePageUrl"
  | "sourcePageTitle"
  | "postMeta"
  | "videoMeta"
  | "quoteMeta"
> & {
  /** Image to store locally: a `data:`/`blob:`/http(s) URL. Set only for `image`. */
  imageSource?: string;
  imageAlt?: string;
};

const MAX_TITLE = 140;

function clean(text: string | undefined): string {
  return (text ?? "").replace(/\s+/g, " ").trim();
}

function truncate(text: string, max = MAX_TITLE): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

function fileNameFromUrl(url: URL | undefined): string {
  const last = url?.pathname.split("/").findLast(Boolean);
  if (!last) return "";
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

/**
 * Deterministic offline classifier. Waterfall:
 * 1. image bytes / `<img>` / direct image URL → `image`
 * 2. selected text without a target URL → `quote`
 * 3. social/forum permalink → `post`
 * 4. video platform URL → `video`
 * 5. any other web URL → `link`
 *
 * A linked image (`<a href><img></a>`) stays an `image` and keeps the `href` as `url`.
 * Returns `undefined` when the payload holds nothing saveable.
 */
export function classify(payload: CapturePayload): Classification | undefined {
  const page = parseHttpUrl(payload.pageUrl);
  const link = parseHttpUrl(payload.linkUrl, payload.pageUrl);
  const text = clean(payload.text);
  const pageTitle = clean(payload.pageTitle) || undefined;
  const base = {
    sourcePageUrl: page ? canonicalizeUrl(page.href) : undefined,
    sourcePageTitle: pageTitle,
  };

  const directImage = !payload.imageUrl && link && looksLikeImageUrl(link) ? link.href : undefined;
  const imageSource = payload.imageDataUrl ?? payload.imageUrl ?? directImage;
  if (imageSource) {
    const imageUrl = parseHttpUrl(payload.imageUrl ?? directImage, payload.pageUrl);
    const target = directImage ? undefined : link;
    const url = target?.href ?? imageUrl?.href;
    const alt = clean(payload.imageAlt) || undefined;
    return {
      ...base,
      type: "image",
      title: truncate(
        alt ||
          clean(payload.linkText) ||
          clean(payload.fileName) ||
          fileNameFromUrl(imageUrl) ||
          pageTitle ||
          "Image",
      ),
      url: url ? canonicalizeUrl(url) : undefined,
      domain: domainOf(url ?? page?.href),
      imageSource: payload.imageDataUrl ?? imageUrl?.href ?? imageSource,
      imageAlt: alt,
    };
  }

  if (text && !link) {
    return {
      ...base,
      type: "quote",
      title: truncate(pageTitle || text),
      url: base.sourcePageUrl,
      domain: domainOf(page?.href),
      quoteMeta: { text },
    };
  }

  const target = link ?? page;
  if (!target) return undefined;

  const url = canonicalizeUrl(target.href);
  const isPage = !link || (page !== undefined && canonicalizeUrl(page.href) === url);
  const linkText = clean(payload.linkText);
  const title = truncate(
    (linkText && linkText !== link?.href ? linkText : "") ||
      (isPage ? pageTitle : undefined) ||
      text ||
      `${target.hostname.replace(/^www\./, "")}${target.pathname === "/" ? "" : target.pathname}`,
  );
  const common = { ...base, title, url, domain: domainOf(url) };

  const postPlatform = matchPostPlatform(target);
  if (postPlatform) {
    return {
      ...common,
      type: "post",
      postMeta: { platform: postPlatform, bodyText: text, attachmentHashes: [] },
    };
  }

  const videoPlatform = matchVideoPlatform(target);
  if (videoPlatform) return { ...common, type: "video", videoMeta: { platform: videoPlatform } };

  return { ...common, type: "link" };
}

/** Duplicate key for URL-identified types; images dedupe on their media hash instead. */
export function urlDedupeKey(type: ItemType, url: string | undefined): string | undefined {
  return type === "image" || type === "quote" ? undefined : url;
}
