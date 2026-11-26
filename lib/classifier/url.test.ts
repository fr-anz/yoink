import { describe, expect, test } from "bun:test";

import { canonicalizeUrl, domainOf, parseHttpUrl } from "./url";

describe("canonicalizeUrl", () => {
  test.each([
    [
      "https://Example.com/article/?utm_source=x&utm_medium=y&id=7#comments",
      "https://example.com/article?id=7",
    ],
    ["https://example.com:443/a/b///", "https://example.com/a/b"],
    ["https://example.com/", "https://example.com/"],
    ["https://example.com/?fbclid=abc", "https://example.com/"],
    ["https://shop.com/p?b=2&a=1&gclid=z", "https://shop.com/p?a=1&b=2"],
    ["https://app.com/#/inbox/42", "https://app.com/#/inbox/42"],
    ["https://x.com/jack/status/20?s=20&t=abc", "https://x.com/jack/status/20"],
    [
      "https://www.youtube.com/watch?v=abc&t=90&si=share",
      "https://www.youtube.com/watch?t=90&v=abc",
    ],
    // YouTube search/home links add `pp` (search context), `feature` and `ab_channel`.
    [
      "https://www.youtube.com/watch?v=abc&pp=ygUCaGk%3D&feature=youtu.be&ab_channel=X",
      "https://www.youtube.com/watch?v=abc",
    ],
    ["https://news.site/story?t=keep", "https://news.site/story?t=keep"],
    ["https://news.site/story?pp=keep", "https://news.site/story?pp=keep"],
  ])("%s → %s", (input, expected) => {
    expect(canonicalizeUrl(input)).toBe(expected);
  });

  test("two tracking variants of one page canonicalize identically", () => {
    expect(canonicalizeUrl("https://blog.dev/post/?utm_campaign=a")).toBe(
      canonicalizeUrl("https://blog.dev/post#intro"),
    );
  });

  test("leaves non-http URLs untouched", () => {
    expect(canonicalizeUrl("data:image/png;base64,AAAA")).toBe("data:image/png;base64,AAAA");
    expect(canonicalizeUrl("not a url")).toBe("not a url");
  });
});

test("parseHttpUrl resolves relative URLs and rejects other schemes", () => {
  expect(parseHttpUrl("/a.png", "https://site.com/page")?.href).toBe("https://site.com/a.png");
  expect(parseHttpUrl("javascript:alert(1)")).toBeUndefined();
  expect(parseHttpUrl(undefined)).toBeUndefined();
});

test("domainOf strips www and lowercases", () => {
  expect(domainOf("https://WWW.GitHub.com/a")).toBe("github.com");
  expect(domainOf("ftp://x")).toBeUndefined();
});
