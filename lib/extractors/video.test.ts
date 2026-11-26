import { expect, test } from "bun:test";
import { Window } from "happy-dom";

import { extractVideo, parseTimestamp, videoInfoFromUrl } from "./video";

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
