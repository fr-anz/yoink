import { absUrl, imageUrls, lineText, parseTime, readableText } from "./dom";
import type { ExtractedPost } from "../../types/vault";

/** `pbs.twimg.com/media/…?name=small` → the large rendition. */
export function upgradeTwimg(url: string): string {
  try {
    const u = new URL(url);
    if (u.hostname !== "pbs.twimg.com" || !u.pathname.startsWith("/media/")) return url;
    u.searchParams.set("name", "large");
    return u.href;
  } catch {
    return url;
  }
}

/** X / Twitter: `<article data-testid="tweet">`. */
export function extractX(el: Element, pageUrl: string): ExtractedPost | undefined {
  const article = el.closest('article[data-testid="tweet"], article');
  if (!article) return undefined;
  const userName = article.querySelector('[data-testid="User-Name"]');
  const parts = Array.from(userName?.querySelectorAll("span") ?? [])
    .map((s) => lineText(s))
    .filter((t): t is string => Boolean(t));
  const authorHandle = parts.find((t) => /^@\w+$/.test(t));
  const authorName = parts.find((t) => t !== authorHandle && !t.startsWith("@") && t !== "·");
  const time = article.querySelector("time[datetime]");
  const permalink = absUrl(
    time?.closest("a[href]")?.getAttribute("href") ??
      article.querySelector('a[href*="/status/"]')?.getAttribute("href"),
    pageUrl,
  );
  const avatar = article.querySelector('[data-testid="Tweet-User-Avatar"] img');
  return {
    platform: "x",
    permalink,
    authorName,
    authorHandle,
    avatarUrl: avatar ? absUrl(avatar.getAttribute("src"), pageUrl) : undefined,
    bodyText: readableText(article.querySelector('[data-testid="tweetText"]')),
    publishedAt: parseTime(time?.getAttribute("datetime")),
    imageUrls: imageUrls(article.querySelectorAll('[data-testid="tweetPhoto"] img'), {
      upgrade: upgradeTwimg,
    }),
  };
}
