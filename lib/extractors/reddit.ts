import { absUrl, imageUrls, lineText, readableText } from "./dom";
import type { ExtractedPost } from "../../types/vault";

const IMAGE_HOSTS = /(^|\.)(redd\.it|redditmedia\.com|redditstatic\.com)$/;

/** Keep only post media; avatars, awards and community icons are excluded. */
function isPostImage(img: Element): boolean {
  const src = img.getAttribute("src") ?? "";
  try {
    const { hostname, pathname } = new URL(src, "https://www.reddit.com");
    return IMAGE_HOSTS.test(hostname) && !/avatar|award|communityIcon|snoo/i.test(pathname);
  } catch {
    return false;
  }
}

/** New Reddit `<shreddit-post>` (attributes carry the metadata) and old Reddit `.thing`. */
export function extractReddit(el: Element, pageUrl: string): ExtractedPost | undefined {
  const shreddit = el.closest("shreddit-post");
  if (shreddit) {
    const attr = (name: string) => shreddit.getAttribute(name) ?? undefined;
    const created = attr("created-timestamp");
    const author = attr("author");
    const title = attr("post-title") ?? lineText(shreddit.querySelector('[slot="title"]'));
    return {
      platform: "reddit",
      permalink: absUrl(attr("permalink"), pageUrl),
      title,
      authorName: attr("subreddit-prefixed-name"),
      authorHandle: author ? `u/${author}` : undefined,
      bodyText: readableText(shreddit.querySelector('[slot="text-body"]')),
      publishedAt: created ? Date.parse(created) || undefined : undefined,
      imageUrls: imageUrls(Array.from(shreddit.querySelectorAll("img")).filter(isPostImage)),
    };
  }

  const thing = el.closest(".thing[data-fullname]");
  if (!thing) return undefined;
  const data = (name: string) => thing.getAttribute(`data-${name}`) ?? undefined;
  const timestamp = Number(data("timestamp"));
  const author = data("author");
  const subreddit = data("subreddit-prefixed") ?? data("subreddit");
  const directImage = absUrl(data("url"), pageUrl);
  return {
    platform: "reddit",
    permalink: absUrl(data("permalink"), pageUrl),
    title: lineText(thing.querySelector("a.title")),
    authorName: subreddit && !subreddit.startsWith("r/") ? `r/${subreddit}` : subreddit,
    authorHandle: author ? `u/${author}` : undefined,
    bodyText: readableText(thing.querySelector(".usertext-body .md")),
    publishedAt: Number.isFinite(timestamp) && timestamp > 0 ? timestamp : undefined,
    imageUrls:
      directImage && /\.(jpe?g|png|gif|webp)$/i.test(new URL(directImage).pathname)
        ? [directImage]
        : [],
  };
}
