import { expect, test } from "bun:test";

import { asImageBlob, extensionForMime, sniffImageMime } from "./mime";
import { svgDimensions } from "./thumbnail";

const bytes = (...b: number[]) => new Uint8Array(b);
const text = (s: string) => new TextEncoder().encode(s);

test.each([
  [bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a), "image/png"],
  [bytes(0xff, 0xd8, 0xff, 0xe0), "image/jpeg"],
  [text("GIF89a"), "image/gif"],
  [text("RIFF\0\0\0\0WEBPVP8 "), "image/webp"],
  [text("\0\0\0\x1cftypavif"), "image/avif"],
  [text('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"/>'), "image/svg+xml"],
  [text("<svg width='1'></svg>"), "image/svg+xml"],
])("sniffImageMime detects %#", (input, mime) => {
  expect(sniffImageMime(input)).toBe(mime);
});

test("sniffImageMime rejects HTML and JSON", () => {
  expect(sniffImageMime(text("<!doctype html><html>"))).toBeUndefined();
  expect(sniffImageMime(text('{"a":1}'))).toBeUndefined();
});

test("asImageBlob trusts bytes over the declared type", async () => {
  const blob = new Blob([bytes(0x89, 0x50, 0x4e, 0x47)], { type: "application/octet-stream" });
  expect((await asImageBlob(blob)).type).toBe("image/png");
  await expect(asImageBlob(new Blob(["<html>"], { type: "image/png" }))).rejects.toThrow();
});

test("extensionForMime", () => {
  expect(extensionForMime("image/jpeg")).toBe("jpg");
  expect(extensionForMime("weird/type")).toBe("bin");
});

test("svgDimensions reads width/height, then viewBox", () => {
  expect(svgDimensions('<svg width="120px" height="80">')).toEqual({ width: 120, height: 80 });
  expect(svgDimensions('<svg viewBox="0 0 24 32">')).toEqual({ width: 24, height: 32 });
  expect(svgDimensions('<svg width="100%">')).toEqual({ width: 0, height: 0 });
});
