import { expect, test } from "bun:test";
import { Window } from "happy-dom";

import { readableText } from "./dom";
import { extractPost } from "./posts";

/** Render `html` in an isolated DOM at `url` and return the element matching `selector`. */
function dom(url: string, html: string, selector: string): Element {
  const window = new Window({ url });
  window.document.body.innerHTML = html;
  const el = window.document.querySelector(selector);
  if (!el) throw new Error(`no ${selector}`);
  return el as unknown as Element;
}

test("X: author, handle, text with line breaks, time, permalink and large images", () => {
  const el = dom(
    "https://x.com/home",
    `<article data-testid="tweet">
      <div data-testid="Tweet-User-Avatar"><img src="https://pbs.twimg.com/profile_images/1/a_normal.jpg"></div>
      <div data-testid="User-Name">
        <a href="/jack"><span>jack</span></a>
        <a href="/jack"><span>@jack</span></a>
        <span>·</span>
        <a href="/jack/status/20"><time datetime="2006-03-21T20:50:14.000Z">Mar 21, 2006</time></a>
      </div>
      <div data-testid="tweetText"><span>just setting up</span><br><span>my twttr</span><img alt="🐦"></div>
      <div data-testid="tweetPhoto"><img id="photo" src="https://pbs.twimg.com/media/ABC?format=jpg&amp;name=small"></div>
      <button>Reply</button>
    </article>`,
    "#photo",
  );
  expect(extractPost(el, "https://x.com/home")).toEqual({
    platform: "x",
    permalink: "https://x.com/jack/status/20",
    authorName: "jack",
    authorHandle: "@jack",
    avatarUrl: "https://pbs.twimg.com/profile_images/1/a_normal.jpg",
    bodyText: "just setting up\nmy twttr🐦",
    publishedAt: Date.parse("2006-03-21T20:50:14.000Z"),
    imageUrls: ["https://pbs.twimg.com/media/ABC?format=jpg&name=large"],
  });
});

test("Reddit (shreddit): metadata from attributes, body text, media without avatars", () => {
  const el = dom(
    "https://www.reddit.com/r/typescript/",
    `<shreddit-post permalink="/r/typescript/comments/abc/tips/" post-title="TS tips"
        author="alice" subreddit-prefixed-name="r/typescript" created-timestamp="2024-05-01T10:00:00.000+0000">
      <img src="https://styles.redditmedia.com/t5_1/communityIcon_x.png">
      <a slot="title" id="t" href="/r/typescript/comments/abc/tips/">TS tips</a>
      <div slot="text-body"><p>First paragraph.</p><p>Second   paragraph.</p></div>
      <div slot="post-media-container"><img src="https://i.redd.it/photo.jpg"></div>
    </shreddit-post>`,
    "#t",
  );
  expect(extractPost(el, "https://www.reddit.com/r/typescript/")).toMatchObject({
    platform: "reddit",
    permalink: "https://www.reddit.com/r/typescript/comments/abc/tips/",
    title: "TS tips",
    authorName: "r/typescript",
    authorHandle: "u/alice",
    bodyText: "First paragraph.\n\nSecond paragraph.",
    publishedAt: Date.parse("2024-05-01T10:00:00.000Z"),
    imageUrls: ["https://i.redd.it/photo.jpg"],
  });
});

test("old Reddit: data attributes and direct image url", () => {
  const el = dom(
    "https://old.reddit.com/r/pics/",
    `<div class="thing" data-fullname="t3_x" data-author="bob" data-subreddit="pics"
        data-permalink="/r/pics/comments/x/sunset/" data-timestamp="1714557600000" data-url="https://i.redd.it/sunset.png">
      <a class="title" id="t" href="https://i.redd.it/sunset.png">Sunset</a>
    </div>`,
    "#t",
  );
  expect(extractPost(el, "https://old.reddit.com/r/pics/")).toMatchObject({
    permalink: "https://old.reddit.com/r/pics/comments/x/sunset/",
    title: "Sunset",
    authorName: "r/pics",
    authorHandle: "u/bob",
    publishedAt: 1714557600000,
    imageUrls: ["https://i.redd.it/sunset.png"],
  });
});

