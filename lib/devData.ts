/**
 * Dev-only fixtures for the "Demo data / Worst case" toggle (break-ui). Each state is
 * a whole vault: collections, items and the media they point at. The values are the
 * realistic worst case for every field the library renders, spread across the first
 * rows so one screen shows many failures at once. Media is described here and drawn
 * by the seeder (`components/dev/DevData.tsx`), so this module stays pure.
 */
import type { SavedItem, UserCategory } from "../types/vault";

export const DEV_DATA_STATES = ["worst", "empty", "one", "huge"] as const;
export type DevDataState = (typeof DEV_DATA_STATES)[number];

export const isDevDataState = (value: string | null): value is DevDataState =>
  (DEV_DATA_STATES as readonly string[]).includes(value ?? "");

/** An image to draw: a flat colour with a label, at the stored size. */
export interface DevMedia {
  hash: string;
  width: number;
  height: number;
  color: string;
  label: string;
}

export interface DevVault {
  categories: UserCategory[];
  items: SavedItem[];
  media: DevMedia[];
}

const NOW = Date.UTC(2026, 10, 29, 12);
const MIN = 60_000;

function category(
  id: string,
  name: string,
  icon: string,
  color: string,
  sortOrder: number,
  pinnedToDropDock = false,
): UserCategory {
  return {
    id,
    name,
    icon,
    color,
    defaultLayout: "masonry",
    pinnedToDropDock,
    sortOrder,
    createdAt: NOW - sortOrder * MIN,
  };
}

/** A saved item `minutesAgo` old (newest first is the default sort). */
function item(
  id: string,
  minutesAgo: number,
  fields: Partial<SavedItem> & Pick<SavedItem, "type" | "title">,
): SavedItem {
  const at = NOW - minutesAgo * MIN;
  return { id, categoryIds: [], isPinned: false, createdAt: at, updatedAt: at, ...fields };
}

const image = (hash: string, width: number, height: number) => ({
  primaryMediaHash: hash,
  imageMeta: { width, height, mimeType: "image/png", sizeBytes: width * height },
});

const LONG_DOMAIN = "bartholomew-fitzgerald.northwind-industries-holdings.example.com";
const LONG_URL =
  "https://northwind-industries-holdings.example.com/engineering/2026/04/why-our-layout-broke-on-long-names?utm_source=newsletter&utm_medium=email&utm_campaign=spring_launch_2026";

/** The classifier caps derived titles at 140 characters (`MAX_TITLE`), ellipsis included. */
const TITLE_AT_LIMIT =
  "The complete, unabridged guide to designing resilient interfaces for real-world data: long names, missing fields, translations, and huge…";

const LONG_QUOTE = `${"Demo data is chosen, usually without anyone noticing, to make the design look good: names that fit on one line, counts that never need a separator, every optional field filled in. ".repeat(12)}The full transcript lives at ${LONG_URL} and nowhere else.`;

const LONG_NOTES = `Follow up with Bartholomew about the rebrand timeline. ${"Need to confirm the asset list, the typography licences, and whether the Polish and Vietnamese locales ship in the first wave. ".repeat(10)}`;

const LONG_POST = Array.from(
  { length: 18 },
  (_, i) =>
    `${i + 1}/ Every rendered value has a worst case. The short ones break too: a one-letter name, a count of exactly 1, a missing avatar.`,
).join("\n\n");

