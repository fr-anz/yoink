import { useCallback, useEffect, useState } from "react";

import {
  DEFAULT_SETTINGS,
  getSettings,
  normalizeSettings,
  updateSettings,
  watchSettings,
} from "../lib/settings";
import type { AppSettings } from "../types/vault";

const THEME_CACHE_KEY = "extdrop-theme";
const darkQuery = () => matchMedia("(prefers-color-scheme: dark)");

/** Put the `dark` class on <html> for an explicit or system theme. */
function applyTheme(theme: AppSettings["theme"]) {
  const dark = theme === "dark" || (theme === "system" && darkQuery().matches);
  document.documentElement.classList.toggle("dark", dark);
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
}

/**
 * Apply the last known theme before React renders, so extension pages do not
 * flash the wrong theme while settings load from `storage.local`.
 */
export function applyCachedTheme() {
  const cached = localStorage.getItem(THEME_CACHE_KEY);
  applyTheme(cached === "light" || cached === "dark" ? cached : "system");
}

/**
 * Live extension settings plus an updater; also keeps the page theme in sync
 * with them and the OS. Updates apply locally at once (no flicker on controlled
 * inputs) and reach other contexts through `storage.local`.
 */
export function useSettings(): readonly [AppSettings, (patch: Partial<AppSettings>) => void] {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const update = useCallback((patch: Partial<AppSettings>) => {
    setSettings((s) => normalizeSettings({ ...s, ...patch }));
    void updateSettings(patch).then(setSettings);
  }, []);

  useEffect(() => {
    void getSettings().then(setSettings);
    return watchSettings(setSettings);
  }, []);

  useEffect(() => {
    applyTheme(settings.theme);
    localStorage.setItem(THEME_CACHE_KEY, settings.theme);
    if (settings.theme !== "system") return;
    const query = darkQuery();
    const onChange = () => applyTheme("system");
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, [settings.theme]);

  return [settings, update] as const;
}
