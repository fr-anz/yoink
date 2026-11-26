import { lineText, readableText } from "./dom";
import type { ExtractedPost } from "../../types/vault";

const ORIGIN = "https://news.ycombinator.com";

/** `<span class="age" title="2024-05-01T12:00:00 1714564800">` → epoch ms. */
function ageTime(row: Element | null | undefined): number | undefined {
  const title = row?.querySelector(".age")?.getAttribute("title") ?? "";
  const unix = Number(title.split(" ")[1]);
  if (Number.isFinite(unix) && unix > 0) return unix * 1000;
  const iso = Date.parse(`${title.split(" ")[0]}Z`);
  return Number.isFinite(iso) ? iso : undefined;
}

/** Hacker News stories (`tr.athing` + subtext row) and comments (`tr.athing.comtr`). */
export function extractHackerNews(el: Element, _pageUrl: string): ExtractedPost | undefined {
  let row = el.closest("tr.athing");
  // The subtext row (author, age) follows the story row; dragging from it still counts.
  if (!row) {
    const prev = el.closest("tr")?.previousElementSibling;
    if (prev?.matches("tr.athing")) row = prev;
  }
  const id = row?.getAttribute("id");
  if (!row || !id) return undefined;
  const permalink = `${ORIGIN}/item?id=${id}`;

  if (row.classList.contains("comtr")) {
    const author = lineText(row.querySelector(".hnuser"));
    return {
      platform: "hn",
      permalink,
      authorHandle: author,
      bodyText: readableText(row.querySelector(".commtext")),
      publishedAt: ageTime(row),
      imageUrls: [],
    };
  }

  const subtext = row.nextElementSibling;
  const author = lineText(subtext?.querySelector(".hnuser"));
  // Self posts (Ask/Show HN) show their text in `.toptext` on the item page.
  const top = row.ownerDocument?.querySelector(".fatitem .toptext");
  return {
    platform: "hn",
    permalink,
    title: lineText(row.querySelector(".titleline > a")),
    authorHandle: author,
    bodyText: readableText(top),
    publishedAt: ageTime(subtext),
    imageUrls: [],
  };
}
