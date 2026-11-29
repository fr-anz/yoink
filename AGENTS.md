# AGENTS.md

Local-first MV3 browser extension (WXT + React + TS). Product and build plan: `docs/PRD.md`, `docs/build.md`.

## Tooling

- Package manager / runtime: **Bun** (version pinned in `package.json#packageManager`). Use `bun install`, `bun run <script>`, `bunx`.
- Install pinned, exact dependency versions (`bun add -d --exact pkg@x.y.z`), at least 7 days old.

## Build & run

- `bun install` also runs `wxt prepare`, which generates `.wxt/` (the root `tsconfig.json` extends `.wxt/tsconfig.json`). Rerun `bunx wxt prepare` after adding/removing entrypoints so typed `runtime.getURL` paths stay current.
- `bun run dev` / `bun run dev:firefox`: WXT dev mode with HMR. It opens a browser through the `web-ext` dev dependency; without that package, WXT silently prints "Load … manually" instead. To use a browser other than Chrome or Chromium (e.g. Brave), create a gitignored `web-ext.config.ts` containing `defineWebExtConfig({ binaries: { chrome: "/usr/bin/brave-origin" } })`. `bun run build` / `bun run build:firefox`: production builds in `.output/`. `bun run zip`: store package.
- E2E: `bun run e2e` (headless) / `bun run e2e:headed` builds the extension and loads `.output/chrome-mv3` into Playwright's Chromium (`bunx playwright install chromium` once). Suite: `e2e/extension.e2e.ts` (dock, side panel, dashboard/categories/rules/trash), local test site in `e2e/fixtures.ts`, screenshots in `e2e/artifacts/` (gitignored). Not part of `bun check`. Don't call `page.screenshot()` mid-drag except on the last drag of a run: it breaks Playwright's drag state for the next drag.
- Scale QA: `bun run e2e:scale` seeds 1,000 images + 4,000 items into a fresh profile and writes `e2e/artifacts/scale-report.json` (load, UI search, Masonry frame times, live ObjectURLs). Not part of `bun check`; run it after changes to views, cards, search or `useBlobUrl`.
- Firefox: `bun run build:firefox` (WXT targets MV2 for Firefox), then `bunx web-ext lint -s .output/firefox-mv2`. Expected warnings only: missing add-on ID and `innerHTML` inside bundled React DOM.
- E2E helpers: Bun's `expect` has no `poll`; use `expectEventually` in `e2e/extension.e2e.ts`. To terminate the extension service worker, use CDP `ServiceWorker.stopWorker` (Playwright's worker `close` event does not fire).
- WXT auto-imports are off (`imports: false`): import `browser`, `defineBackground`, `createShadowRootUi`, etc. explicitly from `wxt/...`.

## Code layout & conventions

