import { ITEM_TYPES, type AppSettings, type SavedItem, type UserCategory } from "../../types/vault";
import { parseHttpUrl, parseSourceUrl } from "../classifier/url";
import { BackupError } from "./zipfile";

export const VAULT_FORMAT = "yoink-vault";
/** Backups made before the rename to yoink! carry this format and still import. */
export const LEGACY_VAULT_FORMAT = "extdrop-vault";
export const VAULT_VERSION = 1;

/** Settings worth carrying between installs (pinned dock slots are derived from categories). */
export type BackupSettings = Omit<AppSettings, "pinnedDockCategories">;

export interface MediaEntry {
  hash: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: number;
  /** Path inside the archive, `media/<hash>.<ext>`. */
  path: string;
}

/** `vault.json`, the manifest at the root of every backup. */
export interface VaultFile {
  format: typeof VAULT_FORMAT;
  version: number;
  exportedAt: number;
  items: SavedItem[];
  categories: UserCategory[];
  settings: BackupSettings;
  media: MediaEntry[];
}

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isOptStr = (v: unknown) => v === undefined || isStr(v);
const isHash = (v: unknown): v is string => isStr(v) && /^[0-9a-f]{64}$/.test(v);
const isOptHash = (v: unknown) => v === undefined || isHash(v);
const oneOf =
  <T extends string>(values: readonly T[]) =>
  (v: unknown): v is T =>
    isStr(v) && (values as readonly string[]).includes(v);

const RULE_FIELDS = ["type", "domain", "url", "title", "text", "platform"] as const;
const RULE_OPERATORS = ["equals", "contains", "startsWith", "regex"] as const;
const LAYOUTS = ["masonry", "grid", "list"] as const;

function validItem(v: unknown): v is SavedItem {
  if (!isObj(v)) return false;
  const post = v.postMeta;
  const quote = v.quoteMeta;
  const image = v.imageMeta;
  const pdf = isObj(quote) ? quote.pdf : undefined;
  if (
    pdf !== undefined &&
    (v.type !== "quote" ||
      !isObj(pdf) ||
      (pdf.pageNumber !== undefined &&
        (!isNum(pdf.pageNumber) || !Number.isSafeInteger(pdf.pageNumber) || pdf.pageNumber < 1)) ||
      (pdf.textOffset !== undefined &&
        (!isNum(pdf.textOffset) ||
          !Number.isSafeInteger(pdf.textOffset) ||
          pdf.textOffset < 0 ||
          pdf.pageNumber === undefined)))
  )
    return false;
  const validUrl = (value: unknown) =>
    value === undefined ||
    (isStr(value) && Boolean(pdf ? parseSourceUrl(value) : parseHttpUrl(value)));
  return (
    isStr(v.id) &&
    v.id.length > 0 &&
    oneOf(ITEM_TYPES)(v.type) &&
    isStr(v.title) &&
    Array.isArray(v.categoryIds) &&
    v.categoryIds.every(isStr) &&
    typeof v.isPinned === "boolean" &&
    (v.deletedAt == null || isNum(v.deletedAt)) &&
    isNum(v.createdAt) &&
    isNum(v.updatedAt) &&
    validUrl(v.url) &&
    validUrl(v.sourcePageUrl) &&
    [v.domain, v.userNotes, v.description, v.sourcePageTitle].every(isOptStr) &&
    [v.primaryMediaHash, v.thumbnailHash, v.faviconHash].every(isOptHash) &&
    (post === undefined ||
      (isObj(post) &&
        isStr(post.bodyText) &&
        isOptHash(post.authorAvatarHash) &&
        Array.isArray(post.attachmentHashes) &&
        post.attachmentHashes.every(isHash))) &&
    (quote === undefined ||
      (isObj(quote) && isStr(quote.text) && validUrl(quote.textFragmentUrl))) &&
    (image === undefined || (isObj(image) && isNum(image.width) && isNum(image.height)))
  );
}

