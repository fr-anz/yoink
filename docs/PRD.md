# Product Requirements Document (PRD): Local Drag-and-Drop Web Collector Extension

| Field | Detail |
| :--- | :--- |
| **Status** | Draft v1.0 (Core MVP Scope) |
| **Product Type** | Browser Extension (Manifest V3 — Chromium primary, Firefox compatible via WXT) |
| **Storage Model** | 100% Local On-Device (IndexedDB + Local Blob Store) |
| **Related Docs** | [Technical Research](./RESEARCH.md) · [Market & Competitive Analysis](./MARKET_COMPETITIVE_ANALYSIS.md) |

---

## 1. Overview & Vision

### 1.1 Problem Statement
Users constantly encounter valuable **images, social media posts, links, videos, and text snippets** while browsing, yet existing options force painful compromises:
- **Browser bookmarks** are text-only, visually flat, and terrible for images or social posts.
- **Cloud curation tools** (Cosmos, Savee, MyMind, Raindrop) impose save caps, recurring subscriptions, or cloud lock-in—and cloud services can shut down.
- **Self-hosted tools** (Karakeep, Linkwarden) require Docker/server setup and often fail on logged-in social sites.
- **Local screenshots/downloads** strip source URLs and create disorganized folders.

### 1.2 Product Vision
Build a **fast, 100% local-first browser extension** where users can **drag and drop** images, social posts, links, videos, and quotes directly from any webpage (or local image files from their OS) into the extension. Everything is **stored locally on the user's device** (preserving actual images and post content against link rot) and **automatically filtered** into clean built-in views (`Images`, `Posts`, `Links`, `Videos`, `Quotes`), while allowing users to **create their own custom categories and optional auto-sorting rules**.

---

## 2. Scope & Explicit Non-Goals

### 2.1 In Scope (Core MVP Functions)
1. **Drag-and-Drop Capture:** Floating Shadow DOM dropzone on webpages + native Side Panel dropzone + Context Menu & Clipboard Paste fallbacks.
2. **True Local Storage:** On-device storage of metadata, full-resolution image binaries, fast WebP thumbnails, and extracted post snapshots with SHA-256 deduplication.
3. **Automatic Classification:** Deterministic offline sorting into built-in content types (`Images`, `Posts`, `Links`, `Videos`, `Quotes`).
4. **User-Defined Categories & Smart Rules:** Users can create custom categories, pin them to the drag-and-drop dock, assign items manually, and optionally attach auto-filter rules.
5. **Library Viewing & Instant Search:** Side Panel quick viewer + Full-Tab Dashboard with adaptive layouts (Masonry for Images, Cards for Posts/Quotes, Compact Cards/List for Links/Videos) and instant local full-text search.
6. **Self-Contained Local Backup & Restore:** One-click Export/Import of a `.zip` archive (`vault.json` + local media files) to protect against browser reset or extension uninstall.

### 2.2 Out of Scope (Explicit Non-Goals)
To keep the product fast, private, and focused, the following are **excluded**:
- **No third-party integrations or app-specific exporters** (no Notion, Obsidian, Readwise, Pocket, Slack, or Discord integrations/importers).
- **No cloud accounts, user authentication, telemetry, or sync servers.**
- **No social features** (no public profiles, discovery feeds, or team collaboration).
- **No external AI APIs or heavy on-device LLM/OCR pipelines** in v1.
- **No full-page offline article reader or PDF document management** in v1.
- **No native mobile app** in v1 (desktop browser focus).

---

## 3. Core User Personas (Summary)

*Detailed market sizing and ICP profiles live in [MARKET_COMPETITIVE_ANALYSIS.md](./MARKET_COMPETITIVE_ANALYSIS.md).*

1. **Visual Collectors & Designers:** Drag images, UI references, and visual inspiration into clean masonry boards with preserved source URLs and 1-click copy-image.
2. **Researchers & Digital Hoarders:** Save X/Reddit/Bluesky posts, links, and highlighted quotes locally so deleted posts and broken links don't erase their research.
3. **Swipe-File Organizers & Creators:** Group mixed assets (images + posts + links) into custom project categories while still being able to filter by type inside each category.

