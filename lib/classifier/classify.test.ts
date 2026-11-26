import { describe, expect, test } from "bun:test";

import { classify, urlDedupeKey } from "./classify";
import type { CapturePayload } from "../../types/vault";

const page = { pageUrl: "https://site.com/gallery?utm_source=feed", pageTitle: "Gallery" };
const drag = (p: Omit<CapturePayload, "source">): CapturePayload => ({ source: "dock", ...p });

describe("classify waterfall", () => {
  test("<img> drag → image", () => {
    const c = classify(
      drag({ ...page, imageUrl: "https://cdn.site.com/a/photo.jpg", imageAlt: " A  cat " }),
    );
    expect(c).toMatchObject({
      type: "image",
      title: "A cat",
      url: "https://cdn.site.com/a/photo.jpg",
      domain: "cdn.site.com",
      imageSource: "https://cdn.site.com/a/photo.jpg",
      sourcePageUrl: "https://site.com/gallery",
      sourcePageTitle: "Gallery",
    });
  });

  test("OS file drop → image named after the file", () => {
    const c = classify({
      source: "sidepanel",
      imageDataUrl: "data:image/png;base64,AAAA",
      fileName: "screenshot.png",
    });
    expect(c).toMatchObject({
      type: "image",
      title: "screenshot.png",
      imageSource: "data:image/png;base64,AAAA",
    });
    expect(c?.url).toBeUndefined();
  });

  test("selected text without link → quote", () => {
    const c = classify(drag({ ...page, text: "  To be,\n or not to be.  " }));
    expect(c).toMatchObject({
      type: "quote",
      title: "Gallery",
      url: "https://site.com/gallery",
      quoteMeta: { text: "To be, or not to be." },
    });
  });

  test.each([
    ["https://x.com/jack/status/20", "x"],
    ["https://twitter.com/jack/status/20?s=20", "x"],
    ["https://www.reddit.com/r/rust/comments/abc/title/", "reddit"],
    ["https://bsky.app/profile/a.bsky.social/post/3k", "bluesky"],
    ["https://www.instagram.com/p/Cxyz/", "instagram"],
    ["https://www.threads.net/@zuck/post/C1", "threads"],
    ["https://www.linkedin.com/posts/someone_activity-1", "linkedin"],
    ["https://news.ycombinator.com/item?id=1", "hn"],
  ])("post permalink %s → post (%s)", (linkUrl, platform) => {
    const c = classify(drag({ ...page, linkUrl, linkText: "a post" }));
    expect(c?.type).toBe("post");
    expect(c?.postMeta).toEqual({
      platform: platform as never,
      bodyText: "",
      attachmentHashes: [],
    });
  });

  test.each([
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "youtube"],
    ["https://youtu.be/dQw4w9WgXcQ", "youtube"],
    ["https://www.youtube.com/shorts/abc", "youtube"],
    ["https://vimeo.com/76979871", "vimeo"],
    ["https://www.tiktok.com/@user/video/123", "tiktok"],
    ["https://www.twitch.tv/videos/123", "twitch"],
    ["https://www.loom.com/share/0123abcd", "loom"],
  ])("video URL %s → video (%s)", (linkUrl, platform) => {
    const c = classify(drag({ ...page, linkUrl }));
    expect(c?.type).toBe("video");
    expect(c?.videoMeta).toEqual({ platform: platform as never });
  });

  test.each([
    "https://x.com/jack",
    "https://www.reddit.com/r/rust/",
    "https://www.youtube.com/@channel",
    "https://github.com/oven-sh/bun",
  ])("non-permalink %s → link", (linkUrl) => {
    expect(classify(drag({ ...page, linkUrl }))?.type).toBe("link");
  });

  test("link title prefers anchor text, then hostname + path", () => {
    expect(
      classify(drag({ ...page, linkUrl: "https://github.com/oven-sh/bun", linkText: "Bun" })),
    ).toMatchObject({ type: "link", title: "Bun", domain: "github.com" });
    expect(classify(drag({ linkUrl: "https://www.github.com/oven-sh/bun" }))?.title).toBe(
      "github.com/oven-sh/bun",
    );
  });

  test("Save Page uses the page URL and title", () => {
    expect(classify({ source: "contextMenu", ...page })).toMatchObject({
      type: "link",
      title: "Gallery",
      url: "https://site.com/gallery",
    });
  });

  test("relative link resolves against the page", () => {
    expect(classify(drag({ ...page, linkUrl: "/about" }))?.url).toBe("https://site.com/about");
  });

  test("dragged link to an image file → image", () => {
    const c = classify(drag({ ...page, linkUrl: "https://i.imgur.com/abc.png" }));
    expect(c).toMatchObject({ type: "image", imageSource: "https://i.imgur.com/abc.png" });
  });

  test("empty payload → undefined", () => {
    expect(classify({ source: "dock" })).toBeUndefined();
    expect(classify(drag({ linkUrl: "javascript:void(0)" }))).toBeUndefined();
  });
});

