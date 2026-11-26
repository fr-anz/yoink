import { lineText } from "./dom";
import { matchVideoPlatform } from "../classifier/registry";
import { parseHttpUrl } from "../classifier/url";
import type { ExtractedVideo } from "../../types/vault";

/** `90`, `90s`, `1m30s`, `1h2m3s`, `01:02:03` → seconds; `undefined` if unparsable. */
export function parseTimestamp(value: string | null | undefined): number | undefined {
  const v = value?.trim().toLowerCase();
  if (!v) return undefined;
  if (/^\d+$/.test(v)) return Number(v);
  if (/^\d+(:\d{1,2}){1,2}$/.test(v)) {
    return v.split(":").reduce((total, part) => total * 60 + Number(part), 0);
  }
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(v);
  if (!m || !(m[1] || m[2] || m[3])) return undefined;
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
}

/** YouTube video id from watch / youtu.be / shorts / live / embed URLs. */
export function youtubeId(url: URL): string | undefined {
  const host = url.hostname.replace(/^(www|m|music)\./, "");
  const id =
    host === "youtu.be"
      ? url.pathname.split("/")[1]
      : host === "youtube.com" || host === "youtube-nocookie.com"
        ? (url.searchParams.get("v") ??
          /^\/(?:shorts|live|embed)\/([^/?#]+)/.exec(url.pathname)?.[1])
        : undefined;
  return id && /^[\w-]{6,}$/.test(id) ? id : undefined;
}

/** Platform, start time and (for YouTube) thumbnail derived from the URL alone. */
export function videoInfoFromUrl(input: string | undefined): ExtractedVideo | undefined {
  const url = parseHttpUrl(input);
  const platform = url && matchVideoPlatform(url);
  if (!url || !platform) return undefined;
  const hashTime = /(?:^|&)t=([^&]+)/.exec(url.hash.slice(1))?.[1];
  const timestampSeconds = parseTimestamp(
    url.searchParams.get("t") ?? url.searchParams.get("start") ?? hashTime,
  );
  const id = platform === "youtube" ? youtubeId(url) : undefined;
  return {
    platform,
    ...(timestampSeconds ? { timestampSeconds } : {}),
    ...(id ? { thumbnailUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` } : {}),
  };
}

const YT_RENDERERS =
  "ytd-rich-item-renderer, ytd-video-renderer, ytd-compact-video-renderer, ytd-grid-video-renderer, ytd-playlist-video-renderer, yt-lockup-view-model";

/**
 * Video details for `url` (a dragged link or the current page). YouTube's
 * DOM adds channel and title; other platforms rely on URL info plus the
 * Open Graph enricher.
 */
export function extractVideo(
  el: Element,
  url: string,
  doc: Document = el.ownerDocument,
): ExtractedVideo | undefined {
  const info = videoInfoFromUrl(url);
  if (!info) return undefined;
  if (info.platform !== "youtube") return info;
  try {
    const renderer = el.closest(YT_RENDERERS);
    const scope: ParentNode = renderer ?? doc;
    const channelName = lineText(
      renderer
        ? scope.querySelector("ytd-channel-name a, #channel-name a, a[href^='/@']")
        : scope.querySelector("ytd-watch-metadata ytd-channel-name a, #owner ytd-channel-name a"),
    );
    const title = lineText(
      renderer
        ? scope.querySelector("#video-title, h3 a, a#video-title-link")
        : scope.querySelector("ytd-watch-metadata h1"),
    );
    return { ...info, ...(channelName && { channelName }), ...(title && { title }) };
  } catch {
    return info;
  }
}
