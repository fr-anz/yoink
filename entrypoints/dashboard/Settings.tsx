import { useLiveQuery } from "dexie-react-hooks";
import {
  Download,
  HardDrive,
  Loader2,
  Monitor,
  Moon,
  Plus,
  Sun,
  Trash2,
  Upload,
  X,
  type IconComponent,
} from "../../components/icons";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { saveFile } from "../../components/actions";
import { formatBytes, TYPE_ICONS } from "../../components/itemMeta";
import { Segmented } from "../../components/ui/Segmented";
import { button, field, selectField } from "../../components/ui/styles";
import { BackupError } from "../../lib/backup/error";
import type { BackupProgress } from "../../lib/backup/zip";
import { syncDockCategories } from "../../lib/categories";
import { clearVault, db, vaultStats } from "../../lib/db";
import { TYPE_LABELS, type Notice } from "../../lib/labels";
import { DEFAULT_SETTINGS, getSettings, normalizeHost, updateSettings } from "../../lib/settings";
import {
  limitShare,
  STORAGE_LIMITS,
  STORAGE_WARN_AT,
  usedBytes,
  type StorageUsage,
} from "../../lib/usage";
import { ITEM_TYPES, type AppSettings } from "../../types/vault";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A group of related settings on one raised card; the heading names what they control. */
function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="flex animate-rise flex-col gap-2.5">
      <div className="px-1">
        <h3 className="text-sm font-semibold">{title}</h3>
        {description && <p className="mt-0.5 text-xs text-ink-3">{description}</p>}
      </div>
      <div className="flex flex-col divide-y divide-line rounded-2xl bg-raised shadow-raised">
        {children}
      </div>
    </section>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3.5">
      <div className="min-w-0 flex-1">
        <p className="text-sm">{label}</p>
        {hint && <p className="mt-0.5 text-xs text-ink-3">{hint}</p>}
      </div>
      {children}
    </div>
  );
}

