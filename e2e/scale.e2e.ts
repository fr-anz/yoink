/**
 * Scale & memory QA (build.md 3.5): a fresh profile seeded with 1,000 real
 * images and 4,000 other items. Measures Dashboard load, search latency in the
 * UI, Masonry scroll frame times, and ObjectURL churn (leaks).
 *
 *   bun run e2e:scale   # builds, then writes e2e/artifacts/scale-report.json
 */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium, type BrowserContext, type Page } from "playwright";

setDefaultTimeout(180_000);

const EXTENSION = resolve(import.meta.dir, "../.output/chrome-mv3");
const ARTIFACTS = resolve(import.meta.dir, "artifacts");
const IMAGES = 1000;
const OTHERS = 4000;

let ctx: BrowserContext;
let dash: Page;
let dashboardUrl: string;
const report: Record<string, unknown> = { images: IMAGES, others: OTHERS };

/** Count live object URLs: created minus revoked. Installed before any app code runs. */
function trackObjectUrls() {
  const live = new Set<string>();
  let created = 0;
  const create = URL.createObjectURL.bind(URL);
  const revoke = URL.revokeObjectURL.bind(URL);
  URL.createObjectURL = (obj: Blob | MediaSource) => {
    const url = create(obj);
    live.add(url);
    created++;
    return url;
  };
  URL.revokeObjectURL = (url: string) => {
    live.delete(url);
    revoke(url);
  };
  Object.assign(window, { objectUrlStats: () => ({ live: live.size, created }) });
}

interface FrameHelpers {
  /** Frame durations (sorted) until `until` is true; `onFrame` runs each frame. */
  collect: (until: (frames: number[]) => boolean, onFrame?: () => void) => Promise<number[]>;
  /** Percentile of a sorted list, rounded to 0.1 ms. */
  at: (sorted: number[], p: number) => number;
}

