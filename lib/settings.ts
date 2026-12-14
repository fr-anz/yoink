import { browser, type Browser } from "wxt/browser";

import type { AppSettings } from "../types/vault";

export const MAX_DOCK_CATEGORIES = 5;

export const DEFAULT_SETTINGS: AppSettings = {
  dock: { enabled: true, edge: "right", activation: "drag", size: "medium" },
  blocklist: [],
  theme: "system",
  hiddenTypes: [],
  pinnedDockCategories: [],
  storageLimitBytes: null,
};

/** Fill missing keys from defaults so settings saved by older versions stay valid. */
export function normalizeSettings(value: Partial<AppSettings> | null | undefined): AppSettings {
  return {
    ...DEFAULT_SETTINGS,
    ...value,
    dock: { ...DEFAULT_SETTINGS.dock, ...value?.dock },
    pinnedDockCategories: (value?.pinnedDockCategories ?? []).slice(0, MAX_DOCK_CATEGORIES),
  };
}

/** Lowercased bare hostname, accepting either a hostname or a full URL. */
export function normalizeHost(input: string): string {
  const trimmed = input.trim().toLowerCase();
  if (!trimmed) return "";
  try {
    return new URL(trimmed.includes("://") ? trimmed : `https://${trimmed}`).hostname.replace(
      /^www\./,
      "",
    );
  } catch {
    return "";
  }
}

/** True if `hostname` equals a blocklisted host or is a subdomain of one. */
export function isDomainBlocked(hostname: string, blocklist: readonly string[]): boolean {
  const host = normalizeHost(hostname);
  if (!host) return false;
  return blocklist.some((entry) => {
    const blocked = normalizeHost(entry);
    return blocked !== "" && (host === blocked || host.endsWith(`.${blocked}`));
  });
}

export async function getSettings(): Promise<AppSettings> {
  const { settings } = await browser.storage.local.get("settings");
  return normalizeSettings(settings as Partial<AppSettings> | undefined);
}

export async function updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const next = normalizeSettings({ ...(await getSettings()), ...patch });
  await browser.storage.local.set({ settings: next });
  return next;
}

export function watchSettings(cb: (settings: AppSettings) => void): () => void {
  const changed = (changes: Record<string, Browser.storage.StorageChange>, area: string) => {
    if (area === "local" && changes.settings)
      cb(normalizeSettings(changes.settings.newValue as Partial<AppSettings> | undefined));
  };
  browser.storage.onChanged.addListener(changed);
  return () => browser.storage.onChanged.removeListener(changed);
}
