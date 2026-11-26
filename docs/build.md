# Build Plan: Local Drag-and-Drop Web Collector Extension

> **Scope:** Strictly core MVP features defined in [PRD.md](./PRD.md) (no third-party integrations, no cloud sync/accounts, no external AI).
> **Structure:** 3 sequential sprints from empty repository to store-ready local-first MV3 extension.

---

## 1. Tech Stack & Repository Layout

| Layer | Choice | Purpose |
| :--- | :--- | :--- |
| **Framework** | **WXT** (Vite + TypeScript) | MV3 extension build, HMR, Chrome `sidePanel` + Firefox `sidebarAction`, `createShadowRootUi` |
| **UI** | **React 19** + **Tailwind CSS v4** + **Lucide React** | Side Panel and Full-Tab Dashboard. The Shadow DOM Floating Dock is plain DOM + CSS: it runs in every tab, so it stays framework-free to keep per-tab memory low |
| **Database** | **Dexie.js** + `dexie-react-hooks` | IndexedDB (`items`, `blobs`, `categories`) + reactive `useLiveQuery` |
| **Search** | **MiniSearch** | Fast local prefix/fuzzy full-text search persisted in IndexedDB |
| **Virtualization** | **@tanstack/react-virtual** | 60fps scrolling for large image masonry & card lists |
| **Security & Backup** | **DOMPurify** + **fflate** | XSS-safe rendering + fast streaming ZIP export/import |
| **Testing** | **`bun test`** | Unit tests for classifier, rule engine, deduplication, and ZIP round-trips |

### Target Project Structure
```text
PROJ-01/
├── docs/
│   ├── PRD.md
│   ├── RESEARCH.md
│   ├── MARKET_COMPETITIVE_ANALYSIS.md
│   └── build.md
├── entrypoints/
│   ├── background.ts              # MV3 service worker: capture pipeline, context menus, DNR referer rules
│   ├── content/
│   │   ├── index.ts               # dragstart listener, DOM context extractor, Shadow DOM dock mount
│   │   └── dock.ts                # Isolated dropzone UI + save/undo toast (plain DOM, no React)
│   ├── sidepanel/                 # Native browser Side Panel (quick drop + compact library)
│   └── dashboard/                 # Full-tab visual Library Dashboard + Settings
├── lib/
│   ├── db.ts                      # Dexie schema, CRUD, Trash & refCount blob garbage collection
│   ├── settings.ts                # chrome.storage.local settings & pinned dock categories
│   ├── classifier/                # Deterministic offline type classifier & URL canonicalizer
│   ├── extractors/                # Live-DOM site adapters (X, Reddit, Bluesky, Instagram, HN, etc.)
│   ├── media/                     # Authenticated/DNR image fetcher, OffscreenCanvas WebP thumbnailer, SHA-256
│   ├── rules/                     # User-defined auto-filter rule engine (ALL/ANY)
│   ├── search/                    # MiniSearch index builder, persistence & query helpers
│   └── backup/                    # Self-contained ZIP export & import (fflate)
├── components/
│   ├── cards/                     # ImageCard, PostCard, LinkCard, VideoCard, QuoteCard
│   ├── views/                     # Virtualized Masonry, Grid, List layouts
│   ├── ItemDetailModal.tsx        # Lightbox, zoom, copy image, notes, type override, category editor
│   └── CategoryModal.tsx          # Custom Category CRUD + Auto-Filter Rule Builder
├── hooks/                         # useBlobUrl (auto-revoke), useCapture, useSearch
├── types/                         # Core TypeScript schemas (SavedItem, MediaBlob, UserCategory)
└── wxt.config.ts                  # Manifest V3 permissions & cross-browser config
```

### Sprint Pipeline
```mermaid
flowchart LR
    S1["Sprint 1<br/>Foundation, Local Vault &<br/>Drag-and-Drop Capture"] --> S2["Sprint 2<br/>Post Extractors, Full Library,<br/>Custom Categories & Rules"]
    S2 --> S3["Sprint 3<br/>Local Search, Bulk Actions,<br/>ZIP Backup & QA Hardening"]
```

---

## 2. Sprint 1 — Foundation, Local Vault & Core Drag-and-Drop Capture

**Sprint Goal:** Load a working MV3 extension in Chrome where a user can drag images, links, selected text, or local OS image files into either the **Floating Shadow DOM Dropzone** or the **Native Side Panel**, persist actual image binaries + WebP thumbnails locally in IndexedDB, and view auto-classified items immediately.

