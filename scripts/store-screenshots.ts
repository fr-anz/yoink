/**
 * Store listing screenshots (AMO, Edge, Chrome Web Store): 1280×800 PNGs of a
 * demo library, rendered at 2× and downscaled for clean edges.
 *
 *   bun run screenshots
 *
 * Photos come from Lorem Picsum (Unsplash licence: free for commercial use) and
 * are cached in e2e/artifacts/store/cache. Output: e2e/artifacts/store/*.png (store
 * uploads) and docs/screenshots/*.webp (README, committed).
 * Posts and quotes use made-up authors; nothing here imitates a real account.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium, type BrowserContext, type Page } from "playwright";

import { mapLimit } from "../lib/async";
import type { AppSettings, SavedItem, UserCategory } from "../types/vault";

const ROOT = resolve(import.meta.dir, "..");
const EXTENSION = resolve(ROOT, ".output/chrome-mv3");
const OUT = resolve(ROOT, "e2e/artifacts/store");
const CACHE = resolve(OUT, "cache");
/** Committed WebP copies shown in the README. */
const DOCS = resolve(ROOT, "docs/screenshots");
const W = 1280;
const H = 800;
const SCALE = 2;

// ── Photos ───────────────────────────────────────────────────────────────────

interface Photo {
  id: number;
  w: number;
  h: number;
}
/** Picsum ids with their aspect ratios (no faces, logos or brands). */
const PHOTOS: Record<string, Photo> = {
  mountains: { id: 29, w: 900, h: 600 },
  waterfall: { id: 15, w: 900, h: 600 },
  coffee: { id: 63, w: 900, h: 600 },
  blossom: { id: 82, w: 900, h: 600 },
  grapes: { id: 75, w: 600, h: 900 },
  bikeShed: { id: 76, w: 900, h: 600 },
  pier: { id: 77, w: 900, h: 600 },
  door: { id: 78, w: 600, h: 900 },
  raspberries: { id: 102, w: 900, h: 675 },
  dreamcatcher: { id: 104, w: 900, h: 560 },
  flowers: { id: 106, w: 900, h: 600 },
  sunset: { id: 110, w: 900, h: 600 },
  wheat: { id: 112, w: 900, h: 600 },
  santorini: { id: 49, w: 900, h: 600 },
  street: { id: 57, w: 600, h: 900 },
  fog: { id: 95, w: 600, h: 750 },
  gear: { id: 36, w: 900, h: 600 },
  record: { id: 39, w: 900, h: 600 },
  cafe: { id: 42, w: 900, h: 675 },
  hay: { id: 85, w: 900, h: 600 },
  tuscany: { id: 116, w: 900, h: 600 },
  book: { id: 24, w: 900, h: 400 },
  river: { id: 28, w: 900, h: 600 },
  cactus: { id: 35, w: 600, h: 900 },
  bay: { id: 74, w: 900, h: 600 },
  bridge: { id: 84, w: 900, h: 600 },
  bokeh: { id: 56, w: 900, h: 600 },
  peaks: { id: 67, w: 600, h: 900 },
};
type PhotoName = keyof typeof PHOTOS;

async function photoBytes(name: PhotoName): Promise<Buffer> {
  const { id, w, h } = PHOTOS[name]!;
  const file = resolve(CACHE, `${id}-${w}x${h}.jpg`);
  if (existsSync(file)) return readFileSync(file);
  const res = await fetch(`https://picsum.photos/id/${id}/${w}/${h}.jpg`);
  if (!res.ok) throw new Error(`picsum ${id}: ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  writeFileSync(file, bytes);
  return bytes;
}

// ── Demo library ─────────────────────────────────────────────────────────────

const NOW = Date.now();
const MIN = 60_000;

const category = (
  id: string,
  name: string,
  icon: string,
  color: string,
  sortOrder: number,
  pinnedToDropDock: boolean,
): UserCategory => ({
  id,
  name,
  icon,
  color,
  defaultLayout: "masonry",
  pinnedToDropDock,
  sortOrder,
  createdAt: NOW - (10 - sortOrder) * 86_400_000,
});

const CATEGORIES = [
  category("moodboard", "Moodboard", "🎨", "#db2777", 0, true),
  category("travel", "Travel", "🧭", "#0891b2", 1, true),
  category("reading", "Reading", "📚", "#2563eb", 2, true),
  category("kitchen", "Kitchen", "🍋", "#ca8a04", 3, true),
  category("watch", "Watch later", "🎬", "#7c3aed", 4, false),
  category("ideas", "Ideas", "💡", "#16a34a", 5, false),
];

/** An item description; `photo` / `thumb` are resolved to blob hashes when seeding. */
type Draft = Partial<SavedItem> &
  Pick<SavedItem, "type" | "title"> & { photo?: PhotoName; thumb?: PhotoName };

const unsplash = (title: string, photo: PhotoName, categoryIds: string[], extra = {}): Draft => ({
  type: "image",
  title,
  photo,
  domain: "unsplash.com",
  url: `https://unsplash.com/photos/${PHOTOS[photo]!.id}`,
  sourcePageUrl: "https://unsplash.com/",
  categoryIds,
  ...extra,
});

