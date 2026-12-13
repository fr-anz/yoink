/**
 * End-to-end test: loads the built extension (.output/chrome-mv3) into
 * Playwright's Chromium and drives real mouse drags onto the Shadow DOM dock.
 *
 *   bun run e2e          # headless
 *   bun run e2e:headed   # visible browser window
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { chromium, type BrowserContext, type Locator, type Page, type Worker } from "playwright";

import { IMAGES, startServer } from "./fixtures";
import type { MediaBlob, SavedItem } from "../types/vault";
import { mapLimit } from "../lib/async";

setDefaultTimeout(30_000);

const EXTENSION = resolve(import.meta.dir, "../.output/chrome-mv3");
const ARTIFACTS = resolve(import.meta.dir, "artifacts");
const HEADED = process.env.HEADED === "1";

let ctx: BrowserContext;
let sw: Worker;
let page: Page;
let extensionId: string;
let site: ReturnType<typeof startServer>;

type Blobs = Array<Omit<MediaBlob, "blob">>;

/** Read the vault straight from IndexedDB in the service worker (no app code). */
async function vault(): Promise<{ items: SavedItem[]; blobs: Blobs }> {
  return sw.evaluate(async () => {
    const dbs = await indexedDB.databases();
    if (!dbs.some((d) => d.name === "yoink-vault")) return { items: [], blobs: [] };
    return new Promise((res, rej) => {
      const open = indexedDB.open("yoink-vault");
      open.addEventListener("error", () => rej(open.error));
      open.addEventListener("success", () => {
        const tx = open.result.transaction(["items", "blobs"]);
        const items = tx.objectStore("items").getAll();
        const blobs = tx.objectStore("blobs").getAll();
        tx.addEventListener("complete", () => {
          open.result.close();
          res({
            items: items.result,
            blobs: blobs.result.map(({ blob: _blob, ...rest }) => rest),
          });
        });
      });
    });
  });
}

async function getStoredSettings(): Promise<Record<string, unknown>> {
  return sw.evaluate(async () => {
    type Local = { get(key: string): Promise<Record<string, unknown>> };
    const api = (globalThis as unknown as { chrome: { storage: { local: Local } } }).chrome;
    return ((await api.storage.local.get("settings")).settings ?? {}) as Record<string, unknown>;
  });
}

async function setSettings(settings: Record<string, unknown>) {
  await sw.evaluate(async (value) => {
    type Local = { set(items: Record<string, unknown>): Promise<void> };
    const api = (globalThis as unknown as { chrome: { storage: { local: Local } } }).chrome;
    await api.storage.local.set({ settings: value });
  }, settings);
  await page.waitForTimeout(150); // let the content script's storage watcher apply it
}

const center = async (locator: Locator) => {
  const box = await locator.boundingBox();
  if (!box) throw new Error("element has no box");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

const dock = () => page.locator('yoink-dock .dock[data-open="true"]');
const toast = (text: string | RegExp) =>
  page.locator("yoink-dock .toast", { hasText: text }).waitFor({ timeout: 15_000 });

/** Real mouse drag: press on `source`, wait for the dock, release over a slot (Quick Save by default). */
async function dragToDock(source: Locator, slotId = "quick") {
  const from = await center(source);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 15, from.y + 15, { steps: 5 });
  const slot = dock().locator(`[data-slot="${slotId}"]`);
  await slot.waitFor({ timeout: 5_000 });
  await page.waitForTimeout(220); // slide-in transition
  const to = await center(slot);
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.mouse.up();
}

/**
 * Start a drag and report whether the dock opened, then drop on the page zone.
 * `screenshot` captures mid-drag; it disturbs Playwright's drag state, so only
 * use it on the last drag of the run.
 */
async function dockOpensFor(source: Locator, screenshot?: string): Promise<boolean> {
  const from = await center(source);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 15, from.y + 15, { steps: 5 });
  await page.waitForTimeout(400);
  const opened = (await dock().count()) > 0;
  if (screenshot) await page.screenshot({ path: `${ARTIFACTS}/${screenshot}` });
  const zone = await center(page.locator("#droptarget"));
  await page.mouse.move(zone.x, zone.y, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(100);
  return opened;
}

const byTitle = (items: SavedItem[], title: string) => items.filter((i) => i.title === title);
const redCollections = async () => byTitle((await vault()).items, "Red square")[0]?.categoryIds;

/** Poll a condition (Bun's expect has no `poll`). */
async function expectEventually(check: () => boolean, timeout = 10_000): Promise<void> {
  const deadline = Date.now() + timeout;
  const tick = async (): Promise<void> => {
    if (check()) return;
    if (Date.now() > deadline) throw new Error("condition not met in time");
    await Bun.sleep(50);
    return tick();
  };
  return tick();
}

/** Uncaught errors and CSP violations in extension pages; asserted empty at the end of the run. */
const pageProblems: string[] = [];
function watchExtensionPage(p: Page) {
  const isExtension = () => p.url().startsWith("chrome-extension://");
  p.on("pageerror", (e) => isExtension() && pageProblems.push(`${p.url()}: ${e.message}`));
  p.on("console", (m) => {
    if (isExtension() && /Content Security Policy|Refused to/.test(m.text()))
      pageProblems.push(`${p.url()}: ${m.text()}`);
  });
}

const viewer = (p: Page) =>
  p
    .frames()
    .find((f) => f.url().startsWith("chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/"));

beforeAll(async () => {
  mkdirSync(ARTIFACTS, { recursive: true });
  site = startServer();
  ctx = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: !HEADED,
    viewport: { width: 1100, height: 900 },
    args: [`--disable-extensions-except=${EXTENSION}`, `--load-extension=${EXTENSION}`],
  });
  ctx.on("page", watchExtensionPage);
  sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent("serviceworker"));
  extensionId = new URL(sw.url()).host;
  page = await ctx.newPage();
  await page.goto(site.pageUrl);
  await page.locator("yoink-dock").waitFor({ state: "attached" });
});

afterAll(async () => {
  await ctx?.close();
  site?.server.stop(true);
});

