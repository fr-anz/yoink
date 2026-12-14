<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/signature-dark.svg">
  <img src="docs/brand/signature.svg" alt="yoink!" width="440">
</picture>

### A place for the good bits.

Collect images, posts, links, videos and text as you browse.<br>
Drag it to the dock, and yoink! keeps it on your device, sorted.

[![Firefox Add-ons](https://img.shields.io/amo/v/yoink-visual-bookmarks?label=firefox%20add-ons&color=ff7139&style=flat-square)](https://addons.mozilla.org/en-US/firefox/addon/yoink-visual-bookmarks/)
[![License: MIT](https://img.shields.io/badge/license-MIT-91cd45?style=flat-square)](LICENSE)
[![Manifest V3](https://img.shields.io/badge/manifest-V3-ffcf69?style=flat-square)](#install)
[![Chrome · Edge · Brave · Firefox](https://img.shields.io/badge/Chrome%20·%20Edge%20·%20Brave%20·%20Firefox-supported-e77987?style=flat-square)](#install)
[![Local-first](https://img.shields.io/badge/data-stays%20on%20your%20device-244732?style=flat-square)](#privacy)

[Features](#features) · [Install](#install) · [Development](#development) · [Contributing](#contributing) · [License](#license)

<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/dark.webp">
  <img src="docs/screenshots/dashboard.webp" alt="The yoink! dashboard: a masonry library of saved photos, a video, a link, a post and a quote, with collections in the sidebar" width="880">
</picture>

</div>

<br>

## Why yoink!

Bookmarks are flat lists of text. Cloud boards cap your saves, charge a subscription or shut down. Screenshots lose the link they came from.

yoink! saves the thing itself (the full image, the text of the post, the page's title and preview) together with where it came from, in your browser's own storage. **No account. No cloud. No telemetry.**

## Features

<table>
<tr>
<td width="50%" valign="top">

#### 🫳 Drag and drop from any page

A small dock waits at the edge of every page. Drop images, links, selected text or files from your computer onto it. Right-click and paste work too.

<img src="docs/screenshots/dock.webp" alt="Dragging a photo from a blog onto the dock, over the Travel collection">

</td>
<td width="50%" valign="top">

#### 🖼️ Side panel and dashboard

A side panel for quick access, and a full-tab dashboard with a masonry grid, pinning, bulk actions and trash.

<img src="docs/screenshots/sidepanel.webp" alt="The side panel open beside a web page, listing saved items">

</td>
</tr>
<tr>
<td valign="top">

#### 📁 Collections and rules

Make your own collections, pin them to the dock, drop straight into them, and add rules that file new captures automatically.

<img src="docs/screenshots/collections.webp" alt="Colour-coded collection folders: Moodboard, Travel, Reading, Kitchen, Watch later and Ideas">

</td>
<td valign="top">

#### 🔎 Instant search

Search titles, text and sources across your whole library, offline, as you type.

<img src="docs/screenshots/search.webp" alt="Searching for fog finds two photos and a Reddit post that mentions fog">

</td>
</tr>
<tr>
<td valign="top">

#### 🗂️ Sorted for you

Every capture is filed as an **Image**, **Post**, **Link**, **Video** or **Text**, with its source URL kept alongside it.

</td>
<td valign="top">

#### 💾 Backup you own

Export the whole library, media included, to one `.zip`. Import it on any machine. Identical images are stored only once.

</td>
</tr>
</table>

Light and dark themes are built in, and yoink! respects reduced motion, reduced transparency and high contrast settings.

## Install

| Browser                 | How to install                                                                                                                                                                                                                                                                  |
| :---------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Firefox**             | Install it from [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/yoink-visual-bookmarks/). Firefox keeps it up to date.                                                                                                                                         |
| **Chrome, Edge, Brave** | Not in the Chrome Web Store yet. Download `yoink-<version>-chrome.zip` from the [latest release](https://github.com/fr-anz/yoink/releases/latest) and unzip it. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and choose the unzipped folder. |

To run your own build instead, follow [Development](#development). In Chrome, load `.output/chrome-mv3` with **Load unpacked**. In Firefox, open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on** and choose any file in `.output/firefox-mv2` (Firefox removes temporary add-ons when it restarts).

## Development

You need [Bun](https://bun.sh). The exact version is pinned in `package.json`.

```sh
git clone https://github.com/fr-anz/yoink.git
cd yoink
bun install          # dependencies + git hooks
bun run dev          # Chrome with hot reload
```

| Command                                   | What it does                                                                |
| :---------------------------------------- | :-------------------------------------------------------------------------- |
| `bun run dev` · `bun run dev:firefox`     | Opens a browser with the extension and hot reload                           |
| `bun run build` · `bun run build:firefox` | Production build in `.output/`                                              |
| `bun run zip`                             | Store package                                                               |
| `bun check`                               | Format, lint, typecheck and unit tests (the same gate as CI and pre-commit) |
| `bun run fix`                             | Applies the safe format and lint fixes                                      |
| `bun run e2e` · `bun run e2e:headed`      | End-to-end tests in Playwright's Chromium                                   |
| `bun run e2e:scale`                       | Performance run with 1,000 images and 4,000 items                           |
| `bun run screenshots`                     | Store listing and README screenshots from a demo library                    |

<details>
<summary><strong>Use Brave or another Chromium browser for <code>bun run dev</code></strong></summary>

<br>

Create a `web-ext.config.ts` in the project root (it's gitignored):

```ts
import { defineWebExtConfig } from "wxt";

export default defineWebExtConfig({ binaries: { chrome: "/path/to/brave" } });
```

</details>

<details>
<summary><strong>First time running the end-to-end tests</strong></summary>

<br>

Install Playwright's Chromium once:

```sh
bunx playwright install chromium
```

</details>

### Project layout

```
entrypoints/
  background.ts     capture pipeline, context menus, message router
  content/          the floating dock (plain DOM in a shadow root)
  sidepanel/        side panel (React + Tailwind)
  dashboard/        full-tab library (React + Tailwind)
components/, hooks/ UI shared by the side panel and dashboard
lib/                framework-free logic: storage, classifier, rules, search, backup
scripts/icons/      source and build script for the icon set
docs/               product requirements, build plan, research, brand
```

Built with [WXT](https://wxt.dev), React, Tailwind CSS, [Dexie](https://dexie.org) and [MiniSearch](https://lucaong.github.io/minisearch/).

## Contributing

Issues and pull requests are welcome.

1. Read [`AGENTS.md`](AGENTS.md). It covers the conventions and the design system.
2. Keep each pull request to one change.
3. Run `bun check` before you open it.

For a larger change, open an issue first so we can agree on the approach.

## Privacy

yoink! only goes online to fetch the page or media you asked it to save. Nothing you collect leaves your browser unless you export a backup. There are no accounts, analytics or servers. Read the full [privacy policy](PRIVACY.md).

## License

[MIT](LICENSE) © 2026 franz

The [Allo](https://www.npmjs.com/package/allo-font) typeface is distributed under the [SIL Open Font License 1.1](https://openfontlicense.org).
