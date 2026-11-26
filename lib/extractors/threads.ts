import { absUrl, imageUrls, lineText, parseTime, readableText } from "./dom";
import type { ExtractedPost } from "../../types/vault";

/** Threads: each post is a `[data-pressable-container]` with a `/@user/post/…` time link. */
export function extractThreads(el: Element, pageUrl: string): ExtractedPost | undefined {
  const container = el.closest("[data-pressable-container]");
  if (!container) return undefined;
  const time = container.querySelector("time[datetime]");
  const postLink = time?.closest("a[href]") ?? container.querySelector('a[href*="/post/"]');
  const profile = container.querySelector('a[href^="/@"]:not([href*="/post/"])');
  const handle = /^\/@([^/]+)/.exec(profile?.getAttribute("href") ?? "")?.[1];
  const avatar = container.querySelector('img[alt*="profile picture"]');
  // The body is the largest text block that is not the author line.
  const body = Array.from(container.querySelectorAll('[dir="auto"]'))
    .filter((n) => !n.closest('a[href^="/@"]'))
    .map((n) => readableText(n))
    .toSorted((a, b) => b.length - a.length)[0];
  return {
    platform: "threads",
    permalink: absUrl(postLink?.getAttribute("href"), pageUrl),
    authorName: lineText(profile),
    authorHandle: handle ? `@${handle}` : undefined,
    avatarUrl: avatar ? absUrl(avatar.getAttribute("src"), pageUrl) : undefined,
    bodyText: body ?? "",
    publishedAt: parseTime(time?.getAttribute("datetime")),
    imageUrls: imageUrls(
      Array.from(container.querySelectorAll("img")).filter((img) => img !== avatar),
    ),
  };
}