describe("linked images (<a href><img></a>)", () => {
  test("keeps the image and stores the href as url", () => {
    const c = classify(
      drag({
        ...page,
        imageUrl: "https://i.redd.it/full.jpg",
        linkUrl: "https://www.reddit.com/r/pics/comments/xyz/sunset/?utm_source=share",
      }),
    );
    expect(c).toMatchObject({
      type: "image",
      imageSource: "https://i.redd.it/full.jpg",
      url: "https://www.reddit.com/r/pics/comments/xyz/sunset",
      domain: "reddit.com",
    });
  });

  test("a thumbnail linking to a video saves the video, with the canonical thumbnail as preview", () => {
    const c = classify(
      drag({
        ...page,
        imageUrl: "https://i.ytimg.com/an_webp/dQw4w9WgXcQ/mqdefault_6s.webp",
        imageDataUrl: "data:image/webp;base64,AAAA",
        imageAlt: "",
        linkUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&pp=ygUCaGk%3D",
        video: { platform: "youtube", title: "hi", channelName: "bill wurtz" },
      }),
    );
    expect(c).toMatchObject({
      type: "video",
      title: "hi",
      domain: "youtube.com",
      videoMeta: { platform: "youtube", channelName: "bill wurtz" },
      remoteMedia: {
        preview: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
        // The dragged frame is only a fallback: on hover YouTube swaps in an animated preview.
        previewFallback: "data:image/webp;base64,AAAA",
      },
    });
    expect(c?.url).toStartWith("https://www.youtube.com/watch?");
    expect(c?.imageSource).toBeUndefined();
  });

  test("video thumbnails without DOM details use the image alt, then the dragged image as preview", () => {
    const c = classify(
      drag({
        ...page,
        imageUrl: "https://i.vimeocdn.com/video/1.jpg",
        imageAlt: "Launch film",
        linkUrl: "https://vimeo.com/76979871",
      }),
    );
    expect(c).toMatchObject({
      type: "video",
      title: "Launch film",
      url: "https://vimeo.com/76979871",
      remoteMedia: { previewFallback: "https://i.vimeocdn.com/video/1.jpg" },
    });
    expect(c?.remoteMedia?.preview).toBeUndefined();
  });

  test("relative image src resolves against the page", () => {
    const c = classify(drag({ ...page, imageUrl: "/img/a.webp", linkUrl: "/post/1" }));
    expect(c).toMatchObject({
      imageSource: "https://site.com/img/a.webp",
      url: "https://site.com/post/1",
    });
  });
});

describe("duplicate keys", () => {
  test("links with tracking noise share one key", () => {
    const a = classify(drag({ linkUrl: "https://blog.dev/post/?utm_source=x" }));
    const b = classify(drag({ linkUrl: "https://blog.dev/post#top" }));
    expect(urlDedupeKey(a!.type, a!.url)).toBe(urlDedupeKey(b!.type, b!.url)!);
  });

  test("images and quotes never dedupe by URL", () => {
    expect(urlDedupeKey("image", "https://a.com/x.png")).toBeUndefined();
    expect(urlDedupeKey("quote", "https://a.com/")).toBeUndefined();
  });
});

describe("live-DOM enrichment", () => {
  const post = {
    platform: "x" as const,
    permalink: "https://x.com/jack/status/20?s=20",
    authorName: "jack",
    authorHandle: "@jack",
    avatarUrl: "https://pbs.twimg.com/a.jpg",
    bodyText: "just setting up my twttr\nsecond line",
    publishedAt: 1,
    imageUrls: ["https://pbs.twimg.com/media/A?name=large"],
  };

  test("dragging a post permalink saves the extracted post", () => {
    const c = classify(
      drag({ pageUrl: "https://x.com/home", linkUrl: "https://x.com/jack/status/20", post }),
    );
    expect(c).toMatchObject({
      type: "post",
      title: "jack: just setting up my twttr",
      url: "https://x.com/jack/status/20",
      postMeta: { platform: "x", authorHandle: "@jack", bodyText: post.bodyText, publishedAt: 1 },
      remoteMedia: { attachments: post.imageUrls, avatar: post.avatarUrl },
    });
  });

  test("Save Post (no link) uses the post; other links inside a post stay links", () => {
    expect(classify(drag({ pageUrl: "https://x.com/home", post }))?.type).toBe("post");
    const c = classify(
      drag({
        pageUrl: "https://x.com/home",
        linkUrl: "https://github.com/a/b",
        linkText: "repo",
        post,
      }),
    );
    expect(c).toMatchObject({ type: "link", url: "https://github.com/a/b" });
  });

  test("videos keep timestamp, DOM channel/title and a YouTube thumbnail", () => {
    const c = classify(
      drag({
        ...page,
        linkUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m5s",
        video: { platform: "youtube", channelName: "Rick Astley", title: "Never Gonna" },
      }),
    );
    expect(c).toMatchObject({
      type: "video",
      title: "Never Gonna",
      videoMeta: { platform: "youtube", channelName: "Rick Astley", timestampSeconds: 65 },
      remoteMedia: { preview: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg" },
    });
  });

  test("quotes get a text fragment deep link", () => {
    expect(classify(drag({ ...page, text: "To be" }))?.quoteMeta?.textFragmentUrl).toBe(
      "https://site.com/gallery#:~:text=To%20be",
    );
  });
});