/** Frame-timing helpers for `page.evaluate` (functions cannot be passed in). */
function installFrameHelpers() {
  const helpers: FrameHelpers = {
    collect: (until, onFrame = () => {}) =>
      new Promise((done) => {
        const frames: number[] = [];
        let prev = performance.now();
        const tick = (now: number) => {
          frames.push(now - prev);
          prev = now;
          onFrame();
          if (until(frames)) done(frames.slice(1).toSorted((x, y) => x - y));
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
    at: (sorted, p) => Math.round((sorted[Math.floor(sorted.length * p)] ?? 0) * 10) / 10,
  };
  Object.assign(window, helpers);
}

/** Write the synthetic vault straight into the app's IndexedDB (after Dexie created it). */
async function seed(page: Page) {
  await page.evaluate(
    async ({ images, others }) => {
      const words = (
        "design system brutalist typography grid motion colour palette landing page react rust " +
        "bicycle engine notes research thread launch pricing onboarding dashboard mobile dark light " +
        "editorial serif sans icon illustration photo portrait street travel recipe coffee keyboard"
      ).split(" ");
      let state = 7;
      const rand = () => ((state = (state * 16807) % 2147483647) - 1) / 2147483646;
      const pick = () => words[Math.floor(rand() * words.length)];
      const text = (n: number) => Array.from({ length: n }, pick).join(" ");

      const now = Date.now();
      const sizes = Array.from({ length: images }, () => [
        160 + Math.floor(rand() * 240),
        120 + Math.floor(rand() * 320),
        Math.floor(rand() * 1e6),
      ]);
      const encoded = await Promise.all(
        sizes.map(async ([w, h, salt], i) => {
          const canvas = new OffscreenCanvas(w!, h!);
          const g = canvas.getContext("2d")!;
          g.fillStyle = `hsl(${(i * 37) % 360} 70% 55%)`;
          g.fillRect(0, 0, w!, h!);
          g.fillStyle = "#fff";
          g.fillText(`${i}:${salt}`, 8, 20);
          const blob = await canvas.convertToBlob({ type: "image/webp", quality: 0.8 });
          const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
          const hash = [...new Uint8Array(digest)]
            .map((x) => x.toString(16).padStart(2, "0"))
            .join("");
          return { blob, hash, w: w!, h: h! };
        }),
      );
      const blobs = encoded.map(({ blob, hash }) => ({
        hash,
        blob,
        mimeType: blob.type,
        sizeBytes: blob.size,
        refCount: 2,
        createdAt: now,
      }));
      const items: unknown[] = encoded.map(({ blob, hash, w, h }, i) => ({
        id: `img-${i}`,
        type: "image",
        title: `${text(3)} ${i}`,
        domain: "dribbble.com",
        url: `https://dribbble.com/shots/${i}`,
        categoryIds: [],
        isPinned: false,
        deletedAt: null,
        primaryMediaHash: hash,
        thumbnailHash: hash,
        imageMeta: { width: w, height: h, mimeType: blob.type, sizeBytes: blob.size },
        createdAt: now - i * 1000,
        updatedAt: now - i * 1000,
      }));
      const types = ["post", "link", "video", "quote"] as const;
      for (let i = 0; i < others; i++) {
        const type = types[i % types.length]!;
        items.push({
          id: `other-${i}`,
          type,
          title: text(7),
          userNotes: i % 4 ? undefined : text(12),
          url: type === "quote" ? undefined : `https://site${i % 60}.com/${i}`,
          domain: type === "quote" ? undefined : `site${i % 60}.com`,
          postMeta:
            type === "post"
              ? { platform: "x", bodyText: text(40), attachmentHashes: [] }
              : undefined,
          quoteMeta: type === "quote" ? { text: text(25) } : undefined,
          videoMeta: type === "video" ? { platform: "youtube", channelName: text(2) } : undefined,
          categoryIds: [],
          isPinned: false,
          deletedAt: null,
          createdAt: now - (images + i) * 1000,
          updatedAt: now - (images + i) * 1000,
        });
      }
      await new Promise<void>((done, fail) => {
        const open = indexedDB.open("yoink-vault");
        open.addEventListener("error", () => fail(open.error));
        open.addEventListener("success", () => {
          const tx = open.result.transaction(["items", "blobs"], "readwrite");
          for (const b of blobs) tx.objectStore("blobs").put(b);
          for (const it of items) tx.objectStore("items").put(it);
          tx.addEventListener("complete", () => {
            open.result.close();
            done();
          });
          tx.addEventListener("error", () => fail(tx.error));
        });
      });
    },
    { images: IMAGES, others: OTHERS },
  );
}

const firstCard = (page: Page) => page.getByRole("article").first().waitFor({ timeout: 60_000 });

/** Retained JS heap after collection, excluding decoded images and other native memory. */
async function retainedHeap(page: Page) {
  const session = await ctx.newCDPSession(page);
  try {
    await session.send("HeapProfiler.collectGarbage");
    return (await session.send("Runtime.getHeapUsage")).usedSize;
  } finally {
    await session.detach();
  }
}

beforeAll(async () => {
  mkdirSync(ARTIFACTS, { recursive: true });
  ctx = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: process.env.HEADED !== "1",
    viewport: { width: 1280, height: 900 },
    args: [`--disable-extensions-except=${EXTENSION}`, `--load-extension=${EXTENSION}`],
  });
  const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent("serviceworker"));
  dashboardUrl = `chrome-extension://${new URL(sw.url()).host}/dashboard.html`;
  await ctx.addInitScript(trackObjectUrls);
  await ctx.addInitScript(installFrameHelpers);
  dash = await ctx.newPage();
  await dash.goto(dashboardUrl);
  await dash.getByText("Nothing saved yet").waitFor();
  await seed(dash);
});

test("the dock releases detached video previews on a scrolling feed", async () => {
  const tab = await ctx.newPage();
  await tab.route("https://example.test/", (route) =>
    route.fulfill({ contentType: "text/html", body: "<body></body>" }),
  );
  await tab.goto("https://example.test/");
  await tab.locator("yoink-dock").waitFor({ state: "attached" });
  const session = await ctx.newCDPSession(tab);
  try {
    report.idleTabHeapBytes = await retainedHeap(tab);
    const before = (await session.send("Memory.getDOMCounters")).nodes;
    const handled = await tab.evaluate(() => {
      let count = 0;
      for (let i = 0; i < 200; i++) {
        const link = document.createElement("a");
        link.href = "https://www.youtube.com/watch?v=nYxC9j1Bnrw";
        const video = document.createElement("video");
        link.append(video);
        document.body.append(link);
        video.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, composed: true }));
        if (video.style.pointerEvents === "none") count++;
        link.remove();
      }
      return count;
    });
    expect(handled).toBe(200);
    // Allow queued media events and weak-reference cleanup to finish.
    await tab.waitForTimeout(500);
    await session.send("HeapProfiler.collectGarbage");
    await tab.waitForTimeout(100);
    await session.send("HeapProfiler.collectGarbage");
    const after = (await session.send("Memory.getDOMCounters")).nodes;
    report.previewDomNodes = { before, after };
    expect(after - before).toBeLessThan(100);
  } finally {
    await session.detach();
    await tab.close();
  }
});