function worst(): DevVault {
  const categories = [
    category(
      "c-reading",
      "Reading list — long-form essays & interviews to revisit someday",
      "📚",
      "#2563eb",
      0,
      true,
    ),
    category("c-ux", "UX", "🧑🏽‍💻", "#16a34a", 1, true),
    category("c-de", "Inspirationen für die Wohnzimmerrenovierung", "🛋️", "#d97706", 2, true),
    category("c-ar", "مراجع التصميم", "🎨", "#db2777", 3, true),
    category("c-ja", "日本旅行の計画とおすすめスポットまとめ", "🗾", "#7c3aed", 4, true),
    category("c-q", "Q", "", "#0891b2", 5),
    category(
      "c-client",
      "Client: Northwind Industries Holdings (2026 rebrand)",
      "🏢",
      "#475569",
      6,
    ),
  ];
  const all = categories.map((c) => c.id);

  const media: DevMedia[] = [
    { hash: "dev-a1", width: 1600, height: 900, color: "#1e3a8a", label: "Attachment 1" },
    { hash: "dev-a2", width: 900, height: 1600, color: "#9a3412", label: "Attachment 2" },
    {
      hash: "dev-screenshot",
      width: 1440,
      height: 9800,
      color: "#334155",
      label: "Full-page screenshot",
    },
    { hash: "dev-pano", width: 6000, height: 800, color: "#065f46", label: "Panorama" },
    {
      hash: "dev-thumb-video",
      width: 1280,
      height: 720,
      color: "#7f1d1d",
      label: "Video thumbnail",
    },
    { hash: "dev-tiny", width: 16, height: 16, color: "#f59e0b", label: "" },
    { hash: "dev-phone", width: 1170, height: 2532, color: "#4c1d95", label: "Phone screenshot" },
    { hash: "dev-photo", width: 4032, height: 3024, color: "#0f766e", label: "Photo" },
  ];

  const items: SavedItem[] = [
    // Row 1: long author, long handle, a URL with no break points, 4 attachments (2 missing).
    item("w-post-x", 1, {
      type: "post",
      title: "Full write-up here",
      url: "https://x.com/aleksandra_wk/status/1850000000000000000",
      domain: "x.com",
      postMeta: {
        platform: "x",
        authorName: "Aleksandra Wiśniewska-Kowalczyk",
        authorHandle: "@aleksandra_wisniewska_kowalczyk",
        bodyText: `Full write-up here: ${LONG_URL} 🧵👇`,
        publishedAt: NOW - 3 * MIN,
        attachmentHashes: ["dev-a1", "dev-a2", "dev-missing-1", "dev-missing-2"],
      },
      categoryIds: ["c-reading", "c-ux"],
    }),
    // A full-page screenshot: 1440×9800.
    item("w-img-tall", 2, {
      type: "image",
      title: "Screenshot 2026-11-29 at 14.32.07 (full page).png",
      domain: "northwind-industries-holdings.example.com",
      ...image("dev-screenshot", 1440, 9800),
    }),
    // Title at the classifier's 140-character limit, a long subdomain, no media at all.
    item("w-link-long", 3, {
      type: "link",
      title: TITLE_AT_LIMIT,
      url: `https://${LONG_DOMAIN}/guides/resilient-interfaces`,
      domain: LONG_DOMAIN,
      description: LONG_NOTES,
      categoryIds: ["c-reading"],
    }),
    // A long quote, one paragraph, ending in an unbreakable URL.
    item("w-quote-long", 4, {
      type: "quote",
      title: "Demo data is chosen…",
      quoteMeta: { text: LONG_QUOTE },
      sourcePageTitle:
        "Breaking UI on purpose: a field guide for design engineers who ship to production",
      domain: LONG_DOMAIN,
      sourcePageUrl: LONG_URL,
    }),
    // A 7.5:1 panorama.
    item("w-img-pano", 5, {
      type: "image",
      title: "Lofoten panorama, Reine at dawn",
      domain: "photos.example.com",
      ...image("dev-pano", 6000, 800),
      categoryIds: ["c-ja"],
    }),
    // A long video: title, channel and a timestamp past the hour.
    item("w-video", 6, {
      type: "video",
      title:
        "Designing for the worst case: a three-hour masterclass on resilient interfaces (full workshop, uncut, with Q&A)",
      url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10425s",
      domain: "youtube.com",
      thumbnailHash: "dev-thumb-video",
      videoMeta: {
        platform: "youtube",
        channelName: "Aleksandra Wiśniewska-Kowalczyk — Design Engineering",
        timestampSeconds: 10425,
      },
    }),
    // Reddit: headline post, handle that starts with "u/r".
    item("w-post-reddit", 7, {
      type: "post",
      title:
        "After 6 years of building design systems I finally understand why every component breaks with real data [long post, sorry]",
      domain: "reddit.com",
      postMeta: {
        platform: "reddit",
        authorHandle: "u/rustacean_rachel",
        bodyText: "",
        attachmentHashes: [],
      },
      categoryIds: ["c-ux"],
    }),
    // A display name that starts with an emoji, no avatar.
    item("w-post-emoji", 8, {
      type: "post",
      title: "ship it",
      domain: "bsky.app",
      postMeta: {
        platform: "bluesky",
        authorName: "🦊 Jo",
        authorHandle: "jo.bsky.social",
        bodyText: "ship it 🚢",
        attachmentHashes: [],
      },
    }),
    // Markup in a title must render as text.
    item("w-link-markup", 9, {
      type: "link",
      title: "<b>Breaking:</b> &amp; **markdown** isn't rendered — <script>alert(1)</script>",
      url: "https://example.com/escaping",
      domain: "example.com",
      description: "&lt;p&gt; double-escaped entities from a scraped meta description &lt;/p&gt;",
    }),
    // The image blob is gone (a damaged import).
    item("w-img-missing", 10, {
      type: "image",
      title: "IMG_20260412_183455_HDR~2.jpg",
      ...image("dev-missing-3", 4032, 3024),
    }),
    // Stacked diacritics (Vietnamese) and Thai in clamped, tight-leading text.
    item("w-link-vi", 11, {
      type: "link",
      title:
        "Hướng dẫn thiết kế giao diện người dùng: những lỗi thường gặp khi dữ liệu thật dài hơn",
      description: "การออกแบบส่วนติดต่อผู้ใช้สำหรับข้อมูลจริงที่ยาวกว่าที่คาดไว้มาก",
      url: "https://vnexpress.example.vn/thiet-ke",
      domain: "vnexpress.example.vn",
      categoryIds: ["c-de"],
    }),
    // A one-word quote with no source title and no domain.
    item("w-quote-short", 12, { type: "quote", title: "Yes.", quoteMeta: { text: "Yes." } }),
    // Right-to-left text in a left-to-right UI.
    item("w-post-ar", 13, {
      type: "post",
      title: "مراجعة التصميم",
      domain: "threads.net",
      postMeta: {
        platform: "threads",
        authorName: "ليلى عبد الرحمن",
        authorHandle: "@layla.design",
        bodyText: "مراجعة التصميم: البيانات الحقيقية أطول دائماً مما نتوقع. https://example.com/ar",
        attachmentHashes: [],
      },
      categoryIds: ["c-ar"],
    }),
    // A page with no <title>.
    item("w-link-untitled", 14, {
      type: "link",
      title: "",
      url: "https://intranet.example.com/",
      domain: "intranet.example.com",
    }),
    // A 16×16 image (a dragged favicon).
    item("w-img-tiny", 15, { type: "image", title: "favicon.png", ...image("dev-tiny", 16, 16) }),
    // A video with no thumbnail and no channel.
    item("w-video-bare", 16, {
      type: "video",
      title: "Untitled recording",
      url: "https://www.loom.com/share/abc",
      domain: "loom.com",
      videoMeta: { platform: "loom" },
    }),
    // Hacker News: title only, a two-letter handle.
    item("w-post-hn", 17, {
      type: "post",
      title: "Show HN: I built a browser extension to collect the good bits",
      domain: "news.ycombinator.com",
      postMeta: { platform: "hn", authorHandle: "pg", bodyText: "", attachmentHashes: [] },
    }),
    // The URL is the title (no <title>, the classifier falls back to the URL).
    item("w-link-url-title", 18, {
      type: "link",
      title:
        "https://docs.northwind-industries-holdings.example.com/api/v2/reference/endpoints/organizations/members/invitations/bulk-resend",
      url: "https://docs.northwind-industries-holdings.example.com/api/v2/reference/endpoints/organizations/members/invitations/bulk-resend",
      domain: "docs.northwind-industries-holdings.example.com",
    }),
    // A long thread, many paragraphs.
    item("w-post-thread", 19, {
      type: "post",
      title: "A thread on worst-case data",
      domain: "x.com",
      postMeta: {
        platform: "x",
        authorName: "Jo",
        authorHandle: "@jo",
        bodyText: LONG_POST,
        attachmentHashes: [],
      },
    }),
    // In every collection, pinned, with long notes.
    item("w-everywhere", 20, {
      type: "image",
      title: "Moodboard — final final v3",
      ...image("dev-photo", 4032, 3024),
      userNotes: LONG_NOTES,
      isPinned: true,
      categoryIds: all.filter((id) => id !== "c-q"),
    }),
    item("w-phone", 21, {
      type: "image",
      title: "Onboarding flow — step 4 of 9",
      domain: "dribbble.example.com",
      ...image("dev-phone", 1170, 2532),
      categoryIds: ["c-client"],
    }),
    item("w-trashed", 22, {
      type: "link",
      title: "Old draft (moved to Trash)",
      url: "https://example.com/old",
      domain: "example.com",
      deletedAt: NOW - 30 * MIN,
    }),
  ];
  return { categories, items, media };
}