const DRAFTS: Draft[] = [
  unsplash("Morning ridge, fog lifting", "mountains", ["travel", "moodboard"], { isPinned: true }),
  {
    type: "quote",
    title: "Make it simple, but significant.",
    quoteMeta: { text: "Make it simple, but significant." },
    domain: "notes.example.org",
    sourcePageTitle: "Studio notes",
    url: "https://notes.example.org/principles",
    categoryIds: ["ideas"],
  },
  unsplash("Espresso on red", "coffee", ["kitchen", "moodboard"]),
  {
    type: "link",
    title: "View Transition API - Web APIs",
    description:
      "The View Transition API provides a mechanism for easily creating animated transitions between different website views.",
    url: "https://developer.mozilla.org/en-US/docs/Web/API/View_Transition_API",
    domain: "developer.mozilla.org",
    thumb: "gear",
    categoryIds: ["reading"],
  },
  unsplash("Spring blossom", "blossom", ["moodboard"]),
  {
    type: "video",
    title: "Golden hour over the bay - a 4K slow walk",
    url: "https://www.youtube.com/watch?v=demo-bay",
    domain: "youtube.com",
    thumb: "bay",
    videoMeta: { platform: "youtube", channelName: "Slow Places" },
    categoryIds: ["watch", "travel"],
  },
  unsplash("Old door, Lisbon", "door", ["travel"]),
  {
    type: "post",
    title: "Weekend loaf",
    url: "https://bsky.app/profile/mira-bakes.bsky.social/post/demo",
    domain: "bsky.app",
    postMeta: {
      platform: "bluesky",
      authorName: "Mira Okafor",
      authorHandle: "mira-bakes.bsky.social",
      bodyText:
        "Third try at a 75% hydration loaf and it finally opened up. Secret was a colder, longer proof: 14 hours in the fridge.",
      attachmentHashes: [],
    },
    categoryIds: ["kitchen"],
  },
  unsplash("Grapes before harvest", "grapes", ["kitchen"]),
  unsplash("Pier at low tide", "pier", ["travel", "moodboard"]),
  {
    type: "link",
    title: "Wabi-sabi",
    description:
      "In traditional Japanese aesthetics, wabi-sabi centers on the acceptance of transience and imperfection.",
    url: "https://en.wikipedia.org/wiki/Wabi-sabi",
    domain: "en.wikipedia.org",
    thumb: "book",
    categoryIds: ["reading", "ideas"],
  },
  unsplash("Raspberries", "raspberries", ["kitchen"]),
  unsplash("Santorini rooftops", "santorini", ["travel"], { isPinned: true }),
  {
    type: "quote",
    title: "The details are not the details. They make the design.",
    quoteMeta: { text: "The details are not the details. They make the design." },
    domain: "notes.example.org",
    url: "https://notes.example.org/details",
    categoryIds: ["ideas", "moodboard"],
  },
  unsplash("Wildflowers against the sky", "flowers", ["moodboard"]),
  {
    type: "post",
    title: "Trail recommendation",
    url: "https://www.reddit.com/r/hiking/comments/demo",
    domain: "reddit.com",
    postMeta: {
      platform: "reddit",
      authorName: "u/switchback_sam",
      authorHandle: "switchback_sam",
      bodyText:
        "If you only do one ridge walk this autumn, start before sunrise. The valley fills with fog and you walk above it for the first hour.",
      attachmentHashes: [],
    },
    categoryIds: ["travel"],
  },
  unsplash("Sunset over the fields", "sunset", ["moodboard"]),
  unsplash("Street after rain", "street", ["travel"]),
  {
    type: "video",
    title: "How to set up a home record player",
    url: "https://vimeo.com/demo-record",
    domain: "vimeo.com",
    thumb: "record",
    videoMeta: { platform: "vimeo", channelName: "Analog Hour" },
    categoryIds: ["watch"],
  },
  unsplash("Wheat in late summer", "wheat", ["moodboard"]),
  unsplash("Corner café", "cafe", ["kitchen", "travel"]),
  unsplash("Fog and an old tree", "fog", ["moodboard"]),
  unsplash("Bike shed", "bikeShed", ["travel"]),
  unsplash("Waterfall", "waterfall", ["travel"]),
  unsplash("Hay bales", "hay", []),
  unsplash("Tuscan road", "tuscany", ["travel"]),
  unsplash("River in spring", "river", []),
  unsplash("Cactus spines", "cactus", ["moodboard"]),
  unsplash("Dreamcatcher", "dreamcatcher", []),
  unsplash("City lights", "bokeh", ["moodboard"]),
  unsplash("Peaks in black and white", "peaks", ["travel"]),
  {
    type: "video",
    title: "Night drive across the bridge",
    url: "https://www.youtube.com/watch?v=demo-bridge",
    domain: "youtube.com",
    thumb: "bridge",
    videoMeta: { platform: "youtube", channelName: "City at Night" },
    categoryIds: ["watch"],
  },
];

