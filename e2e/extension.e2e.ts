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
    if (!dbs.some((d) => d.name === "extdrop-vault")) return { items: [], blobs: [] };
    return new Promise((res, rej) => {
      const open = indexedDB.open("extdrop-vault");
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

const dock = () => page.locator('extdrop-dock .dock[data-open="true"]');
const toast = (text: string | RegExp) =>
  page.locator("extdrop-dock .toast", { hasText: text }).waitFor({ timeout: 15_000 });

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
  await page.locator("extdrop-dock").waitFor({ state: "attached" });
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

  test("selected text → Quote", async () => {
    await page.evaluate(() => {
      const range = document.createRange();
      range.selectNodeContents(document.getElementById("quote")!);
      getSelection()!.removeAllRanges();
      getSelection()!.addRange(range);
    });
    await dragToDock(page.locator("#quote"));
    await toast("Saved to Quotes");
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
    await page.locator("extdrop-dock .toast__action").click();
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

describe("side panel", () => {
  let panel: Page;

  beforeAll(async () => {
    panel = await ctx.newPage();
    await panel.goto(`chrome-extension://${extensionId}/sidepanel.html`);
    await panel.setViewportSize({ width: 380, height: 900 });
  });

  test("lists saved items newest first and filters by type", async () => {
    await panel.getByText("Bun on GitHub").waitFor();
    const titles = await panel.locator("main article p:first-child").allTextContents();
    // The link was dropped after the post, so it is listed first.
    expect(titles.indexOf("Bun on GitHub")).toBeLessThan(titles.indexOf("jack's first tweet"));

    await panel.getByRole("button", { name: "Posts", exact: true }).click();
    await panel.getByText("Bun on GitHub").waitFor({ state: "detached" });
    expect(await panel.locator("main article p:first-child").allTextContents()).toEqual([
      "jack's first tweet",
    ]);
    await panel.getByRole("button", { name: "All", exact: true }).click();
    await panel.screenshot({ path: `${ARTIFACTS}/sidepanel.png` });
  });

  test("search tolerates typos and composes with the type pills", async () => {
    const search = panel.getByRole("searchbox", { name: "Search library" });
    await search.fill("githb");
    await panel.getByText("jack's first tweet").waitFor({ state: "detached" });
    expect(await panel.locator("main article p:first-child").allTextContents()).toEqual([
      "Bun on GitHub",
    ]);

    await panel.getByRole("button", { name: "Posts", exact: true }).click();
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
      await panel.getByRole("button", { name: "Images", exact: true }).click();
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

  beforeAll(async () => {
    dash = await ctx.newPage();
    await dash.goto(`chrome-extension://${extensionId}/dashboard.html`);
  });

  test("renders saved items with smart-view counts and type chips", async () => {
    await dash.getByRole("article", { name: "Red square" }).waitFor();
    await nav(/^Posts/).click();
    await dash.getByRole("article", { name: "jack's first tweet" }).waitFor();
    expect(await dash.getByRole("article").count()).toBe(1);
    await nav(/^All/).click();
    await dash.getByRole("button", { name: "Links", exact: true }).click(); // type chip
    await dash.getByRole("article", { name: "Bun on GitHub" }).waitFor();
    expect(await dash.getByRole("article").count()).toBe(1);
    await dash.getByRole("button", { name: "Clear", exact: true }).click();
    await dash.screenshot({ path: `${ARTIFACTS}/dashboard.png` });
  });

  test("new pinned category with a rule retroactively files matching items", async () => {
    await dash.getByRole("button", { name: "New Category", exact: true }).click();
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

  test("search finds a fresh capture and composes with views", async () => {
    await nav(/^All/).click();
    await dash.keyboard.press("/");
    const search = dash.getByRole("searchbox", { name: "Search library" });
    expect(await search.evaluate((el) => el === document.activeElement)).toBe(true);
    await dash.keyboard.type("playwright");
    // The capture from the previous test is indexed incrementally (matched via its URL).
    await dash.getByRole("article", { name: "Red square" }).waitFor({ state: "detached" });
    expect(await dash.locator("main article").count()).toBeGreaterThanOrEqual(1);
    expect(await dash.getByLabel("Sort").inputValue()).toBe("relevance");

    await nav(/^Posts/).click();
    await dash.getByText("No items match “playwright” in this view.").waitFor();
    await dash.getByRole("button", { name: "Search all items" }).click();
    await dash.locator("main article").first().waitFor();
    await dash.screenshot({ path: `${ARTIFACTS}/dashboard-search.png` });

    await search.press("Escape");
    await dash.getByRole("article", { name: "Red square" }).waitFor();
  });

  test("bulk select: Shift+Click range, pin, trash, then select all and restore", async () => {
    await nav(/^Images/).click();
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
    await dash.getByRole("button", { name: "Edit Design Inspo" }).click();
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
    const root = document.querySelector("extdrop-dock")?.shadowRoot;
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
        document.querySelector("extdrop-dock")?.shadowRoot?.querySelector<HTMLElement>(".root")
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
      () =>
        document.querySelector("extdrop-dock")?.shadowRoot?.querySelector(".dock--left") !== null,
    );
    expect((await shadowRoot()).dockClass).toContain("dock--left");
    await settings
      .getByRole("radiogroup", { name: "Dock edge" })
      .getByRole("radio", { name: "Right" })
      .click();

    await settings.getByLabel("Domain to block").fill("https://www.Example.org/some/page");
    await settings.getByRole("button", { name: "Block site" }).click();
    await settings.getByRole("list", { name: "Blocked sites" }).getByText("example.org").waitFor();
    expect((await getStoredSettings()).blocklist).toEqual(["example.org"]);
    await settings.getByRole("button", { name: "Unblock example.org" }).click();
    await settings.getByRole("list", { name: "Blocked sites" }).waitFor({ state: "detached" });
    expect((await getStoredSettings()).blocklist).toEqual([]);
  });

  test("hiding a built-in type removes it from the sidebar", async () => {
    const quotes = settings
      .getByRole("navigation", { name: "Library" })
      .getByRole("button", { name: /^Quotes/ });
    await quotes.waitFor();
    await settings.getByRole("checkbox", { name: "Quotes" }).uncheck();
    await quotes.waitFor({ state: "detached" });
    expect((await getStoredSettings()).hiddenTypes).toEqual(["quote"]);
    await settings.getByRole("checkbox", { name: "Quotes" }).check();
    await quotes.waitFor();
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
    await panel.getByRole("heading", { name: "ExtDrop" }).waitFor();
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
      // Views are visited one after another (each click re-renders the canvas).
      const visit = async (navs: string[]): Promise<void> => {
        const [nav, ...rest] = navs;
        if (!nav) return;
        await dash
          .getByRole("navigation", { name: "Library" })
          .getByRole("button", { name: new RegExp(`^${nav}`) })
          .click();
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
      await visit(["Images", "Posts", "Links", "Videos", "Quotes"]);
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

  test("no uncaught errors or CSP violations in any extension page during the run", () => {
    expect(pageProblems).toEqual([]);
  });
});
