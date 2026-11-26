import { beforeEach, expect, test } from "bun:test";
import { fakeBrowser } from "wxt/testing/fake-browser";

import { bufferDragContext, DRAG_CONTEXT_TTL_MS, takeDragContext } from "./dragContext";
import type { CapturePayload } from "../types/vault";

beforeEach(() => fakeBrowser.reset());

const payload: CapturePayload = {
  source: "dock",
  imageUrl: "https://cdn.com/full.jpg",
  linkUrl: "https://reddit.com/r/pics/comments/1",
  pageUrl: "https://reddit.com/",
};

test("returns the buffered payload once for a matching drop", async () => {
  await bufferDragContext(payload, 1000);
  expect(await takeDragContext({ urls: ["https://reddit.com/r/pics/comments/1"] }, 2000)).toEqual(
    payload,
  );
  expect(await takeDragContext({ urls: ["https://reddit.com/r/pics/comments/1"] }, 2000)).toBe(
    undefined,
  );
});

test("ignores stale or unrelated drags", async () => {
  await bufferDragContext(payload, 0);
  expect(
    await takeDragContext({ urls: ["https://cdn.com/full.jpg"] }, DRAG_CONTEXT_TTL_MS + 1),
  ).toBeUndefined();

  await bufferDragContext(payload, 0);
  expect(await takeDragContext({ urls: ["https://other.com/"] }, 10)).toBeUndefined();
});

test("matches selected text drops", async () => {
  const quote: CapturePayload = { source: "dock", text: "hello world", pageUrl: "https://a.com/" };
  await bufferDragContext(quote, 0);
  expect(await takeDragContext({ urls: [], text: " hello world " }, 10)).toEqual(quote);
});
