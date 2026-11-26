import { useLiveQuery } from "dexie-react-hooks";
import { LayoutGrid, LayoutList, Plus, Rows3, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";

import { canPin, syncDockCategories } from "../lib/categories";
import {
  addCategory,
  applyRulesToExisting,
  countRuleMatches,
  db,
  deleteCategory,
  updateCategory,
  type CategoryInput,
} from "../lib/db";
import type { Notice } from "../lib/labels";
import {
  activeConditions,
  compileRegex,
  RULE_FIELDS,
  RULE_OPERATORS,
  type RuleCondition,
} from "../lib/rules/engine";
import { MAX_DOCK_CATEGORIES } from "../lib/settings";
import type { AutoFilterRuleGroup, CategoryLayout, UserCategory } from "../types/vault";

export const CATEGORY_COLORS = [
  "#2563eb",
  "#7c3aed",
  "#db2777",
  "#dc2626",
  "#ea580c",
  "#ca8a04",
  "#16a34a",
  "#0891b2",
  "#525252",
];
const EMOJIS = ["📁", "🎨", "💡", "📚", "🧪", "🛠️", "⭐", "❤️", "🔖", "🎬", "🧵", "📰", "🏷️", "🚀"];

const LAYOUTS: Array<{ id: CategoryLayout; label: string; Icon: typeof LayoutGrid }> = [
  { id: "masonry", label: "Masonry", Icon: LayoutGrid },
  { id: "grid", label: "Grid", Icon: Rows3 },
  { id: "list", label: "List", Icon: LayoutList },
];

const FIELD_LABELS: Record<RuleCondition["field"], string> = {
  type: "Type",
  domain: "Domain",
  url: "URL",
  title: "Title",
  text: "Text",
  platform: "Platform",
};
const OPERATOR_LABELS: Record<RuleCondition["operator"], string> = {
  equals: "equals",
  contains: "contains",
  startsWith: "starts with",
  regex: "matches regex",
};
const PLACEHOLDERS: Record<RuleCondition["field"], string> = {
  type: "image, post, link, video, quote",
  domain: "github.com",
  url: "/design/",
  title: "keyword",
  text: "keyword",
  platform: "x, reddit, youtube…",
};

/** Editor row: a condition plus a stable React key (stripped before saving). */
type Row = RuleCondition & { key: number };
let rowSeq = 0;
const toRow = (c: RuleCondition): Row => ({ ...c, key: ++rowSeq });
const emptyRow = () => toRow({ field: "domain", operator: "contains", value: "" });

const inputClass =
  "rounded-md border border-neutral-200 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-neutral-800 dark:bg-neutral-950";

interface Props {
  /** Category to edit; omit to create a new one. */
  category?: UserCategory;
  categories: readonly UserCategory[];
  onClose: () => void;
  onDeleted?: (id: string) => void;
  notify: (notice: Notice) => void;
}

/** Create / edit / delete a category, including its auto-filter rule builder. */
export function CategoryModal({ category, categories, onClose, onDeleted, notify }: Props) {
  const [saved, setSaved] = useState<UserCategory | undefined>(category);
  const [name, setName] = useState(category?.name ?? "");
  const [icon, setIcon] = useState(category?.icon ?? "📁");
  const [color, setColor] = useState(category?.color ?? CATEGORY_COLORS[0]!);
  const [layout, setLayout] = useState<CategoryLayout>(category?.defaultLayout ?? "masonry");
  const [pinned, setPinned] = useState(category?.pinnedToDropDock ?? false);
  const [useRules, setUseRules] = useState(Boolean(category?.rules?.conditions.length));
  const [match, setMatch] = useState<AutoFilterRuleGroup["match"]>(category?.rules?.match ?? "all");
  const [rows, setRows] = useState<Row[]>(() =>
    category?.rules?.conditions.length ? category.rules.conditions.map(toRow) : [emptyRow()],
  );
  const conditions = useMemo(
    () => rows.map(({ field, operator, value }): RuleCondition => ({ field, operator, value })),
    [rows],
  );
  const nameRef = useRef<HTMLInputElement>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const pinAllowed = pinned || canPin(categories, saved?.id);
  const rules = useMemo<AutoFilterRuleGroup | undefined>(
    () => (useRules ? { match, conditions } : undefined),
    [useRules, match, conditions],
  );
  const usable = rules ? activeConditions(rules) : [];
  const rulesKey = JSON.stringify(rules);
  const matchCount = useLiveQuery(
    () => (rules && usable.length ? countRuleMatches(db, rules) : Promise.resolve(0)),
    [rulesKey],
  );

  useEffect(() => nameRef.current?.focus(), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const input = (): CategoryInput => ({
    name: name.trim(),
    icon,
    color,
    defaultLayout: layout,
    pinnedToDropDock: pinned && pinAllowed,
    // Blank conditions are editing leftovers; never persist them.
    rules: rules && usable.length ? { match, conditions: usable } : undefined,
  });

  /** Create or update, then mirror pinned categories to the dock and context menu. */
  const persist = async (): Promise<UserCategory> => {
    const data = input();
    let result: UserCategory;
    if (saved) {
      await updateCategory(db, saved.id, data);
      result = { ...saved, ...data };
    } else {
      result = await addCategory(db, data);
    }
    setSaved(result);
    await syncDockCategories(db);
    return result;
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await persist();
    notify({ text: `${saved ? "Saved" : "Created"} ${name.trim()}`, tone: "ok" });
    onClose();
  };

  const applyToExisting = async () => {
    if (!name.trim() || !rules || !usable.length) return;
    const result = await persist();
    const added = await applyRulesToExisting(db, result.id, { match, conditions: usable });
    notify({
      text: `Added ${added} existing item${added === 1 ? "" : "s"} to ${result.name}`,
      tone: "ok",
    });
  };

  const remove = async () => {
    if (!saved) return;
    if (!confirmDelete) return setConfirmDelete(true);
    await deleteCategory(db, saved.id);
    await syncDockCategories(db);
    notify({ text: `Deleted ${saved.name} (items kept)`, tone: "info" });
    onDeleted?.(saved.id);
    onClose();
  };

  const setCondition = (i: number, patch: Partial<RuleCondition>) =>
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="category-modal-title"
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-4 pt-[8vh] backdrop-blur-sm"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <form
        onSubmit={(e) => void onSubmit(e)}
        className="flex w-full max-w-xl flex-col rounded-2xl border border-neutral-200 bg-white shadow-2xl dark:border-neutral-800 dark:bg-neutral-900"
      >
        <header className="flex items-center justify-between border-b border-neutral-200 px-5 py-3.5 dark:border-neutral-800">
          <h2 id="category-modal-title" className="text-base font-semibold">
            {saved ? "Edit Category" : "New Category"}
          </h2>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
          >
            <X size={16} />
          </button>
        </header>

        <div className="flex flex-col gap-5 px-5 py-4">
          <div className="flex items-end gap-3">
            <label className="flex w-16 flex-col gap-1 text-xs font-medium text-neutral-500">
              Icon
              <input
                className={`${inputClass} text-center text-lg`}
                value={icon}
                maxLength={8}
                onChange={(e) => setIcon(e.target.value)}
                aria-label="Icon (emoji)"
              />
            </label>
            <label className="flex flex-1 flex-col gap-1 text-xs font-medium text-neutral-500">
              Name
              <input
                ref={nameRef}
                required
                className={inputClass}
                placeholder="e.g. UI Inspo"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-1">
            {EMOJIS.map((e) => (
              <button
                key={e}
                type="button"
                aria-label={`Use ${e}`}
                aria-pressed={icon === e}
                onClick={() => setIcon(e)}
                className={`size-8 rounded-md text-base hover:bg-neutral-100 dark:hover:bg-neutral-800 ${icon === e ? "bg-neutral-100 ring-1 ring-neutral-300 dark:bg-neutral-800 dark:ring-neutral-600" : ""}`}
              >
                {e}
              </button>
            ))}
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-neutral-500">Color</span>
            <div className="flex gap-2">
              {CATEGORY_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Color ${c}`}
                  aria-pressed={color === c}
                  onClick={() => setColor(c)}
                  className={`size-6 rounded-full ring-offset-2 ring-offset-white dark:ring-offset-neutral-900 ${color === c ? "ring-2 ring-neutral-900 dark:ring-white" : ""}`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-neutral-500">Default layout</span>
              <div className="inline-flex rounded-lg border border-neutral-200 p-0.5 dark:border-neutral-800">
                {LAYOUTS.map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={layout === id}
                    onClick={() => setLayout(id)}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs ${layout === id ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-900" : "text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"}`}
                  >
                    <Icon size={13} /> {label}
                  </button>
                ))}
              </div>
            </div>
            <label
              className={`flex items-center gap-2 text-sm ${pinAllowed ? "" : "opacity-60"}`}
              title={pinAllowed ? undefined : `The dock holds ${MAX_DOCK_CATEGORIES} categories`}
            >
              <input
                type="checkbox"
                className="size-4 accent-blue-600"
                checked={pinned && pinAllowed}
                disabled={!pinAllowed}
                onChange={(e) => setPinned(e.target.checked)}
              />
              Pin to drop dock
              {!pinAllowed && <span className="text-xs text-neutral-500">(dock full)</span>}
            </label>
          </div>

          <section className="flex flex-col gap-3 rounded-xl border border-neutral-200 p-3.5 dark:border-neutral-800">
            <label className="flex items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                className="size-4 accent-blue-600"
                checked={useRules}
                onChange={(e) => setUseRules(e.target.checked)}
              />
              Auto-filter rules
              <span className="text-xs font-normal text-neutral-500">
                File new saves here automatically
              </span>
            </label>

            {useRules && (
              <>
                <div className="flex items-center gap-2 text-sm">
                  Match
                  <select
                    className={inputClass}
                    value={match}
                    onChange={(e) => setMatch(e.target.value as AutoFilterRuleGroup["match"])}
                  >
                    <option value="all">ALL conditions</option>
                    <option value="any">ANY condition</option>
                  </select>
                </div>

                <ul className="flex flex-col gap-2">
                  {rows.map((c, i) => {
                    const badRegex =
                      c.operator === "regex" && c.value !== "" && !compileRegex(c.value);
                    return (
                      <li key={c.key} className="flex flex-col gap-1">
                        <div className="flex gap-1.5">
                          <select
                            aria-label="Field"
                            className={inputClass}
                            value={c.field}
                            onChange={(e) =>
                              setCondition(i, { field: e.target.value as RuleCondition["field"] })
                            }
                          >
                            {RULE_FIELDS.map((f) => (
                              <option key={f} value={f}>
                                {FIELD_LABELS[f]}
                              </option>
                            ))}
                          </select>
                          <select
                            aria-label="Operator"
                            className={inputClass}
                            value={c.operator}
                            onChange={(e) =>
                              setCondition(i, {
                                operator: e.target.value as RuleCondition["operator"],
                              })
                            }
                          >
                            {RULE_OPERATORS.map((o) => (
                              <option key={o} value={o}>
                                {OPERATOR_LABELS[o]}
                              </option>
                            ))}
                          </select>
                          <input
                            aria-label="Value"
                            aria-invalid={badRegex || undefined}
                            className={`${inputClass} min-w-0 flex-1 ${badRegex ? "border-red-500 focus:border-red-500 focus:ring-red-500/20" : ""}`}
                            placeholder={PLACEHOLDERS[c.field]}
                            value={c.value}
                            onChange={(e) => setCondition(i, { value: e.target.value })}
                          />
                          <button
                            type="button"
                            aria-label="Remove condition"
                            disabled={rows.length === 1}
                            onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
                            className="rounded-md px-2 text-neutral-500 hover:bg-neutral-100 disabled:opacity-30 dark:hover:bg-neutral-800"
                          >
                            <X size={14} />
                          </button>
                        </div>
                        {badRegex && (
                          <p className="text-xs text-red-600">
                            Invalid regular expression; this condition never matches.
                          </p>
                        )}
                      </li>
                    );
                  })}
                </ul>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setRows((rs) => [...rs, emptyRow()])}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/40"
                  >
                    <Plus size={13} /> Add condition
                  </button>
                  <div className="flex items-center gap-2 text-xs text-neutral-500">
                    <span aria-live="polite">
                      Matches {matchCount ?? "…"} existing item{matchCount === 1 ? "" : "s"}
                    </span>
                    <button
                      type="button"
                      disabled={!name.trim() || !usable.length || !matchCount}
                      onClick={() => void applyToExisting()}
                      className="rounded-md border border-neutral-200 px-2 py-1 font-medium text-neutral-700 hover:bg-neutral-100 disabled:opacity-40 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
                    >
                      Apply to existing items
                    </button>
                  </div>
                </div>
              </>
            )}
          </section>
        </div>

        <footer className="flex items-center justify-between gap-2 border-t border-neutral-200 px-5 py-3 dark:border-neutral-800">
          {saved ? (
            <button
              type="button"
              onClick={() => void remove()}
              className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
            >
              <Trash2 size={14} />
              {confirmDelete ? "Click again to delete" : "Delete"}
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md px-3 py-1.5 text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!name.trim()}
              className="rounded-md bg-neutral-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-40 dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-200"
            >
              {saved ? "Save" : "Create"}
            </button>
          </div>
        </footer>
      </form>
    </div>
  );
}