**PRD Coverage:** `FR-1.1`–`FR-1.8`, `FR-2.1`, `FR-2.2`, `FR-4.1`–`FR-4.5`, `FR-5.1` (MVP)

### Tasks

#### 1.1 Project Scaffold & MV3 Configuration
- [x] Initialize WXT + React + TypeScript + Tailwind CSS v4 project in `/home/franz/Projects/PROJ-01`.
- [x] Configure `wxt.config.ts` permissions: `storage`, `unlimitedStorage`, `sidePanel`, `contextMenus`, `declarativeNetRequestWithHostAccess`, and host permissions (`<all_urls>` or optional opt-in).
- [x] Configure `bun test` (`bunfig.toml`, test preload if needed) for pure TypeScript unit tests under `lib/`.

#### 1.2 Core Types, Dexie Database & Settings Store
- [x] Define core interfaces in `types/vault.ts` (`SavedItem`, `MediaBlob`, `UserCategory`, `AutoFilterRuleGroup`, `AppSettings`, `CapturePayload`).
- [x] Implement `lib/db.ts` with Dexie tables:
  - `items`: indexed on `id`, `type`, `*categoryIds`, `domain`, `url`, `primaryMediaHash`, `isPinned`, `deletedAt`, `createdAt`.
  - `blobs`: indexed on `hash` (SHA-256 primary key) with `refCount` helpers (`putBlobDeduped`, `releaseBlobRef`).
  - `categories`: indexed on `id`, `sortOrder`.
- [x] Implement `lib/settings.ts` backed by `chrome.storage.local` (dock position, activation mode, domain blocklist, theme, cached pinned dock categories).
- [x] Call `navigator.storage.persist()` on extension install/startup.

#### 1.3 Local Media Pipeline & Deduplication
- [x] Implement `lib/media/hash.ts` (`sha256Hex(buffer)` via `crypto.subtle.digest`).
- [x] Implement `lib/media/thumbnail.ts` using `createImageBitmap()` + `OffscreenCanvas` to produce ~400px-wide WebP thumbnails (`quality: 0.8`) and capture natural `width`/`height`/`sizeBytes` inside MV3 workers.
- [x] Implement `lib/media/fetcher.ts` cascade:
  1. Direct `Blob`/`File` (OS drop, clipboard paste, `data:`/`blob:` URL).
  2. Content-script credentialed fetch / canvas fallback for logged-in pages.
  3. Background service worker `fetch()` with scoped temporary `declarativeNetRequest.updateDynamicRules` `Referer` header rule (always cleaned up in `finally`).

#### 1.4 Deterministic Auto-Classifier (v1)
- [x] Implement `lib/classifier/classify.ts` ordered waterfall (`image` → `quote` → `post` → `video` → `link`).
- [x] Handle `<a href><img/></a>` linked-image payloads by preserving **both** highest-res `srcset`/`currentSrc` image and destination `href`. Exception: a thumbnail linking to a video platform URL saves a `video` (the video is what the user means). The canonical thumbnail (e.g. YouTube `hqdefault.jpg`) is its preview, with the dragged image as fallback, so neither the visual nor the destination is lost.
- [x] Implement URL canonicalization (strip tracking params like `utm_*`, normalize trailing slashes) for accurate duplicate detection.
- [x] Add unit tests covering all 5 types + linked-image edge cases + duplicate detection.

#### 1.5 Background Service Worker Capture Pipeline
- [x] Implement `entrypoints/background.ts`:
  - `chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })`.
  - Message router for `CAPTURE_ITEM`, `UNDO_CAPTURE`, `FETCH_IMAGE_BLOB`, and `OPEN_DASHBOARD`.
  - Short-lived `chrome.storage.session` buffer storing live DOM context captured on `dragstart` so native drops into the Side Panel inherit rich element metadata.
  - Register `chrome.contextMenus` (*Save Image*, *Save Link*, *Save Selection*, *Save Page*).