---

## 4. Functional Requirements

### FR-1: Capture & Drag-and-Drop System

| ID | Requirement | Priority |
| :--- | :--- | :--- |
| **FR-1.1** | **Floating Shadow DOM Dropzone:** When a user begins dragging a saveable webpage element (`<img>`, `<a href>`, selected text) or drags an OS image file into the browser viewport, slide in an isolated Shadow DOM dock along the configured screen edge (default: right). | **P0** |
| **FR-1.2** | **Direct-to-Category Drop Targets:** The floating dock displays a primary **"Quick Save (Auto-Sort)"** drop target plus up to **5 user-pinned custom categories** so users can save and file in a single drag gesture. | **P0** |
| **FR-1.3** | **Dropzone Ergonomics & Conflict Prevention:** Use `event.composedPath()` for glitch-free drag-over states; dismiss immediately on `drop`, `dragend`, or `Escape`. Ignore non-saveable internal UI drags (e.g., Kanban cards, sliders) and support a per-domain **"Disable dropzone on this site"** toggle + optional `Alt`/Option hold-to-activate mode. | **P0** |
| **FR-1.4** | **Native Side Panel Drop Target:** The extension Side Panel (`chrome.sidePanel` / Firefox `sidebarAction`) acts as a persistent drop target for both webpage elements and local image files dragged from the OS file manager. Capture live DOM context at `dragstart` (buffered briefly in `chrome.storage.session`) so drops into the Side Panel retain full post/image metadata. | **P0** |
| **FR-1.5** | **Secondary Capture Fallbacks:** Support **Right-Click Context Menu** (*Save Image*, *Save Link*, *Save Post*, *Save Selection*, *Save Current Page*—with submenu of custom categories) and **Clipboard Paste (`Ctrl/Cmd + V`)** inside the Side Panel and Full-Tab Library (for pasted screenshots, URLs, or text). | **P0** |
| **FR-1.6** | **Linked-Image Ambiguity Handling:** When dragging `<a href="..."><img src="..."/></a>` (common on Reddit, X, Pinterest, news grids), extract *both* the highest-resolution image (`srcset`/`currentSrc`) and the enclosing `href`. Store the image locally and attach the `href` as `url` so neither the visual nor the destination is lost. | **P0** |
| **FR-1.7** | **Save Confirmation & Undo Toast:** Immediately display a subtle, auto-dismissing toast on capture showing the detected type badge (e.g., `Saved to Images`), any auto-matched custom category, and quick actions: **Change Category** and **Undo**. | **P0** |
| **FR-1.8** | **Duplicate Detection:** Detect duplicates via SHA-256 media hash (for images) and canonicalized URL (for links/posts/videos). Avoid duplicating binary blobs on disk; inform the user when an identical item already exists and offer to update its category or open the existing item. | **P1** |

---

### FR-2: Automatic Classification & Post Extraction