function BlocklistEditor({
  blocklist,
  onChange,
}: {
  blocklist: readonly string[];
  onChange: (list: string[]) => void;
}) {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const inputId = useId();
  const add = () => {
    const host = normalizeHost(draft);
    if (!host) return setError("Enter a domain like figma.com");
    if (blocklist.includes(host)) return setError(`${host} is already blocked`);
    onChange([...blocklist, host].toSorted());
    setDraft("");
    setError("");
  };
  return (
    <div className="flex flex-col gap-2">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <label htmlFor={inputId} className="sr-only">
          Domain to block
        </label>
        <input
          id={inputId}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            setError("");
          }}
          placeholder="e.g. figma.com"
          spellCheck={false}
          className={`${field()} w-64`}
        />
        <button type="submit" className={button("secondary", "md")}>
          <Plus size={13} /> Block site
        </button>
      </form>
      {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
      {blocklist.length === 0 ? (
        <p className="text-xs text-ink-3">The dock appears on every site.</p>
      ) : (
        <ul aria-label="Blocked sites" className="flex flex-wrap gap-1.5">
          {blocklist.map((host) => (
            <li
              key={host}
              className="inline-flex h-7 animate-pop items-center gap-1 rounded-full bg-tray pr-1 pl-3 text-xs"
            >
              {host}
              <button
                type="button"
                aria-label={`Unblock ${host}`}
                onClick={() => onChange(blocklist.filter((h) => h !== host))}
                className="rounded-full p-1 text-ink-3 transition-colors hover:bg-tray-strong hover:text-ink"
              >
                <X size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ProgressBar({ progress }: { progress: BackupProgress | null }) {
  if (!progress) return null;
  const pct = progress.total ? Math.round((progress.done / progress.total) * 100) : 0;
  return (
    <div className="flex items-center gap-3 px-4 py-3 text-xs text-ink-3" role="status">
      <div className="h-1.5 w-48 overflow-hidden rounded-full bg-tray shadow-inset">
        {/* Scaled, not resized: width would re-run layout on every tick. Progress is
            constant motion, so it moves linearly. */}
        <div
          className="h-full origin-left rounded-full bg-ink transition-transform duration-200 ease-linear"
          style={{ transform: `scaleX(${pct / 100})` }}
        />
      </div>
      {progress.phase === "saving" ? "Saving…" : `Media ${progress.done} / ${progress.total}`}
    </div>
  );
}

const btn = button("secondary", "md");

interface UsageRow {
  key: string;
  label: string;
  Icon: IconComponent;
  bytes: number;
  count?: number;
}

/**
 * What the used space holds: one row per item type (largest first), then Trash
 * (what emptying it frees). Bars are shares of the total used.
 */
function UsageBreakdown({ usage }: { usage: StorageUsage }) {
  const types: UsageRow[] = ITEM_TYPES.flatMap((t) => {
    const share = usage.byType[t];
    return share ? [{ key: t, label: TYPE_LABELS[t], Icon: TYPE_ICONS[t], ...share }] : [];
  }).toSorted((a, b) => b.bytes - a.bytes);
  const rows: UsageRow[] = [...types];
  if (usage.trash.count)
    rows.push({ key: "trash", label: "In Trash", Icon: Trash2, ...usage.trash });
  if (!rows.length) return null;
  const scale = usedBytes(usage) || 1;

  return (
    <ul aria-label="Storage by type" className="@container mt-1 flex flex-col gap-2">
      {rows.map(({ key, label, Icon, bytes, count }) => (
        <li
          key={key}
          className="grid grid-cols-[1rem_minmax(0,1fr)_auto] items-center gap-x-3 text-xs @sm:grid-cols-[1rem_minmax(0,9rem)_minmax(3rem,1fr)_4.5rem_4rem]"
        >
          <Icon size={14} className="text-ink-3" />
          <span className="truncate text-ink-2">{label}</span>
          <span
            aria-hidden
            className="hidden h-1.5 overflow-hidden rounded-full bg-tray shadow-inset @sm:block"
          >
            <span
              className="block h-full min-w-0.5 rounded-full bg-ink"
              style={{ width: `${(bytes / scale) * 100}%` }}
            />
          </span>
          <span className="hidden text-right text-ink-3 tabular-nums @sm:block">
            {count === undefined ? "" : plural(count, "item")}
          </span>
          <span className="text-right font-medium tabular-nums">{formatBytes(bytes)}</span>
        </li>
      ))}
    </ul>
  );
}

const limitLabel = (limit: number | null) => (limit ? formatBytes(limit) : "No limit");

/** What the limit means right now, once it matters: near or at it. */
function limitStatus(share: number | undefined): string | undefined {
  if (share === undefined || share < STORAGE_WARN_AT) return undefined;
  return share >= 1
    ? "Limit reached. New images aren't saved until you free space."
    : `${Math.round(share * 100)}% of your limit is used. New images stop saving when it's full.`;
}

function StorageAndData({
  notify,
  limit,
  onLimit,
}: {
  notify: (notice: Notice) => void;
  limit: number | null;
  onLimit: (limit: number | null) => void;
}) {
  const stats = useLiveQuery(() => vaultStats(db), []);
  const [persisted, setPersisted] = useState<boolean>();
  const [busy, setBusy] = useState<"export" | "import" | "clear" | null>(null);
  const [progress, setProgress] = useState<BackupProgress | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const refreshPersisted = () => {
    void navigator.storage?.persisted?.().then(setPersisted);
  };
  // On open, then after every import / export / clear (see `run`).
  useEffect(refreshPersisted, []);

  const run = async (kind: "export" | "import" | "clear", task: () => Promise<void>) => {
    setBusy(kind);
    try {
      await task();
    } catch (e) {
      notify({
        text: e instanceof BackupError ? e.message : `Something went wrong: ${String(e)}`,
        tone: "error",
      });
    } finally {
      setBusy(null);
      setProgress(null);
      refreshPersisted();
    }
  };

  const onExport = () =>
    run("export", async () => {
      const { exportVault, backupFileName } = await import("../../lib/backup/zip");
      const zip = await exportVault(db, await getSettings(), { onProgress: setProgress });
      saveFile(zip, backupFileName());
      notify({ text: `Exported backup (${formatBytes(zip.size)})`, tone: "ok" });
    });

  const onImport = (file: File) =>
    run("import", async () => {
      const { importVault } = await import("../../lib/backup/zip");
      const summary = await importVault(db, file, { onProgress: setProgress });
      const { blocklist = [], ...rest } = summary.settings;
      const current = await getSettings();
      await updateSettings({
        ...rest,
        blocklist: [...new Set([...current.blocklist, ...blocklist])].toSorted(),
      });
      await syncDockCategories(db);
      const parts = [
        `Imported ${plural(summary.itemsAdded, "item")}`,
        summary.categoriesAdded && plural(summary.categoriesAdded, "collection"),
        summary.itemsSkipped && `${summary.itemsSkipped} already saved`,
        summary.mediaMissing && `${plural(summary.mediaMissing, "media file")} missing or damaged`,
      ].filter(Boolean);
      notify({ text: parts.join(" · "), tone: summary.mediaMissing ? "info" : "ok" });
    });

  const onClear = () =>
    run("clear", async () => {
      await clearVault(db);
      await updateSettings(DEFAULT_SETTINGS);
      setConfirmClear(false);
      setConfirmText("");
      notify({ text: "All local data deleted", tone: "info" });
    });

  const used = stats ? usedBytes(stats) : 0;
  const share = limitShare(used, limit);
  const status = limitStatus(share);

  return (
    <>
      <div className="flex flex-col gap-2.5 px-4 py-4">
        <div className="flex items-center gap-2 text-sm">
          <HardDrive size={15} className="text-ink-3" />
          <span>
            <span className="font-medium tabular-nums">{stats ? formatBytes(used) : "…"}</span> used
            {limit ? (
              <span className="text-ink-3 tabular-nums"> of {formatBytes(limit)} limit</span>
            ) : null}
          </span>
        </div>
        {share !== undefined && (
          <div
            role="meter"
            aria-label="Storage used of limit"
            aria-valuemin={0}
            aria-valuemax={limit ?? 1}
            aria-valuenow={Math.min(used, limit ?? used)}
            className="h-2 w-full overflow-hidden rounded-full bg-tray shadow-inset"
          >
            <div
              className="h-full rounded-full bg-ink"
              style={{ width: `${Math.max(1, Math.min(100, share * 100))}%` }}
            />
          </div>
        )}
        {(status || persisted !== undefined) && (
          <p className="text-xs text-ink-3">
            {status && <span className="font-medium text-ink-2">{status} </span>}
            {persisted === undefined
              ? null
              : persisted
                ? "Protected from automatic eviction."
                : "The browser may evict data under storage pressure."}
          </p>
        )}
        {stats && <UsageBreakdown usage={stats} />}
      </div>

      <Row
        label="Storage limit"
        hint="Counts saved items and their images, Trash included. At the limit, new images aren't saved; links and text still are."
      >
        <select
          aria-label="Storage limit"
          className={selectField("md")}
          value={String(limit)}
          onChange={(e) => onLimit(e.target.value === "null" ? null : Number(e.target.value))}
        >
          {STORAGE_LIMITS.map((l) => (
            <option key={String(l)} value={String(l)}>
              {limitLabel(l)}
            </option>
          ))}
          {/* A limit from a backup or an older version that is not offered stays selectable. */}
          {limit !== null && !(STORAGE_LIMITS as readonly (number | null)[]).includes(limit) && (
            <option value={String(limit)}>{limitLabel(limit)}</option>
          )}
        </select>
      </Row>

      <Row
        label="Backup"
        hint="A .zip with every item, collection, rule, setting and original image. Importing merges and skips duplicates."
      >
        <div className="flex gap-2">
          <button
            type="button"
            className={btn}
            disabled={busy !== null}
            onClick={() => void onExport()}
          >
            {busy === "export" ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <Download size={13} />
            )}
            Export Vault (.zip)
          </button>
          <button
            type="button"
            className={btn}
            disabled={busy !== null}
            onClick={() => fileRef.current?.click()}
          >
            {busy === "import" ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <Upload size={13} />
            )}
            Import Vault (.zip)
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".zip,application/zip"
            aria-label="Backup file to import"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void onImport(file);
            }}
          />
        </div>
      </Row>
      <ProgressBar progress={progress} />

      <div className="rounded-b-2xl bg-red-500/[0.04] pb-1 dark:bg-red-500/[0.06]">
        <Row
          label="Delete All Local Data"
          hint="Permanently removes every item, image, collection and setting from this browser."
        >
          {!confirmClear && (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => setConfirmClear(true)}
              className={button("danger", "md")}
            >
              <Trash2 size={13} /> Delete All Local Data…
            </button>
          )}
        </Row>
        {confirmClear && (
          <form
            className="flex animate-fade flex-col gap-2 px-4 pb-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (confirmText === "DELETE") void onClear();
            }}
          >
            <p className="text-xs text-red-600 dark:text-red-400">
              This cannot be undone. Export a backup first if you might want this data back. Type{" "}
              <strong>DELETE</strong> to confirm.
            </p>
            <div className="flex gap-2">
              <input
                autoFocus
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                aria-label="Type DELETE to confirm"
                spellCheck={false}
                className={`${field()} w-40 focus:ring-2 focus:ring-red-500/40`}
              />
              <button
                type="submit"
                disabled={confirmText !== "DELETE" || busy !== null}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-red-600 px-4 text-sm font-medium text-white shadow-raised transition-[opacity,transform] hover:opacity-90 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40"
              >
                {busy === "clear" && <Loader2 size={13} className="animate-spin" />}
                Delete everything
              </button>
              <button
                type="button"
                className={btn}
                onClick={() => {
                  setConfirmClear(false);
                  setConfirmText("");
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>
    </>
  );
}

/** Settings page inside the Dashboard (`dashboard.html#settings`). Every change applies live. */
export function SettingsPage({
  settings,
  onChange: save,
  notify,
}: {
  settings: AppSettings;
  onChange: (patch: Partial<AppSettings>) => void;
  notify: (notice: Notice) => void;
}) {
  const dock = (patch: Partial<AppSettings["dock"]>) =>
    save({ dock: { ...settings.dock, ...patch } });

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-8 px-6 pt-2 pb-16">
      <Section
        title="Floating Dropzone"
        description="The dock that slides in when you drag something on a webpage."
      >
        <Row label="Show the dock while dragging">
          <input
            type="checkbox"
            role="switch"
            aria-label="Show the dock while dragging"
            className="switch"
            checked={settings.dock.enabled}
            onChange={(e) => dock({ enabled: e.target.checked })}
          />
        </Row>
        <Row label="Dock edge">
          <Segmented
            label="Dock edge"
            value={settings.dock.edge}
            disabled={!settings.dock.enabled}
            onChange={(edge) => dock({ edge })}
            options={[
              { value: "left", label: "Left" },
              { value: "bottom", label: "Bottom" },
              { value: "right", label: "Right" },
            ]}
          />
        </Row>
        <Row label="Dock size">
          <Segmented
            label="Dock size"
            value={settings.dock.size}
            disabled={!settings.dock.enabled}
            onChange={(size) => dock({ size })}
            options={[
              { value: "small", label: "Small" },
              { value: "medium", label: "Medium" },
              { value: "large", label: "Large" },
            ]}
          />
        </Row>
        <Row
          label="Open the dock"
          hint="Holding Alt/Option avoids clashing with sites that use drag and drop."
        >
          <Segmented
            label="Open the dock"
            value={settings.dock.activation}
            disabled={!settings.dock.enabled}
            onChange={(activation) => dock({ activation })}
            options={[
              { value: "drag", label: "On any valid drag" },
              { value: "alt", label: "Only while holding Alt/Option" },
            ]}
          />
        </Row>
        <div className="flex flex-col gap-2.5 px-4 py-3.5">
          <p className="text-sm">Disabled on these sites</p>
          <BlocklistEditor
            blocklist={settings.blocklist}
            onChange={(blocklist) => save({ blocklist })}
          />
        </div>
      </Section>

      <Section
        title="Show menu"
        description="Hidden types stay searchable and listed under Everything."
      >
        <div
          role="group"
          aria-label="Built-in types shown"
          className="flex flex-wrap gap-1.5 px-4 py-3.5"
        >
          {ITEM_TYPES.map((t) => {
            const Icon = TYPE_ICONS[t];
            return (
              <label
                key={t}
                className="flex h-9 cursor-pointer items-center gap-2 rounded-xl bg-tray px-3 text-sm transition-colors hover:bg-tray-strong has-[input:not(:checked)]:text-ink-3"
              >
                <input
                  type="checkbox"
                  checked={!settings.hiddenTypes.includes(t)}
                  onChange={(e) =>
                    save({
                      hiddenTypes: e.target.checked
                        ? settings.hiddenTypes.filter((h) => h !== t)
                        : [...settings.hiddenTypes, t],
                    })
                  }
                  className="check"
                />
                <Icon size={14} aria-hidden />
                {TYPE_LABELS[t]}
              </label>
            );
          })}
        </div>
      </Section>

      <Section
        title="Appearance"
        description="Applies to the Side Panel, this library and the floating dock."
      >
        <Row label="Theme">
          <Segmented
            label="Theme"
            value={settings.theme}
            onChange={(theme) => save({ theme })}
            options={[
              { value: "system", label: "System", icon: Monitor },
              { value: "light", label: "Light", icon: Sun },
              { value: "dark", label: "Dark", icon: Moon },
            ]}
          />
        </Row>
      </Section>

      <Section title="Storage & Data" description="Everything is stored only in this browser.">
        <StorageAndData
          notify={notify}
          limit={settings.storageLimitBytes}
          onLimit={(storageLimitBytes) => save({ storageLimitBytes })}
        />
      </Section>
    </div>
  );
}