#### 1.6 Floating Shadow DOM Dropzone (`entrypoints/content/`)
- [x] Mount isolated Shadow DOM UI via WXT `createShadowRootUi`.
- [x] Listen to `window` `dragstart` (filtered to saveable payloads: `<img>`, `<a href>`, text selection) and external file `dragenter`.
- [x] Respect per-domain blocklist and optional `Alt`/Option activation mode.
- [x] Use `event.composedPath()` for flicker-free drag-over states; dismiss cleanly on `drop`, `dragend`, and `Escape`.
- [x] Render **"Quick Save (Auto-Sort)"** drop target + live slot area for up to 5 pinned categories.
- [x] Render subtle non-blocking confirmation toast (`Saved to Images · Undo`) inside the Shadow DOM.

#### 1.7 Side Panel MVP (`entrypoints/sidepanel/`)
- [x] Build compact Side Panel layout: top drag-and-drop banner (accepting webpage drops + OS local image files), `Ctrl/Cmd+V` clipboard paste handler, horizontal built-in filter pills (`All`, `Images`, `Posts`, `Links`, `Videos`, `Quotes`), and live-updating item list via `useLiveQuery`.
- [x] Build `hooks/useBlobUrl.ts` to safely create and revoke `ObjectURL`s on unmount.

### Sprint 1 Verification (Definition of Done)
- Dragging an image from any webpage onto the floating dock saves the full local binary + WebP thumbnail and displays it in the Side Panel even after turning off Wi-Fi.
- Dragging an OS image file from Finder/Explorer into the Side Panel saves it locally under `Images`.
- Dragging the same image twice reuses the existing `MediaBlob` hash (no storage bloat) and notifies the user.
- Dragging UI widgets on a blocklisted domain does not trigger the floating dock.
- Unit tests pass for classifier, URL canonicalizer, and SHA-256 deduplication.

---

## 3. Sprint 2 — Rich Post Extraction, Full-Tab Library & User Categories

**Sprint Goal:** Make saved social posts look and read great offline, build the Full-Tab visual Library Dashboard with adaptive virtualized views and Lightbox detail modal, and ship full **User-Created Categories** with **Auto-Filter Rules**.

**PRD Coverage:** `FR-2.3`–`FR-2.6`, `FR-3.1`–`FR-3.5`, `FR-5.2`–`FR-5.4`

### Tasks

#### 2.1 Live-DOM Social Post Extractors & Metadata Enrichment
- [x] Build modular DOM extractors in `lib/extractors/`:
  - `x.ts` (X/Twitter `<article>` author, `@handle`, text, timestamp, attached images, permalink).
  - `reddit.ts` (`shreddit-post` / classic post title, subreddit, author, body, media).
  - `bluesky.ts`, `instagram.ts`, `threads.ts`, `linkedin.ts`, `hackernews.ts`.
  - `video.ts` (YouTube/Vimeo/TikTok/Twitch/Loom channel, title, thumbnail, `?t=` timestamp).
- [x] Add `lib/extractors/quote.ts` to build Chrome Text Fragment deep links (`url#:~:text=...`).
- [x] Add background metadata enricher (`lib/extractors/og.ts`) for unvisited dragged links (`<title>`, Open Graph description/image, favicon cached locally as blob) with graceful fallback.
- [x] ~~Sanitize any captured HTML excerpts with **DOMPurify**~~: no HTML is stored or rendered. Extractors keep plain text only (`readableText` in `lib/extractors/dom.ts`), dragged `text/html` is parsed in an inert `DOMParser` document, and React escapes all output, so the app has no HTML sink and does not need DOMPurify.

#### 2.2 Full-Tab Library Dashboard (`entrypoints/dashboard/`)
- [x] Add "Open Full Library" button in Side Panel opening `chrome-extension://.../dashboard.html`.
- [x] Build left navigation sidebar:
  - **Smart Views:** `All`, `Inbox (Uncategorized)`, `Pinned`, `Images`, `Posts`, `Links`, `Videos`, `Quotes`, `Trash` (with live counts).
  - **My Categories:** User-created categories list with drag-to-reorder + `+ New Category` button.
- [x] Build Dashboard top bar: secondary type filter chips (enabling e.g. *"Images inside UI Inspo"*), sort selector (`Newest`, `Oldest`, `Title`), and layout switcher (`Masonry` / `Grid` / `List`).

#### 2.3 Adaptive Virtualized Views & Native Per-Type Cards
- [x] Build `components/cards/`:
  - `ImageCard.tsx` — borderless aspect-ratio image (SVG safely rendered via `<img>`), hover overlay (*Copy Image*, *Open Source*, *Assign Category*, *Pin*).
  - `PostCard.tsx` — platform badge, author/avatar, clean post text, local multi-image attachment strip, permalink.
  - `LinkCard.tsx` & `VideoCard.tsx` — local favicon, domain badge, OG/video thumbnail, title, snippet.
  - `QuoteCard.tsx` — editorial typography card with source attribution and deep-link button.