| ID | Requirement | Priority |
| :--- | :--- | :--- |
| **FR-2.1** | **Deterministic Local Classification Pipeline:** Every captured item is automatically classified offline into one built-in `type` using an ordered waterfall: **(1)** Binary file / `image/*` / `<img>` → `image`; **(2)** Pure selected text with no target URL → `quote`; **(3)** URL & domain registry match for social/forum posts → `post`; **(4)** URL & domain registry match for video platforms → `video`; **(5)** Default web URL → `link`. | **P0** |
| **FR-2.2** | **Built-in Core Filter Set:** Support 5 built-in auto-types: **`Images`**, **`Posts`**, **`Links`**, **`Videos`**, and **`Quotes`**. Users can optionally hide built-in types they don't use from the sidebar navigation (items remain searchable under `All`). | **P0** |
| **FR-2.3** | **Live-DOM Social Post Extraction:** When capturing from supported platforms (**X/Twitter, Reddit, Bluesky, Instagram, Threads, LinkedIn, Hacker News**), walk up from the dragged/clicked DOM node (e.g., `closest('article')`, `shreddit-post`) to extract: platform, author name, `@handle`, post text, publish timestamp, permalink, and attached media image URLs (downloaded locally). | **P0** |
| **FR-2.4** | **Graceful Metadata Fallback:** When dragging a link to a page not currently open (or if a site's DOM changes), fetch lightweight Open Graph / `<title>` / favicon / public oEmbed metadata in the background service worker and degrade gracefully so saving never fails. | **P0** |
| **FR-2.5** | **Quote Deep-Linking:** When saving highlighted text from a webpage, preserve the exact quote text, source page title, source URL, and generate a browser Text Fragment deep link (`url#:~:text=...`) when feasible. | **P1** |
| **FR-2.6** | **Manual Type Override:** Users can manually change an item's type (e.g., switch a linked image from `Image` to `Post` or `Link`) in the detail view. Manual overrides set `typeOverriddenByUser = true` so automatic rules never revert user intent. | **P1** |

---

### FR-3: User-Created Categories & Custom Auto-Filter Rules

| ID | Requirement | Priority |
| :--- | :--- | :--- |
| **FR-3.1** | **Custom Categories CRUD:** Users can create, rename, reorder, and delete custom categories with: `name`, `icon` (emoji or built-in icon), `color` accent, `defaultLayout` (`masonry` / `grid` / `list`), and `pinnedToDropDock` toggle. Deleting a category removes only the category association—never the saved items themselves. | **P0** |
| **FR-3.2** | **Multi-Category Assignment:** An item can belong to zero (`Inbox / Uncategorized`), one, or multiple custom categories. Users can assign/remove categories via drag-and-drop (dock or dashboard), bulk selection, or the item detail panel. | **P0** |
| **FR-3.3** | **User-Defined Auto-Filter Rules (Smart Categories):** Any custom category can optionally define rule conditions (`Match ALL` or `Match ANY`) evaluated automatically at capture time: fields (`type`, `domain`, `url`, `title`, `text`, `platform`) × operators (`equals`, `contains`, `startsWith`, `regex`). | **P1** |
| **FR-3.4** | **Retroactive Rule Application:** When creating or editing a category's auto-filter rules, display a live preview count of existing matching items and offer a one-click **"Apply to existing items"** action. | **P1** |
| **FR-3.5** | **Item Editing & Organization:** Users can edit item `title`, add personal `userNotes`, pin/favorite items, and move items to **Trash** (with Restore + Empty Trash permanently deleting unreferenced media blobs). | **P0** |

---

### FR-4: Local Storage, Media Preservation & Backup

| ID | Requirement | Priority |
| :--- | :--- | :--- |
| **FR-4.1** | **100% Local Storage Engine:** Persist all structured data (`items`, `categories`, `rules`) and binary assets (`blobs`) in browser **IndexedDB** (via Dexie.js). Store lightweight UI preferences and pinned dock category metadata in `chrome.storage.local` for fast content-script access. | **P0** |
| **FR-4.2** | **Separated Metadata & Blob Stores:** Store full-resolution image binaries in a dedicated `blobs` object store keyed by `SHA-256` hash with reference counting (`refCount`), keeping the `items` store fast to scan and query at 10,000+ items. | **P0** |
| **FR-4.3** | **Reliable Local Image Capture Cascade:** Persist remote images locally so expiring CDN links never break: **(1)** Direct `File`/`Blob` if local drag or `data:`/`blob:`; **(2)** Content-script authenticated fetch / `<canvas>` capture for logged-in pages; **(3)** Background service worker `fetch()` with scoped temporary `declarativeNetRequest` `Referer` header adjustment for hotlink-protected domains. | **P0** |
| **FR-4.4** | **Off-Thread WebP Thumbnailing:** Inside the MV3 service worker (or offscreen worker), decode saved images via `createImageBitmap()` and render ~400px-wide thumbnails using `OffscreenCanvas.convertToBlob({ type: 'image/webp', quality: 0.8 })`. Extract natural dimensions (`width`, `height`) and file size. | **P0** |
| **FR-4.5** | **Persistence & Quota Visibility:** Declare `"unlimitedStorage"` permission, request `navigator.storage.persist()` on first run, and show real-time local storage usage (`navigator.storage.estimate()`) and item/media counts in Settings. | **P0** |
| **FR-4.6** | **Self-Contained Local Backup & Restore (ZIP):** Provide one-click **Export Backup (.zip)** bundling `vault.json` (versioned schema of items, categories, rules, settings) + `/media/<hash>.<ext>` (all original local files), plus **Import Backup (.zip)** with safe merge/deduplication so users can back up locally or move between browsers without data loss. | **P0** |

---

### FR-5: Viewing, Filtering & Local Search

| ID | Requirement | Priority |
| :--- | :--- | :--- |
| **FR-5.1** | **Side Panel Interface (`sidepanel.html`):** Always-accessible companion view featuring: top drag-and-drop banner, instant search box, horizontal filter pills (`All`, built-in types, custom categories), compact visual feed/grid, quick copy/open actions, and an **"Open Full Library"** button. | **P0** |
| **FR-5.2** | **Full-Tab Library Dashboard (`dashboard.html`):** Full-screen workspace with: **(a)** Left sidebar listing Smart Views (`All`, `Inbox`, `Pinned`, `Images`, `Posts`, `Links`, `Videos`, `Quotes`, `Trash`) and User Categories (`+ New Category`); **(b)** Top bar with instant search, secondary type filter chips (so users can filter *Images only* inside a custom category!), sort (`Newest`, `Oldest`, `Title`), and layout switcher; **(c)** Virtualized main canvas. | **P0** |
| **FR-5.3** | **Adaptive Card Rendering by Content Type:** Render each item natively to its medium: **Images** → borderless aspect-ratio Masonry grid with hover actions (*Copy Image*, *Open Source*, *Category*); **Posts** → clean social card with platform badge, author/handle, body text, and local media preview; **Links / Videos** → clean preview card or compact list with local favicon, domain, and thumbnail; **Quotes** → clean typography card with source attribution. | **P0** |
| **FR-5.4** | **Item Detail / Lightbox View:** Clicking any item opens a rich modal/drawer displaying full-resolution local media (zoomable for images), full post text & multi-image gallery, editable title & personal notes, category picker, type switcher, metadata (domain, resolution, size, saved date), and quick actions (*Copy Image*, *Download Original*, *Copy URL*, *Open Source*, *Delete*). | **P0** |
| **FR-5.5** | **Instant Offline Full-Text Search:** Integrate a local in-memory search index (**MiniSearch**, persisted in IndexedDB and updated incrementally) supporting prefix search, typo tolerance, and field boosting across `title`, `userNotes`, `postMeta.bodyText`, `quoteMeta.text`, `imageMeta.altText`, `domain`, and `url`. Combines seamlessly with active Type and Category filters. | **P0** |
| **FR-5.6** | **Bulk Actions:** Multi-select items in the Full-Tab Dashboard to bulk-add/move to a category, bulk-pin, or bulk-delete. | **P1** |

---

### FR-6: Settings & Controls

| ID | Requirement | Priority |
| :--- | :--- | :--- |
| **FR-6.1** | **Floating Dropzone Controls:** Global enable/disable toggle, dock edge selector (`Right` / `Left` / `Bottom`), activation mode (`On valid drag` vs. `Hold Alt/Option while dragging`), and editable per-domain blocklist. | **P0** |
| **FR-6.2** | **Built-in Filter Visibility:** Checkboxes allowing users to hide/show individual built-in types in navigation. | **P1** |
| **FR-6.3** | **Appearance & Data Controls:** Theme toggle (`System` / `Light` / `Dark`), Storage Usage monitor, Export/Import ZIP backup controls, and **"Delete All Local Data"** with explicit confirmation. | **P0** |

---

## 5. Core User Flows

### Flow A: Drag-and-Drop Capture from Webpage
```mermaid
flowchart LR
    A["User starts dragging image, link, or text"] --> B["Content script inspects target & ancestor DOM"]
    B --> C{"Site blocklisted?"}
    C -->|Yes| D["Do nothing (native browser drag)"]
    C -->|No| E["Slide in Shadow DOM Dock<br/>(Quick Save + Pinned Categories)"]
    E --> F{"User drops on dock?"}
    F -->|No / Esc| G["Hide dock cleanly"]
    F -->|Yes| H["Send payload + DOM context<br/>to Background Service Worker"]
    H --> I["Classify Type + Evaluate User Rules"]
    H --> J["Fetch Image Locally + WebP Thumbnail + SHA-256"]
    I & J --> K["Save to IndexedDB (Dexie) + Update MiniSearch"]
    K --> L["Show Toast: Saved to [Type/Category] · Undo"]
```

### Flow B: Browsing, Auto-Filtering & Custom Category Management
1. User clicks extension icon → opens **Side Panel** (or clicks **Open Full Library** for full-tab Dashboard).
2. Clicking **`Images`** immediately shows a virtualized borderless masonry grid of all locally saved images (loadable offline).
3. Clicking **`Posts`** shows rich local snapshots of saved X, Reddit, Bluesky, and Instagram posts.
4. User clicks **`+ New Category`** → creates `"UI Inspo"` (icon: 🎨, layout: `Masonry`, pinned to dock: `On`) and optionally adds rule `domain contains "dribbble.com" OR url contains "mobbin"`.
5. Future matching drops route automatically into `"UI Inspo"`, and users can drag any image directly onto the `"UI Inspo"` slot in the floating dock.

---

## 6. Core Data Model (MVP Schema)

```typescript
export type ItemType = 'image' | 'post' | 'link' | 'video' | 'quote';

export interface SavedItem {
  id: string;                        // crypto.randomUUID()
  type: ItemType;
  typeOverriddenByUser?: boolean;

  title: string;
  description?: string;
  userNotes?: string;
  url?: string;                      // Canonical URL / post permalink / link destination
  sourcePageUrl?: string;            // Page where the item was captured
  sourcePageTitle?: string;
  domain?: string;

  categoryIds: string[];             // User-created category IDs
  isPinned: boolean;
  deletedAt?: number | null;         // Non-null when in Trash

  // Local media references (keys in `blobs` store)
  primaryMediaHash?: string;         // Full original image binary
  thumbnailHash?: string;            // ~400px WebP thumbnail
  faviconHash?: string;              // Cached site favicon

  imageMeta?: {
    width: number;
    height: number;
    mimeType: string;
    sizeBytes: number;
    altText?: string;
  };

  postMeta?: {
    platform: 'x' | 'reddit' | 'bluesky' | 'instagram' | 'threads' | 'linkedin' | 'hn' | 'other';
    authorName?: string;
    authorHandle?: string;
    authorAvatarHash?: string;
    bodyText: string;
    publishedAt?: number;
    attachmentHashes: string[];      // Multi-image posts
  };

  videoMeta?: {
    platform: 'youtube' | 'vimeo' | 'tiktok' | 'twitch' | 'loom' | 'other';
    channelName?: string;
    timestampSeconds?: number;
  };

  quoteMeta?: {
    text: string;
    textFragmentUrl?: string;
  };

  createdAt: number;
  updatedAt: number;
}

export interface MediaBlob {
  hash: string;                      // Primary key (SHA-256 hex)
  mimeType: string;
  sizeBytes: number;
  blob: Blob;
  refCount: number;                  // Deleted when refCount reaches 0
  createdAt: number;
}

export interface UserCategory {
  id: string;
  name: string;
  icon: string;
  color: string;
  defaultLayout: 'masonry' | 'grid' | 'list';
  pinnedToDropDock: boolean;
  sortOrder: number;
  rules?: AutoFilterRuleGroup;
  createdAt: number;
}

export interface AutoFilterRuleGroup {
  match: 'all' | 'any';
  conditions: Array<{
    field: 'type' | 'domain' | 'url' | 'title' | 'text' | 'platform';
    operator: 'equals' | 'contains' | 'startsWith' | 'regex';
    value: string;
  }>;
}
```

---

## 7. Non-Functional Requirements (NFRs)

| Category | Requirement & Target |
| :--- | :--- |
| **Performance** | Floating dock reveal `< 50 ms` on `dragstart`; local search latency `< 30 ms` at 10,000 items; smooth 60fps scrolling via grid virtualization (`@tanstack/react-virtual`); strict `URL.revokeObjectURL()` cleanup on component unmount to prevent memory leaks. |
| **Privacy** | **Zero telemetry, zero analytics, zero remote backend.** All saved assets, metadata, and search indexes stay strictly on the user's device. |
| **Security** | Sanitize any captured HTML fragments with **DOMPurify** before rendering in extension pages; always render saved SVGs inside `<img>` tags (never inline `<svg>` or `<object>`) to prevent extension-origin XSS; strict MV3 CSP (`script-src 'self'`). |
| **MV3 Reliability** | Never store unsaved queues or durable state exclusively in service-worker memory (workers suspend after ~30s idle); write immediately to IndexedDB / `chrome.storage.session`. |
| **Compatibility** | Built with **WXT + TypeScript + Vite** targeting Chrome, Edge, Brave, and Arc (MV3) first, with clean manifest abstraction for Firefox (`sidebarAction`). |
| **Permissions** | Request only necessary permissions: `storage`, `unlimitedStorage`, `sidePanel`, `contextMenus`, `declarativeNetRequestWithHostAccess`, and host access (`<all_urls>` or optional opt-in for global drag dock + local image fetching). |

---

## 8. Release Milestones & MVP Acceptance Criteria

### Milestone 1 — Core Foundation & Storage
- [ ] WXT MV3 extension scaffold (Background Worker, Content Script, Side Panel, Dashboard).
- [ ] Dexie.js schema (`items`, `blobs`, `categories`) with `unlimitedStorage` and `navigator.storage.persist()`.
- [ ] Side Panel drag-and-drop works for webpage images, links, selected text, and OS local image files.

### Milestone 2 — Floating Dropzone, Media Engine & Classification
- [ ] Isolated Shadow DOM floating dock appears on valid `dragstart` without CSS bleed across major sites (X, Reddit, GitHub, YouTube, Wikipedia, news sites) and respects per-site blocklist.
- [ ] Remote images download reliably (including hotlink-protected & logged-in sites), generate WebP thumbnails via `OffscreenCanvas`, and deduplicate via SHA-256.
- [ ] Auto-classifier accurately sorts `Images`, `Posts` (with live-DOM extraction for X, Reddit, Bluesky, Instagram, HN), `Links`, `Videos`, and `Quotes`.
- [ ] Context Menu and Clipboard Paste fallbacks work end-to-end.

### Milestone 3 — Viewing, Custom Categories & Auto-Rules
- [ ] Full-Tab Library Dashboard renders adaptive views (virtualized Masonry for Images, Rich Cards for Posts, Clean List/Cards for Links & Videos, Typography Cards for Quotes).
- [ ] Item Detail / Lightbox supports full-res zoom, Copy Image, Copy URL, Open Source, note/title editing, type override, category editing, and Trash/Delete with orphan blob cleanup.
- [ ] Users can create/edit/delete custom categories, pin up to 5 to the floating dock, and attach optional `IF → THEN` auto-filter rules with retroactive apply.

### Milestone 4 — Search, Backup & Release QA
- [ ] MiniSearch instant local search filters accurately across all fields combined with active Type/Category filters.
- [ ] Full ZIP Export & Import cleanly restores all items, categories, rules, and original media binaries into a fresh browser profile.
- [ ] Extension passes memory-leak check (scrolling 1,000+ local images), offline-mode test (all saved images & posts render with network disabled), and MV3 store packaging checks.
