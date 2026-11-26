import { useLiveQuery } from "dexie-react-hooks";
import { Download, HardDrive, Loader2, Plus, Trash2, Upload, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { saveFile } from "../../components/actions";
import { formatBytes } from "../../components/itemMeta";
import {
  BackupError,
  backupFileName,
  exportVault,
  importVault,
  type BackupProgress,
} from "../../lib/backup/zip";
import { syncDockCategories } from "../../lib/categories";
import { clearVault, db, vaultStats } from "../../lib/db";
import { TYPE_LABELS, type Notice } from "../../lib/labels";
import { DEFAULT_SETTINGS, getSettings, normalizeHost, updateSettings } from "../../lib/settings";
import { ITEM_TYPES, type AppSettings } from "../../types/vault";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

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
    <section className="flex flex-col gap-4 border-b border-neutral-200 py-6 last:border-0 dark:border-neutral-800">
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        {description && <p className="mt-0.5 text-xs text-neutral-500">{description}</p>}
      </div>
      {children}
    </section>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
      <div className="min-w-0">
        <p className="text-sm">{label}</p>
        {hint && <p className="text-xs text-neutral-500">{hint}</p>}
      </div>
      {children}
    </div>
  );
}

/** Segmented single choice, exposed as a radio group. */
function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled = false,
}: {
  label: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={`inline-flex rounded-lg border border-neutral-200 p-0.5 dark:border-neutral-800 ${disabled ? "opacity-50" : ""}`}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          disabled={disabled}
          onClick={() => onChange(o.value)}
          className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
            value === o.value
              ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-900"
              : "text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
        checked ? "bg-blue-600" : "bg-neutral-300 dark:bg-neutral-700"
      }`}
    >
      <span
        className={`absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow transition-transform ${
          checked ? "translate-x-4" : ""
        }`}
      />
    </button>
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
          className="w-64 rounded-lg border border-neutral-200 bg-white px-3 py-1.5 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 focus:outline-none dark:border-neutral-800 dark:bg-neutral-900"
        />
        <button
          type="submit"
          className="inline-flex items-center gap-1 rounded-lg border border-neutral-200 px-3 py-1.5 text-xs font-medium hover:bg-neutral-100 dark:border-neutral-800 dark:hover:bg-neutral-800"
        >
          <Plus size={13} /> Block site
        </button>
      </form>
      {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
      {blocklist.length === 0 ? (
        <p className="text-xs text-neutral-500">The dock appears on every site.</p>
      ) : (
        <ul aria-label="Blocked sites" className="flex flex-wrap gap-1.5">
          {blocklist.map((host) => (
            <li
              key={host}
              className="inline-flex items-center gap-1 rounded-full bg-neutral-100 py-0.5 pr-1 pl-2.5 text-xs dark:bg-neutral-800"
            >
              {host}
              <button
                type="button"
                aria-label={`Unblock ${host}`}
                onClick={() => onChange(blocklist.filter((h) => h !== host))}
                className="rounded-full p-0.5 text-neutral-500 hover:bg-neutral-200 hover:text-neutral-900 dark:hover:bg-neutral-700 dark:hover:text-white"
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
    <div className="flex items-center gap-3 text-xs text-neutral-500" role="status">
      <div className="h-1.5 w-48 overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800">
        <div className="h-full bg-blue-600 transition-[width]" style={{ width: `${pct}%` }} />
      </div>
      {progress.phase === "saving" ? "Saving…" : `Media ${progress.done} / ${progress.total}`}
    </div>
  );
}

const btn =
  "inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 px-3 py-1.5 text-xs font-medium hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-800 dark:hover:bg-neutral-800";

function StorageAndData({ notify }: { notify: (notice: Notice) => void }) {
  const stats = useLiveQuery(() => vaultStats(db), []);
  const [estimate, setEstimate] = useState<StorageEstimate>();
  const [persisted, setPersisted] = useState<boolean>();
  const [busy, setBusy] = useState<"export" | "import" | "clear" | null>(null);
  const [progress, setProgress] = useState<BackupProgress | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const refreshEstimate = () => {
    void navigator.storage?.estimate?.().then(setEstimate);
    void navigator.storage?.persisted?.().then(setPersisted);
  };
  // On open, then after every import / export / clear (see `run`).
  useEffect(refreshEstimate, []);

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
      refreshEstimate();
    }
  };

  const onExport = () =>
    run("export", async () => {
      const zip = await exportVault(db, await getSettings(), { onProgress: setProgress });
      saveFile(zip, backupFileName());
      notify({ text: `Exported backup (${formatBytes(zip.size)})`, tone: "ok" });
    });

  const onImport = (file: File) =>
    run("import", async () => {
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
        summary.categoriesAdded && plural(summary.categoriesAdded, "category", "categories"),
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

  const usage = estimate?.usage ?? 0;
  const quota = estimate?.quota ?? 0;

  return (
    <>
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2 text-sm">
          <HardDrive size={15} className="text-neutral-500" />
          <span>
            {formatBytes(usage)} used
            {quota ? (
              <span className="text-neutral-500"> of {formatBytes(quota)} available</span>
            ) : null}
          </span>
        </div>
        <div
          role="meter"
          aria-label="Storage used"
          aria-valuemin={0}
          aria-valuemax={quota || 1}
          aria-valuenow={usage}
          className="h-2 w-full max-w-md overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800"
        >
          <div
            className="h-full rounded-full bg-blue-600"
            style={{ width: `${quota ? Math.max(1, Math.min(100, (usage / quota) * 100)) : 0}%` }}
          />
        </div>
        <p className="text-xs text-neutral-500">
          {stats
            ? `${plural(stats.items, "item")} · ${plural(stats.categories, "category", "categories")} · ${plural(stats.mediaCount, "media file")} (${formatBytes(stats.mediaBytes)})`
            : "Counting…"}
          {persisted !== undefined &&
            (persisted
              ? " · Protected from automatic eviction"
              : " · The browser may evict data under storage pressure")}
        </p>
      </div>

      <Row
        label="Backup"
        hint="A .zip with every item, category, rule, setting and original image. Importing merges and skips duplicates."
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

      <div className="rounded-xl border border-red-200 p-4 dark:border-red-900/60">
        <Row
          label="Delete All Local Data"
          hint="Permanently removes every item, image, category and setting from this browser."
        >
          {!confirmClear && (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => setConfirmClear(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950/40"
            >
              <Trash2 size={13} /> Delete All Local Data…
            </button>
          )}
        </Row>
        {confirmClear && (
          <form
            className="mt-3 flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (confirmText === "DELETE") void onClear();
            }}
          >
            <p className="text-xs text-red-700 dark:text-red-400">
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
                className="w-40 rounded-lg border border-red-300 bg-white px-3 py-1.5 text-sm focus:ring-2 focus:ring-red-500/30 focus:outline-none dark:border-red-900 dark:bg-neutral-900"
              />
              <button
                type="submit"
                disabled={confirmText !== "DELETE" || busy !== null}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-40"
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
    <div className="mx-auto w-full max-w-3xl px-6 pb-16">
      <Section
        title="Floating Dropzone"
        description="The dock that slides in when you drag something on a webpage."
      >
        <Row label="Show the dock while dragging">
          <Toggle
            label="Show the dock while dragging"
            checked={settings.dock.enabled}
            onChange={(enabled) => dock({ enabled })}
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
        <div className="flex flex-col gap-2">
          <p className="text-sm">Disabled on these sites</p>
          <BlocklistEditor
            blocklist={settings.blocklist}
            onChange={(blocklist) => save({ blocklist })}
          />
        </div>
      </Section>

      <Section title="Sidebar" description="Hidden types stay searchable and listed under All.">
        <div
          role="group"
          aria-label="Built-in types shown"
          className="flex flex-wrap gap-x-6 gap-y-2"
        >
          {ITEM_TYPES.map((t) => (
            <label key={t} className="flex items-center gap-2 text-sm">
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
                className="size-4 accent-blue-600"
              />
              {TYPE_LABELS[t]}
            </label>
          ))}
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
              { value: "system", label: "System" },
              { value: "light", label: "Light" },
              { value: "dark", label: "Dark" },
            ]}
          />
        </Row>
      </Section>

      <Section title="Storage & Data" description="Everything is stored only in this browser.">
        <StorageAndData notify={notify} />
      </Section>
    </div>
  );
}