- [x] Build virtualized view containers (`components/views/`) using `@tanstack/react-virtual`:
  - Auto-default to **Masonry** for `Images` and `All`, **Rich Card Grid** for `Posts`/`Quotes`, and **Compact Cards/List** for `Links`/`Videos` (respecting `category.defaultLayout` for custom categories).

#### 2.4 Item Detail / Lightbox Modal (`components/ItemDetailModal.tsx`)
- [x] Full-resolution local image preview with zoom toggle (loads `primaryMediaHash` on demand instead of thumbnail).
- [x] Multi-image gallery support for saved Posts.
- [x] Inline editing for `title`, `userNotes`, `categoryIds`, and manual **Type Override** (`typeOverriddenByUser = true`).
- [x] Quick actions: *Copy Image* (`navigator.clipboard.write`), *Download Original*, *Copy URL*, *Open Source*, *Pin*, and *Move to Trash*.
- [x] Implement Trash view with **Restore** and **Delete Permanently** (decrementing `MediaBlob.refCount` and deleting unreferenced blobs).

#### 2.5 User-Created Categories CRUD & Dock/Menu Sync
- [x] Build `components/CategoryModal.tsx`: create/edit/delete categories (name, emoji/icon picker, color swatch, default layout, `pinnedToDropDock`).
- [x] Sync pinned categories (up to 5) to `chrome.storage.local` so changes immediately update both the **Floating Shadow DOM Dock** and the **Right-Click Context Menu** submenu.
- [x] Ensure deleting a category strips its ID from `item.categoryIds` without deleting any saved items.

#### 2.6 User-Defined Auto-Filter Rules Engine (`lib/rules/engine.ts`)
- [x] Implement pure rule evaluator supporting `Match ALL` / `Match ANY` across `type`, `domain`, `url`, `title`, `text`, `platform` with operators `equals`, `contains`, `startsWith`, and safe `regex` (guarded against invalid patterns).
- [x] Hook rule evaluation into `background.ts` capture pipeline so newly dropped items auto-assign to matching custom categories.
- [x] Build Rule Builder UI inside `CategoryModal.tsx` with live preview count (`Matches 14 existing items`) and 1-click **"Apply to existing items"** action.
- [x] Write `bun test` unit tests covering rule combinations, invalid regex handling, and retroactive matching.

### Sprint 2 Verification (Definition of Done)
- Dragging/right-clicking a post on X, Reddit, Bluesky, or HN saves author, text, permalink, and local images cleanly without "Blocked" or cookie-banner artifacts.
- Creating a custom category *"Design Inspo"* pinned to the dock immediately appears as a drop slot on webpages, and dragging an image onto it files it directly.
- Adding a rule (`domain contains "github.com"`) auto-routes future GitHub drops and retroactively tags existing GitHub links on click.
- Deleting an item permanently from Trash removes its unreferenced blob from IndexedDB; deleting a category leaves all items intact.

---

## 4. Sprint 3 — Instant Local Search, Backup/Restore, Settings & Release Hardening

**Sprint Goal:** Add instant offline full-text search across both views, bulk item actions, full self-contained ZIP Backup/Restore, complete Settings controls, and pass performance/security/cross-browser QA for v1 release.

**PRD Coverage:** `FR-4.6`, `FR-5.5`, `FR-5.6`, `FR-6.1`–`FR-6.3`, all NFRs

### Tasks

#### 3.1 Instant Offline Full-Text Search (`lib/search/index.ts`)
- [x] Integrate **MiniSearch** indexing `title` (boost 3), `userNotes` (boost 2), `postMeta.bodyText` (boost 1.5), `quoteMeta.text` (boost 1.5), `imageMeta.altText`, `domain` (boost 1.5), and `url`. Also indexes post author name/handle and video channel (boost 1).
- [x] Enable prefix search + fuzzy matching (`fuzzy: 0.2`) and serialize the index snapshot in IndexedDB for near-instant startup (`meta` table, schema v2; snapshot carries a schema version and is rebuilt when it changes).
- [x] Wire incremental `add` / `replace` / `discard` updates on every item create, edit, restore, or delete. Each page diffs the live vault against the index by `id` + `updatedAt` (`SearchIndex.sync`), so changes from any context (background captures, enrichment, other tabs) are picked up.
- [x] Connect instant search input in both **Side Panel** and **Full-Tab Dashboard**, composing seamlessly with active Type and Category filters + empty-state hints. Results rank by relevance while a query is active; `/` focuses the search box, `Escape` clears it.

