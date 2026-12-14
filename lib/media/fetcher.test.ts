import { expect, test } from "bun:test";
import { blobToDataUrl } from "./fetcher";

test("inline images preserve MIME type, arbitrary bytes and base64 padding", async () => {
  const bytes = new Uint8Array([0, 255, 128, 1]);
  expect(await blobToDataUrl(new Blob([bytes], { type: "image/webp" }))).toBe(
    "data:image/webp;base64,AP+AAQ==",
  );
  expect(await blobToDataUrl(new Blob([]))).toBe("data:application/octet-stream;base64,");
});
