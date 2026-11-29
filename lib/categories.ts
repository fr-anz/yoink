import { listCategories, type VaultDB } from "./db";
import { MAX_DOCK_CATEGORIES, updateSettings } from "./settings";
import type { DockCategory, UserCategory } from "../types/vault";

/** Longest collection name the editor accepts (imports are kept as they are). */
export const MAX_CATEGORY_NAME = 60;

/** Pinned categories in sidebar order, capped to the dock's slot count. */
export function toDockCategories(categories: readonly UserCategory[]): DockCategory[] {
  return categories
    .filter((c) => c.pinnedToDropDock)
    .toSorted((a, b) => a.sortOrder - b.sortOrder)
    .slice(0, MAX_DOCK_CATEGORIES)
    .map(({ id, name, icon, color }) => ({ id, name, icon, color }));
}

/**
 * Mirror pinned categories into `chrome.storage.local`. The floating dock and
 * the background context menu watch that key, so both update immediately.
 * Call after every category create, edit, reorder or delete.
 */
export async function syncDockCategories(vault: VaultDB): Promise<DockCategory[]> {
  const pinnedDockCategories = toDockCategories(await listCategories(vault));
  await updateSettings({ pinnedDockCategories });
  return pinnedDockCategories;
}

/** Pinning is refused once the dock is full (the category being edited excluded). */
export function canPin(categories: readonly UserCategory[], editingId?: string): boolean {
  return (
    categories.filter((c) => c.pinnedToDropDock && c.id !== editingId).length < MAX_DOCK_CATEGORIES
  );
}

/** Lower case without accents, so "cafe" finds "Café". */
const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase();

/** Collections search: every word of the query appears somewhere in the name. */
export function matchesCollectionName(name: string, query: string): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean);
  const target = fold(name);
  return words.every((w) => target.includes(w));
}
