import { extractBluesky } from "./bluesky";
import { extractHackerNews } from "./hackernews";
import { extractInstagram } from "./instagram";
import { extractLinkedIn } from "./linkedin";
import { extractReddit } from "./reddit";
import { extractThreads } from "./threads";
import { extractX } from "./x";
import { matchPostPlatform } from "../classifier/registry";
import type { ExtractedPost } from "../../types/vault";

type Extractor = (el: Element, pageUrl: string) => ExtractedPost | undefined;

const EXTRACTORS: Array<[RegExp, Extractor]> = [
  [/^(mobile\.)?(x|twitter)\.com$/, extractX],
  [/(^|\.)reddit\.com$/, extractReddit],
  [/^bsky\.app$/, extractBluesky],
  [/^instagram\.com$/, extractInstagram],
  [/^threads\.(net|com)$/, extractThreads],
  [/^linkedin\.com$/, extractLinkedIn],
  [/^news\.ycombinator\.com$/, extractHackerNews],
];

/** Host patterns with a live-DOM extractor (used for the "Save Post" menu). */
export const POST_PAGE_PATTERNS = [
  "*://*.x.com/*",
  "*://x.com/*",
  "*://*.twitter.com/*",
  "*://twitter.com/*",
  "*://*.reddit.com/*",
  "*://bsky.app/*",
  "*://*.instagram.com/*",
  "*://*.threads.net/*",
  "*://*.threads.com/*",
  "*://*.linkedin.com/*",
  "*://news.ycombinator.com/*",
];

/**
 * Extract the post around `el` on a supported platform. Never throws: site
 * DOMs change, and capture must fall back to URL-based classification.
 * Returns `undefined` when there is no recognizable post with content.
 */
export function extractPost(el: Element, pageUrl: string): ExtractedPost | undefined {
  let host: string;
  try {
    host = new URL(pageUrl).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return undefined;
  }
  const extractor = EXTRACTORS.find(([re]) => re.test(host))?.[1];
  if (!extractor) return undefined;
  try {
    const post = extractor(el, pageUrl);
    if (!post || !(post.bodyText || post.title || post.imageUrls.length)) return undefined;
    // On a post's own page the permalink is the page itself.
    const page = new URL(pageUrl);
    const permalink = post.permalink ?? (matchPostPlatform(page) ? page.href : undefined);
    return permalink ? { ...post, permalink } : undefined;
  } catch {
    return undefined;
  }
}