- `entrypoints/`: `background.ts` (capture pipeline, context menus, message router), `content/` (Shadow DOM floating dock), `sidepanel/`, `dashboard/`.
- `lib/`: framework-free logic, each module with a `*.test.ts`. Keep pure logic (classifier, rules, canonicalization) free of `browser.*` calls; inject side effects (see `CaptureDeps` in `lib/capture.ts`).
- All Dexie queries live in `lib/db.ts`. Blobs are content-addressed by SHA-256 with `refCount`; every `putBlobDeduped` must be balanced by a `releaseBlobRef`.
- Messages between contexts are typed in `lib/messages.ts` (`MessageMap`). Payloads must stay JSON-serializable (images cross as `data:` URLs).
- The floating dock (`entrypoints/content/dock.ts`) is plain DOM with plain CSS (`dock.css`): no React and no Tailwind. It runs in every tab, so adding a framework to the content script costs memory in every page (measured: React cost about 0.6 MB of JS heap and about 2 MB of process memory per tab), and Tailwind v4 `@property` utilities do not work inside a shadow root. Set user text with `textContent`; icons come from `entrypoints/content/icons.ts`, which builds them from the shared set. Keep `react` out of `entrypoints/content/`. Extension pages use Tailwind via `assets/tailwind.css`.
- Test env (`bunfig.toml` → `tests/setup.ts`): `fake-indexeddb` plus WXT's `fakeBrowser` installed as `globalThis.chrome`/`browser`. Call `fakeBrowser.reset()` in `beforeEach` when a test touches extension storage.
- DOM tests (live-DOM extractors): render fixtures in a local `new Window({ url })` from `happy-dom`. Do not register DOM globals. Extractor code must not use global DOM constructors (`instanceof HTMLElement`): check `tagName`/`nodeType` instead (see `lib/extractors/dom.ts`).
- MV3 service workers have no `DOMParser`, so background-side HTML parsing (Open Graph, `lib/extractors/og.ts`) is regex-based and reads `<head>` only. Stored content is plain text. Never render captured HTML.
- Search: `lib/search` (`SearchIndex`) diffs the live vault by `id` + `updatedAt`, so every item write must bump `updatedAt` (all helpers in `lib/db.ts` do). Bump `SEARCH_SCHEMA_VERSION` when indexed fields or options change. The snapshot lives in the `meta` table.
- Backup: `lib/backup/` (`exportVault` / `importVault`). Use only fflate's synchronous APIs: the async ones spawn `blob:` workers, which MV3's extension CSP blocks. Bound large-blob I/O with `mapLimit` (`lib/async.ts`), not unbounded `Promise.all`, and not awaits in a loop (lint rule).
- Settings: read and update them in extension pages through `useSettings()` (`hooks/useSettings.ts`), which also applies the theme. The first paint is themed by `public/theme-boot.js`, a classic blocking script in each page's `<head>` that reads the `yoink-theme` cache. Module scripts run after first paint, so setting the theme from `main.tsx` flashes. New extension pages need that script tag, `<meta name="color-scheme" content="light dark">`, and a `body` background that matches their root surface. Tailwind's `dark:` variant is class-based (`.dark` on `<html>`), and the dock uses `data-theme` on its `.root` wrapper. Only open stored URLs through `openInNewTab` (it allows http(s) only).
- Type filter ("Show"): `components/ShowMenu.tsx` is a single-select dropdown (Everything or one type). It sits in the Dashboard top bar next to Sort (`toolbar`) and in the Side Panel's `LibraryNav`. The filter carries across views, and hidden types (Settings → Show menu) are left out of it.
- Dashboard sidebar (`entrypoints/dashboard/Sidebar.tsx`): All and Pinned, then Collections (opens the overview page) with every collection listed under it by name and count, then Trash and Settings. A collection row is a drop target. Cards dropped there **move** (`moveItemsToCategory`: they leave every other collection), and web content or files are captured into it. The Collections page folders behave the same (`dropIntoCollection` in `CategoriesPage.tsx`). Reordering happens on the Collections page by dragging a folder beside another (dock slot order follows). The Collections page has its own search, which filters folders by name (`matchesCollectionName` in `lib/categories.ts`: case- and accent-insensitive, every word must match). It clears when you leave the page, and when nothing matches it offers the same words as an item search. The card and bulk "Add to collection" menus still toggle membership (an item can be in several).
- Side Panel (`entrypoints/sidepanel/`): `LibraryNav` is one tray with two pickers: the collection (All or one collection) and `ShowMenu` (Everything or one type). Both are built on `components/ui/PickerMenu.tsx`, a single-choice dropdown with checkmarks, arrow keys and Escape. Use it for any new "pick one" control.
- Layout: the Dashboard is always Masonry (no layout switch). The Side Panel uses a list, or Masonry when showing images. `UserCategory.defaultLayout` stays in the data model and backup schema for compatibility, but nothing sets or reads it. Masonry (`components/views/VirtualViews.tsx`) doesn't use TanStack lanes: they cache positions by index, and after a re-sort that left gaps. Placement comes from `lib/masonry.ts` (pure, tested). Heights are remembered by item id, and only cards near the viewport are rendered. Card wrappers must keep `data-id` (measurement) and `data-index`.
- Card actions (`components/cards/CardActions.tsx`): the hover tray holds Add to collection, Pin and More (Rename, Copy image, Open source, Move to Trash). Card menus render in a portal with fixed positioning (`useCardMenu`): cards sit in transformed, virtualized wrappers, so an in-place popover ends up under the next row. Rename edits the title in place (More → Rename, or F2 on a focused card): Enter saves, Escape cancels.
- Icons: the app uses its own set, not a stock library: solid with chunky squircle corners and lean 1.5 px details cut out of the fill. The drawings and their rules live in `scripts/icons/source.ts`. `bun run icons` (`scripts/icons/build.ts`, Skia via the `canvaskit-wasm` dev dependency) flattens each one into a single filled path and writes `lib/icons-core.ts` (the dock's icons) and `lib/icons.ts`; never edit those two by hand. Extension pages use `components/icons.tsx`, and the dock uses `entrypoints/content/icons.ts`. To add an icon, draw it in `source.ts` by those rules, run `bun run icons`, and export it from `components/icons.tsx`. Icons are fills, so there is no `strokeWidth`. The checkbox tick and select chevron in `assets/tailwind.css` are data-URI copies of `check` and `chevronDown`; `lib/icons.test.ts` fails when they drift, so update them after `bun run icons`. Don't add `lucide-react` or another icon package.
- Type: extension pages use **Allo** (`allo-font`, the full variable font), declared once in `assets/tailwind.css` as `--font-sans`, with roundness set by `--font-sans--font-variation-settings` (`"ROND" 100`, to match the icons). Optical size follows the font size on its own. Don't set `font-variation-settings` on an element: it replaces the roundness. Contextual alternates are off (`font-variant-ligatures: no-contextual`) so saved text reads as typed ("->" stays "->"). Sizes are rem only, so all text follows the browser's font size setting together: `text-3xs` 11px (badges), `text-2xs` 12px (counts, hints), `text-xs` 13px (secondary text, labels, sidebar; also the body default), `text-sm` 14px (titles, controls). Write any other size as rem (`text-[1.0625rem]`), never px, and go no smaller than 11px (the variable font is unhinted and softens below that on standard-density Windows screens). The dock is the exception: it stays in px, because rem there would follow the host page's root size. Use `tabular-nums` on numbers that change in place (counts, durations, sizes). The `body` font rules stay outside `@layer`: Chrome injects its own `body { font-family }` into extension pages, which beats any layered rule. Only the upright font ships; add an oblique `@font-face` before setting italic text. The dock keeps the system font: a font inside a shadow root only loads when declared on the host page, and loading one into every tab is not worth it.
- Brand: the product is **yoink!** (always lowercase, with the exclamation mark). Assets and rules are in `docs/brand/`. Pages use `BrandMark` and `Wordmark` from `components/Brand.tsx`. Toolbar icons in `public/icon/` are rendered from `docs/brand/icon.svg`. The project was called ExtDrop before. Two old names are still read on purpose: `migrateLegacyVault` (`lib/db.ts`) moves an `extdrop-vault` IndexedDB into `yoink-vault`, and imports accept the `extdrop-vault` backup format (`LEGACY_VAULT_FORMAT`). Use `yoink` for any new identifier.
- Dock size: `settings.dock.size` (`small` / `medium` / `large`, default `medium`) sets `data-size` on `.dock`. All dock dimensions come from the size tokens at the top of `dock.css`. The dock is centred on its edge with inset and auto margins.
- Naming: users see **Collections**; code, storage and the backup format keep `category` (`UserCategory`, `categoryIds`, `pinnedDockCategories`). Likewise users see the `quote` type as **Text** (`TYPE_LABELS`); a `type` rule matches either name (`TYPE_ALIASES` in `lib/rules/engine.ts`). Change only user-facing text when touching these.
- Shared UI lives in `components/` (cards, virtualized views, modals) and `hooks/` (`useCapture`, `useBlobUrl`), and both the Side Panel and the Dashboard use it. After any category mutation, call `syncDockCategories(db)` (`lib/categories.ts`): the dock and the "Save to Category" context menu read pinned categories from storage.

## Design system

The rule: **every element has a purpose.** Before you add a border, colour, shadow, animation, label or control, name its job. If you can't, leave it out.

- **Depth comes from tone, not borders.** Extension pages use tokens from `assets/tailwind.css`. `canvas` is the app frame (sidebar). `sheet` is the rounded content surface. `raised` is for cards, controls and dialogs. `tray` is a recessed well for groups of controls and for editable fields. Separate layers with tone and the `shadow-raised` / `shadow-lift` / `shadow-float` / `shadow-inset` tokens. Use a hairline (`line`) only where content scrolls under a header.
- **One accent: `ink`.** Use it only for what is selected, committed or primary: the primary button in a surface, active type filters, checked boxes, the selection bar, Quick Save in the dock. "Where you are" (the sidebar location, segmented controls) is a raised thumb on a tray, not ink. Red is for destructive actions only, and stays quiet until hovered.
- **Colour comes from content.** Media, the quote card's paper tint, and a category's colour, which is its identity everywhere: `CategoryGlyph`, `FolderTile`, detail chips, the dock slot it fills on hover. Never use colour as decoration.
- **Quiet chrome.** Secondary actions have no shape until hovered (`button("ghost")`, the card actions tray). Show a count where it helps you decide: hide zero counts, hide type chips that would not narrow the view, show chip counts.
- **Motion keeps you oriented.** One element moves instead of crossfading:
  - The selection thumb slides (`useIndicator`, `Segmented`). It glides only when the selection changes. When layout moves the active row (a resize), it follows exactly.
  - Cards move to their new place when the layout changes, and an image grows out of its card into the viewer (View Transitions, `components/ui/motion.ts`).
  - Menus use `animate-menu` (170 ms) and dialogs `animate-dialog` (240 ms). Both are ease-out with no overshoot, and grow from their trigger: set `transform-origin`, plus `--menu-from: 4px` when opening upward. Keep `animate-pop` for small badges and checkmarks.
  - Masonry slides neighbours into place after a small edit (`diffIds` in `lib/masonry.ts`: up to 6 cards added or removed), and new cards rise in. Re-filters and re-sorts redraw instead.
  - Card interaction state is plain `data-*` flags set by React (`data-menu`, `data-pressed`, `data-kbd`), not `:has()` selectors, which re-run on every card as cards mount. Pressing a button inside a card must never press the card.
  - Things arriving use `ease-out-soft`. Things following the pointer (hover, a drop target under a drag) use `ease-spring`. Nothing a click or key moves overshoots (switches, the selection thumb). Exits are quick and plain, and never `ease-in`.
  - Keep durations at 150–420 ms, and respect `prefers-reduced-motion`.
  - Only name on-screen elements for a view transition (`nameVisibleItems`). Off-screen ones would fly over the chrome.
- **Translucency has a solid twin.** Every translucent surface (`bg-raised/90`, glass buttons over media, scrims) also sets a solid background with the `solid:` variant (`prefers-reduced-transparency`). Blur is dropped globally there, and `prefers-contrast: more` swaps the tokens for visible edges (`assets/tailwind.css`, `dock.css`).
- **Feedback never covers controls.** Status toasts move to the top edge while a dialog is open.
- **Recipes, not overrides.** Use `button()`, `field()`, `selectField()`, `popover` and `menuItem` from `components/ui/styles.ts`, and pick the variant you need through their options. Don't append a utility that sets the same property as the recipe (for example `${field()} h-auto`): two Tailwind classes for one property resolve by stylesheet order, not by their order in the string.
- **Dock CSS** (`dock.css`) mirrors these tokens as `--dock-*` variables in plain CSS.

## Quality gate (CI == pre-commit)

`bun check` is the single gate. It runs `scripts/check.ts`, which runs these in parallel and reports **every** failure with a fix command:

| Step      | Command                         | Auto-fix                       |
| :-------- | :------------------------------ | :----------------------------- |
| format    | `oxfmt --check`                 | `bun run fmt`                  |
| lint      | `oxlint --deny-warnings`        | `bun run lint --fix` (partial) |
| typecheck | `bun check --no-script`         | manual                         |
| test      | `bun test --pass-with-no-tests` | manual                         |

- Tests use **`bun test`** (`import { test, expect } from "bun:test"`), never Vitest/Jest. Name files `*.test.ts` next to the code under test.

- `bun run fix` applies all safe auto-fixes (format + lint).
- The last output line is always `CHECK PASSED` or `CHECK FAILED: <steps>`.
- Lint output uses oxlint's `agent` format locally and `github` annotations in CI.
- **Pre-commit** (lefthook, installed by `bun install`): auto-formats and lint-fixes staged files, re-stages them, then runs `bun check`. A failing check blocks the commit.
- **CI** (`.github/workflows/ci.yml`): runs `bun check` on every push to `main` and every PR. On failure, the job summary lists each failing step and its fix.

## Rules for agents

- Run `bun check` before you say a task is done. Do not hand off with `CHECK FAILED`.
- Never bypass hooks (`git commit --no-verify`, `LEFTHOOK=0`). Fix the cause instead.
- Do not disable lint rules or loosen `tsconfig.json` to make the check pass. If a rule is wrong for this project, change it in `.oxlintrc.json` with a reason, in its own commit.
- Lint config: `.oxlintrc.json`. Format config: `.oxfmtrc.json` (`docs/**` is excluded on purpose).