test("Bluesky: handle from test id, full-size images", () => {
  const el = dom(
    "https://bsky.app/",
    `<div data-testid="feedItem-by-alice.bsky.social">
      <img src="https://cdn.bsky.app/img/avatar_thumbnail/plain/did/a@jpeg">
      <a href="/profile/alice.bsky.social">Alice</a>
      <a href="/profile/alice.bsky.social/post/3k" data-tooltip="2024-05-01T10:00:00Z">2h</a>
      <div data-testid="postText" id="t">Hello sky</div>
      <img src="https://cdn.bsky.app/img/feed_thumbnail/plain/did/b@jpeg">
    </div>`,
    "#t",
  );
  expect(extractPost(el, "https://bsky.app/")).toMatchObject({
    platform: "bluesky",
    permalink: "https://bsky.app/profile/alice.bsky.social/post/3k",
    authorName: "Alice",
    authorHandle: "@alice.bsky.social",
    bodyText: "Hello sky",
    imageUrls: ["https://cdn.bsky.app/img/feed_fullsize/plain/did/b@jpeg"],
  });
});

test("Hacker News: story title, author, time, permalink from the subtext row", () => {
  const el = dom(
    "https://news.ycombinator.com/",
    `<table>
      <tr class="athing" id="42"><td class="title"><span class="titleline"><a href="https://example.com">Show HN: Thing</a></span></td></tr>
      <tr><td class="subtext"><a class="hnuser" href="user?id=pg">pg</a>
        <span class="age" title="2024-05-01T10:00:00 1714557600"><a id="t" href="item?id=42">2 hours ago</a></span></td></tr>
    </table>`,
    "#t",
  );
  expect(extractPost(el, "https://news.ycombinator.com/")).toEqual({
    platform: "hn",
    permalink: "https://news.ycombinator.com/item?id=42",
    title: "Show HN: Thing",
    authorHandle: "pg",
    bodyText: "",
    publishedAt: 1714557600000,
    imageUrls: [],
  });
});

test("Hacker News: comment text", () => {
  const el = dom(
    "https://news.ycombinator.com/item?id=1",
    `<table><tr class="athing comtr" id="7"><td>
      <a class="hnuser">dang</a><span class="age" title="2024-05-01T10:00:00 1714557600"></span>
      <div class="commtext" id="t">Please keep it civil.<p>Thanks.</p></div>
    </td></tr></table>`,
    "#t",
  );
  expect(extractPost(el, "https://news.ycombinator.com/item?id=1")).toMatchObject({
    permalink: "https://news.ycombinator.com/item?id=7",
    authorHandle: "dang",
    bodyText: "Please keep it civil.\nThanks.",
  });
});

test("LinkedIn: permalink from activity URN", () => {
  const el = dom(
    "https://www.linkedin.com/feed/",
    `<div class="feed-shared-update-v2" data-urn="urn:li:activity:123">
      <span class="update-components-actor__title"><span aria-hidden="true">Ada Lovelace</span></span>
      <div class="update-components-text" id="t">Shipping notes</div>
    </div>`,
    "#t",
  );
  expect(extractPost(el, "https://www.linkedin.com/feed/")).toMatchObject({
    permalink: "https://www.linkedin.com/feed/update/urn:li:activity:123/",
    authorName: "Ada Lovelace",
    bodyText: "Shipping notes",
  });
});

test("Instagram on a post page falls back to the page as permalink", () => {
  const el = dom(
    "https://www.instagram.com/p/XYZ/",
    `<article><header><img alt="nasa's profile picture" src="https://cdn.ig/a.jpg"><a href="/nasa/">nasa</a></header>
      <img id="t" src="https://cdn.ig/photo.jpg" alt="Photo by NASA"><h1>Earthrise</h1></article>`,
    "#t",
  );
  expect(extractPost(el, "https://www.instagram.com/p/XYZ/")).toMatchObject({
    platform: "instagram",
    permalink: "https://www.instagram.com/p/XYZ/",
    authorHandle: "@nasa",
    bodyText: "Earthrise",
    imageUrls: ["https://cdn.ig/photo.jpg"],
  });
});

test("unsupported sites and empty containers return undefined", () => {
  const el = dom("https://example.com/", `<article><p id="t">Hi</p></article>`, "#t");
  expect(extractPost(el, "https://example.com/")).toBeUndefined();
  const empty = dom("https://x.com/home", `<div id="t">nav</div>`, "#t");
  expect(extractPost(empty, "https://x.com/home")).toBeUndefined();
});

test("readableText skips scripts, buttons and aria-hidden nodes", () => {
  const el = dom(
    "https://example.com/",
    `<div id="t">Keep<script>bad()</script><button>Like</button><span aria-hidden="true">x</span> this</div>`,
    "#t",
  );
  expect(readableText(el)).toBe("Keep this");
});
