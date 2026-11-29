import { expect, test } from "bun:test";

import {
  decodeEntities,
  fetchLinkMetadata,
  fetchPageMetadata,
  oembedUrl,
  parsePageMetadata,
} from "./og";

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

test("oembedUrl covers YouTube and Vimeo hosts only", () => {
  const watch = "https://www.youtube.com/watch?v=YQHsXMglC9A";
  expect(oembedUrl(watch)).toBe(
    `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watch)}`,
  );
  expect(oembedUrl("https://youtu.be/YQHsXMglC9A")).toStartWith("https://www.youtube.com/oembed");
  expect(oembedUrl("https://vimeo.com/76979871")).toStartWith("https://vimeo.com/api/oembed.json");
  expect(oembedUrl("https://notyoutube.com/watch?v=1")).toBeUndefined();
  expect(oembedUrl("https://ex.com/")).toBeUndefined();
});

test("fetchLinkMetadata uses oEmbed for YouTube, and the page head when oEmbed fails", async () => {
  const requested: string[] = [];
  const youtube = (async (input: string) => {
    requested.push(input);
    return Response.json({
      title: "Adele - Hello (Official Music Video)",
      author_name: "Adele",
      provider_name: "YouTube",
      thumbnail_url: "https://i.ytimg.com/vi/YQHsXMglC9A/hqdefault.jpg",
    });
  }) as unknown as typeof fetch;
  expect(await fetchLinkMetadata("https://www.youtube.com/watch?v=YQHsXMglC9A", youtube)).toEqual({
    title: "Adele - Hello (Official Music Video)",
    authorName: "Adele",
    imageUrl: "https://i.ytimg.com/vi/YQHsXMglC9A/hqdefault.jpg",
    siteName: "YouTube",
  });
  expect(requested).toHaveLength(1);

  const unavailable = (async (input: string) =>
    input.includes("/oembed")
      ? new Response("Bad Request", { status: 400 })
      : new Response(html, {
          headers: { "content-type": "text/html" },
        })) as unknown as typeof fetch;
  expect(
    (await fetchLinkMetadata("https://www.youtube.com/watch?v=gone", unavailable))?.title,
  ).toBe('OG "Title"');
});