function one(): DevVault {
  return {
    categories: [category("c-one", "Inbox zero", "✅", "#16a34a", 0, true)],
    items: [
      item("o-1", 1, {
        type: "link",
        title: "The only thing saved",
        url: "https://example.com/one",
        domain: "example.com",
        categoryIds: ["c-one"],
      }),
    ],
    media: [],
  };
}

const HUGE_NAMES = [
  "Inspiration",
  "Recipes to try",
  "Client — Northwind",
  "Typography",
  "Wohnzimmer",
  "日本旅行",
  "Reading list",
  "Gift ideas for the holidays",
  "UX research",
  "Färgpaletter",
];

/** The realistic upper end: 1,000 saved items and 60 collections. */
function huge(): DevVault {
  const categories = Array.from({ length: 60 }, (_, i) =>
    category(
      `h-c${i}`,
      `${HUGE_NAMES[i % HUGE_NAMES.length]} ${Math.floor(i / HUGE_NAMES.length) + 1}`,
      ["📚", "🍳", "🏢", "🔤", "🛋️", "🗾", "📖", "🎁", "🔬", "🎨"][i % 10] ?? "📁",
      ["#2563eb", "#16a34a", "#d97706", "#db2777", "#7c3aed", "#0891b2"][i % 6] ?? "#475569",
      i,
      i < 5,
    ),
  );
  const media: DevMedia[] = Array.from({ length: 8 }, (_, i) => ({
    hash: `dev-h${i}`,
    width: [1600, 900, 1200, 1080, 2400, 1000, 1500, 800][i] ?? 1000,
    height: [900, 1600, 1200, 1350, 1000, 1500, 1000, 1200][i] ?? 1000,
    color:
      ["#1e3a8a", "#9a3412", "#065f46", "#7f1d1d", "#4c1d95", "#0f766e", "#334155", "#a16207"][i] ??
      "#334155",
    label: `Image ${i + 1}`,
  }));
  const items = Array.from({ length: 1000 }, (_, i): SavedItem => {
    const categoryIds = [`h-c${i % 60}`];
    const kind = i % 4;
    if (kind === 0) {
      const m = media[i % media.length]!;
      return item(`h-${i}`, i, {
        type: "image",
        title: `Saved image ${i + 1}`,
        ...image(m.hash, m.width, m.height),
        categoryIds,
      });
    }
    if (kind === 1)
      return item(`h-${i}`, i, {
        type: "link",
        title: `Article ${i + 1}: notes on interface design at scale`,
        url: `https://example.com/a/${i}`,
        domain: "example.com",
        description: "A short description from the page's meta tags.",
        categoryIds,
      });
    if (kind === 2)
      return item(`h-${i}`, i, {
        type: "quote",
        title: `Quote ${i + 1}`,
        quoteMeta: {
          text: `Quote ${i + 1}: the best interface is the one that survives real data.`,
        },
        domain: "example.com",
        categoryIds,
      });
    return item(`h-${i}`, i, {
      type: "post",
      title: `Post ${i + 1}`,
      domain: "x.com",
      postMeta: {
        platform: "x",
        authorName: `Person ${i + 1}`,
        authorHandle: `@person${i + 1}`,
        bodyText: `Post number ${i + 1}, a sentence or two long.`,
        attachmentHashes: [],
      },
      categoryIds,
    });
  });
  return { categories, items, media };
}

/** The vault for a dev data state. */
export function devVault(state: DevDataState): DevVault {
  switch (state) {
    case "worst":
      return worst();
    case "one":
      return one();
    case "huge":
      return huge();
    default:
      return { categories: [], items: [], media: [] };
  }
}