#### 3.2 Bulk Actions & Trash Management
- [x] Add multi-select mode in Dashboard (checkbox on hover + `Shift+Click` range select + floating bottom action bar). Also `Ctrl/Cmd+Click` to start selecting, `Ctrl/Cmd+A` select all, `Esc` clear; dragging a selected card onto a sidebar category files the whole selection.
- [x] Support bulk **Add/Move Category**, bulk **Pin/Unpin**, bulk **Move to Trash**, and **Empty Trash** (with full orphan blob garbage collection). *Move* files items into only that category; category views add *Remove from …*; Trash view offers bulk **Restore** and **Delete Permanently**.

#### 3.3 Self-Contained Local ZIP Backup & Restore (`lib/backup/zip.ts`)
- [x] Implement **Export Vault (.zip)** using `fflate`:
  - Serialize `vault.json` (schema version, export timestamp, `items`, `categories`, `settings`). Also a `media` index (hash, MIME, size, path); pinned dock slots are left out because they are derived from categories.
  - Stream all referenced `blobs` into `/media/<hash>.<ext>` (with `store` level 0 for already-compressed WebP/JPEG/PNG for instant speed). GIF/AVIF are stored too; SVG and other formats are deflated.
  - Show progress indicator and trigger browser download (`vault-backup-YYYY-MM-DD.zip`).
- [x] Implement **Import Vault (.zip)**:
  - Validate `vault.json` version and structure cleanly before mutating DB. The archive is read through its central directory (`lib/backup/zipfile.ts`) with `Blob.slice`, so it is never loaded whole; ZIP64 is rejected.
  - Deduplicate blobs by SHA-256 hash and merge items/categories safely (skip exact duplicates, preserve existing data). Every media file is re-hashed and must match its name; failures are skipped and reported. Items already present (same id, or same image / URL like capture dedup) are skipped and their categories merged. All writes happen in one transaction.
  - Rebuild MiniSearch index automatically after import. Each page's index syncs with the live vault (3.1), so imported items are indexed incrementally.
  - Settings: restoring into an empty vault applies the backup's settings; otherwise only the blocklist is merged.
- [x] Write `bun test` round-trip test verifying export → wipe DB → import restores 100% of items, categories, rules, and binary blobs accurately (`lib/backup/zip.test.ts`, plus an e2e export → Delete All → import through real downloads).

#### 3.4 Extension Settings & Controls
- [x] Build Settings view inside Dashboard (and quick gear icon link from Side Panel). Route: `dashboard.html#settings`; the gear focuses an open Dashboard tab.
  - **Floating Dropzone:** Global toggle, dock edge (`Right` / `Left` / `Bottom`), trigger mode (`On valid drag` vs. `Hold Alt/Option`), editable per-domain blocklist.
  - **Sidebar Customization:** Toggle visibility of individual built-in types (`Images`, `Posts`, `Links`, `Videos`, `Quotes`). Applies to the Dashboard sidebar, its type chips and the Side Panel pills.
  - **Appearance:** `System` / `Light` / `Dark` theme synced across Side Panel, Dashboard, and Floating Shadow DOM Dock. Tailwind's `dark` variant is class-based (`.dark` on `<html>`); the dock reads `data-theme`; the last theme is cached in `localStorage` to avoid a flash on load.
  - **Storage & Data:** Live `navigator.storage.estimate()` usage bar, item & media counts, Export/Import ZIP buttons, and **"Clear All Local Data"** with two-step confirmation (button, then type `DELETE`).