const SETTINGS: AppSettings = {
  dock: { enabled: true, edge: "right", activation: "drag", size: "medium" },
  blocklist: [],
  theme: "light",
  hiddenTypes: [],
  pinnedDockCategories: CATEGORIES.filter((c) => c.pinnedToDropDock).map(
    ({ id, name, icon, color }) => ({ id, name, icon, color }),
  ),
  storageLimitBytes: null,
};

// ── Seeding ──────────────────────────────────────────────────────────────────

interface SeedBlob {
  hash: string;
  base64: string;
  size: number;
  refCount: number;
}

async function buildVault() {
  const names = [
    ...new Set(DRAFTS.flatMap((d) => [d.photo, d.thumb]).filter(Boolean)),
  ] as PhotoName[];
  const bytes = await mapLimit(names, 6, photoBytes);
  const blobs = new Map<PhotoName, SeedBlob>();
  names.forEach((name, i) => {
    const b = bytes[i]!;
    blobs.set(name, {
      hash: createHash("sha256").update(b).digest("hex"),
      base64: b.toString("base64"),
      size: b.length,
      refCount: 0,
    });
  });
  const items: SavedItem[] = DRAFTS.map((draft, i) => {
    const at = NOW - (i * 47 + 5) * MIN;
    const item: Draft = Object.assign(
      { id: `demo-${i}`, isPinned: false, deletedAt: null, createdAt: at, updatedAt: at },
      draft,
    );
    const { photo, thumb } = item;
    delete item.photo;
    delete item.thumb;
    if (photo) {
      const blob = blobs.get(photo)!;
      blob.refCount++;
      const { w, h } = PHOTOS[photo]!;
      item.primaryMediaHash = blob.hash;
      item.imageMeta = { width: w, height: h, mimeType: "image/jpeg", sizeBytes: blob.size };
    }
    if (thumb) {
      const blob = blobs.get(thumb)!;
      blob.refCount++;
      item.thumbnailHash = blob.hash;
    }
    return item as SavedItem;
  });
  return { items, blobs: [...blobs.values()] };
}

async function seed(page: Page, vault: Awaited<ReturnType<typeof buildVault>>) {
  await page.evaluate(
    async ({ items, blobs, categories, now }) => {
      const records = blobs.map((b) => ({
        hash: b.hash,
        blob: new Blob([Uint8Array.from(atob(b.base64), (c) => c.charCodeAt(0))], {
          type: "image/jpeg",
        }),
        mimeType: "image/jpeg",
        sizeBytes: b.size,
        refCount: b.refCount,
        createdAt: now,
      }));
      await new Promise<void>((done, fail) => {
        const open = indexedDB.open("yoink-vault");
        open.addEventListener("error", () => fail(open.error));
        open.addEventListener("success", () => {
          const tx = open.result.transaction(["items", "blobs", "categories"], "readwrite");
          for (const r of records) tx.objectStore("blobs").put(r);
          for (const it of items) tx.objectStore("items").put(it);
          for (const c of categories) tx.objectStore("categories").put(c);
          tx.addEventListener("complete", () => {
            open.result.close();
            done();
          });
          tx.addEventListener("error", () => fail(tx.error));
        });
      });
    },
    { ...vault, categories: CATEGORIES, now: NOW },
  );
}

