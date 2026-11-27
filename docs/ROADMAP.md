# Future Features

Ideas we have decided are worth building later, and why. They come from comparing ExtDrop with the products closest to it: Magpie (magpie.ee), Keepsake, getmagpie, Stash, Tuck and Karakeep. See `MARKET_COMPETITIVE_ANALYSIS.md` for the wider market.

Nothing here is promised in the store listing until it ships.

## Where we're behind

Keep these in mind so the pitch does not overpromise.

- **No sync between devices or browsers.** Magpie offers paid sync, and Keepsake exports and imports. We only have a .zip backup.
- **No screenshot or region capture.** Magpie and Keepsake have it, and it's a common way to save things.
- **No search by colour or palette.** That's Magpie's signature feature.
- **No mobile app or share sheet.** Stash, Tuck and getmagpie have one.
- **No importing from Pinterest, X bookmarks or Raindrop.** That's how getmagpie and Keepsake win switchers.

## Feature backlog

### Sync (without running a server)

- **What:** keep two browsers or devices in step.
- **Why:** it's the biggest gap. Magpie has paid sync, and Karakeep syncs through its server.
- **Direction:** stay serverless. Sync the existing backup format (`lib/backup/`) with a cloud folder the user already owns (Google Drive, iCloud Drive, Dropbox), and merge the way import already does: skip duplicates, merge collections.

### Screenshot and region capture

- **What:** clip part of the page as an image, from the dock, the context menu or a shortcut.
- **Why:** Magpie and Keepsake have it. Some things can't be dragged: canvas, video frames, layouts.
- **Direction:** capture the visible tab, let the user pick a region in an overlay, and save it through the normal image path (WebP thumbnail, content-addressed blob).

### Search by colour

- **What:** browse or filter images by their main colours. "More like this" by palette.
- **Why:** Magpie's signature feature, and it fits our visual masonry board.
- **Direction:** extract a small palette locally when an image is saved (plain colour maths, no AI), and store it on the item. Add a colour option to search or the Show menu.

### Mobile and share sheet

- **What:** save from a phone's share sheet.
- **Why:** Stash, Tuck and getmagpie have it. Today we only cover the desktop browser.
- **Direction:** a small installable web app (PWA) that receives shares. This depends on sync, so it comes after it.

### Importers

- **What:** bring in Chrome bookmarks, Pocket, Raindrop, Pinterest boards and X bookmarks.
- **Why:** this is how getmagpie, Keepsake and Karakeep win people switching over.
- **Direction:** start with files the user exports themselves (bookmarks HTML, Raindrop CSV, Pocket export). Run each through the capture pipeline so items get their types, rules and collections. Live account imports (X, Pinterest) come later.

### Full-page archiving (optional)

- **What:** keep a readable copy of a saved link's page, not just its card.
- **Why:** Karakeep archives whole pages (monolith). It makes "it keeps the real thing" true for links as well.
- **Direction:** opt-in per collection or per save. Store plain text plus the main image, never raw HTML (see AGENTS.md: we never render captured HTML).

## Learned from Karakeep

Karakeep (previously Hoarder) is a self-hosted archive: you run a server, and it adds AI tagging, full-text search, page archiving and mobile apps. We are not competing with it on archiving. We are the moodboard you drag into, with no setup.

Worth taking from it:

- **Importers** (Chrome, Pocket, Raindrop, Linkwarden): easy ways to win people switching over. See Importers above.
- **Full-page archiving** as an option for links. See above.
- **Optional sync**, done without a server. See Sync above.
- **Highlights on saved pages:** a later, smaller idea.

Keep as ours, and don't trade away:

- No setup: one install, no account, no Docker.
- Dragging one specific thing into a specific collection, without leaving the page.
- A visual board first, not a bookmark list.
- Private and offline by default, with no AI required.