describe("floating dock capture", () => {
  test("image drag saves original + WebP thumbnail with dimensions", async () => {
    await dragToDock(page.locator("#plain"));
    await toast("Saved to Images");
    await page.screenshot({ path: `${ARTIFACTS}/toast-saved.png` });

    const { items, blobs } = await vault();
    const [item] = byTitle(items, "Red square");
    expect(item).toMatchObject({
      type: "image",
      url: `${site.pageUrl.replace("/page", "")}/img/red.png`,
      sourcePageUrl: site.pageUrl,
      sourcePageTitle: "E2E Gallery",
      imageMeta: { width: 600, height: 400, mimeType: "image/png", sizeBytes: IMAGES.red.length },
    });
    const primary = blobs.find((b) => b.hash === item!.primaryMediaHash);
    const thumb = blobs.find((b) => b.hash === item!.thumbnailHash);
    expect(primary).toMatchObject({ mimeType: "image/png", refCount: 1 });
    expect(thumb?.mimeType).toBe("image/webp");
  });

  test("same bytes from another URL is detected as duplicate, no new blob", async () => {
    const before = await vault();
    await dragToDock(page.locator("#dup"));
    await toast("Already saved in Images");
    const after = await vault();
    expect(after.items).toHaveLength(before.items.length);
    expect(after.blobs).toHaveLength(before.blobs.length);
  });

  test("linked image keeps the image and stores the canonical href", async () => {
    await dragToDock(page.locator("#linked img"));
    await toast("Saved to Images");
    const item = (await vault()).items.find((i) => i.imageMeta?.width === 320);
    expect(item).toMatchObject({
      type: "image",
      url: "https://www.reddit.com/r/pics/comments/abc/sunset",
      domain: "reddit.com",
    });
  });

  test("hotlink-protected cross-origin image is fetched with a Referer rule", async () => {
    await dragToDock(page.locator("#hotlink"));
    await toast("Saved to Images");
    const [item] = byTitle((await vault()).items, "Protected blue");
    expect(item?.imageMeta).toMatchObject({ width: 500, height: 500 });
    // The page's own <img> load and the extension fetch both had to pass the check.
    expect(site.protectedHits.filter((h) => h.status === 200).length).toBeGreaterThanOrEqual(2);
    expect(site.protectedHits.filter((h) => h.status === 403)).toEqual([]);
    const rules = await sw.evaluate(() =>
      (
        globalThis as unknown as {
          chrome: { declarativeNetRequest: { getSessionRules(): Promise<unknown[]> } };
        }
      ).chrome.declarativeNetRequest.getSessionRules(),
    );
    expect(rules).toEqual([]); // temporary rule cleaned up
  });

  test("social permalink → Post, plain link → Link (tracking params stripped)", async () => {
    await dragToDock(page.locator("#post"));
    await toast("Saved to Posts");
    await dragToDock(page.locator("#link"));
    await toast("Saved to Links");
    const { items } = await vault();
    expect(byTitle(items, "jack's first tweet")[0]).toMatchObject({
      type: "post",
      url: "https://x.com/jack/status/20",
      postMeta: { platform: "x" },
    });
    expect(byTitle(items, "Bun on GitHub")[0]).toMatchObject({
      type: "link",
      url: "https://github.com/oven-sh/bun",
    });
  });

  test("selected text → Text", async () => {
    await page.evaluate(() => {
      const range = document.createRange();
      range.selectNodeContents(document.getElementById("quote")!);
      getSelection()!.removeAllRanges();
      getSelection()!.addRange(range);
    });
    await dragToDock(page.locator("#quote"));
    await toast("Saved to Text");
    const quote = (await vault()).items.find((i) => i.type === "quote");
    expect(quote?.quoteMeta?.text).toBe("The quick brown fox jumps over the lazy dog.");
    await page.evaluate(() => getSelection()!.removeAllRanges());
  });

  test("Undo removes a fresh capture", async () => {
    const before = (await vault()).items.length;
    await dragToDock(page.locator("#video"));
    // A thumbnail linking to a video saves the video (the thumbnail becomes its preview).
    await toast("Saved to Videos");
    expect((await vault()).items).toHaveLength(before + 1);
    await page.locator("yoink-dock .toast__action").click();
    await toast("Removed");
    expect((await vault()).items).toHaveLength(before);
  });
  test("a video that cannot be dragged natively is saved by press-and-drag onto the dock", async () => {
    const before = (await vault()).items.length;
    await dragToDock(page.locator("#previewvideo"));
    await toast("Saved to Videos");
    const saved = (await vault()).items.find((i) => i.url?.includes("nYxC9j1Bnrw"));
    expect(saved).toMatchObject({ type: "video", videoMeta: { platform: "youtube" } });
    expect((await vault()).items).toHaveLength(before + 1);
    // Ending the drag does not also click the video; a plain click still does.
    expect(
      await page.evaluate(() => (window as unknown as { previewClicks: number }).previewClicks),
    ).toBe(0);
    await page.locator("#previewvideo").click();
    expect(
      await page.evaluate(() => (window as unknown as { previewClicks: number }).previewClicks),
    ).toBe(1);
  });
});

describe("dock conflict prevention", () => {
  test("custom draggable UI (Kanban card) does not open the dock", async () => {
    expect(await dockOpensFor(page.locator("#kanban"))).toBe(false);
  });

  test("blocklisted domain never shows the dock", async () => {
    await setSettings({ blocklist: ["localhost"] });
    expect(await dockOpensFor(page.locator("#plain"))).toBe(false);
    await setSettings({ blocklist: [] });
    expect(await dockOpensFor(page.locator("#plain"))).toBe(true);
  });

  test("Alt-hold mode only opens with Alt pressed", async () => {
    await setSettings({ dock: { activation: "alt" } });
    expect(await dockOpensFor(page.locator("#plain"))).toBe(false);
    await page.keyboard.down("Alt");
    const opened = await dockOpensFor(page.locator("#plain"));
    await page.keyboard.up("Alt");
    expect(opened).toBe(true);
    await setSettings({});
  });
});

/** Picks one type (or "Everything") from a page's Show dropdown; the menu closes on pick. */
async function pickType(panel: Page, name: string) {
  await panel.getByRole("button", { name: /^Show: / }).click();
  const menu = panel.getByRole("menu", { name: "Show" });
  await menu.getByRole("menuitemradio", { name: new RegExp(`^${name}`) }).click();
  await menu.waitFor({ state: "detached" });
}

