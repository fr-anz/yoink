/**
 * Dev-only "Demo data / Worst case" toggle (break-ui). It never ships: pages import it
 * behind `import.meta.env.DEV`, so production builds drop it. The selection lives in
 * the URL (`?data=worst`), and `lib/db.ts` opens a separate vault for it, seeded here
 * from `lib/devData.ts`. "Demo data" is your real vault.
 */
import { createRoot } from "react-dom/client";

import { db } from "../../lib/db";
import { devVault, isDevDataState, type DevDataState, type DevMedia } from "../../lib/devData";

const STATES: ReadonlyArray<readonly [DevDataState | "demo", string]> = [
  ["demo", "Demo data"],
  ["worst", "Worst case"],
  ["empty", "Empty"],
  ["one", "One"],
  ["huge", "1,000 rows"],
];

function currentState(): DevDataState | "demo" {
  const state = new URLSearchParams(location.search).get("data");
  return isDevDataState(state) ? state : "demo";
}

/** A flat colour with its label, at the stored aspect ratio (long side capped at 1600 px). */
async function draw(m: DevMedia): Promise<Blob> {
  const scale = Math.min(1, 1600 / Math.max(m.width, m.height));
  const w = Math.max(1, Math.round(m.width * scale));
  const h = Math.max(1, Math.round(m.height * scale));
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = m.color;
    ctx.fillRect(0, 0, w, h);
    if (m.label) {
      ctx.fillStyle = "rgb(255 255 255 / 0.85)";
      ctx.font = `600 ${Math.round(Math.min(w, h) / 8)}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(m.label, w / 2, h / 2, w * 0.9);
    }
  }
  return canvas.convertToBlob({ type: "image/png" });
}

/** Fill the dev vault for the current state once (an empty vault means not seeded yet). */
async function seed(state: DevDataState) {
  const [items, categories] = await Promise.all([db.items.count(), db.categories.count()]);
  if (items || categories) return;
  const vault = devVault(state);
  const refs = new Map<string, number>();
  for (const item of vault.items)
    for (const hash of [
      item.primaryMediaHash,
      item.thumbnailHash,
      ...(item.postMeta?.attachmentHashes ?? []),
    ])
      if (hash) refs.set(hash, (refs.get(hash) ?? 0) + 1);
  const blobs = await Promise.all(
    vault.media.map(async (m) => {
      const blob = await draw(m);
      return {
        hash: m.hash,
        mimeType: "image/png",
        sizeBytes: blob.size,
        blob,
        refCount: refs.get(m.hash) ?? 1,
        createdAt: Date.now(),
      };
    }),
  );
  await db.transaction("rw", db.blobs, db.categories, db.items, async () => {
    await db.blobs.bulkPut(blobs);
    await db.categories.bulkPut(vault.categories);
    await db.items.bulkPut(vault.items);
  });
}

function go(state: DevDataState | "demo") {
  const url = new URL(location.href);
  if (state === "demo") url.searchParams.delete("data");
  else url.searchParams.set("data", state);
  location.assign(url);
}

/** Plain chrome, not part of the design under test: gray track, white pill, no motion. */
function Toggle({ active }: { active: DevDataState | "demo" }) {
  return (
    <div
      role="radiogroup"
      aria-label="Dev data"
      style={{
        position: "fixed",
        bottom: 8,
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: 2147483647,
        display: "flex",
        gap: 2,
        padding: 3,
        borderRadius: 10,
        background: "#d4d4d8",
        font: "500 11px/1 system-ui, sans-serif",
        color: "#3f3f46",
        boxShadow: "0 1px 4px rgb(0 0 0 / 0.2)",
      }}
    >
      {STATES.map(([state, label]) => (
        <button
          key={state}
          type="button"
          role="radio"
          aria-checked={state === active}
          onClick={() => state !== active && go(state)}
          style={{
            padding: "5px 8px",
            border: 0,
            borderRadius: 7,
            cursor: "pointer",
            font: "inherit",
            color: state === active ? "#18181b" : "inherit",
            background: state === active ? "#ffffff" : "transparent",
          }}
        >
          {label}
        </button>
      ))}
      {active !== "demo" && (
        <button
          type="button"
          title="Delete this dev vault and seed it again"
          onClick={() => void db.delete().then(() => location.reload())}
          style={{ padding: "5px 7px", border: 0, background: "transparent", cursor: "pointer" }}
        >
          ↺
        </button>
      )}
    </div>
  );
}

export function mountDevData() {
  const state = currentState();
  if (state !== "demo") void seed(state);
  const host = document.createElement("div");
  document.body.append(host);
  createRoot(host).render(<Toggle active={state} />);
}
