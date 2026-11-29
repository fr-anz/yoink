import {
  Film,
  Image as ImageIcon,
  Link as LinkIcon,
  MessageSquare,
  TextSquare,
  type IconComponent,
} from "./icons";

import { parseHttpUrl } from "../lib/classifier/url";
import type { ItemType, PostPlatform, SavedItem, VideoPlatform } from "../types/vault";

export const TYPE_ICONS: Record<ItemType, IconComponent> = {
  image: ImageIcon,
  post: MessageSquare,
  link: LinkIcon,
  video: Film,
  quote: TextSquare,
};

export const PLATFORM_LABELS: Record<PostPlatform | VideoPlatform, string> = {
  x: "X",
  reddit: "Reddit",
  bluesky: "Bluesky",
  instagram: "Instagram",
  threads: "Threads",
  linkedin: "LinkedIn",
  hn: "Hacker News",
  youtube: "YouTube",
  vimeo: "Vimeo",
  tiktok: "TikTok",
  twitch: "Twitch",
  loom: "Loom",
  other: "Web",
};

/** Where "Open Source" goes: the item URL, else the page it was captured on. */
export const sourceUrl = (item: SavedItem) => item.url ?? item.sourcePageUrl;

/** Quote deep link when available, so the source opens scrolled to the passage. */
export const openUrlFor = (item: SavedItem) => item.quoteMeta?.textFragmentUrl ?? sourceUrl(item);

/**
 * Open a saved URL in a new tab. Only http(s) is allowed: imported backups may
 * carry any string, and a `javascript:` or `data:` URL must never navigate.
 */
export function openInNewTab(url: string | undefined) {
  if (parseHttpUrl(url)) window.open(url, "_blank", "noopener");
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[unit]}`;
}

export const formatDate = (ms: number) =>
  new Date(ms).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export function formatTimestamp(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = String(seconds % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}