#### 3.5 Performance, Security & Release QA Hardening
- [x] **Scale & Memory Test:** Seed 1,000+ local images and 5,000+ items; verify `< 30 ms` search latency, smooth 60fps virtualized masonry scroll, and zero `ObjectURL` memory leaks in Chrome DevTools Memory profiler. Automated as `bun run e2e:scale` (`e2e/scale.e2e.ts`, report in `e2e/artifacts/scale-report.json`) plus `lib/search/scale.test.ts` in `bun check`. Last run: first card in ~300–450 ms, in-engine search 0.1–2 ms (UI round trip ~60–130 ms via Playwright), Masonry at a fast 120 px/frame scroll p50 16.7 ms = 60 fps (p95 33 ms, no frames > 50 ms), a 600 px/frame stress fling p50 33 ms; object URLs created 2,120, live afterwards 40 = cards on screen (no leak). Card images use `decoding="async"`.
- [x] **Offline Verification:** Disconnect network completely and verify every saved Image, Post, Link thumbnail, Video thumbnail, and Quote renders cleanly. e2e: Side Panel images offline, and every smart view in the Dashboard offline with all `<img>` decoded from local blobs.
- [x] **MV3 Lifecycle Test:** Manually terminate background service worker in `chrome://extensions` mid-session and confirm captures, context menus, and state resume with zero dropped items. e2e stops the worker via CDP (`ServiceWorker.stopWorker`, as chrome://serviceworker-internals does) and saves through the dock afterwards. Hardening: Referer DNR session rules orphaned by a killed worker are removed at worker start (worker and pages use separate id ranges, so a page's in-flight rule is never removed); context menus are also rebuilt on `onStartup` (Firefox does not persist them). Drag context already lives in `storage.session`.
- [x] **Security Audit:** Verify malicious HTML in dragged `text/html` and `<script>` inside dragged `.svg` files cannot execute in Side Panel or Dashboard. e2e drops hostile HTML (`onerror`, `<script>`, `onmouseover`) and a scripted SVG, renders both (SVG full-size in the lightbox) and asserts nothing ran and no handler attributes or inline scripts exist; no extension page logs a CSP violation or uncaught error during the whole run. Found and fixed: relative/non-http `<img src>` and `javascript:` hrefs in dragged HTML were kept (the image was fetched from the extension origin and the drop failed); they are now dropped, so the text is saved. `openInNewTab` only opens http(s) URLs, since imported backups may contain any string. No `innerHTML`/`dangerouslySetInnerHTML` in app code.
- [x] **Cross-Browser Build & Packaging:** Run `wxt build` (Chrome/Chromium) and `wxt build -b firefox` (verify `sidebarAction` parity); verify clean extension zip packages and minimal permission disclosures. WXT targets Firefox as MV2 (`background.scripts`, `sidebar_action`, `browser_action`). `web-ext lint`: 0 errors; warnings are the missing add-on ID (to choose before AMO submission) and 4 `innerHTML` uses inside bundled React DOM. Firefox declares `data_collection_permissions: none`. The AMO sources zip excludes gitignored local files. Permissions: `storage`, `unlimitedStorage`, `contextMenus`, `declarativeNetRequestWithHostAccess`, `sidePanel` (Chromium), host `<all_urls>` (needed for page capture and Referer-scoped image fetches).

### Sprint 3 Verification (Definition of Done)
- Typing in search filters 5,000+ local items in `< 30 ms` with typo tolerance across titles, notes, and saved post bodies.
- Exporting a `.zip` backup, clearing all extension data, and re-importing restores every image, post, link, category, and auto-filter rule identically.
- All Settings toggles (dock edge, Alt-hold mode, site blocklist, theme, hidden built-in filters) apply live without reloading the extension.
- Production Chromium & Firefox builds compile cleanly with zero TypeScript or CSP console errors.

---

## 5. Quality & Test Coverage Matrix

| Area | Automated (`bun test`) | Manual Browser QA |
| :--- | :--- | :--- |
| **Classification & Rules** | All 5 types, linked-image payloads, URL canonicalization, `ALL`/`ANY` rules, invalid regex safety | Real drags on X, Reddit, Bluesky, Instagram, YouTube, GitHub, Wikipedia, news sites |
| **Storage & Blobs** | SHA-256 deduplication, `refCount` increment/decrement, orphan GC on permanent delete | Offline mode test, hotlink-protected CDN image test, 1,000-image scroll memory check |
| **Search & Backup** | MiniSearch persistence + incremental updates; full ZIP export/import round-trip | Fresh browser profile restore test; large backup progress UX |
| **DOM & Security** | Dragged-HTML URL filtering (no relative / `javascript:` URLs), backup schema validation (hashes, types), SHA-256 check of imported media | Dragging malicious SVG & script-injected HTML; Shadow DOM CSS isolation on complex sites (Figma, Notion, Trello) |