async function setSettings(ctx: BrowserContext, settings: AppSettings) {
  const sw = ctx.serviceWorkers()[0]!;
  await sw.evaluate(async (value) => {
    type Local = { set(items: Record<string, unknown>): Promise<void> };
    const api = (globalThis as unknown as { chrome: { storage: { local: Local } } }).chrome;
    await api.storage.local.set({ settings: value });
  }, settings);
}

// ── Host page for the dock shot ──────────────────────────────────────────────

const SITE_PHOTOS: PhotoName[] = ["santorini", "pier", "door", "street", "cafe", "tuscany"];

function startSite() {
  const page = `<!doctype html><html><head><meta charset="utf-8"><title>Field Notes - Summer in the Cyclades</title>
<style>
  body { margin: 0; font: 17px/1.6 Georgia, serif; color: #23201c; background: #faf7f2; }
  header { padding: 22px 48px; display: flex; justify-content: space-between; align-items: baseline;
    font: 600 15px system-ui, sans-serif; letter-spacing: .02em; border-bottom: 1px solid #e8e1d6; }
  header nav { display: flex; gap: 28px; font-weight: 400; color: #6b6257; }
  main { max-width: 880px; margin: 0 auto; padding: 36px 48px; }
  h1 { font-size: 40px; line-height: 1.15; margin: 0 0 8px; font-weight: 600; }
  .meta { font: 14px system-ui, sans-serif; color: #8a8075; margin-bottom: 26px; }
  .hero { width: 100%; height: 340px; object-fit: cover; border-radius: 6px; display: block; }
  .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; margin: 26px 0; }
  .grid img { width: 100%; height: 170px; object-fit: cover; border-radius: 6px; display: block; }
  p { margin: 0 0 18px; max-width: 680px; }
</style></head><body>
<header><span>FIELD NOTES</span><nav><span>Journal</span><span>Places</span><span>Prints</span><span>About</span></nav></header>
<main>
  <h1>Summer in the Cyclades</h1>
  <div class="meta">Photo essay · 6 min read</div>
  <img class="hero" id="hero" src="/p/santorini.jpg" alt="Whitewashed rooftops above the sea">
  <div class="grid">
    <img src="/p/pier.jpg" alt=""><img src="/p/door.jpg" alt=""><img src="/p/street.jpg" alt="">
  </div>
  <p>We arrived on the late ferry, when the light goes soft and the whole island turns the colour of
  warm bread. The plan was simple: no plan. Walk until the streets ran out, then find somewhere to sit.</p>
</main></body></html>`;
  const server = Bun.serve({
    port: 0,
    async fetch(req) {
      const path = new URL(req.url).pathname;
      if (path === "/") return new Response(page, { headers: { "content-type": "text/html" } });
      const name = path.match(/^\/p\/(\w+)\.jpg$/)?.[1] as PhotoName | undefined;
      if (name && SITE_PHOTOS.includes(name))
        return new Response(new Uint8Array(await photoBytes(name)), {
          headers: { "content-type": "image/jpeg" },
        });
      return new Response("not found", { status: 404 });
    },
  });
  return { url: `http://localhost:${server.port}/`, stop: () => server.stop(true) };
}

// ── Capture ──────────────────────────────────────────────────────────────────

/** Downscale a 2× capture to the store size. */
function save(name: string, png: Buffer) {
  const raw = resolve(CACHE, `${name}@2x.png`);
  writeFileSync(raw, png);
  const out = resolve(OUT, `${name}.png`);
  const res = Bun.spawnSync([
    "magick",
    raw,
    "-filter",
    "Lanczos",
    "-resize",
    `${W}x${H}!`,
    "-strip",
    out,
  ]);
  if (res.exitCode !== 0) throw new Error(res.stderr.toString());
  // README copy: sharper than the store size on high-density screens, small as WebP.
  const readme = resolve(DOCS, `${name.replace(/^\d+-/, "")}.webp`);
  const web = Bun.spawnSync([
    "magick",
    raw,
    "-filter",
    "Lanczos",
    "-resize",
    "1600x1000!",
    "-strip",
    "-quality",
    "82",
    readme,
  ]);
  if (web.exitCode !== 0) throw new Error(web.stderr.toString());
  console.log(`  ${out}\n  ${readme}`);
}