describe("side panel", () => {
  let panel: Page;

  beforeAll(async () => {
    panel = await ctx.newPage();
    await panel.goto(`chrome-extension://${extensionId}/sidepanel.html`);
    await panel.setViewportSize({ width: 380, height: 900 });
  });

  test("lists saved items newest first and filters by one type from a dropdown", async () => {
    await panel.getByText("Bun on GitHub").waitFor();
    const titles = await panel.locator("main article p:first-child").allTextContents();
    // The link was dropped after the post, so it is listed first.
    expect(titles.indexOf("Bun on GitHub")).toBeLessThan(titles.indexOf("jack's first tweet"));
    const listed = () => panel.locator("main article p:first-child").allTextContents();
    await panel.getByRole("button", { name: "Show: Everything" }).waitFor();

    await pickType(panel, "Posts");
    await panel.getByText("Bun on GitHub").waitFor({ state: "detached" });
    expect(await listed()).toEqual(["jack's first tweet"]);
    // The trigger names the pick; picking another type replaces it.
    await panel.getByRole("button", { name: "Show: Posts" }).click();
    const menu = panel.getByRole("menu", { name: "Show" });
    expect(await menu.getByRole("menuitemradio", { checked: true }).textContent()).toContain(
      "Posts",
    );
    await panel.screenshot({ path: `${ARTIFACTS}/sidepanel-types.png` });
    await panel.keyboard.press("Escape");
    await menu.waitFor({ state: "detached" });
    await pickType(panel, "Links");
    await panel.getByText("jack's first tweet").waitFor({ state: "detached" });
    expect(await listed()).toEqual(["Bun on GitHub"]);

    await pickType(panel, "Everything");
    await panel.getByText("jack's first tweet").waitFor();
    await panel.screenshot({ path: `${ARTIFACTS}/sidepanel.png` });
  });

  test("search tolerates typos and composes with the type filter", async () => {
    const search = panel.getByRole("searchbox", { name: "Search library" });
    await search.fill("githb");
    await panel.getByText("jack's first tweet").waitFor({ state: "detached" });
    expect(await panel.locator("main article p:first-child").allTextContents()).toEqual([
      "Bun on GitHub",
    ]);

    await pickType(panel, "Posts");
    await panel.getByText("No items match “githb” here.").waitFor();
    await panel.getByRole("button", { name: "Search all items" }).click();
    await panel.getByText("Bun on GitHub").waitFor();

    await search.press("Escape");
    await panel.getByText("jack's first tweet").waitFor();
  });

  test("OS image file dropped into the panel is saved under Images", async () => {
    await panel.evaluate((bytes) => {
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array(bytes)], "local-shot.png", { type: "image/png" }));
      const root = document.querySelector("#root > div")!;
      for (const type of ["dragover", "drop"]) {
        root.dispatchEvent(
          new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }),
        );
      }
    }, Array.from(IMAGES.purple));
    await panel.getByText("Saved to Images").waitFor();
    expect(byTitle((await vault()).items, "local-shot.png")[0]?.imageMeta).toMatchObject({
      width: 200,
      height: 100,
    });
  });

  test("webpage drop into the panel inherits the buffered dragstart context", async () => {
    // Real dragstart on the page buffers live-DOM context in storage.session...
    expect(await dockOpensFor(page.locator("#video img"), "dock-open.png")).toBe(true);
    // ...then the native drop the panel receives only carries the URL.
    await panel.evaluate(() => {
      const dt = new DataTransfer();
      dt.setData("text/uri-list", "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
      const root = document.querySelector("#root > div")!;
      root.dispatchEvent(
        new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }),
      );
    });
    await panel.getByText("Saved to Videos").waitFor();
    expect(byTitle((await vault()).items, "Video thumb")[0]).toMatchObject({
      type: "video",
      url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      sourcePageUrl: site.pageUrl,
    });
  });

  test("Ctrl/Cmd+V paste of a URL saves it", async () => {
    await panel.evaluate(() => {
      const dt = new DataTransfer();
      dt.setData("text/plain", "https://vimeo.com/76979871");
      document.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true }));
    });
    await panel.getByText("Saved to Videos").waitFor();
  });

  test("saved images render offline from local blobs", async () => {
    await ctx.setOffline(true);
    try {
      await panel.reload();
      await pickType(panel, "Images");
      const imgs = panel.locator("main img");
      await panel.waitForFunction(
        () => {
          const all = Array.from(document.querySelectorAll<HTMLImageElement>("main img"));
          return all.length >= 4 && all.every((img) => img.complete && img.naturalWidth > 0);
        },
        undefined,
        { timeout: 10_000 },
      );
      expect(await imgs.count()).toBeGreaterThanOrEqual(4);
      await panel.screenshot({ path: `${ARTIFACTS}/sidepanel-images-offline.png` });
    } finally {
      await ctx.setOffline(false);
    }
  });
});

