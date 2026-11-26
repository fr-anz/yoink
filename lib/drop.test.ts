import { beforeEach, expect, test } from "bun:test";
import { fakeBrowser } from "wxt/testing/fake-browser";

import { bufferDragContext } from "./dragContext";
import { payloadsFromSnapshot } from "./drop";

beforeEach(() => fakeBrowser.reset());

const snap = (extra: Partial<Parameters<typeof payloadsFromSnapshot>[0]> = {}) => ({
  files: [],
  uris: [],
  text: "",
  html: "",
  ...extra,
});

test("OS files become one image payload each, with revocable blob URLs", async () => {
  const file = new File([new Uint8Array([1])], "shot.png", { type: "image/png" });
  const { payloads, revoke } = await payloadsFromSnapshot(snap({ files: [file] }), "paste");
  expect(payloads).toHaveLength(1);
  expect(payloads[0]).toMatchObject({ source: "paste", fileName: "shot.png" });
  expect(payloads[0]?.imageDataUrl).toStartWith("blob:");
  revoke();
});

test("a bare URL or plain text becomes a link or quote payload", async () => {
  const link = await payloadsFromSnapshot(snap({ text: "https://ex.com/a" }), "paste");
  expect(link.payloads).toEqual([
    { source: "paste", linkUrl: "https://ex.com/a", text: undefined },
  ]);
  const quote = await payloadsFromSnapshot(snap({ text: "hello" }), "paste");
  expect(quote.payloads[0]).toMatchObject({ text: "hello" });
  expect((await payloadsFromSnapshot(snap(), "paste")).payloads).toEqual([]);
});

test("side panel drops prefer the matching buffered dragstart context", async () => {
  await bufferDragContext({
    source: "dock",
    linkUrl: "https://x.com/jack/status/20",
    post: { platform: "x", bodyText: "hi", imageUrls: [] },
  });
  const { payloads } = await payloadsFromSnapshot(
    snap({ uris: ["https://x.com/jack/status/20"] }),
    "sidepanel",
  );
  expect(payloads).toEqual([
    {
      source: "sidepanel",
      linkUrl: "https://x.com/jack/status/20",
      post: { platform: "x", bodyText: "hi", imageUrls: [] },
    },
  ]);
});
