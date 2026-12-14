import { beforeEach, expect, test } from "bun:test";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { openInNewTab } from "./itemMeta";

beforeEach(() => fakeBrowser.reset());

test("PDF navigation uses a fresh tab and rejects unsafe sources", async () => {
  const quote = { text: "Reading", pdf: { pageNumber: 2 } };
  for (const url of [
    "javascript:alert(1)",
    "data:text/html,bad",
    "blob:https://example.com/book.pdf",
    "vbscript:bad",
    "file:///tmp/index.html",
    "file://server/book.pdf",
  ])
    openInNewTab(url, quote);
  const url = "file:///tmp/book.pdf#page=2:~:text=Reading";
  openInNewTab(url, quote);
  expect((await fakeBrowser.tabs.query({})).map((tab) => tab.url).filter(Boolean)).toEqual([url]);
});
