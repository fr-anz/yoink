import { expect, test } from "bun:test";

import { decodeEntities, fetchPageMetadata, parsePageMetadata } from "./og";

const html = `<!doctype html><html><head>
  <meta charset="utf-8">
  <title>Fallback &amp; Title</title>
  <meta content="OG &quot;Title&quot;" property="og:title">
  <meta name="description" content="Plain description">
  <meta property='og:description' content='Rich description'>
  <meta property="og:image" content="/img/card.png">
  <meta property="og:site_name" content="Example">
  <link rel="apple-touch-icon" href="/apple.png">
  <link rel="icon" type="image/png" sizes="32x32" href="/fav-32.png">
  <link rel="shortcut icon" href="/favicon.ico">
</head><body><meta property="og:title" content="ignored in body"></body></html>`;

test("parsePageMetadata prefers Open Graph, resolves URLs and picks a small favicon", () => {
  expect(parsePageMetadata(html, "https://ex.com/post/1")).toEqual({
    title: 'OG "Title"',
    description: "Rich description",
    imageUrl: "https://ex.com/img/card.png",
    faviconUrl: "https://ex.com/fav-32.png",
    siteName: "Example",
  });
});

test("falls back to <title>, meta description and /favicon.ico", () => {
  const meta = parsePageMetadata(
    `<head><title> Just a
      page </title><meta name="description" content="Desc"></head>`,
    "https://ex.com/a/b",
  );
  expect(meta).toEqual({
    title: "Just a page",
    description: "Desc",
    imageUrl: undefined,
    faviconUrl: "https://ex.com/favicon.ico",
    siteName: undefined,
  });
});

test("ignores javascript: URLs", () => {
  const meta = parsePageMetadata(
    `<head><meta property="og:image" content="javascript:alert(1)"></head>`,
    "https://ex.com/",
  );
  expect(meta.imageUrl).toBeUndefined();
});

test("decodeEntities handles named and numeric entities", () => {
  expect(decodeEntities("a &lt;b&gt; &#39;c&#x27; &#128512; &bogus;")).toBe("a <b> 'c' 😀 &bogus;");
});

test("fetchPageMetadata degrades to undefined on errors and non-HTML", async () => {
  const fail = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;
  expect(await fetchPageMetadata("https://ex.com", fail)).toBeUndefined();
  const pdf = (async () =>
    new Response("%PDF", {
      headers: { "content-type": "application/pdf" },
    })) as unknown as typeof fetch;
  expect(await fetchPageMetadata("https://ex.com", pdf)).toBeUndefined();
  const ok = (async () =>
    new Response(html, { headers: { "content-type": "text/html" } })) as unknown as typeof fetch;
  expect((await fetchPageMetadata("https://ex.com/", ok))?.title).toBe('OG "Title"');
});
