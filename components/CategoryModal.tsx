import { useLiveQuery } from "dexie-react-hooks";
import { LayoutGrid, LayoutList, Plus, Rows3, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";

import { FolderTile } from "./FolderTile";
import { Segmented } from "./ui/Segmented";
import { button, field, selectField } from "./ui/styles";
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

const LAYOUTS = [
  { value: "masonry", label: "Masonry", icon: LayoutGrid },
  { value: "grid", label: "Grid", icon: Rows3 },
  { value: "list", label: "List", icon: LayoutList },
] as const;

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

const NO_THUMBS: readonly string[] = [];

/** Editor row: a condition plus a stable React key (stripped before saving). */
type Row = RuleCondition & { key: number };
let rowSeq = 0;
const toRow = (c: RuleCondition): Row => ({ ...c, key: ++rowSeq });
const emptyRow = () => toRow({ field: "domain", operator: "contains", value: "" });

/** Rule fields sit on the recessed rules tray, so they are raised rather than recessed. */
const ruleField = selectField("sm", "raised");

interface Props {
  /** Category to edit; omit to create a new one. */
  category?: UserCategory;
  /** Items filed in the category and its newest previews, for the folder preview. */
  itemCount?: number;
  thumbs?: readonly string[];
  categories: readonly UserCategory[];
  onClose: () => void;
  onDeleted?: (id: string) => void;
  notify: (notice: Notice) => void;
}

/** Create / edit / delete a category, including its auto-filter rule builder. */
export function CategoryModal({
  category,
  itemCount = 0,
  thumbs = NO_THUMBS,
  categories,
  onClose,
  onDeleted,
  notify,
}: Props) {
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
    () => rows.map(({ key: _key, ...condition }): RuleCondition => condition),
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
      className="fixed inset-0 z-50 flex animate-fade items-start justify-center overflow-y-auto bg-neutral-950/40 p-4 pt-[8vh] backdrop-blur-sm"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <form
        onSubmit={(e) => void onSubmit(e)}
        className="flex w-full max-w-xl animate-pop flex-col rounded-[26px] bg-raised text-ink shadow-float"
      >
        <header className="flex items-center justify-between px-5 pt-5 pb-1">
          <h2 id="category-modal-title" className="text-base font-semibold tracking-tight">
            {saved ? "Edit Category" : "New Category"}
          </h2>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="flex size-8 items-center justify-center rounded-xl bg-tray text-ink-2 transition-colors hover:bg-tray-strong hover:text-ink"
          >
            <X size={15} />
          </button>
        </header>

        <div className="flex flex-col gap-5 px-5 py-4">
          <div className="flex gap-5">
            <div className="w-32 shrink-0" aria-hidden>
              <FolderTile
                size="sm"
                icon={icon}
                color={color}
                count={itemCount}
                thumbs={thumbs}
                pinned={pinned && pinAllowed}
              />
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-3">
              <div className="flex items-end gap-2">
                <label className="flex w-14 flex-col gap-1 text-[11px] font-medium text-ink-3">
                  Icon
                  <input
                    className={`${field()} text-center`}
                    style={{ fontSize: 18 }}
                    value={icon}
                    maxLength={8}
                    onChange={(e) => setIcon(e.target.value)}
                    aria-label="Icon (emoji)"
                  />
                </label>
                <label className="flex flex-1 flex-col gap-1 text-[11px] font-medium text-ink-3">
                  Name
                  <input
                    ref={nameRef}
                    required
                    className={field()}
                    placeholder="e.g. UI Inspo"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>
              </div>
              <div className="flex flex-wrap gap-0.5">
                {EMOJIS.map((e) => (
                  <button
                    key={e}
                    type="button"
                    aria-label={`Use ${e}`}
                    aria-pressed={icon === e}
                    onClick={() => setIcon(e)}
                    className={`size-8 rounded-lg text-base transition-[background-color,transform] duration-150 hover:bg-tray active:scale-90 ${icon === e ? "bg-tray shadow-inset" : ""}`}
                  >
                    {e}
                  </button>
                ))}
              </div>
              <div className="flex gap-2" role="group" aria-label="Color">
                {CATEGORY_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Color ${c}`}
                    aria-pressed={color === c}
                    onClick={() => setColor(c)}
                    className={`size-6 rounded-full shadow-[inset_0_1px_0_rgb(255_255_255/0.35)] ring-offset-2 ring-offset-raised transition-transform duration-150 hover:scale-110 ${color === c ? "scale-110 ring-2 ring-ink" : ""}`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-col divide-y divide-line rounded-2xl bg-tray px-3.5">
            <div className="flex items-center justify-between gap-4 py-3">
              <span className="text-sm">Opens as</span>
              <Segmented
                label="Default layout"
                mode="toggle"
                value={layout}
                options={LAYOUTS}
                onChange={setLayout}
              />
            </div>
            <label
              className={`flex items-center justify-between gap-4 py-3 text-sm ${pinAllowed ? "cursor-pointer" : ""}`}
              title={pinAllowed ? undefined : `The dock holds ${MAX_DOCK_CATEGORIES} categories`}
            >
              <span className="flex flex-col">
                Pin to drop dock
                <span className="text-xs text-ink-3">
                  {pinAllowed
                    ? "Appears as a target when you drag on any page"
                    : `(dock full: ${MAX_DOCK_CATEGORIES} max)`}
                </span>
              </span>
              <input
                type="checkbox"
                className="switch"
                checked={pinned && pinAllowed}
                disabled={!pinAllowed}
                onChange={(e) => setPinned(e.target.checked)}
              />
            </label>
            <div className="flex flex-col gap-3 py-3">
              <label className="flex cursor-pointer items-center justify-between gap-4 text-sm">
                <span className="flex flex-col">
                  Auto-filter rules
                  <span className="text-xs text-ink-3">File new saves here automatically</span>
                </span>
                <input
                  type="checkbox"
                  className="switch"
                  checked={useRules}
                  onChange={(e) => setUseRules(e.target.checked)}
                />
              </label>

              {useRules && (
                <div className="flex animate-fade flex-col gap-3">
                  <div className="flex items-center gap-2 text-xs text-ink-2">
                    Match
                    <select
                      className={ruleField}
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
                              className={ruleField}
                              value={c.field}
                              onChange={(e) =>
                                setCondition(i, {
                                  field: e.target.value as RuleCondition["field"],
                                })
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
                              className={ruleField}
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
                              className={`${field("sm", "raised")} min-w-0 flex-1 ${badRegex ? "ring-2 ring-red-500/60" : ""}`}
                              placeholder={PLACEHOLDERS[c.field]}
                              value={c.value}
                              onChange={(e) => setCondition(i, { value: e.target.value })}
                            />
                            <button
                              type="button"
                              aria-label="Remove condition"
                              disabled={rows.length === 1}
                              onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
                              className={button("ghost", "icon")}
                            >
                              <X size={14} />
                            </button>
                          </div>
                          {badRegex && (
                            <p className="text-xs text-red-600 dark:text-red-400">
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
                      className={button("ghost", "sm")}
                    >
                      <Plus size={13} /> Add condition
                    </button>
                    <div className="flex items-center gap-2 text-xs text-ink-3">
                      <span aria-live="polite">
                        Matches {matchCount ?? "…"} existing item{matchCount === 1 ? "" : "s"}
                      </span>
                      <button
                        type="button"
                        disabled={!name.trim() || !usable.length || !matchCount}
                        onClick={() => void applyToExisting()}
                        className={button("raised", "sm")}
                      >
                        Apply to existing items
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        <footer className="flex items-center justify-between gap-2 px-5 pt-1 pb-5">
          {saved ? (
            <button
              type="button"
              onClick={() => void remove()}
              className={`${button("danger", "md")} ${confirmDelete ? "bg-red-500/10" : ""}`}
            >
              <Trash2 size={14} />
              {confirmDelete ? "Click again to delete" : "Delete"}
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className={button("ghost", "md")}>
              Cancel
            </button>
            <button type="submit" disabled={!name.trim()} className={button("primary", "md")}>
              {saved ? "Save" : "Create"}
            </button>
          </div>
        </footer>
      </form>
    </div>
  );
}
