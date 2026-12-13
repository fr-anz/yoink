const TRACKING_PARAMS = new Set([
  "fbclid",
  "gclid",
  "dclid",
  "gbraid",
  "wbraid",
  "msclkid",
  "yclid",
  "twclid",
  "igshid",
  "igsh",
  "mc_cid",
  "mc_eid",
  "_hsenc",
  "_hsmi",
  "mkt_tok",
  "ref_src",
  "ref_url",
  "spm",
  "si",
]);

/** Share-tracking params that only carry meaning on specific hosts. */
const HOST_TRACKING_PARAMS: Array<[RegExp, string[]]> = [
  [/(^|\.)(x|twitter)\.com$/, ["s", "t"]],
  [/(^|\.)reddit\.com$/, ["share_id", "rdt"]],
  [/(^|\.)youtube\.com$/, ["pp", "feature", "ab_channel"]],
];

function isTrackingParam(key: string, host: string): boolean {
  const k = key.toLowerCase();
  if (k.startsWith("utm_") || TRACKING_PARAMS.has(k)) return true;
  return HOST_TRACKING_PARAMS.some(([re, keys]) => re.test(host) && keys.includes(k));
}

/** Parse an absolute http(s) URL, or return `undefined`. */
export function parseHttpUrl(input: string | undefined, base?: string): URL | undefined {
  if (!input) return undefined;
  try {
    const url = new URL(input.trim(), base);
    return url.protocol === "http:" || url.protocol === "https:" ? url : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Normalize a URL for storage and duplicate detection: lowercase host, drop
 * default ports, tracking params, plain `#fragments` and trailing slashes.
 * Hash routes (`#/`, `#!`) are kept because they identify SPA pages.
 * Non-http(s) input is returned unchanged.
 */
export function canonicalizeUrl(input: string): string {
  const url = parseHttpUrl(input);
  if (!url) return input;

  const host = url.hostname.toLowerCase();
  const kept = new URLSearchParams(
    Array.from(url.searchParams).filter(([key]) => !isTrackingParam(key, host)),
  );
  kept.sort();
  url.search = kept.toString();

  if (!url.hash.startsWith("#/") && !url.hash.startsWith("#!")) url.hash = "";
  if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, "") || "/";

  return url.toString().replace(/\?(?=#|$)/, "");
}

/** Hostname without a leading `www.`, used for display and rule matching. */
export function domainOf(input: string | undefined): string | undefined {
  return parseHttpUrl(input)
    ?.hostname.toLowerCase()
    .replace(/^www\./, "");
}

/** Only local PDF paths may cross the file: boundary. Exclude UNC/network paths. */
export function parseSourceUrl(input: string | undefined): URL | undefined {
  if (!input || !/^file:\/\/\/[^/\\]/i.test(input)) return parseHttpUrl(input);
  const url = URL.parse(input);
  if (!url || url.host || !/\.pdf$/i.test(url.pathname)) return undefined;
  try {
    if (/^[/\\]{2}/.test(decodeURIComponent(url.pathname))) return undefined;
    return url;
  } catch {
    return undefined;
  }
}
