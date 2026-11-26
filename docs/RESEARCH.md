# In-Depth Research: Local-First Drag-and-Drop Web Collector Extension

> **Concept:** A local-first browser extension allowing users to drag and drop images, social posts, links, text snippets, and files directly into the extension. Saved items are persisted locally on the user's device and automatically filtered into structured categories (Images, Posts, Links, Videos, etc.) alongside user-created categories and auto-sorting rules.

---

## 1. Executive Summary & Market Opportunity

Most web-clipping and bookmarking tools force users into an uncomfortable trade-off:

| Trade-off | Existing Reality | Opportunity for This Extension |
| :--- | :--- | :--- |
| **Cloud Lock-In vs. Local Ownership** | Tools like Raindrop.io, MyMind, Cosmos, and Pocket require accounts, sync to proprietary servers, and paywall media uploads or permanent copies. | **100% local-first** storage (IndexedDB + OPFS + optional local folder sync). Zero accounts, zero telemetry, full privacy, works offline. |
| **Desktop Dependency vs. Pure Browser** | Eagle offers exceptional local drag-and-drop and visual organization, but requires a paid desktop app running continuously as a bridge. | **Self-contained browser extension** with instant drag-and-drop, full-tab visual gallery, and native side panel—no desktop daemon required. |
| **Link Rot vs. True Preservation** | Standard bookmarks and simple link savers store only URLs. Social media CDNs (Instagram, X, Discord, TikTok) use expiring signed URLs or delete posts, leaving broken cards. | **Snapshot on capture**: download actual image binaries, generate local WebP thumbnails, and extract post text/author metadata directly from the live DOM at drop time. |
| **Rigid Folders vs. Zero-Organization** | Traditional folders create friction at save time; pure AI/tag tools (MyMind) frustrate users who want explicit categories. | **Dual-layer organization**: automatic zero-config type filtering (`Images`, `Posts`, `Links`, `Videos`, `Quotes`) **plus** user-created categories, collections, tags, and custom auto-filter rules. |

---

## 2. Competitive Landscape & UX Lessons

| Product | Primary Focus | Capture / Drag-and-Drop UX | Organization Model | Storage Model | Key Takeaway / Gap |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Eagle** | Visual/design assets | Floating page dropzone triggered on `dragstart`, `Alt+Right-Click`, batch image picker | Folders, smart folders (rule-based), tags, color filter | Local filesystem (via desktop app) | **Gold standard for drag-to-save UX & smart folders**, but requires desktop app and is weak on links/posts. |
| **Raindrop.io** | Universal bookmarks | Persistent browser sidebar with drag-and-drop into nested collections, context menu | Nested collections + tags + auto type filters (Links, Articles, Images, Video, Document) | Cloud (uploads/permanent copies paywalled) | **Best reference for hybrid auto-type filters + custom collections**, but cloud-only. |
| **MyMind** | "Save everything" visual memory | Drag into popup/app, context menu, zero-friction save | No folders; AI auto-tagging, visual type cards (tweets, products, articles, colors) | Cloud (subscription) | **Best reference for rich per-type card rendering** (posts look like posts, images are borderless). |
| **Cosmos** | Visual moodboarding | Hover save pills on Instagram/X/Pinterest, drag-and-drop | Clusters (collections) + visual masonry | Cloud | **Best reference for social media capture UX**, weak for utility bookmarking/local archiving. |
| **Obsidian Web Clipper** | Knowledge capture | Toolbar click, customizable site templates | Markdown files in local vault | Local filesystem | **Best reference for structured metadata extraction & local plain-file portability**, lacks drag-and-drop gallery UX. |
| **SingleFile / ArchiveBox** | Full-page archival | Click to save standalone HTML | Files / self-hosted | Local | Great anti-link-rot philosophy, too heavy for quick visual collecting. |

---

## 3. Capture & Drag-and-Drop Mechanics

### 3.1 The Browser Reality: Native Drag-and-Drop Limitations

Implementing drag-and-drop *from an arbitrary webpage into a browser extension* involves several subtle browser constraints:

1. **Extension Popup Closes on Drag:** Standard toolbar popups (`action.default_popup`) immediately lose focus and close as soon as the user interacts with the webpage, making them **unusable** as drag-and-drop targets.
2. **Side Panel Cross-Boundary Quirks:**
   - **Chrome / Edge (`chrome.sidePanel`):** Dragging `<img>`, `<a>`, or selected text from a webpage *into* an open Side Panel works natively via HTML5 `DataTransfer`—**only if the Side Panel is already open**.
   - **Firefox (`browser.sidebarAction`):** Cross-origin drops from web pages into `moz-extension://` sidebars can behave inconsistently depending on the dragged payload and security policy.
3. **Social Posts Are Rarely Draggable:** On X/Twitter, Reddit, Instagram, Threads, and TikTok, entire post cards do **not** have `draggable="true"`. Worse, platforms like Instagram overlay transparent `<div>` shields over images to block native image dragging.

