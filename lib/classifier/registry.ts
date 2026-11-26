import type { PostPlatform, VideoPlatform } from "../../types/vault";

interface Rule<P> {
  platform: P;
  host: RegExp;
  /** Matched against `pathname + search` so non-post pages (profiles, home) fall through. */
  path: RegExp;
}

const POST_RULES: Rule<PostPlatform>[] = [
  { platform: "x", host: /^(mobile\.)?(x|twitter)\.com$/, path: /^\/[^/]+\/status\/\d+/ },
  { platform: "reddit", host: /(^|\.)reddit\.com$/, path: /^\/r\/[^/]+\/comments\// },
  { platform: "reddit", host: /^redd\.it$/, path: /^\/\w+/ },
  { platform: "bluesky", host: /^bsky\.app$/, path: /^\/profile\/[^/]+\/post\// },
  { platform: "instagram", host: /^instagram\.com$/, path: /^\/(p|reels?)\/[^/]+/ },
  { platform: "threads", host: /^threads\.(net|com)$/, path: /^\/@[^/]+\/post\// },
  { platform: "linkedin", host: /^linkedin\.com$/, path: /^\/(posts|feed\/update)\// },
  { platform: "hn", host: /^news\.ycombinator\.com$/, path: /^\/item\?(.*&)?id=\d+/ },
];

const VIDEO_RULES: Rule<VideoPlatform>[] = [
  {
    platform: "youtube",
    host: /^(m\.|music\.)?youtube\.com$/,
    path: /^\/(watch\?(.*&)?v=|shorts\/|live\/)/,
  },
  { platform: "youtube", host: /^youtu\.be$/, path: /^\/[\w-]+/ },
  { platform: "vimeo", host: /^vimeo\.com$/, path: /^\/(\d+|.*\/videos?\/\d+)/ },
  { platform: "vimeo", host: /^player\.vimeo\.com$/, path: /^\/video\/\d+/ },
  { platform: "tiktok", host: /^(m\.)?tiktok\.com$/, path: /^\/@[^/]+\/video\/\d+/ },
  { platform: "twitch", host: /^twitch\.tv$/, path: /^\/(videos\/\d+|[^/]+\/clip\/)/ },
  { platform: "twitch", host: /^clips\.twitch\.tv$/, path: /^\/[\w-]+/ },
  { platform: "loom", host: /^loom\.com$/, path: /^\/(share|embed)\/[\da-f]+/ },
];

function match<P>(rules: Rule<P>[], url: URL): P | undefined {
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const path = url.pathname + url.search;
  return rules.find((r) => r.host.test(host) && r.path.test(path))?.platform;
}

export const matchPostPlatform = (url: URL) => match(POST_RULES, url);
export const matchVideoPlatform = (url: URL) => match(VIDEO_RULES, url);

const IMAGE_EXT = /\.(avif|bmp|gif|ico|jpe?g|png|svg|webp)$/i;

/** URL whose path ends in a common image file extension. */
export const looksLikeImageUrl = (url: URL) => IMAGE_EXT.test(url.pathname);