describe("dashboard, categories and rules", () => {
  let dash: Page;
  let categoryId: string;
  const nav = (name: RegExp) =>
    dash.getByRole("navigation", { name: "Library" }).getByRole("button", { name });
  const articles = () => dash.locator("main article").count();

  beforeAll(async () => {
    dash = await ctx.newPage();
    await dash.goto(`chrome-extension://${extensionId}/dashboard.html`);
  });

  test("the Show menu in the top bar picks one type and narrows the open view", async () => {
    await dash.getByRole("article", { name: "Red square" }).waitFor();
    // Types live in the top bar, not the sidebar.
    expect(await nav(/^Posts/).count()).toBe(0);
    await dash.getByRole("button", { name: "Show: Everything" }).waitFor();

    await pickType(dash, "Posts");
    await dash.getByRole("article", { name: "jack's first tweet" }).waitFor();
    expect(await articles()).toBe(1);
    await pickType(dash, "Links"); // replaces Posts
    await dash.getByRole("article", { name: "jack's first tweet" }).waitFor({ state: "detached" });
    expect(await articles()).toBe(1);
    await dash.getByRole("button", { name: "Show: Links" }).waitFor();

    // The filter carries across views; an empty result offers the way back.
    await pickType(dash, "Images");
    await nav(/^Pinned/).click();
    await dash.getByRole("button", { name: "Show: Images" }).waitFor();
    await dash.getByRole("main").getByRole("button", { name: "Show everything" }).click();
    await dash.getByRole("button", { name: "Show: Everything" }).waitFor();
    await nav(/^All/).click();
    await dash.getByRole("article", { name: "Bun on GitHub" }).waitFor();
    await dash.screenshot({ path: `${ARTIFACTS}/dashboard.png` });
  });

  test("masonry packs every column without gaps after re-sorting", async () => {
    /** Vertical space between consecutive cards in each column, in px. */
    const columnGaps = () =>
      dash.locator("main [data-index]").evaluateAll((els) => {
        const lanes = new Map<number, Array<{ top: number; bottom: number }>>();
        for (const el of els) {
          const r = el.getBoundingClientRect();
          const lane = Math.round(r.left);
          lanes.set(lane, [...(lanes.get(lane) ?? []), { top: r.top, bottom: r.bottom }]);
        }
        return [...lanes.values()].flatMap((cards) => {
          const sorted = cards.toSorted((a, b) => a.top - b.top);
          return sorted.slice(1).map((c, i) => Math.round(c.top - sorted[i]!.bottom));
        });
      });
    /** Gaps once they settle at the 14px gutter (or the last reading after ~4s). */
    const settledGaps = async (tries = 40): Promise<number[]> => {
      await dash.waitForTimeout(100);
      const gaps = await columnGaps();
      return (gaps.length && gaps.every((g) => g === 14)) || tries <= 0
        ? gaps
        : settledGaps(tries - 1);
    };
    const checkAfterSort = async (order: string) => {
      await dash.getByRole("button", { name: /^Sort:/ }).click();
      await dash.getByRole("menuitemradio", { name: new RegExp(`^${order}`, "i") }).click();
      const gaps = await settledGaps();
      expect({ order, gaps }).toEqual({ order, gaps: gaps.map(() => 14) });
    };
    await nav(/^All/).click();
    await dash.getByRole("article", { name: "Red square" }).waitFor();
    await checkAfterSort("oldest");
    await checkAfterSort("title");
    await checkAfterSort("newest");
  });

  test("new pinned category with a rule retroactively files matching items", async () => {
    await nav(/^Collections/).click();
    await dash.getByRole("button", { name: "New collection" }).click();
    await dash.getByPlaceholder("e.g. UI Inspo").fill("Design Inspo");
    await dash.getByLabel("Pin to drop dock").check();
    await dash.getByLabel("Auto-filter rules").check();
    await dash.getByLabel("Value").fill("github.com");
    await dash.getByText("Matches 1 existing item").waitFor();
    await dash.screenshot({ path: `${ARTIFACTS}/category-modal.png` });
    await dash.getByRole("button", { name: "Apply to existing items" }).click();
    await dash.getByText("Added 1 existing item to Design Inspo").waitFor();
    await dash.getByRole("button", { name: "Save", exact: true }).click();

    const pinned = (await getStoredSettings()).pinnedDockCategories as Array<{
      id: string;
      name: string;
    }>;
    expect(pinned.map((c) => c.name)).toEqual(["Design Inspo"]);
    categoryId = pinned[0]!.id;
    const [link] = byTitle((await vault()).items, "Bun on GitHub");
    expect(link?.categoryIds).toEqual([categoryId]);
  });

  test("pinned category appears in the dock and a drop on it files the item", async () => {
    await page.bringToFront();
    await dragToDock(page.locator("#plain"), categoryId);
    await toast("Already saved in Images · Design Inspo");
    const [red] = byTitle((await vault()).items, "Red square");
    expect(red?.categoryIds).toContain(categoryId);
  });

  test("the rule auto-files new GitHub captures", async () => {
    await dash.bringToFront();
    await dash.evaluate(() => {
      const dt = new DataTransfer();
      dt.setData("text/plain", "https://github.com/microsoft/playwright");
      document.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true }));
    });
    await dash.getByText("Saved to Links · Design Inspo").waitFor();
  });

  test("the sidebar lists collections; dragging a card onto one moves it", async () => {
    const list = dash.getByRole("list", { name: "Collections" });
    const row = (name: string) => list.getByRole("button", { name: new RegExp(`^${name}`) });
    const overview = nav(/^Collections/);
    await row("Design Inspo").click();
    await dash.getByRole("article", { name: "Red square" }).waitFor();
    expect(await dash.locator("main h2").textContent()).toContain("Design Inspo");
    // Inside a collection its own row is where you are, not the overview.
    expect(await row("Design Inspo").getAttribute("aria-current")).toBe("page");
    expect(await overview.getAttribute("aria-current")).toBeNull();
    await pickType(dash, "Links");
    await dash.getByRole("article", { name: "Red square" }).waitFor({ state: "detached" });
    expect(await articles()).toBe(2);
    await pickType(dash, "Everything");

    // Folders reorder on the Collections page by dragging one beside another.
    await overview.click();
    // The page follows the URL hash, which updates a moment after the click.
    await dash.getByRole("heading", { name: "Collections" }).waitFor();
    expect(await overview.getAttribute("aria-current")).toBe("page");
    const folders = dash.getByRole("main").getByRole("button", { name: /Design Inspo/ });
    await dash.getByRole("button", { name: "New collection" }).click();
    await dash.getByPlaceholder("e.g. UI Inspo").fill("Reading");
    await dash.getByRole("button", { name: "Create", exact: true }).click();
    const names = () =>
      dash.getByRole("main").locator("button span.font-semibold").allTextContents();
    const reading = dash.getByRole("main").getByRole("button", { name: /Reading/ });
    await reading.waitFor();
    expect(await names()).toEqual(["Inbox", "Design Inspo", "Reading"]);
    await reading.dragTo(folders, { targetPosition: { x: 12, y: 60 } });
    await dash.waitForTimeout(300);
    expect(await names()).toEqual(["Inbox", "Reading", "Design Inspo"]);
    // The sidebar list follows the same order.
    expect(await list.getByRole("button").allTextContents()).toEqual([
      expect.stringContaining("Reading"),
      expect.stringContaining("Design Inspo"),
    ]);

    // Dragging a card from one collection onto another in the sidebar moves it.
    const red = dash.getByRole("main").getByRole("article", { name: "Red square" });
    await row("Design Inspo").click();
    await red.dragTo(row("Reading"));
    await dash.getByText("Moved to Reading").waitFor();
    await red.waitFor({ state: "detached" }); // it left the collection you are in
    // Moved, not copied: it is in exactly one collection now, and not the old one.
    const moved = (await redCollections())!;
    expect(moved).toHaveLength(1);
    expect(moved).not.toContain(categoryId);
    await dash.screenshot({ path: `${ARTIFACTS}/dashboard-folders.png` });

    // ...and back, so later tests find it where they expect.
    await row("Reading").click();
    await red.dragTo(row("Design Inspo"));
    await dash.getByText("Moved to Design Inspo").waitFor();
    expect(await redCollections()).toEqual([categoryId]);
  });

  test("the Collections page searches folder names", async () => {
    await nav(/^Collections/).click();
    await dash.getByRole("heading", { name: "Collections" }).waitFor();
    const names = () =>
      dash.getByRole("main").locator("button span.font-semibold").allTextContents();
    const search = dash.getByRole("searchbox", { name: "Search collections" });
    // `/` focuses it, as it does the library search.
    await dash.keyboard.press("/");
    expect(await search.evaluate((el) => el === document.activeElement)).toBe(true);
    await dash.keyboard.type("READ");
    await dash
      .getByRole("main")
      .getByRole("button", { name: /Design Inspo/ })
      .waitFor({
        state: "detached",
      });
    expect(await names()).toEqual(["Reading"]);
    await dash.screenshot({ path: `${ARTIFACTS}/collections-search.png` });
    expect(await dash.getByRole("button", { name: "New collection" }).count()).toBe(0);

    // No match offers the same words as an item search.
    await search.fill("playwright");
    await dash.getByText("No collection names match “playwright”.").waitFor();
    await dash.getByRole("button", { name: "Search items instead" }).click();
    const library = dash.getByRole("searchbox", { name: "Search library" });
    await library.waitFor();
    expect(await library.inputValue()).toBe("playwright");
    await library.fill("");

    // Leaving the page clears it.
    await nav(/^Collections/).click();
    await dash.getByRole("heading", { name: "Collections" }).waitFor();
    expect(await search.inputValue()).toBe("");
    expect(await names()).toEqual(["Inbox", "Reading", "Design Inspo"]);
  });

  test("side panel: the collection is a picker like Show", async () => {
    const panel = await ctx.newPage();
    await panel.setViewportSize({ width: 380, height: 900 });
    await panel.goto(`chrome-extension://${extensionId}/sidepanel.html`);
    const picker = (name: string) => panel.getByRole("button", { name: `Collection: ${name}` });
    const menu = panel.getByRole("menu", { name: "Collections" });
    await panel.getByText("Bun on GitHub").waitFor();
    expect(await picker("All").getAttribute("aria-expanded")).toBe("false");

    await picker("All").click();
    const options = await menu.getByRole("menuitemradio").allTextContents();
    expect(options[0]).toContain("All");
    expect(options.some((o) => o.includes("Design Inspo"))).toBe(true);
    expect(await menu.getByRole("menuitemradio", { checked: true }).textContent()).toContain("All");
    await panel.screenshot({ path: `${ARTIFACTS}/sidepanel-folders.png` });
    await menu.getByRole("menuitemradio", { name: /^Design Inspo/ }).click();
    await menu.waitFor({ state: "detached" }); // picking closes it, like Show
    await panel.getByText("jack's first tweet").waitFor({ state: "detached" });
    await picker("Design Inspo").waitFor();

    // It composes with Show, and Escape closes it without changing anything.
    await pickType(panel, "Images");
    await panel.getByText("Bun on GitHub").waitFor({ state: "detached" });
    expect(await panel.locator("main article").count()).toBe(1);
    await picker("Design Inspo").click();
    await panel.keyboard.press("Escape");
    await menu.waitFor({ state: "detached" });
    await picker("Design Inspo").waitFor();
    await panel.close();
  });

  test("side panel cards: a short actions tray, menus on top, rename in place", async () => {
    const panel = await ctx.newPage();
    await panel.setViewportSize({ width: 380, height: 900 });
    await panel.goto(`chrome-extension://${extensionId}/sidepanel.html`);
    const row = (name: string) => panel.getByRole("main").getByRole("article", { name });
    const bun = row("Bun on GitHub");
    await bun.hover();

    // Two direct actions and More; nothing else crowds the row.
    const tray = bun.locator("[data-actions] button");
    expect(await tray.evaluateAll((bs) => bs.map((b) => b.getAttribute("aria-label")))).toEqual([
      "Add to collection",
      "Pin",
      "More actions",
    ]);

    // The collection menu draws above the rows below it (it used to sit under the next
    // row): a real click on an option reaches it, and it can be toggled back.
    await bun.getByRole("button", { name: "Add to collection" }).click();
    const collections = panel.getByRole("menu", { name: "Collections" });
    await collections.getByRole("menuitemcheckbox", { name: /Reading/ }).click();
    await panel.getByText("Added to Reading").waitFor();
    await collections.getByRole("menuitemcheckbox", { name: /Reading/ }).click();
    await panel.getByText("Removed from Reading").waitFor();
    await panel.keyboard.press("Escape");
    await collections.waitFor({ state: "detached" });
    await panel.screenshot({ path: `${ARTIFACTS}/sidepanel-actions.png` });

    // Rename from More: the field opens on the title with it selected.
    await bun.hover();
    await bun.getByRole("button", { name: "More actions" }).click();
    await panel
      .getByRole("menu", { name: "More actions" })
      .getByRole("menuitem", { name: "Rename" })
      .click();
    const field = panel.getByRole("textbox", { name: "Rename Bun on GitHub" });
    await field.waitFor();
    expect(
      await field.evaluate((el: HTMLInputElement) => el.selectionEnd! - el.selectionStart!),
    ).toBe("Bun on GitHub".length);
    await panel.keyboard.type("Bun runtime");
    await panel.keyboard.press("Enter");
    await row("Bun runtime").waitFor();
    expect(byTitle((await vault()).items, "Bun runtime")).toHaveLength(1);

    // F2 on a focused card renames too; Escape leaves the title as it was.
    await row("Bun runtime").focus();
    await panel.keyboard.press("F2");
    await panel.keyboard.type("Never saved");
    await panel.keyboard.press("Escape");
    await row("Bun runtime").waitFor();
    await row("Bun runtime").focus();
    await panel.keyboard.press("F2");
    await panel.keyboard.type("Bun on GitHub");
    await panel.keyboard.press("Enter");
    await row("Bun on GitHub").waitFor();
    expect(byTitle((await vault()).items, "Never saved")).toHaveLength(0);
    await panel.close();
  });

  test("pressing a card's buttons never bounces the card", async () => {
    await nav(/^All/).click();
    const card = dash.getByRole("main").getByRole("article", { name: "Bun on GitHub" });
    const top = async () => Math.round((await card.boundingBox())!.y);
    await card.hover();
    await dash.waitForTimeout(300); // let the hover lift settle
    const lifted = await top();

    const more = (await card.getByRole("button", { name: "More actions" }).boundingBox())!;
    await dash.mouse.move(more.x + more.width / 2, more.y + more.height / 2);
    await dash.mouse.down();
    await dash.waitForTimeout(150);
    expect(await top()).toBe(lifted); // pressing a tray button does not press the card
    await dash.mouse.up();

    // With the menu open the pointer leaves the card for the menu; the card stays put.
    const menu = dash.getByRole("menu", { name: "More actions" });
    await menu.waitFor();
    const box = (await menu.boundingBox())!;
    await dash.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
    await dash.waitForTimeout(300);
    expect(await top()).toBe(lifted);
    await dash.keyboard.press("Escape");
    await menu.waitFor({ state: "detached" });
  });

  test("pinning and unpinning show up in the Dashboard and the Side Panel", async () => {
    const panel = await ctx.newPage();
    await panel.setViewportSize({ width: 380, height: 900 });
    await panel.goto(`chrome-extension://${extensionId}/sidepanel.html`);
    await nav(/^All/).click();
    const title = "Bun on GitHub";
    const card = (p: Page) => p.getByRole("main").getByRole("article", { name: title });
    const badge = (p: Page) => card(p).getByLabel("Pinned", { exact: true });
    const toggle = async (p: Page, name: "Pin" | "Unpin") => {
      await card(p).hover();
      await card(p).getByRole("button", { name, exact: true }).click({ timeout: 5000 });
    };
    const stored = async () => byTitle((await vault()).items, title)[0]?.isPinned;
    await card(panel).waitFor({ timeout: 5000 });
    await card(dash).waitFor({ timeout: 5000 });

    // Dashboard → Side Panel
    await toggle(dash, "Pin");
    await badge(panel).waitFor({ timeout: 5000 });
    expect(await stored()).toBe(true);
    await toggle(dash, "Unpin");
    await badge(panel).waitFor({ state: "detached", timeout: 5000 });
    expect(await stored()).toBe(false);

    // Side Panel → Dashboard, including the Pinned count in the sidebar
    await toggle(panel, "Pin");
    await badge(dash).waitFor({ timeout: 5000 });
    const pinnedCount = async () => (await nav(/^Pinned/).textContent())?.replace("Pinned", "");
    const withPin = await pinnedCount();
    await toggle(panel, "Unpin");
    await badge(dash).waitFor({ state: "detached", timeout: 5000 });
    await badge(panel).waitFor({ state: "detached", timeout: 5000 });
    expect(await stored()).toBe(false);
    expect(await pinnedCount()).not.toBe(withPin);

    // Once the pointer leaves, nothing of the pin action stays on screen: the clicked
    // button keeps focus, which used to keep the whole actions tray visible.
    const trayOpacity = (p: Page) =>
      card(p)
        .locator("[data-actions]")
        .evaluate((el) => getComputedStyle(el).opacity);
    await toggle(panel, "Pin");
    await toggle(panel, "Unpin");
    await panel.mouse.move(5, 5);
    await panel.waitForTimeout(300);
    expect(await trayOpacity(panel)).toBe("0");
    expect(await badge(panel).count()).toBe(0);
    await panel.screenshot({ path: `${ARTIFACTS}/sidepanel-unpinned.png` });
    await panel.close();
  });

  test("pinned in the Dashboard, then unpinned in a Side Panel opened afterwards", async () => {
    const title = "jack's first tweet";
    const card = (p: Page) => p.getByRole("main").getByRole("article", { name: title });
    const stored = async () => byTitle((await vault()).items, title)[0]?.isPinned;
    await nav(/^All/).click();
    await card(dash).hover();
    await card(dash).getByRole("button", { name: "Pin", exact: true }).click();
    await card(dash).getByLabel("Pinned", { exact: true }).waitFor({ timeout: 5000 });
    expect(await stored()).toBe(true);

    const panel = await ctx.newPage();
    await panel.setViewportSize({ width: 380, height: 900 });
    await panel.goto(`chrome-extension://${extensionId}/sidepanel.html`);
    await card(panel).getByLabel("Pinned", { exact: true }).waitFor({ timeout: 5000 });
    await card(panel).hover();
    await card(panel).getByRole("button", { name: "Unpin", exact: true }).click({ timeout: 5000 });
    await panel.waitForTimeout(500);
    const state = {
      stored: await stored(),
      panelBadge: await card(panel).getByLabel("Pinned", { exact: true }).count(),
      panelButton: await card(panel)
        .getByRole("button", { name: /^(Pin|Unpin)$/ })
        .getAttribute("aria-label"),
      dashBadge: await card(dash).getByLabel("Pinned", { exact: true }).count(),
    };
    await panel.screenshot({ path: `${ARTIFACTS}/sidepanel-unpin-after-open.png` });
    await panel.close();
    expect(state).toEqual({ stored: false, panelBadge: 0, panelButton: "Pin", dashBadge: 0 });
  });

  test("search finds a fresh capture and composes with views", async () => {
    await nav(/^All/).click();
    await dash.keyboard.press("/");
    const search = dash.getByRole("searchbox", { name: "Search library" });
    expect(await search.evaluate((el) => el === document.activeElement)).toBe(true);
    await dash.keyboard.type("playwright");
    // The capture from the previous test is indexed incrementally (matched via its URL).
    await dash.getByRole("article", { name: "Red square" }).waitFor({ state: "detached" });
    expect(await dash.locator("main article").count()).toBeGreaterThanOrEqual(1);
    await dash.getByRole("status", { name: "Sort: Relevance" }).waitFor();

    await pickType(dash, "Posts");
    await dash.getByText("No items match “playwright” in this view.").waitFor();
    await dash.getByRole("button", { name: "Search all items" }).click();
    await dash.locator("main article").first().waitFor();
    await dash.screenshot({ path: `${ARTIFACTS}/dashboard-search.png` });

    await search.press("Escape");
    await dash.getByRole("article", { name: "Red square" }).waitFor();
  });

  test("bulk select: Shift+Click range, pin, trash, then select all and restore", async () => {
    await pickType(dash, "Images");
    const boxes = dash.getByRole("checkbox", { name: /^Select / });
    await dash.getByRole("article").first().hover();
    await boxes.first().click();
    const bar = dash.getByRole("toolbar", { name: "Selection actions" });
    await bar.getByText("1 selected").waitFor();
    await boxes.nth(2).click({ modifiers: ["Shift"] });
    await bar.getByText("3 selected").waitFor();
    const titles = await dash
      .locator('article[aria-selected="true"]')
      .evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")!));
    expect(titles).toHaveLength(3);
    const selected = async () =>
      (await vault()).items.filter((i) => titles.includes(i.title) && i.type === "image");

    await bar.getByRole("button", { name: "Pin", exact: true }).click();
    await dash.getByText("Pinned 3 items").waitFor();
    expect((await selected()).every((i) => i.isPinned)).toBe(true);
    await bar.getByRole("button", { name: "Unpin", exact: true }).click();
    await dash.getByText("Unpinned 3 items").waitFor();
    await dash.screenshot({ path: `${ARTIFACTS}/dashboard-bulk.png` });

    await bar.getByRole("button", { name: "Move to Trash" }).click();
    await dash.getByText("Moved 3 items to Trash").waitFor();
    await bar.waitFor({ state: "detached" });
    expect((await selected()).every((i) => i.deletedAt)).toBe(true);

    await pickType(dash, "Everything");
    await nav(/^Trash/).click();
    await dash.locator("main h2").click(); // keyboard focus out of the search box
    await dash.keyboard.press("ControlOrMeta+a");
    await bar.getByText(`${await dash.getByRole("article").count()} selected`).waitFor();
    await bar.getByRole("button", { name: "Restore" }).click();
    await dash.getByText(/^Restored \d+ items?$/).waitFor();
    expect((await selected()).every((i) => !i.deletedAt)).toBe(true);
  });

  test("Trash: delete permanently removes the unreferenced blob", async () => {
    const [blue] = byTitle((await vault()).items, "Protected blue");
    await nav(/^All/).click();
    await dash.getByRole("article", { name: "Protected blue" }).click();
    await dash.getByRole("dialog").getByRole("button", { name: "Move to Trash" }).click();
    await nav(/^Trash/).click();
    await dash.getByRole("article", { name: "Protected blue" }).click();
    const del = dash.getByRole("dialog").getByRole("button", { name: /Delete Permanently/ });
    await del.click();
    await dash.getByRole("button", { name: /delete forever/ }).click();
    await dash.getByText("Deleted permanently").waitFor();
    const { items, blobs } = await vault();
    expect(byTitle(items, "Protected blue")).toEqual([]);
    expect(blobs.some((b) => b.hash === blue!.primaryMediaHash)).toBe(false);
  });

  test("deleting a category keeps its items", async () => {
    const before = (await vault()).items.length;
    await nav(/^Collections/).click();
    await dash
      .getByRole("main")
      .getByRole("button", { name: /Design Inspo/ })
      .click();
    await dash.getByRole("main").getByRole("button", { name: "Edit", exact: true }).click();
    await dash.getByRole("button", { name: "Delete", exact: true }).click();
    await dash.getByRole("button", { name: "Click again to delete" }).click();
    await dash.getByText("Deleted Design Inspo (items kept)").waitFor();
    const { items } = await vault();
    expect(items).toHaveLength(before);
    expect(items.every((i) => !i.categoryIds.includes(categoryId))).toBe(true);
    expect((await getStoredSettings()).pinnedDockCategories).toEqual([]);
  });
});

