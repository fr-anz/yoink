import { absUrl, imageUrls, lineText, parseTime, readableText } from "./dom";
import type { ExtractedPost } from "../../types/vault";

/** Instagram: posts render inside `<article>`; the caption is the first `<h1>`. */
export function extractInstagram(el: Element, pageUrl: string): ExtractedPost | undefined {
  const article = el.closest("article");
  if (!article) return undefined;
  const time = article.querySelector("time[datetime]");
  const permalink =
    absUrl(time?.closest("a[href]")?.getAttribute("href"), pageUrl) ??
    absUrl(
      article.querySelector('a[href*="/p/"], a[href*="/reel/"]')?.getAttribute("href"),
      pageUrl,
    );
  const handle = lineText(article.querySelector('header a[href^="/"]:not([href*="/explore/"])'));
  const avatar = article.querySelector('header img, img[alt*="profile picture"]');
  const media = Array.from(article.querySelectorAll("img")).filter(
    (img) => img !== avatar && !/profile picture/i.test(img.getAttribute("alt") ?? ""),
  );
  return {
    platform: "instagram",
    permalink,
    authorHandle: handle ? `@${handle.replace(/^@/, "")}` : undefined,
    avatarUrl: avatar ? absUrl(avatar.getAttribute("src"), pageUrl) : undefined,
    bodyText: readableText(article.querySelector("h1")),
    publishedAt: parseTime(time?.getAttribute("datetime")),
    imageUrls: imageUrls(media),
  };
}
