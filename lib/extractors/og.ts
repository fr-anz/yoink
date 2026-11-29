/**
 * Lightweight page metadata for links saved without a live DOM. Parsing is
 * regex-based because MV3 service workers have no `DOMParser`; only `<head>`
 * tags are read and nothing is ever rendered as HTML.
 */

export interface PageMetadata {
  title?: string;
  description?: string;
  imageUrl?: string;
  faviconUrl?: string;
  siteName?: string;
  /** Uploader or channel (oEmbed `author_name`). */
  authorName?: string;
}

/** Only the head is parsed; anything past this is ignored. */
export const MAX_HTML_BYTES = 512 * 1024;
const FETCH_TIMEOUT_MS = 8000;

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  "#39": "'",
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[\da-f]+|#\d+|[a-z]+\d*);/gi, (match, code: string) => {
    const lower = code.toLowerCase();
    if (ENTITIES[lower]) return ENTITIES[lower];
    const n = lower.startsWith("#x")
      ? Number.parseInt(lower.slice(2), 16)
      : lower.startsWith("#")
        ? Number(lower.slice(1))
        : Number.NaN;
    return Number.isInteger(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : match;
  });
}

/** Attributes of a single start tag, lowercased names, entity-decoded values. */
export function parseAttributes(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([^\s"'<>/=]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  for (const m of tag.matchAll(re)) {
    attrs[m[1]!.toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? "");
  }
  return attrs;
}

const clean = (s: string | undefined) => s?.replace(/\s+/g, " ").trim() || undefined;

function resolve(value: string | undefined, base: string): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value.trim(), base);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}

/** Distance from the ideal ~48px favicon; huge touch icons rank last. */
const iconScore = (size: number) => Math.abs(Math.min(size, 256) - 48);

/** Largest declared icon size (`sizes="32x32 64x64"` → 64; `any` → large). */
function iconSize(sizes: string | undefined): number {
  if (!sizes) return 0;
  if (sizes.toLowerCase() === "any") return 512;
  return Math.max(0, ...sizes.split(/\s+/).map((s) => Number.parseInt(s, 10) || 0));
}

/** Extract title, description, preview image and favicon from page HTML. */
export function parsePageMetadata(html: string, pageUrl: string): PageMetadata {
  const headEnd = html.search(/<\/head\s*>|<body[\s>]/i);
  const head = headEnd > 0 ? html.slice(0, headEnd) : html.slice(0, MAX_HTML_BYTES);
  const base =
    resolve(parseAttributes(/<base\b[^>]*>/i.exec(head)?.[0] ?? "").href, pageUrl) ?? pageUrl;

  const meta: Record<string, string> = {};
  for (const [tag] of head.matchAll(/<meta\b[^>]*>/gi)) {
    const a = parseAttributes(tag);
    const key = (a.property ?? a.name ?? a.itemprop)?.toLowerCase();
    if (key && a.content !== undefined && !(key in meta)) meta[key] = a.content;
  }

  let favicon: { href: string; size: number } | undefined;
  for (const [tag] of head.matchAll(/<link\b[^>]*>/gi)) {
    const a = parseAttributes(tag);
    const rel = a.rel?.toLowerCase().split(/\s+/) ?? [];
    if (!rel.includes("icon") && !rel.includes("apple-touch-icon")) continue;
    const href = resolve(a.href, base);
    // Prefer small raster icons near 32-64px; huge touch icons are a fallback.
    const size = iconSize(a.sizes) || (rel.includes("apple-touch-icon") ? 180 : 32);
    if (href && (!favicon || iconScore(size) < iconScore(favicon.size))) favicon = { href, size };
  }

  const titleTag = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1];
  return {
    title: clean(meta["og:title"] ?? meta["twitter:title"] ?? decodeEntities(titleTag ?? "")),
    description: clean(meta["og:description"] ?? meta["twitter:description"] ?? meta.description),
    imageUrl: resolve(
      meta["og:image:secure_url"] ??
        meta["og:image"] ??
        meta["twitter:image"] ??
        meta["twitter:image:src"],
      base,
    ),
    faviconUrl: favicon?.href ?? resolve("/favicon.ico", base),
    siteName: clean(meta["og:site_name"]),
  };
}

