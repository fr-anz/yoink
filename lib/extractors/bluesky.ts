import { absUrl, imageUrls, lineText, parseTime, readableText } from "./dom";
import type { ExtractedPost } from "../../types/vault";

/** Feed thumbnails → full-size rendition on the Bluesky CDN. */
export const upgradeBskyImage = (url: string) =>
  url.replace("/img/feed_thumbnail/", "/img/feed_fullsize/");

/** Bluesky web app: feed items and thread items carry `data-testid="…-by-<handle>"`. */
export function extractBluesky(el: Element, pageUrl: string): ExtractedPost | undefined {
  const item = el.closest(
    '[data-testid^="feedItem-by-"], [data-testid^="postThreadItem-by-"], [data-testid^="postThreadItem"]',
  );
  if (!item) return undefined;
  const testId = item.getAttribute("data-testid") ?? "";
  const handle = /-by-(.+)$/.exec(testId)?.[1];
  const postLink = item.querySelector('a[href*="/post/"]');
  const profileLinks = Array.from(item.querySelectorAll('a[href^="/profile/"]'));
  const authorName = profileLinks
    .map((a) => lineText(a))
    .find((t) => t && !t.startsWith("@") && t !== handle);
  const avatar = item.querySelector('img[src*="/avatar"]');
  return {
    platform: "bluesky",
    permalink: absUrl(postLink?.getAttribute("href"), pageUrl) ?? pageUrl,
    authorName,
    authorHandle: handle ? `@${handle}` : undefined,
    avatarUrl: avatar ? absUrl(avatar.getAttribute("src"), pageUrl) : undefined,
    bodyText: readableText(item.querySelector('[data-testid="postText"]')),
    publishedAt: parseTime(
      postLink?.getAttribute("data-tooltip") ?? postLink?.getAttribute("aria-label"),
    ),
    imageUrls: imageUrls(item.querySelectorAll('img[src*="/img/feed_"]'), {
      upgrade: upgradeBskyImage,
    }),
  };
}