async function settle(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() =>
    [...document.images].every((img) => img.complete && img.naturalWidth > 0),
  );
  await page.waitForTimeout(600);
}

async function main() {
  if (!existsSync(resolve(EXTENSION, "manifest.json")))
    throw new Error("run `bun run build` first");
  mkdirSync(CACHE, { recursive: true });
  mkdirSync(DOCS, { recursive: true });
  console.log("Fetching photos…");
  const vault = await buildVault();
  await mapLimit(SITE_PHOTOS, 6, photoBytes);

  const ctx = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: process.env.HEADED !== "1",
    viewport: { width: W, height: H },
    deviceScaleFactor: SCALE,
    reducedMotion: "reduce",
    args: [`--disable-extensions-except=${EXTENSION}`, `--load-extension=${EXTENSION}`],
  });
  const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent("serviceworker"));
  const base = `chrome-extension://${new URL(sw.url()).host}`;
  const site = startSite();

  try {
    const dash = await ctx.newPage();
    await dash.goto(`${base}/dashboard.html`);
    await dash.getByText("Nothing saved yet").waitFor();
    await seed(dash, vault);
    await setSettings(ctx, SETTINGS);

    console.log("Capturing…");
    // 1. Dashboard
    await dash.reload();
    await dash.locator("main article").first().waitFor();
    await settle(dash);
    save("1-dashboard", await dash.screenshot());

    // 2. Dock on a real page, mid-drag over a collection slot
    const page = await ctx.newPage();
    await page.goto(site.url);
    await settle(page);
    const hero = await page.locator("#hero").boundingBox();
    await page.mouse.move(hero!.x + 200, hero!.y + 150);
    await page.mouse.down();
    await page.mouse.move(hero!.x + 230, hero!.y + 170, { steps: 6 });
    const slot = page.locator('yoink-dock .dock[data-open="true"] [data-slot="travel"]');
    await slot.waitFor({ timeout: 5000 });
    await page.waitForTimeout(400);
    const to = await slot.boundingBox();
    await page.mouse.move(to!.x + to!.width / 2, to!.y + to!.height / 2, { steps: 14 });
    await page.waitForTimeout(500);
    save("2-dock", await page.screenshot());
    await page.mouse.up();
    await page.close();

    // 3. Side panel beside the page (composited: the real panel can't be captured with its tab)
    const PANEL = 380;
    const host = await ctx.newPage();
    await host.setViewportSize({ width: W - PANEL, height: H });
    await host.goto(site.url);
    await settle(host);
    const hostPng = await host.screenshot();
    await host.close();
    const panel = await ctx.newPage();
    await panel.setViewportSize({ width: PANEL, height: H });
    await panel.goto(`${base}/sidepanel.html`);
    await panel.locator("article").first().waitFor();
    await settle(panel);
    const panelPng = await panel.screenshot();
    await panel.close();
    const frame = await ctx.newPage();
    await frame.setContent(
      `<body style="margin:0;display:flex;background:#d4d4d4">
        <img style="width:${W - PANEL - 1}px;height:${H}px;object-fit:cover;object-position:left" src="data:image/png;base64,${hostPng.toString("base64")}">
        <div style="width:1px;background:#d4d4d4"></div>
        <img style="width:${PANEL}px;height:${H}px" src="data:image/png;base64,${panelPng.toString("base64")}">
      </body>`,
    );
    await settle(frame);
    save("3-sidepanel", await frame.screenshot());
    await frame.close();

    // 4. Collections
    const nav = (name: RegExp) =>
      dash.getByRole("navigation", { name: "Library" }).getByRole("button", { name });
    await nav(/^Collections/).click();
    await dash.getByRole("heading", { name: "Collections" }).waitFor();
    await settle(dash);
    save("4-collections", await dash.screenshot());

    // 5. Search
    await nav(/^All/).click();
    await dash.locator("main article").first().waitFor();
    await dash.getByRole("searchbox", { name: "Search library" }).fill("fog");
    await dash.waitForTimeout(400);
    await settle(dash);
    save("5-search", await dash.screenshot());

    // 6. Dark mode
    await setSettings(ctx, { ...SETTINGS, theme: "dark" });
    await dash.goto(`${base}/dashboard.html`);
    await dash.locator("main article").first().waitFor();
    await settle(dash);
    save("6-dark", await dash.screenshot());
  } finally {
    site.stop();
    await ctx.close();
  }
}

await main();