afterAll(async () => {
  writeFileSync(`${ARTIFACTS}/scale-report.json`, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
  await ctx?.close();
});

test("Dashboard opens 5,000 items on first navigation and reload", async () => {
  let t = performance.now();
  await dash.goto(dashboardUrl);
  await firstCard(dash);
  report.firstCardColdMs = Math.round(performance.now() - t);
  const all = dash
    .getByRole("navigation", { name: "Library" })
    .getByRole("button", { name: /^All/ });
  // Counts are locale-formatted ("5,000"); compare the digits.
  expect((await all.textContent())?.replace(/\D/g, "")).toBe(String(IMAGES + OTHERS));

  await dash.waitForTimeout(3000); // let startup work settle before collecting the idle heap
  report.dashboardHeapBeforeSearchBytes = await retainedHeap(dash);
  t = performance.now();
  await dash.reload();
  await firstCard(dash);
  report.firstCardWarmMs = Math.round(performance.now() - t);
});

test("search filters 5,000 items interactively", async () => {
  const search = dash.getByRole("searchbox", { name: "Search library" });
  const count = dash.locator("main header h2 + span");
  const timings: Record<string, number> = {};
  // Queries run one after another: each waits for the count to change.
  const run = async ([q, ...rest]: string[]): Promise<void> => {
    if (!q) return;
    const before = await count.textContent();
    const t = performance.now();
    await search.fill(q);
    await dash.waitForFunction(
      (prev) => document.querySelector("main header h2 + span")?.textContent !== prev,
      before,
    );
    timings[q] = Math.round(performance.now() - t);
    return run(rest);
  };
  await run(["brutalist", "typografy", "coffee keyboard", "site42"]);
  await search.fill("");
  report.searchUiMs = timings;
  await dash.waitForTimeout(3000);
  report.dashboardHeapAfterSearchBytes = await retainedHeap(dash);
  // Round-trip through Playwright adds overhead; the in-engine < 30 ms bound is in lib/search/scale.test.ts.
  for (const ms of Object.values(timings)) expect(ms).toBeLessThan(500);
});

test("Masonry scrolls 1,000 images smoothly without leaking object URLs", async () => {
  // Images is picked from the top bar's Show menu.
  await dash.getByRole("button", { name: /^Show: / }).click();
  await dash
    .getByRole("menu", { name: "Show" })
    .getByRole("menuitemradio", { name: /^Images/ })
    .click();
  await firstCard(dash);
  /** Scroll top to bottom by `step` px per frame, then back to top; frame-time stats. */
  const scrollRun = (step: number) =>
    dash.evaluate(async (px) => {
      const scroller = document.querySelector("main [class*='overflow-y-auto']") as HTMLElement;
      const { collect, at } = window as unknown as FrameHelpers;
      // Idle frame interval of this browser (headless may not run at 60 Hz).
      const idle = await collect((f) => f.length >= 40);
      scroller.scrollTop = 0;
      const frames = await collect(
        () => scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1,
        () => {
          scroller.scrollTop += px;
        },
      );
      scroller.scrollTop = 0;
      await new Promise((r) => setTimeout(r, 1500)); // let images unmount and URLs revoke
      const stats = (
        window as unknown as { objectUrlStats: () => { live: number; created: number } }
      ).objectUrlStats();
      return {
        pxPerFrame: px,
        idleFrameMs: at(idle, 0.5),
        frames: frames.length,
        p50FrameMs: at(frames, 0.5),
        p95FrameMs: at(frames, 0.95),
        longFrames: frames.filter((f) => f > 50).length,
        objectUrlsCreated: stats.created,
        objectUrlsLive: stats.live,
        renderedImages: document.querySelectorAll("main img").length,
      };
    }, step);

  // ~7,000 px/s is a fast wheel/trackpad scroll; 600 px/frame (36,000 px/s) is a stress fling.
  const realistic = await scrollRun(120);
  const stress = await scrollRun(600);
  report.masonryScroll = { realistic, stress };
  const result = stress;

  // Realistic scrolling keeps the display's full frame rate.
  expect(realistic.p50FrameMs).toBeLessThanOrEqual(realistic.idleFrameMs * 1.25);
  // Scrolling through every image created URLs for all of them, but only on-screen ones stay alive.
  expect(result.objectUrlsCreated).toBeGreaterThan(IMAGES * 0.9);
  expect(result.objectUrlsLive).toBeLessThanOrEqual(result.renderedImages + 5);
});

/** The extension APIs a page script uses here (no `chrome` types in the e2e build). */
interface ChromeApi {
  storage: {
    local: {
      get: (key: string) => Promise<Record<string, Record<string, unknown> | undefined>>;
      set: (items: Record<string, unknown>) => Promise<void>;
    };
  };
  runtime: { sendMessage: (message: unknown) => Promise<{ status?: string } | undefined> };
}

/** Turn the storage limit on or off by writing extension settings directly. */
const setStorageLimit = (storageLimitBytes: number | null) =>
  dash.evaluate(async (limit) => {
    const { chrome } = globalThis as unknown as { chrome: ChromeApi };
    const { settings = {} } = await chrome.storage.local.get("settings");
    await chrome.storage.local.set({ settings: { ...settings, storageLimitBytes: limit } });
  }, storageLimitBytes);

/** Median round-trip of `runs` dock saves (new images, or quotes) through the background. */
const timeSaves = (kind: "image" | "quote", runs: number, salt: string) =>
  dash.evaluate(
    async (opts) => {
      const { chrome } = globalThis as unknown as { chrome: ChromeApi };
      const dataUrl = async (i: number) => {
        const canvas = new OffscreenCanvas(320, 240);
        const g = canvas.getContext("2d")!;
        g.fillStyle = `hsl(${(i * 53) % 360} 60% 50%)`;
        g.fillRect(0, 0, 320, 240);
        g.fillText(`${opts.salt}-${i}`, 10, 20);
        const bytes = new Uint8Array(
          await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer(),
        );
        return `data:image/png;base64,${btoa(String.fromCharCode(...bytes))}`;
      };
      const payloads = await Promise.all(
        Array.from({ length: opts.runs }, async (_, i) =>
          opts.kind === "image"
            ? { source: "dock", imageDataUrl: await dataUrl(i), fileName: `${opts.salt}-${i}.png` }
            : { source: "dock", text: `${opts.salt} quote ${i}`, pageUrl: "https://ex.com/" },
        ),
      );
      // One save at a time, so each timing is a single save.
      const times: number[] = [];
      const run = async (i: number): Promise<void> => {
        if (i >= payloads.length) return;
        const t = performance.now();
        const result = await chrome.runtime.sendMessage({
          type: "CAPTURE_ITEM",
          payload: payloads[i],
        });
        times.push(performance.now() - t);
        if (result?.status !== "saved") throw new Error(`save failed: ${JSON.stringify(result)}`);
        await run(i + 1);
      };
      await run(0);
      times.sort((a, b) => a - b);
      return Math.round(times[Math.floor(times.length / 2)]!);
    },
    { kind, runs, salt },
  );

test("saves stay fast with a storage limit set (the limit check measures the vault)", async () => {
  const RUNS = 9;
  await setStorageLimit(null);
  const noLimit = {
    imageMs: await timeSaves("image", RUNS, "a"),
    quoteMs: await timeSaves("quote", RUNS, "a"),
  };
  await setStorageLimit(5 * 1024 ** 3);
  const withLimit = {
    imageMs: await timeSaves("image", RUNS, "b"),
    quoteMs: await timeSaves("quote", RUNS, "b"),
  };
  await setStorageLimit(null);
  report.saveMedianMs = { noLimit, withLimit };

  // The limit check reads the whole vault: it must not make saving feel slow.
  expect(withLimit.imageMs - noLimit.imageMs).toBeLessThan(250);
  expect(withLimit.quoteMs - noLimit.quoteMs).toBeLessThan(250);
});

test("Side Panel reaches the last row and returns to the newest save with bounded DOM", async () => {
  const panel = await ctx.newPage();
  try {
    await panel.setViewportSize({ width: 380, height: 900 });
    const t = performance.now();
    await panel.goto(new URL("sidepanel.html", dashboardUrl).href);
    await firstCard(panel);
    report.sidePanelFirstCardMs = Math.round(performance.now() - t);
    const main = panel.getByRole("main");
    const first = await main.getByRole("article").first().getAttribute("data-item-id");
    await main.evaluate((el) => (el.scrollTop = el.scrollHeight));
    await main.locator('[data-item-id="other-3999"]').waitFor();
    expect(await main.getByRole("article").count()).toBeLessThan(60);
    await main.evaluate((el) => (el.scrollTop = 0));
    await main.locator(`[data-item-id="${first}"]`).waitFor();
    await panel.waitForTimeout(1000);
    // CDP reports the renderer isolate, which can also host the open Dashboard.
    report.sidePanelHeapBytes = await retainedHeap(panel);
  } finally {
    await panel.close();
  }
});