const shadowRoot = () =>
  page.evaluate(() => {
    const root = document.querySelector("yoink-dock")?.shadowRoot;
    return {
      theme: root?.querySelector<HTMLElement>(".root")?.dataset.theme,
      dockClass: root?.querySelector(".dock")?.className,
    };
  });

const byId = (items: SavedItem[]) => items.toSorted((a, b) => a.id.localeCompare(b.id));
const blobKey = (b: Blobs) =>
  b
    .map(({ hash, refCount, sizeBytes, mimeType }) => ({ hash, refCount, sizeBytes, mimeType }))
    .toSorted((x, y) => x.hash.localeCompare(y.hash));

describe("settings, theme and backup", () => {
  let settings: Page;
  beforeAll(async () => {
    settings = await ctx.newPage();
    await settings.goto(`chrome-extension://${extensionId}/dashboard.html#settings`);
    await settings.getByRole("heading", { name: "Settings" }).waitFor();
  });

  test("theme, dock edge and blocklist apply live to the page dock", async () => {
    await settings
      .getByRole("radiogroup", { name: "Theme" })
      .getByRole("radio", { name: "Dark" })
      .click();
    await settings.waitForFunction(() => document.documentElement.classList.contains("dark"));
    await page.waitForFunction(
      () =>
        document.querySelector("yoink-dock")?.shadowRoot?.querySelector<HTMLElement>(".root")
          ?.dataset.theme === "dark",
    );
    await settings.screenshot({ path: `${ARTIFACTS}/settings-dark.png`, fullPage: true });
    await settings
      .getByRole("radiogroup", { name: "Theme" })
      .getByRole("radio", { name: "Light" })
      .click();
    await settings.waitForFunction(() => !document.documentElement.classList.contains("dark"));

    await settings
      .getByRole("radiogroup", { name: "Dock edge" })
      .getByRole("radio", { name: "Left" })
      .click();
    await page.waitForFunction(
      () => document.querySelector("yoink-dock")?.shadowRoot?.querySelector(".dock--left") !== null,
    );
    expect((await shadowRoot()).dockClass).toContain("dock--left");

    // Every edge centres the dock along that edge, at every size.
    const dockCentreOffset = () =>
      page.evaluate(() => {
        // Layout box, not getBoundingClientRect: the closed dock's slide-in transform is
        // still transitioning between edges.
        const el = document
          .querySelector("yoink-dock")
          ?.shadowRoot?.querySelector<HTMLElement>(".dock");
        const vw = document.documentElement.clientWidth;
        const vh = document.documentElement.clientHeight;
        return el!.classList.contains("dock--bottom")
          ? el!.offsetLeft + el!.offsetWidth / 2 - vw / 2
          : el!.offsetTop + el!.offsetHeight / 2 - vh / 2;
      });
    const pick = async (group: string, name: string, selector: string) => {
      await settings.getByRole("radiogroup", { name: group }).getByRole("radio", { name }).click();
      await page.waitForFunction(
        (sel) => document.querySelector("yoink-dock")?.shadowRoot?.querySelector(sel) !== null,
        selector,
      );
    };
    const combos = ["Left", "Bottom", "Right"].flatMap((edge) =>
      ["Small", "Large", "Medium"].map((size) => ({ edge, size })),
    );
    // One setting at a time: each step reads the dock the previous click produced.
    const offsets = await mapLimit(combos, 1, async ({ edge, size }) => {
      await pick("Dock edge", edge, `.dock--${edge.toLowerCase()}`);
      await pick("Dock size", size, `.dock[data-size="${size.toLowerCase()}"]`);
      return { edge, size, offset: Math.abs(await dockCentreOffset()) };
    });
    expect(offsets.filter((o) => o.offset >= 1)).toEqual([]);
    expect((await getStoredSettings()).dock).toMatchObject({ edge: "right", size: "medium" });

    await settings.getByLabel("Domain to block").fill("https://www.Example.org/some/page");
    await settings.getByRole("button", { name: "Block site" }).click();
    await settings.getByRole("list", { name: "Blocked sites" }).getByText("example.org").waitFor();
    expect((await getStoredSettings()).blocklist).toEqual(["example.org"]);
    await settings.getByRole("button", { name: "Unblock example.org" }).click();
    await settings.getByRole("list", { name: "Blocked sites" }).waitFor({ state: "detached" });
    expect((await getStoredSettings()).blocklist).toEqual([]);
  });

  test("hiding a built-in type removes it from the Show menu", async () => {
    const library = await ctx.newPage();
    await library.goto(`chrome-extension://${extensionId}/dashboard.html`);
    const quotes = async () => {
      await library.getByRole("button", { name: /^Show: / }).click();
      const menu = library.getByRole("menu", { name: "Show" });
      const n = await menu.getByRole("menuitemradio", { name: /^Text/ }).count();
      await library.keyboard.press("Escape");
      await menu.waitFor({ state: "detached" });
      return n;
    };
    expect(await quotes()).toBe(1);
    await settings.getByRole("checkbox", { name: "Text" }).uncheck();
    expect((await getStoredSettings()).hiddenTypes).toEqual(["quote"]);
    await library.reload();
    expect(await quotes()).toBe(0);
    await settings.getByRole("checkbox", { name: "Text" }).check();
    await library.close();
  });

  test("the Side Panel gear opens Settings in the Dashboard", async () => {
    await settings.goto(`chrome-extension://${extensionId}/dashboard.html`);
    await settings.getByRole("heading", { name: "Settings" }).waitFor({ state: "detached" });
    const panel = await ctx.newPage();
    await panel.goto(`chrome-extension://${extensionId}/sidepanel.html`);
    await panel.getByRole("button", { name: "Settings" }).click();
    // The background focuses an existing Dashboard tab (any of them) and routes it to #settings.
    const dashboards = ctx.pages().filter((p) => p.url().includes("/dashboard.html"));
    await Promise.any(
      dashboards.map(async (p) => {
        await p.waitForURL(/dashboard\.html#settings$/, { timeout: 10_000 });
        await p.getByRole("heading", { name: "Settings" }).waitFor({ timeout: 5_000 });
      }),
    );
    await panel.close();
    await settings.goto(`chrome-extension://${extensionId}/dashboard.html#settings`);
    await settings.getByRole("heading", { name: "Settings" }).waitFor();
  });

  test("export → delete all local data → import restores the vault", async () => {
    const before = await vault();
    expect(before.items.length).toBeGreaterThan(5);

    const download = settings.waitForEvent("download");
    await settings.getByRole("button", { name: "Export Vault (.zip)" }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^vault-backup-\d{4}-\d{2}-\d{2}\.zip$/);
    const zipPath = `${ARTIFACTS}/${file.suggestedFilename()}`;
    await file.saveAs(zipPath);
    await settings.getByText(/^Exported backup/).waitFor();

    await settings.getByRole("button", { name: "Delete All Local Data…" }).click();
    const confirm = settings.getByRole("button", { name: "Delete everything" });
    expect(await confirm.isDisabled()).toBe(true);
    await settings.getByLabel("Type DELETE to confirm").fill("DELETE");
    await confirm.click();
    await settings.getByText("All local data deleted").waitFor();
    expect(await vault()).toEqual({ items: [], blobs: [] });

    await settings.getByLabel("Backup file to import").setInputFiles(zipPath);
    await settings
      .getByText(new RegExp(`^Imported ${before.items.length} items`))
      .waitFor({ timeout: 15_000 });
    const after = await vault();
    expect(byId(after.items)).toEqual(byId(before.items));
    expect(blobKey(after.blobs)).toEqual(blobKey(before.blobs));
    await settings.screenshot({ path: `${ARTIFACTS}/settings-storage.png`, fullPage: true });
  });
});

const pwned = (p: Page) =>
  p.evaluate(() => ({
    flag: (window as unknown as { pwnedFlag?: number }).pwnedFlag,
    handlers: document.querySelectorAll("[onerror],[onload],[onmouseover]").length,
    scripts: [...document.scripts].filter((s) => !s.src).length,
  }));

describe("release hardening", () => {
  const EVIL_HTML =
    '<img src="x" onerror="window.pwnedFlag=1"><script>window.pwnedFlag=2</script>' +
    '<b onmouseover="window.pwnedFlag=3">Hostile</b> markup';
  const EVIL_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" onload="top.pwnedFlag=4">' +
    '<script>top.pwnedFlag=5</script><rect width="40" height="40" fill="teal"/></svg>';

  test("hostile text/html and a scripted SVG are stored inert and never execute", async () => {
    const panel = await ctx.newPage();
    await panel.goto(`chrome-extension://${extensionId}/sidepanel.html`);
    await panel.getByRole("heading", { name: "yoink!" }).waitFor();
    await panel.evaluate(
      ({ html, svg }) => {
        const root = document.querySelector("#root > div")!;
        const drop = (dt: DataTransfer) => {
          for (const type of ["dragover", "drop"])
            root.dispatchEvent(
              new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }),
            );
        };
        const htmlDrop = new DataTransfer();
        htmlDrop.setData("text/html", html);
        htmlDrop.setData("text/plain", "Hostile markup");
        drop(htmlDrop);
        const fileDrop = new DataTransfer();
        fileDrop.items.add(new File([svg], "evil.svg", { type: "image/svg+xml" }));
        setTimeout(() => drop(fileDrop), 300);
      },
      { html: EVIL_HTML, svg: EVIL_SVG },
    );
    await panel.getByText("Saved to Images").waitFor();
    const { items } = await vault();
    const quote = items.find((i) => i.quoteMeta?.text.includes("Hostile"));
    expect(quote?.quoteMeta?.text).not.toContain("<");
    expect(JSON.stringify(quote)).not.toContain("onerror");
    expect(byTitle(items, "evil.svg")[0]?.imageMeta?.mimeType).toBe("image/svg+xml");

    // Render both in the Dashboard, including the full-resolution SVG in the lightbox.
    const dash = await ctx.newPage();
    await dash.goto(`chrome-extension://${extensionId}/dashboard.html`);
    await dash.getByRole("article", { name: "evil.svg" }).click();
    const full = dash.getByRole("dialog").locator("img").first();
    await full.waitFor();
    await dash.waitForFunction(() => {
      const img = document.querySelector<HTMLImageElement>("[role=dialog] img");
      return img?.complete && img.naturalWidth > 0;
    });
    await dash.keyboard.press("Escape");
    const clean = { flag: undefined, handlers: 0, scripts: 0 };
    expect(await Promise.all([pwned(panel), pwned(dash)])).toEqual([clean, clean]);
    await panel.close();
    await dash.close();
  });

  test("every saved type renders offline in the Dashboard", async () => {
    const dash = await ctx.newPage();
    await ctx.setOffline(true);
    try {
      await dash.goto(`chrome-extension://${extensionId}/dashboard.html`);
      await dash.getByRole("article").first().waitFor();
      // Types are shown one after another (each pick re-renders the canvas).
      const visit = async (types: string[]): Promise<void> => {
        const [type, ...rest] = types;
        if (!type) return;
        await pickType(dash, type);
        await dash.getByRole("article").first().waitFor();
        // Every image on the canvas (thumbnails, favicons, attachments) comes from a local blob.
        await dash.waitForFunction(
          () =>
            [...document.querySelectorAll<HTMLImageElement>("main img")].every(
              (i) => i.complete && i.naturalWidth > 0,
            ),
          undefined,
          { timeout: 10_000 },
        );
        return visit(rest);
      };
      await visit(["Images", "Posts", "Links", "Videos", "Text"]);
    } finally {
      await ctx.setOffline(false);
      await dash.close();
    }
  });

  test("captures keep working after the service worker is terminated", async () => {
    // Stop the extension worker exactly like chrome://serviceworker-internals "Stop" does.
    const cdp = await ctx.newCDPSession(page);
    type Version = { versionId: string; scriptURL: string; runningStatus: string };
    const versions: Version[] = [];
    cdp.on("ServiceWorker.workerVersionUpdated", (e: { versions: Version[] }) =>
      versions.push(...e.versions),
    );
    await cdp.send("ServiceWorker.enable");
    const ours = () =>
      versions.filter((v) => v.scriptURL.startsWith(`chrome-extension://${extensionId}/`));
    await expectEventually(() => ours().some((v) => v.runningStatus === "running"));
    await cdp.send("ServiceWorker.stopWorker", { versionId: ours().at(-1)!.versionId });
    await expectEventually(() => ours().at(-1)?.runningStatus === "stopped");

    await page.bringToFront();
    await page.evaluate(() => {
      const a = Object.assign(document.createElement("a"), {
        id: "fresh",
        href: "https://example.com/after-restart",
        textContent: "After restart",
      });
      document.body.prepend(a);
    });
    // The dock's message wakes a new worker, which saves the drop.
    await dragToDock(page.locator("#fresh"));
    await toast("Saved to Links");
    sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent("serviceworker"));
    expect((await vault()).items.some((i) => i.url === "https://example.com/after-restart")).toBe(
      true,
    );
    // No Referer rule from the stopped worker is left behind.
    expect(
      await sw.evaluate(async () => {
        type Rules = { getSessionRules(): Promise<unknown[]> };
        const api = (globalThis as unknown as { chrome: { declarativeNetRequest: Rules } }).chrome;
        return (await api.declarativeNetRequest.getSessionRules()).length;
      }),
    ).toBe(0);
  });

  test("copy a real PDF selection into the side panel and reopen page two", async () => {
    const url = new URL("/sample.pdf", site.pageUrl).href;
    const panel = await ctx.newPage();
    await panel.goto(`chrome-extension://${extensionId}/sidepanel.html`);
    await panel.locator("main").waitFor();
    const pdf = await ctx.newPage();
    await ctx.grantPermissions(["clipboard-read", "clipboard-write"], {
      origin: new URL(url).origin,
    });
    await pdf.goto(url + "#page=2");
    await expectEventually(() => Boolean(viewer(pdf)));
    await viewer(pdf)!.locator("#pageSelector").waitFor();
    await pdf.waitForTimeout(650);
    expect(await viewer(pdf)!.locator("#pageSelector").inputValue()).toBe("2");
    await pdf.mouse.click(470, 275, { clickCount: 3 });
    await pdf.keyboard.press("Control+c");
    await pdf.waitForFunction(
      async () => (await navigator.clipboard.readText()).trim() === "Second page passage",
      undefined,
      { timeout: 4000 },
    );
    const line = await pdf.evaluate(() => navigator.clipboard.readText());
    // Playwright hosts the panel in a background tab so the PDF remains the active source.
    await panel.evaluate((text) => {
      const dt = new DataTransfer();
      dt.setData("text/plain", text);
      document.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true }));
    }, line);
    const row = panel.locator("article").filter({ hasText: "p. 2 · Second page passage" });
    await row.waitFor({ timeout: 5000 });
    const opened = ctx.waitForEvent("page");
    await row.click();
    const result = await opened;
    await result.waitForURL(url + "#page=2:~:text=Second%20page%20passage");
    await expectEventually(() => Boolean(viewer(result)));
    await viewer(result)!.locator("#pageSelector").waitFor();
    await result.waitForTimeout(650);
    expect(await viewer(result)!.locator("#pageSelector").inputValue()).toBe("2");
    await result.screenshot({ path: `${ARTIFACTS}/pdf-passage.png` });
    await Promise.all([result.close(), pdf.close(), panel.close(), ctx.clearPermissions()]);
  });

  test("no uncaught errors or CSP violations in any extension page during the run", () => {
    expect(pageProblems).toEqual([]);
  });
});
