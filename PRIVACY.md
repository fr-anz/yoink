# Privacy policy

Last updated: December 14, 2026

yoink! is a browser extension that saves images, links, posts and text from web pages into a library on your device. It has no servers, no accounts, no analytics and no tracking. The developer never receives any of your data.

## What yoink! stores

When you save something, yoink! stores on your device:

- The content you chose to save: images, files, selected text, links, and the text, author name, handle, date and images of a saved post.
- Details about where it came from: the page URL, page title, site name, a preview image, and the time you saved it.
- What you add yourself: titles, collections, pins and rules.
- Your settings: theme, dock position and size, the sites where you turned the dock off, hidden types, and the collections pinned to the dock.

yoink! only stores what you save. It does not record your browsing history, the pages you visit, or your clicks or keystrokes.

## Where it is stored

Everything stays in your browser: your library is in IndexedDB and your settings are in extension storage. None of it is sent to the developer or to anyone else, and none of it syncs between devices.

## When yoink! goes online

yoink! only makes network requests when you save something, and only to fetch that item:

- It downloads the image or file you saved from the site it came from, so a copy can be kept on your device. The request uses your browser's normal session for that site, the same as when the page shows the image itself. Some sites only serve images when they know which page they came from, so for this request only, yoink! tells the site the address of the page you saved from.
- For a saved link, it fetches the page's preview details (title, description, preview image) from that page.
- For a saved YouTube or Vimeo link, it asks YouTube (`youtube.com/oembed`) or Vimeo (`vimeo.com/api/oembed.json`) for the video's title and thumbnail. Their privacy policies apply to those requests.

## Permissions

- **Access to all sites**: to show the drop dock on the pages you visit, read the item you save, and download its image or preview.
- **Storage and unlimited storage**: to keep your library and settings on your device without running out of space.
- **Context menus**: to add the "Save" items to the right-click menu.
- **Declarative Net Request**: to tell an image's site which page it came from, for that single download only.
- **Side panel**: to open your library next to the page.

## Sharing

yoink! does not sell, share or transfer your data. Your data only leaves your browser if you export a backup yourself, and that file is yours.

## Your control

- Delete items by moving them to the Trash and then emptying it.
- Export your whole library as a backup at any time, and import it again later.
- Turn the dock off for a site, or everywhere, in Settings.
- Uninstalling yoink! deletes the library and settings from your browser.

## Changes

Changes to this policy are published in this file, and its history is public in the repository.

## Contact

Questions or concerns: [open an issue](https://github.com/fr-anz/yoink/issues).
