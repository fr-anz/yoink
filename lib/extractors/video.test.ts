import { expect, test } from "bun:test";
import { Window } from "happy-dom";

import { extractVideo, parseTimestamp, previewLink, videoDragUrl, videoInfoFromUrl } from "./video";

test("parseTimestamp handles seconds, h/m/s and clock formats", () => {
  expect(parseTimestamp("90")).toBe(90);
  expect(parseTimestamp("1m30s")).toBe(90);
  expect(parseTimestamp("1h2m3s")).toBe(3723);
  expect(parseTimestamp("01:02:03")).toBe(3723);
  expect(parseTimestamp("2:05")).toBe(125);
  expect(parseTimestamp("abc")).toBeUndefined();
  expect(parseTimestamp("")).toBeUndefined();
});

test("videoInfoFromUrl reads platform, ?t= and YouTube thumbnails", () => {
  expect(videoInfoFromUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42")).toEqual({
    platform: "youtube",
    timestampSeconds: 42,
    thumbnailUrl: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
  });
  expect(videoInfoFromUrl("https://youtu.be/dQw4w9WgXcQ?t=1m")).toMatchObject({
    timestampSeconds: 60,
  });
  expect(videoInfoFromUrl("https://vimeo.com/76979871#t=1m2s")).toEqual({
    platform: "vimeo",
    timestampSeconds: 62,
  });
  expect(videoInfoFromUrl("https://example.com/watch?v=1")).toBeUndefined();
});

test("extractVideo reads channel and title from a YouTube feed renderer", () => {
  const window = new Window({ url: "https://www.youtube.com/" });
  window.document.body.innerHTML = `<ytd-rich-item-renderer>
    <a id="video-title-link" href="/watch?v=dQw4w9WgXcQ"><span id="video-title">Never Gonna</span></a>
    <ytd-channel-name><a href="/@rick">Rick Astley</a></ytd-channel-name>
  </ytd-rich-item-renderer>`;
  const link = window.document.querySelector("#video-title-link") as unknown as Element;
  expect(
    extractVideo(
      link,
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      window.document as unknown as Document,
    ),
  ).toMatchObject({ platform: "youtube", channelName: "Rick Astley", title: "Never Gonna" });
});

const dom = (url: string, html: string) => {
  const window = new Window({ url });
  window.document.body.innerHTML = html;
  const doc = window.document as unknown as Document;
  return { doc, video: doc.querySelector("video") as unknown as HTMLVideoElement };
};

test("videoDragUrl: a hover preview saves the video its link points to", () => {
  const { doc, video } = dom(
    "https://www.youtube.com/results?search_query=hi",
    `<ytd-video-preview><a href="/watch?v=nYxC9j1Bnrw&pp=x"><div><video></video></div></a></ytd-video-preview>`,
  );
  expect(videoDragUrl(video, doc)).toBe("https://www.youtube.com/watch?v=nYxC9j1Bnrw&pp=x");
});

test("previewLink finds the video link around a preview, not around other videos", () => {
  const preview = dom(
    "https://www.youtube.com/",
    `<a href="/watch?v=nYxC9j1Bnrw"><video></video></a>`,
  );
  expect(previewLink(preview.video, preview.doc)?.href).toBe(
    "https://www.youtube.com/watch?v=nYxC9j1Bnrw",
  );
  const promo = dom("https://www.youtube.com/", `<a href="/premium"><video></video></a>`);
  expect(previewLink(promo.video, promo.doc)).toBeUndefined();
  const player = dom("https://www.youtube.com/watch?v=nYxC9j1Bnrw", `<video></video>`);
  expect(previewLink(player.video, player.doc)).toBeUndefined();
});

test("videoDragUrl: a hover preview drops the preview's playback time from its link", () => {
  const { doc, video } = dom(
    "https://www.youtube.com/",
    `<a href="/watch?v=nYxC9j1Bnrw&t=1s"><video></video></a>`,
  );
  expect(videoDragUrl(video, doc)).toBe("https://www.youtube.com/watch?v=nYxC9j1Bnrw");
});

test("videoDragUrl: the playing video on a watch page saves the page at the current time", () => {
  const { doc, video } = dom(
    "https://www.youtube.com/watch?v=nYxC9j1Bnrw&list=PL1",
    `<div id="movie_player"><video></video></div>`,
  );
  Object.defineProperty(video, "currentTime", { value: 83.7, configurable: true });
  expect(videoDragUrl(video, doc)).toBe(
    "https://www.youtube.com/watch?v=nYxC9j1Bnrw&list=PL1&t=83",
  );
  Object.defineProperty(video, "currentTime", { value: 0.4, configurable: true });
  expect(videoDragUrl(video, doc)).toBe("https://www.youtube.com/watch?v=nYxC9j1Bnrw&list=PL1");
});

test("videoDragUrl: other platforms keep the page URL; non-video pages are ignored", () => {
  const vimeo = dom("https://vimeo.com/76979871", "<video></video>");
  expect(videoDragUrl(vimeo.video, vimeo.doc)).toBe("https://vimeo.com/76979871");
  const blog = dom("https://blog.example.com/post", "<video></video>");
  expect(videoDragUrl(blog.video, blog.doc)).toBeUndefined();
});

test("extractVideo finds the feed card of a preview that lives outside it", () => {
  const { doc, video } = dom(
    "https://www.youtube.com/results?search_query=hi",
    `<ytd-video-renderer>
       <a id="thumbnail" href="/watch?v=nYxC9j1Bnrw&pp=x"></a>
       <a id="video-title">hi</a>
       <ytd-channel-name><a href="/@billwurtz">bill wurtz</a></ytd-channel-name>
     </ytd-video-renderer>
     <ytd-video-preview><a href="/watch?v=nYxC9j1Bnrw&pp=x"><video></video></a></ytd-video-preview>`,
  );
  expect(extractVideo(video, "https://www.youtube.com/watch?v=nYxC9j1Bnrw", doc)).toMatchObject({
    title: "hi",
    channelName: "bill wurtz",
  });
});