function validCategory(v: unknown): v is UserCategory {
  if (!isObj(v)) return false;
  const rules = v.rules;
  return (
    isStr(v.id) &&
    v.id.length > 0 &&
    isStr(v.name) &&
    isStr(v.icon) &&
    isStr(v.color) &&
    oneOf(LAYOUTS)(v.defaultLayout) &&
    typeof v.pinnedToDropDock === "boolean" &&
    isNum(v.sortOrder) &&
    isNum(v.createdAt) &&
    (rules === undefined ||
      (isObj(rules) &&
        oneOf(["all", "any"] as const)(rules.match) &&
        Array.isArray(rules.conditions) &&
        rules.conditions.every(
          (c) =>
            isObj(c) &&
            oneOf(RULE_FIELDS)(c.field) &&
            oneOf(RULE_OPERATORS)(c.operator) &&
            isStr(c.value),
        )))
  );
}

function validMedia(v: unknown): v is MediaEntry {
  return (
    isObj(v) &&
    isHash(v.hash) &&
    isStr(v.mimeType) &&
    isNum(v.sizeBytes) &&
    isNum(v.createdAt) &&
    isStr(v.path) &&
    v.path.startsWith(`media/${v.hash}.`)
  );
}

function settingsFrom(v: unknown): Partial<BackupSettings> {
  if (!isObj(v)) return {};
  const out: Partial<BackupSettings> = {};
  const dock = v.dock;
  if (
    isObj(dock) &&
    typeof dock.enabled === "boolean" &&
    oneOf(["right", "left", "bottom"] as const)(dock.edge) &&
    oneOf(["drag", "alt"] as const)(dock.activation)
  )
    out.dock = {
      enabled: dock.enabled,
      edge: dock.edge,
      activation: dock.activation,
      // Backups made before the size setting existed restore with the default size.
      size: oneOf(["small", "medium", "large"] as const)(dock.size) ? dock.size : "medium",
    };
  if (Array.isArray(v.blocklist) && v.blocklist.every(isStr)) out.blocklist = v.blocklist;
  if (oneOf(["system", "light", "dark"] as const)(v.theme)) out.theme = v.theme;
  if (Array.isArray(v.hiddenTypes) && v.hiddenTypes.every(oneOf(ITEM_TYPES)))
    out.hiddenTypes = v.hiddenTypes;
  if (v.storageLimitBytes === null || (isNum(v.storageLimitBytes) && v.storageLimitBytes > 0))
    out.storageLimitBytes = v.storageLimitBytes;
  return out;
}

/**
 * Validate a parsed `vault.json`. Throws a `BackupError` naming the first
 * problem; nothing is written to the vault unless the whole file is valid.
 * Unknown settings are dropped rather than rejected.
 */
export function parseVaultFile(
  json: unknown,
): Omit<VaultFile, "settings"> & { settings: Partial<BackupSettings> } {
  if (!isObj(json) || (json.format !== VAULT_FORMAT && json.format !== LEGACY_VAULT_FORMAT))
    throw new BackupError("This ZIP is not a yoink! backup (vault.json is missing or invalid).");
  if (!isNum(json.version) || json.version > VAULT_VERSION)
    throw new BackupError(
      `This backup was made by a newer version of yoink! (format ${String(json.version)}). Update the extension and try again.`,
    );
  const { items, categories, media } = json;
  if (!Array.isArray(items) || !Array.isArray(categories) || !Array.isArray(media))
    throw new BackupError("vault.json is incomplete.");
  const badItem = items.findIndex((i) => !validItem(i));
  if (badItem !== -1) throw new BackupError(`vault.json has an invalid item (#${badItem + 1}).`);
  const badCategory = categories.findIndex((c) => !validCategory(c));
  if (badCategory !== -1)
    throw new BackupError(`vault.json has an invalid collection (#${badCategory + 1}).`);
  if (!media.every(validMedia)) throw new BackupError("vault.json has an invalid media entry.");
  return {
    format: VAULT_FORMAT,
    version: json.version,
    exportedAt: isNum(json.exportedAt) ? json.exportedAt : 0,
    items: items as SavedItem[],
    categories: categories as UserCategory[],
    settings: settingsFrom(json.settings),
    media: media as MediaEntry[],
  };
}
