import { looksLikeImageUrl, matchPostPlatform, matchVideoPlatform } from "./registry";
import { canonicalizeUrl, domainOf, parseHttpUrl, parseSourceUrl } from "./url";
import { pdfSource, pdfText } from "../extractors/pdf";
import { buildTextFragmentUrl } from "../extractors/quote";
import { videoInfoFromUrl } from "../extractors/video";
import type { CapturePayload, ExtractedPost, ItemType, SavedItem } from "../../types/vault";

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
  /** Remote media for non-image items, downloaded best-effort at capture time. */
  remoteMedia?: {
    /** Post attachments; the first also becomes the card thumbnail. */
    attachments?: string[];
    avatar?: string;
    /** Preview image (e.g. a YouTube thumbnail); only its WebP thumbnail is kept. */
    preview?: string;
    /** Tried when `preview` is missing or fails, e.g. the dragged thumbnail itself. */
    previewFallback?: string;
  };
};

const MAX_TITLE = 140;

function clean(text: string | undefined): string {
  return (text ?? "").replace(/\s+/g, " ").trim();
}

function truncate(text: string, max = MAX_TITLE): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** Title used when nothing better is known: `host/path`. Enrichment replaces it. */
export function fallbackTitle(url: URL): string {
  return truncate(
    `${url.hostname.replace(/^www\./, "")}${url.pathname === "/" ? "" : url.pathname}`,
  );
}

/** Card title for a post: its headline, else "Author: first line of text". */
function postTitle(post: ExtractedPost): string | undefined {
  if (post.title) return truncate(clean(post.title));
  const who = post.authorName ?? post.authorHandle;
  const line = clean(post.bodyText.split("\n").find((l) => l.trim()));
  if (!line) return who;
  return truncate(who ? `${who}: ${line}` : line);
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
 * A linked image (`<a href><img></a>`) stays an `image` and keeps the `href` as
 * `url`, except when it links to a video: a video thumbnail saves the video,
 * and the dragged image becomes its preview.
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
  const videoThumbnail = Boolean(imageSource && link && !directImage && matchVideoPlatform(link));
  if (imageSource && !videoThumbnail) {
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
    const pdf = payload.pdf ?? pdfSource([payload.pageUrl], pageTitle)?.pdf;
    const pdfUrl = pdf && parseSourceUrl(payload.pageUrl);
    if (pdfUrl) {
      pdfUrl.hash = "";
      const passage = pdfText(text);
      if (!passage) return undefined;
      return {
        ...base,
        type: "quote",
        title: truncate(pageTitle || fileNameFromUrl(pdfUrl) || passage),
        url: pdfUrl.href,
        sourcePageUrl: pdfUrl.href,
        domain: domainOf(pdfUrl.href),
        quoteMeta: {
          text: passage,
          pdf,
          textFragmentUrl: buildTextFragmentUrl(pdfUrl.href, passage, pdf.pageNumber),
        },
      };
    }
    return {
      ...base,
      type: "quote",
      title: truncate(pageTitle || text),
      url: base.sourcePageUrl,
      domain: domainOf(page?.href),
      quoteMeta: { text, textFragmentUrl: buildTextFragmentUrl(base.sourcePageUrl, text) },
    };
  }

  // A live-DOM post is used when the save targets the post itself: its
  // permalink was dragged, or nothing more specific (Save Post / Save Page).
  const post = payload.post;
  const permalink = parseHttpUrl(post?.permalink);
  if (
    post &&
    permalink &&
    (!link || canonicalizeUrl(link.href) === canonicalizeUrl(permalink.href))
  ) {
    const url = canonicalizeUrl(permalink.href);
    const platform = matchPostPlatform(permalink) ?? post.platform;
    return {
      ...base,
      type: "post",
      title: postTitle(post) || fallbackTitle(permalink),
      url,
      domain: domainOf(url),
      postMeta: {
        platform,
        authorName: post.authorName,
        authorHandle: post.authorHandle,
        bodyText: post.bodyText,
        publishedAt: post.publishedAt,
        attachmentHashes: [],
      },
      remoteMedia: { attachments: post.imageUrls, avatar: post.avatarUrl },
    };
  }

  const target = link ?? page;
  if (!target) return undefined;

  const url = canonicalizeUrl(target.href);
  const isPage = !link || (page !== undefined && canonicalizeUrl(page.href) === url);
  const linkText = clean(payload.linkText);
  const imageAlt = clean(payload.imageAlt);
  const videoPlatform = matchVideoPlatform(target);
  const video = videoPlatform
    ? { ...videoInfoFromUrl(target.href), ...payload.video, platform: videoPlatform }
    : undefined;
  const title =
    truncate(
      clean(video?.title) ||
        (linkText && linkText !== link?.href ? linkText : "") ||
        imageAlt ||
        (isPage ? (pageTitle ?? "") : "") ||
        text,
    ) || fallbackTitle(target);
  const common = { ...base, title, url, domain: domainOf(url) };

  const postPlatform = matchPostPlatform(target);
  if (postPlatform) {
    return {
      ...common,
      type: "post",
      postMeta: { platform: postPlatform, bodyText: text, attachmentHashes: [] },
    };
  }

  if (video) {
    const { channelName, timestampSeconds, thumbnailUrl } = video;
    // A dragged thumbnail backs up the canonical one (hover frames can be animated or blank).
    const dragged = payload.imageDataUrl ?? parseHttpUrl(payload.imageUrl, payload.pageUrl)?.href;
    return {
      ...common,
      type: "video",
      videoMeta: { platform: video.platform, channelName, timestampSeconds },
      remoteMedia:
        thumbnailUrl || dragged ? { preview: thumbnailUrl, previewFallback: dragged } : undefined,
    };
  }

  return { ...common, type: "link" };
}

/** Duplicate key for URL-identified types; images dedupe on their media hash instead. */
export function urlDedupeKey(type: ItemType, url: string | undefined): string | undefined {
  return type === "image" || type === "quote" ? undefined : url;
}
