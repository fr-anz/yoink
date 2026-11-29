import type { CaptureResult, ItemType } from "../types/vault";

/** What users see for each type. The stored names stay as they are (`quote` is shown as
 * "Text"), so renaming one here needs no migration. */
export const TYPE_LABELS: Record<ItemType, string> = {
  image: "Images",
  post: "Posts",
  link: "Links",
  video: "Videos",
  quote: "Text",
};

export interface Notice {
  text: string;
  tone: "busy" | "ok" | "info" | "error";
  /** Set when the notice offers Undo for a freshly saved item. */
  undoItemId?: string;
}

/** Toast content for one or more results from a single drop. */
export function summarizeResults(results: CaptureResult[], categoryName?: string): Notice {
  const [only] = results;
  if (results.length === 1 && only) {
    return {
      text: describeResult(only, categoryName),
      tone: only.status === "saved" ? "ok" : only.status === "duplicate" ? "info" : "error",
      undoItemId: only.status === "saved" ? only.item.id : undefined,
    };
  }
  const count = (s: CaptureResult["status"]) => results.filter((r) => r.status === s).length;
  const [saved, duplicate, failed] = [count("saved"), count("duplicate"), count("error")];
  const parts = [
    saved && `Saved ${saved} items`,
    duplicate && `${duplicate} already saved`,
    failed && `${failed} failed`,
  ].filter(Boolean);
  return { text: parts.join(" · ") || "Nothing saved", tone: failed ? "error" : "ok" };
}

/** One-line toast text for a capture result. */
export function describeResult(result: CaptureResult, categoryName?: string): string {
  if (result.status === "error") return `Couldn't save: ${result.error}`;
  const auto = result.status === "saved" ? (result.autoCategories ?? []) : [];
  const categories = [categoryName, ...auto].filter(Boolean).join(", ");
  const where = categories
    ? `${TYPE_LABELS[result.item.type]} · ${categories}`
    : TYPE_LABELS[result.item.type];
  if (result.status === "duplicate") return `Already saved in ${where}`;
  const warning = result.storageWarning;
  return warning === undefined
    ? `Saved to ${where}`
    : `Saved to ${where} · Storage ${Math.min(100, Math.round(warning * 100))}% full`;
}