### 3.2 Recommended Capture Architecture: Hybrid 3-Surface Model

To make drag-and-drop feel magical everywhere while covering edge cases cleanly:

```mermaid
flowchart LR
    subgraph Webpage["Active Webpage"]
        A["Drag img / link / text"] --> B["Content Script: dragstart listener"]
        B --> C["Extract live DOM context<br/>(post card, alt, OG tags)"]
        B --> D["Reveal Floating Shadow DOM Dock"]
        E["Right-Click / Hover Pill / Shortcut"] --> C
    end

    subgraph Extension["Extension Context (MV3)"]
        D -->|Drop on Quick Save or Category| F["Background Service Worker"]
        C -->|Payload + Context| F
        G["Native Side Panel<br/>(direct drop + OS file drop)"] --> F
        F --> H["Classifier & Rule Engine"]
        F --> I["Media Fetcher & OffscreenCanvas<br/>Thumbnailer"]
        H --> J[("IndexedDB (Dexie)<br/>Metadata & Search Index")]
        I --> K[("OPFS / Blob Store<br/>Full Media & Thumbnails")]
    end
```

#### Surface 1: Floating Shadow DOM Dropzone (Primary "Always-Ready" UX)
Inspired by Eagle and macOS Dropover:
- **Trigger:** Content script listens to `window` `dragstart` (and optionally `dragenter` for OS files dragged over the browser).
- **Isolation:** Mounts a single host element using an isolated **Shadow DOM** (`attachShadow({ mode: 'open' })` or WXT's `createShadowRootUi`) so host page CSS never leaks into the dock and vice versa.
- **Smart Drop Targets:** Slides in discreetly from the screen edge (configurable: right/left/bottom) showing:
  - A primary **"Drop to Save (Auto-Sort)"** zone.
  - Up to 4–6 **pinned user categories** so power users can drag an image straight into *"UI Inspo"* or *"Recipes"* in one gesture.
- **Technical Safeguards:**
  - Use `event.composedPath()` to accurately track drag entry/leave across the Shadow DOM boundary without flickering.
  - Keep container `pointer-events: none` until drag starts, enabling `pointer-events: auto` only on active drop targets.
  - Always clean up on `dragend`, `drop`, and `Escape` key.
  - **Conflict Prevention (Crucial):** Do *not* activate when users drag UI elements inside web apps like Trello, Linear, Notion, Figma, Jira, or Google Drive! Filter `dragstart` so the dock only appears for genuine saveable payloads (`<img>`, `<a href>`, text selection, or external OS files), allow dragging past a minimum movement threshold (e.g., 40px or holding a modifier key like `Alt`/Option), and provide a one-click **"Disable dropzone on this site"** blocklist.

#### Surface 2: Native Side Panel / Sidebar (`chrome.sidePanel` / `browser.sidebarAction`)
- Serves as both a **live drop target** (for webpage elements AND local files dragged from OS Finder/Explorer) and an **in-context viewer** while browsing.
- When a user drags from the page *into* the Side Panel, the content script can still attach rich DOM context captured at `dragstart` (storing the last dragged node's context in `chrome.storage.session` for ~5 seconds so the Side Panel can merge it with the `drop` event!). That solves the biggest limitation of raw `DataTransfer`: knowing *which social post* a dragged link or image belonged to.

#### Surface 3: Fallbacks for Non-Draggable Elements (Essential for "Posts")
- **Context Menu (`chrome.contextMenus`):** Right-click on any image, link, text selection, or page -> *"Save to [Extension]"* (with submenu of user categories).
- **Post-Aware Quick Save Button (Optional/Toggleable):** On major social sites (X, Reddit, Bluesky, Instagram, Threads, YouTube), optionally inject a lightweight save icon or detect right-click inside an `<article>` post container to capture the **entire post** (text + author + timestamp + all attached images).
- **Clipboard Paste (`Ctrl/Cmd + V`):** When Side Panel or Full Dashboard is focused, pasting an image screenshot, copied URL, or text saves it immediately.
- **Address Bar / Tab Drag:** Dragging the lock icon/URL from the browser address bar into the Side Panel or Dashboard saves the current page/article/post.

### 3.3 Dissecting `DataTransfer` Payloads & Edge Cases

When a user drops something from a webpage, `event.dataTransfer` varies significantly by element type:

| What User Dragged | `DataTransfer` Contents | Hidden Gotcha / Edge Case | Recommended Handling |
| :--- | :--- | :--- | :--- |
| **Plain `<img>`** | `text/uri-list` (img `src`), `text/html` (`<img src="..." alt="...">`) | `src` may be a low-res thumbnail while `srcset` or `data-src` has the high-res original; or `src` is a `blob:`/`data:` URL. | Inspect actual `<img>` node in content script on `dragstart` to grab highest-res `srcset` / `currentSrc` + `alt` + `naturalWidth/Height`. |
| **Linked Image (`<a href><img/></a>`)** | `text/uri-list` = `<a href>`, `text/html` = `<a href><img src></a>` | **Very common** on Reddit, Pinterest, X, Google Images, news sites! Is the user saving the *image* or the *link*? | Parse `text/html` to extract **both** the image URL and the target link. Classify as `Image` if the `<a>` points to an image/media viewer or lightbox, or save as `Image` with `sourceUrl` = `<a href>` (plus allow 1-click "Switch to Link/Post" if ambiguous). |
| **Hyperlink (`<a>`)** | `text/uri-list` (URL), `text/plain` (URL), `text/html` (`<a href>anchor text</a>`) | Might actually be a social post permalink (e.g., `x.com/user/status/123` or `reddit.com/r/.../comments/...`) or a video link. | Run URL & DOM classifier: if it matches a post/video pattern (or sits inside a social `<article>`), capture it as a `Post` or `Video` instead of a generic `Link`. |
| **Selected Text** | `text/plain`, `text/html` | Loses source attribution if saved naively. | Save as `Quote / Note` with `sourceUrl`, `pageTitle`, and a Chrome **Text Fragment URL** (`url#:~:text=...`) so clicking it later jumps straight back to the highlighted sentence! |
| **Local OS File** | `dataTransfer.files` (`FileList`) | `text/uri-list` is empty; `File` has raw bytes + MIME type. | Read binary directly into local storage (no network fetch needed). Classify by MIME (`image/*` -> Images, `application/pdf` -> Documents, etc.). |
| **CSS `background-image`** | Often **not draggable** natively | Used heavily by Instagram, Unsplash previews, and modern card grids. | Support via Context Menu / `Alt+Click` inspect using `getComputedStyle(el).backgroundImage`. |

---

## 4. Automatic Classification & User-Defined Categories

The user specifically noted:
> *"When viewing the saved things, it's automatically filtered into Images, links, etc (to be decided, can be user decision to create one as well)."*

### 4.1 Recommended Two-Layer Organization Model

To give users **zero-effort automatic organization** *without* boxing them in, separate **Content Type** (what it *is*) from **Categories / Collections** (how the user *groups* it):

#### Layer 1: Built-in Smart Types (Automatic, Always Available)
Every saved item is automatically assigned one primary `itemType`:

| Built-in Filter | What Goes Here | Key Extracted Metadata | Ideal View Layout |
| :--- | :--- | :--- | :--- |
| **Images** | Photos, illustrations, memes, GIFs, SVGs, screenshots, dragged local image files | Local full blob, WebP thumbnail, dimensions (`w × h`), file size, format, dominant color palette (hex), `alt` text, source page URL | Borderless Masonry Grid |
| **Posts** | Social media & forum posts (X/Twitter, Reddit, Bluesky, Threads, Instagram, LinkedIn, Mastodon, Hacker News) | Platform ID, author name & handle, avatar thumbnail, post body text, timestamp, attached local image(s), permalink | Rich Social Card Feed / Masonry |
| **Links** | General websites, tools, SaaS apps, repositories, landing pages, products | Title, canonical URL, domain, favicon (local blob), OG description, OG preview image (local thumbnail) | Compact List or Preview Cards |
| **Articles** *(optional or merged with Links)* | Long-form reads (Medium, Substack, blogs, Wikipedia, docs, `og:type="article"`) | Same as Link + author, reading time, optional offline Reader text (`@mozilla/readability`) | Reading List |
| **Videos** *(recommended built-in)* | YouTube, Vimeo, TikTok, Twitch, Loom, `.mp4`/`.webm` links | Thumbnail (local blob), channel/author, duration, timestamp (`?t=`), embed URL | 16:9 Media Grid |
| **Quotes / Notes** | Dragged text selections or manual notes | Highlighted text, rich HTML excerpt, source URL + `#:~:text=` deep link, page title | Typography Card Grid |
| **Files / PDFs** *(Phase 2)* | Dragged local PDFs, audio, Markdown, or `.pdf` web links | File blob, filename, MIME type, size, page count | File List / Grid |

> **Design Note:** Start MVP with **5 core built-in filters** (`All`, `Images`, `Posts`, `Links`, `Videos`, `Notes/Quotes` — or fold Articles into Links initially and let users toggle built-in tabs on/off in settings).

#### Layer 2: User-Created Categories + Optional Auto-Filter Rules
Users shouldn't just get static folders—they should be able to create **their own categories that also filter automatically**:

1. **Manual Collections / Custom Categories:**
   - User creates e.g. *"UI Inspiration"*, *"Apartment Hunt"*, *"Recipes"*, *"Work Research"* with custom emoji/icon, color, and default view mode (Masonry / Grid / List).
   - Users can assign items by dragging directly onto the category in the floating dock/sidebar, or bulk-moving later.
   - An item can belong to one or multiple custom categories (or keep categories as primary buckets + **Tags** for many-to-many cross-cutting labels).
2. **User-Defined Smart Categories (Auto-Filter Rules):**
   - Users can optionally attach **IF → THEN rules** to any custom category so newly dropped items automatically flow into it!
   - Example rules:
     - `Domain contains "github.com"` → Auto-add to **"Dev Tools"**
     - `URL contains "reddit.com/r/malelivingspace" OR domain is "pinterest.com"` → Auto-add to **"Interior Design"**
     - `Type is "Image" AND Source Page Title contains "typography"` → Auto-add to **"Fonts & Type"**
     - `Type is "Post" AND Text contains "#ai"` → Auto-add to **"AI Reading"**
   - **Bonus UX:** Rules can run retroactively ("Apply rule to existing 42 matching items?").

### 4.2 Fast, Deterministic Offline Classification Pipeline

All classification runs **100% locally in milliseconds** without requiring paid external AI APIs:

```mermaid
flowchart TD
    A["Incoming Drop Payload"] --> B{"1. Binary File or<br/>Image MIME / <img>?"}
    B -->|Yes, pure image| C["Type: IMAGE"]
    B -->|Yes, PDF/Doc| D["Type: FILE"]
    B -->|No| E{"2. Pure Text<br/>(no URL)?"}
    E -->|Yes| F["Type: QUOTE / NOTE"]
    E -->|No, has URL| G{"3. Domain & URL<br/>Pattern Registry"}
    G -->|X, Reddit, Bluesky,<br/>Instagram, Threads,<br/>Mastodon, LinkedIn, HN| H["Type: POST<br/>(Run Site Extractor)"]
    G -->|YouTube, Vimeo,<br/>TikTok, Twitch, Loom| I["Type: VIDEO"]
    G -->|Image file extension<br/>.png/.jpg/.webp/.gif| C
    G -->|Other URL| J{"4. DOM / OpenGraph<br/>Metadata Check"}
    J -->|og:type = article<br/>or Readability score high| K["Type: ARTICLE / LINK"]
    J -->|Default| L["Type: LINK"]

    C & D & F & H & I & K & L --> M["5. Evaluate User Auto-Filter Rules"]
    M --> N["Assign Matching Custom Categories & Auto-Tags"]
```

#### Capturing Rich "Posts" Without API Keys or Scraping Blocks
Modern social platforms (X, Instagram, LinkedIn, Reddit) aggressively block headless/background `fetch()` calls behind logins and anti-bot checks. **The browser extension has a massive superpower here:** the user is *already logged in and viewing the rendered DOM*!

- **Strategy:** When a drag or capture happens *on* a social platform, a lightweight **Site Adapter** inside the content script walks up from the dragged element (`el.closest('article')` on X/Instagram/Threads/Bluesky, `shreddit-post` on Reddit, `ytd-watch-flexy` on YouTube) and extracts:
  - Author display name, `@handle`, avatar URL
  - Clean post text content
  - Post permalink & publish timestamp
  - All media image URLs attached to that post
- **Fallback (when dragging a social link from *another* site, e.g., a tweet link inside a blog post):**
  - Use public oEmbed endpoints where available (Reddit JSON `.json`, YouTube oEmbed, Bluesky public API `app.bsky.feed.getPostThread`, X `publish.twitter.com/oembed`, Vimeo oEmbed) + Open Graph meta tag fallback.
- **Maintenance:** Keep site adapters modular (`adapters/x.ts`, `adapters/reddit.ts`, `adapters/instagram.ts`, `adapters/bluesky.ts`, `adapters/youtube.ts`) with graceful fallback to generic OG/DOM metadata whenever a platform changes its DOM classes.

*(Optional V2 Enhancement: Local on-device AI via Chrome's Built-in AI `Prompt API` or `Transformers.js` WASM/WebGPU for local image OCR and auto-tagging—strictly opt-in so the core extension remains fast and tiny).*

---

## 5. Local Storage Architecture, Media Preservation & Data Safety

### 5.1 Storage Backend Comparison (Manifest V3)

| Storage API | Quota Limit | Supported Data | Accessible in Service Worker? | Best Role in This Extension |
| :--- | :--- | :--- | :--- | :--- |
| **`chrome.storage.local`** | 10 MB default (unlimited with `unlimitedStorage`), ~120 writes/min throttle | JSON only (images require Base64 = +33% bloat) | Yes (plus direct content script access) | **Settings, user preferences, lightweight sync flags, quick-dock pinned category IDs** |
| **IndexedDB** *(via Dexie.js)* | Dynamic (~60% free disk; protected with `unlimitedStorage`) | Structured Clone: Objects, Indexes, `Blob`, `ArrayBuffer`, `FileSystemHandle` | Yes (and in Side Panel / Dashboard / Offscreen) | **Primary database**: item metadata, categories, auto-filter rules, tags, search index, and fast WebP thumbnails (and full blobs in MVP) |
| **OPFS** *(Origin Private File System)* | Shares large origin quota | Raw binary streams & files | Yes (async handles; sync handles in Dedicated Workers) | **High-scale binary vault** (Phase 2 or default for full-res originals/PDFs): faster I/O, lower memory pressure, content-addressed files (`/media/<sha256>.webp`) |
| **File System Access API** *(User Folder)* | User's actual disk | Real files on user's OS filesystem | No (requires extension page / Offscreen + user gesture for permission re-grant) | **Optional Local Folder Backup / Mirror** (protects against browser uninstall & enables DIY iCloud/Dropbox/Syncthing sync) |

### 5.2 Recommended Storage Design

- **MVP (Clean, Fast, Cross-Browser Chrome + Firefox):**
  - **Dexie.js (IndexedDB)** with **two separate object stores**:
    1. `items` (lightweight JSON metadata + small ~15–40 KB WebP thumbnail blob or blob reference — keeps queries and list loads instantaneous).
    2. `blobs` (keyed by SHA-256 content hash — stores full-resolution original images/files separately so listing 5,000 items never loads 5,000 full-res images into RAM!).
  - **`chrome.storage.local`** for settings, theme, site blocklist, and pinned dock categories (so content scripts can read dock categories instantly without querying IndexedDB).
- **Scale-Up (V1.5 / Heavy Media Users):**
  - Move the `blobs` store to **OPFS** for streaming reads/writes and zero IndexedDB transaction bloat when storing gigabytes of high-res assets or GIFs.

### 5.3 Reliable Image Downloading, Hotlink Bypass & Thumbnailing (MV3)

Downloading remote images in Manifest V3 has three real-world traps—here is the exact waterfall to solve all of them:

1. **Direct Binary (Local Drag / `data:` / `blob:`):** Already have bytes—store directly.
2. **Content-Script Authenticated Fetch (Best for Logged-In Sites):**
   - Sites like private Slack/Discord, Instagram, X, or Patreon require session cookies or specific origin headers.
   - Because the content script runs on the page's origin, fetching same-origin/credentialed images or drawing a CORS-permitted `<img>` to `<canvas>` works seamlessly, then transferring the `ArrayBuffer` (or `Blob` via IndexedDB/port) to the extension.
3. **Background Service Worker `fetch()` + Dynamic `Referer` Spoofing:**
   - For cross-origin CDNs (Pixiv, Reddit `i.redd.it`, Weibo, etc.) that return `403 Forbidden` when `Referer` is missing or `chrome-extension://`:
   - Background service worker (with host permissions) temporarily registers a scoped `chrome.declarativeNetRequest.updateDynamicRules` rule setting `Referer: <sourcePageOrigin>`, fetches the image `Blob`, and immediately removes the rule.
4. **Off-Thread Thumbnailing & Color Extraction (No DOM in Service Worker):**
   - MV3 Service Workers do not have `document` or `<img>`.
   - Use `createImageBitmap(blob)` + `OffscreenCanvas`:
     - Resize to ~400px max width preserving aspect ratio.
     - Encode thumbnail via `canvas.convertToBlob({ type: 'image/webp', quality: 0.8 })` (~10–35 KB per image!).
     - Simultaneously sample a tiny 32×32 canvas downscale to extract **3–5 dominant hex colors** (for color-based image filtering like Eagle/MyMind!).
5. **Deduplication:**
   - Hash every media blob with `crypto.subtle.digest('SHA-256', arrayBuffer)`. If the exact image was already saved, reuse the existing `blobHash` instead of storing duplicate megabytes—and optionally show a toast *"Already saved — updated timestamp / added to category"*.

### 5.4 Data Persistence & Anti-Data-Loss Strategy (Critical!)

> [!WARNING]
> **Biggest Risk of Local-Only Extensions:** Uninstalling a browser extension (or clearing site/extension storage in browser settings) **permanently deletes** its IndexedDB, OPFS, and `chrome.storage.local` data without warning.

Every local-first extension MUST build in strong durability guarantees from day one:

1. **Eviction Protection:**
   - Declare `"unlimitedStorage"` in `manifest.json`.
   - Call `await navigator.storage.persist()` on first launch and display storage usage (`navigator.storage.estimate()`) in Settings.
2. **Portable Full Backup (ZIP Export & Import):**
   - Use `fflate` (tiny, ultra-fast streaming ZIP library) to export a complete portable archive:
     - `vault.json` (items, categories, rules, tags, schema version)
     - `media/<hash>.<ext>` (all original saved images/files)
   - Support lossless re-import with hash-based deduplication (merge mode or replace mode).
   - Also support **Markdown + Assets export** (Obsidian-friendly) and **Netscape HTML Bookmarks export** so users never feel locked in.
3. **Optional Local Folder Auto-Backup (File System Access API — Chromium):**
   - Let users optionally connect a real local folder via `window.showDirectoryPicker({ mode: 'readwrite' })` and persist the `FileSystemDirectoryHandle` in IndexedDB.
   - Mirror new saves / periodic snapshots into real files on disk (`MyVault/Images/`, `MyVault/Posts/`, `MyVault/metadata.json`).
   - *UX caveat to handle cleanly:* Browser restarts reset folder write permissions until a user click calls `dirHandle.requestPermission()`. Show a subtle, non-intrusive **"Resume Folder Sync"** pill in the Side Panel/Dashboard header whenever permission needs one-click re-authorization.
   - *Bonus:* Users who point this folder at iCloud Drive, Dropbox, OneDrive, or Syncthing get **free, private, cross-device backup** without you operating any cloud infrastructure!

---

## 6. Proposed Data Model (TypeScript Schema)

```typescript
export type BuiltInItemType =
  | 'image'
  | 'post'
  | 'link'
  | 'article'
  | 'video'
  | 'quote'
  | 'file';

export interface SavedItem {
  id: string;                      // ULID or crypto.randomUUID()
  type: BuiltInItemType;           // Auto-classified base type
  typeOverriddenByUser?: boolean;  // Prevents re-classifier from overwriting manual changes

  // Core display fields
  title: string;
  description?: string;
  userNotes?: string;              // Personal annotations added by user
  url?: string;                    // Canonical link / post permalink / image source link
  sourcePageUrl?: string;          // Page where the user dragged the item from
  sourcePageTitle?: string;
  domain?: string;                 // Extracted hostname (e.g., "reddit.com")

  // Organization
  categoryIds: string[];           // User-created custom categories/collections
  tags: string[];                  // Freeform tags (normalized lowercase)
  isPinned: boolean;
  isArchived: boolean;

  // Local media references (stored in `blobs` store / OPFS)
  primaryMediaHash?: string;       // SHA-256 key of full original file/image
  thumbnailHash?: string;          // SHA-256 key of ~400px WebP thumbnail
  faviconHash?: string;            // Local cached site favicon

  // Type-specific structured payloads
  imageMeta?: {
    width: number;
    height: number;
    mimeType: string;
    sizeBytes: number;
    altText?: string;
    dominantColors?: string[];     // Top 3-5 hex colors for color filtering
  };

  postMeta?: {
    platform: 'x' | 'reddit' | 'bluesky' | 'instagram' | 'threads' | 'linkedin' | 'mastodon' | 'hn' | 'other';
    authorName?: string;
    authorHandle?: string;
    authorAvatarHash?: string;
    bodyText: string;
    bodyHtmlSanitized?: string;
    publishedAt?: number;
    attachmentHashes: string[];    // Multiple local images attached to a single post
  };

  videoMeta?: {
    platform: 'youtube' | 'vimeo' | 'tiktok' | 'twitch' | 'loom' | 'other';
    channelName?: string;
    durationSeconds?: number;
    timestampSeconds?: number;
  };

  quoteMeta?: {
    text: string;
    textFragmentUrl?: string;      // Deep link back to exact highlight on source page
  };

  // Timestamps
  createdAt: number;
  updatedAt: number;
}

export interface MediaBlobRecord {
  hash: string;                    // Primary key: SHA-256 hex
  mimeType: string;
  sizeBytes: number;
  blob: Blob;                      // Raw binary (or OPFS file path in Phase 2)
  refCount: number;                // Garbage-collect when refCount reaches 0
  createdAt: number;
}

export interface UserCategory {
  id: string;
  name: string;
  icon: string;                    // Emoji or Lucide icon name
  color: string;                   // Accent token
  defaultLayout: 'masonry' | 'grid' | 'list';
  pinnedToDropDock: boolean;       // Appears as direct target in floating dropzone
  sortOrder: number;
  rules?: AutoFilterRuleGroup;     // Optional auto-sorting rules!
  createdAt: number;
}

export interface AutoFilterRuleGroup {
  match: 'all' | 'any';            // AND / OR
  conditions: Array<{
    field: 'type' | 'domain' | 'url' | 'title' | 'text' | 'platform' | 'tag';
    operator: 'equals' | 'contains' | 'startsWith' | 'regex';
    value: string;
  }>;
}
```

---

## 7. Viewing, Filtering & Local Search UX

### 7.1 Dual Viewing Interfaces

1. **Side Panel (`sidepanel.html`) — "Capture & Quick Recall"**
   - Compact single/two-column view alongside active browsing.
   - Top horizontal filter pills: `All` | `Images` | `Posts` | `Links` | `Videos` | `Quotes` | `+ Custom Categories`.
   - Instant search bar + drag-and-drop dropzone banner at the top.
   - Button to **"Expand to Full Library"** (opens the full-tab dashboard).
2. **Full-Tab Library Dashboard (`dashboard.html`) — "Visual Workspace"**
   - Left Sidebar:
     - **Smart Views (Built-in):** All Items, Inbox (Uncategorized), Pinned, Images, Posts, Links, Videos, Quotes.
     - **My Categories (User-created):** Custom collections & smart rule buckets with item counts + `+ New Category` modal.
     - **Tags & Domains:** Collapsible quick filters.
     - **Storage Meter & Backup Status** at bottom left.
   - Main Canvas (Adaptive by active filter):
     - **Images view:** Virtualized variable-height masonry grid, hover quick-actions (*Copy Image*, *Open Original*, *Download*, *Move Category*), full-screen lightbox with zoom, color swatches, dimensions, and notes panel.
     - **Posts view:** Clean social-card masonry preserving author info, platform badge, formatted text, and local embedded images—readable even if the original tweet/post is deleted.
     - **Links / Articles view:** Clean list or rich card view with local favicon, domain pill, OG thumbnail, and quick open/copy.
   - **Memory Management:** Always virtualize grids (`@tanstack/react-virtual`) and strictly revoke `URL.createObjectURL(blob)` when cards unmount so scrolling through thousands of local images doesn't leak browser memory.

### 7.2 Instant Local Full-Text & Faceted Search

- **Recommended Search Engine:** **MiniSearch** (~7 KB gzipped, zero dependencies).
  - Supports prefix search (instant search-as-you-type), fuzzy typo tolerance, and field boosting (`title^3`, `tags^2.5`, `userNotes^2`, `postMeta.bodyText^1.5`, `domain^1.5`, `imageMeta.altText`).
  - Handles 10,000–50,000 items in a few milliseconds in memory.
  - Serialize and persist the index snapshot to IndexedDB so startup is near-instant, updating incrementally on every save/edit/delete.
- **Alternative if scaling to >100k items or adding local semantic/AI search later:** **Orama** (supports both full-text + local vector embeddings) or **SQLite (`wa-sqlite` + OPFS + FTS5)**.
- **Faceted Filters:** Combine text search with `Type`, `Custom Category`, `Tags`, `Domain`, `Date Added`, and `Dominant Color` (for images).

---

## 8. Cross-Browser Compatibility, Permissions & Security

### 8.1 Recommended Extension Framework: **WXT**

| Framework | Cross-Browser Side Panel (`sidePanel` + `sidebarAction`) | MV3 + Vite + TS | Shadow DOM UI Helper | Maintenance / Ecosystem (2026) |
| :--- | :--- | :--- | :--- | :--- |
| **WXT** *(Recommended)* | Native unified abstraction out of the box | Yes (Vite-native, fast HMR) | Built-in `createShadowRootUi` | Actively maintained, modern standard |
| **Plasmo** | Chrome-first; Firefox sidebar needs manual overrides | Parcel-based | Built-in CSUI | Slower updates, heavier abstraction |
| **CRXJS** | Manual manifest handling | Vite | Manual | Lighter, less cross-browser automation |

### 8.2 Permissions & Chrome Web Store / Firefox AMO Review Strategy

Broad permissions like `<all_urls>` trigger manual review and higher rejection risk on the Chrome Web Store unless properly architected and justified.

**Manifest Permissions Needed:**
- `storage`, `unlimitedStorage` — local settings + large IndexedDB/OPFS storage.
- `sidePanel` (Chrome) / `sidebar_action` (Firefox) — persistent sidebar UI.
- `contextMenus` — right-click save fallbacks.
- `declarativeNetRequest` — only if doing dynamic `Referer` header fixes for hotlink-protected image downloads (note: `declarativeNetRequestWithHostAccess` avoids broad network-blocking warnings!).
- **Host Access Strategy (Two Options):**
  - **Option A (Frictionless Drag-Anywhere — Recommended for Core Product):** Request `<all_urls>` (or `http://*/*`, `https://*/*`) for content-script `dragstart` detection and cross-origin image fetching. **To pass CWS review cleanly:**
    - Publish a crystal-clear Privacy Policy stating **100% local storage, zero external servers, zero analytics, zero tracking**.
    - Declare single-purpose description ("Drag-and-drop local visual bookmarking and media organizer").
    - Include a step-by-step reviewer test note and screencast demonstrating drag-and-drop saving on multiple sites.
  - **Option B (Least-Privilege / Zero-Warning Install):** Use `activeTab` + `optional_host_permissions: ["<all_urls>"]`. Out of the box, Context Menu + Side Panel drag works with minimal warnings; during onboarding, offer a one-click **"Enable Drag-to-Save Floating Dock & Full Local Image Archiving"** toggle that calls `chrome.permissions.request({ origins: ['<all_urls>'] })`. *This dramatically lowers install friction and CWS review risk.*

### 8.3 Security & Hygiene Essentials

- **Sanitize All Captured HTML:** Never render raw `text/html` from `DataTransfer` or scraped post HTML inside extension pages (`chrome-extension://`). Extension-origin XSS grants full access to extension APIs and all saved data. Always sanitize with **DOMPurify** (or store plain text + structured tokens and render via safe React/Svelte components).
- **Safe Image Rendering:** SVGs dragged from the web can contain inline `<script>` tags! Always render saved SVGs inside `<img src={objectUrl}>` (which disables scripts in browsers), never via `<object>` or inline `innerHTML`.
- **Service Worker Ephemerality (MV3):** MV3 service workers terminate after ~30 seconds of inactivity. Never hold unsaved items or in-progress queues only in global JS variables; persist state immediately to IndexedDB / `chrome.storage.session`.

---

## 9. Recommended Tech Stack & Phased Roadmap

### 9.1 Recommended Stack

| Layer | Technology | Why |
| :--- | :--- | :--- |
| **Extension Framework** | **WXT** (TypeScript + Vite) | Unified Chrome MV3 + Firefox builds, `createShadowRootUi`, great DX |
| **UI Framework** | **React 19** (or **Svelte 5**) + **Tailwind CSS v4** | Fast UI iteration, great virtualization & component libraries (shadcn/ui or Radix) |
| **Local Database** | **Dexie.js** (IndexedDB) + `dexie-react-hooks` | Reactive `useLiveQuery`, compound indexes, clean migrations, native `Blob` support |
| **Local Search** | **MiniSearch** | Tiny (~7 KB), fuzzy + prefix matching, field boosting, serializable |
| **Virtualization** | **@tanstack/react-virtual** (or `masonic` / custom masonry virtualizer) | Smooth 60fps scrolling with thousands of saved images |
| **Export / Archive** | **fflate** | Fast, zero-dependency ZIP creation/extraction in browser |
| **Sanitization & Parsing** | **DOMPurify**, **@mozilla/readability** (optional for articles) | Prevents extension-origin XSS; clean offline article text |

### 9.2 Phased Implementation Roadmap

#### Phase 1 — Solid MVP (Core Loop)
- WXT + TypeScript + Dexie.js (`items` + `blobs` stores) + `unlimitedStorage`.
- **Two capture methods:** Floating Shadow DOM dropzone on `dragstart` + Native Side Panel dropzone (+ Context Menu fallback + OS local file drop).
- **Local image preservation:** Fetch image blob, generate WebP thumbnail via `OffscreenCanvas`, SHA-256 deduplication.
- **Auto-classification (5 built-in types):** `Images`, `Posts` (URL + basic DOM extractor for X, Reddit, Bluesky, Instagram), `Links`, `Videos` (YouTube/Vimeo/TikTok), `Quotes`.
- **User-created categories:** Create/edit/delete custom categories with icon/color, assign items manually, pin favorites to the floating dropzone.
- **Views:** Side Panel quick view + Full-Tab Library Dashboard with adaptive Masonry (Images) / Card (Posts) / List (Links) views + MiniSearch instant search.
- **Backup:** One-click ZIP Export & Import.

#### Phase 2 — Smart Organization & Durability
- **User-defined Auto-Filter Rules** (IF domain/URL/type/keyword matches → auto-route to custom category & tag) + retroactive apply.
- **Tags** + **Dominant Color Filter** for Images + Lightbox viewer with notes/editing.
- **Site Adapters v2:** Rich multi-image post capture for X, Reddit, Instagram, Threads, Bluesky, LinkedIn, Hacker News.
- **Per-site Floating Dock toggle/blocklist** + drag sensitivity settings.
- **Optional Local Folder Sync** via File System Access API (`showDirectoryPicker`) + Markdown/Obsidian export.

#### Phase 3 — Power Features (Optional)
- **OPFS binary backend** migration for multi-GB libraries.
- **Offline Article Reader** (`@mozilla/readability` snapshot).
- **PDF & File support** with local preview thumbnails.
- **Optional On-Device AI (Zero-Cloud):** Local OCR on saved screenshots/memes (so text inside images is searchable!) and local semantic auto-tagging via WebGPU/WASM (`Transformers.js` or Chrome Built-in AI).

---

## 10. Open Product Decisions to Finalize Before Building

1. **Primary Capture UX:** Should the **Floating Shadow DOM dropzone** appear automatically whenever dragging an image/link on any webpage (with per-site blocklist), or should it require holding a modifier key / dragging toward the screen edge / opening the Side Panel?
2. **Built-in Filter Set:** Which built-in automatic filters do you want on Day 1? (Recommended default: `All`, `Images`, `Posts`, `Links`, `Videos`, `Quotes`—with option to hide unused ones).
3. **Custom Categories vs. Tags:** Should custom categories work as:
   - **Smart Folders / Collections** (items can belong to one or multiple, optionally populated by user-defined auto-rules), **plus** freeform tags?
4. **Target Browsers:** Chrome/Chromium-first (Chrome, Edge, Brave, Arc) or simultaneous Chrome + Firefox from MVP?
5. **Local Backup Expectations:** Is manual ZIP Export/Import enough for MVP, or should **Live Local Folder Sync** (File System Access API) be prioritized early?