/**
 * Fetch the start of a page (no cookies, bounded size and time) and parse its
 * metadata. Returns `undefined` on any failure so saving never depends on it.
 */
export async function fetchPageMetadata(
  url: string,
  fetchImpl: typeof fetch = fetch,
): Promise<PageMetadata | undefined> {
  try {
    const res = await fetchImpl(url, {
      credentials: "omit",
      redirect: "follow",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { Accept: "text/html,application/xhtml+xml" },
    });
    if (!res.ok || !/html/i.test(res.headers.get("content-type") ?? "text/html")) return undefined;
    if (!res.body) return parsePageMetadata(await res.text(), res.url || url);
    const decoder = new TextDecoder();
    let html = "";
    let bytes = 0;
    // Leaving the loop early cancels the stream, so only the head is downloaded.
    for await (const chunk of res.body) {
      bytes += chunk.byteLength;
      html += decoder.decode(chunk, { stream: true });
      if (bytes >= MAX_HTML_BYTES || /<\/head\s*>/i.test(html)) break;
    }
    return parsePageMetadata(html, res.url || url);
  } catch {
    return undefined;
  }
}

/**
 * oEmbed endpoints for hosts whose pages are too heavy to read the head of
 * (YouTube's `<head>` is ~850 KB, past `MAX_HTML_BYTES`). A small JSON reply
 * gives title, channel and thumbnail.
 */
const OEMBED_ENDPOINTS: Array<[RegExp, string]> = [
  [
    /^((www|m|music)\.)?youtube\.com$|^youtu\.be$/,
    "https://www.youtube.com/oembed?format=json&url=",
  ],
  [/^((www|player)\.)?vimeo\.com$/, "https://vimeo.com/api/oembed.json?url="],
];

/** oEmbed request URL for `url`, or `undefined` when its host has no known endpoint. */
export function oembedUrl(url: string): string | undefined {
  try {
    const host = new URL(url).hostname.toLowerCase();
    const endpoint = OEMBED_ENDPOINTS.find(([re]) => re.test(host))?.[1];
    return endpoint && endpoint + encodeURIComponent(url);
  } catch {
    return undefined;
  }
}

const str = (value: unknown) => (typeof value === "string" ? clean(value) : undefined);

/** Metadata from an oEmbed JSON reply; `undefined` when it has no title. */
export function parseOEmbed(json: unknown, pageUrl: string): PageMetadata | undefined {
  if (!json || typeof json !== "object") return undefined;
  const o = json as Record<string, unknown>;
  const title = str(o.title);
  if (!title) return undefined;
  return {
    title,
    authorName: str(o.author_name),
    imageUrl: resolve(str(o.thumbnail_url), pageUrl),
    siteName: str(o.provider_name),
  };
}

/** Fetch oEmbed metadata for `url`; `undefined` for unknown hosts or on any failure. */
export async function fetchOEmbed(
  url: string,
  fetchImpl: typeof fetch = fetch,
): Promise<PageMetadata | undefined> {
  const endpoint = oembedUrl(url);
  if (!endpoint) return undefined;
  try {
    const res = await fetchImpl(endpoint, {
      credentials: "omit",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { Accept: "application/json" },
    });
    return res.ok ? parseOEmbed(await res.json(), url) : undefined;
  } catch {
    return undefined;
  }
}

/** Metadata for a saved URL: oEmbed where the host offers it, else the page head. */
export async function fetchLinkMetadata(
  url: string,
  fetchImpl: typeof fetch = fetch,
): Promise<PageMetadata | undefined> {
  return (await fetchOEmbed(url, fetchImpl)) ?? fetchPageMetadata(url, fetchImpl);
}
