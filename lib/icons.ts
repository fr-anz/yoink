/**
 * ExtDrop's own icon set, as framework-free SVG data: extension pages render it
 * through `components/icons.tsx`, the floating dock through
 * `entrypoints/content/icons.ts` (plain DOM, no React).
 *
 * The drawing rules, so new icons match:
 * - 24×24 grid, live area 3.5–20.5; 1.75 px strokes, round caps and joins.
 * - Corners are soft (radius 2–3), like the UI's tiles; no sharp boxes.
 * - Dots (sun, status, "more") are small filled circles, not stroked rings.
 * - One idea per icon: fewer lines than stock sets, so they read at 13–16 px.
 */
import { box, CORE_ICONS, dot, path, ring, type IconNode } from "./icons-core";

export { ICON_ATTRS, type IconNode } from "./icons-core";

/** A tray: the base of upload, download, drop and inbox. */
const TRAY = "M4.5 14.5V17a2.5 2.5 0 0 0 2.5 2.5h10a2.5 2.5 0 0 0 2.5-2.5v-2.5";
/** A folder outline (collections). */
const FOLDER =
  "M3.5 7.5a2 2 0 0 1 2-2h3.3a1.5 1.5 0 0 1 1.1.45l1.6 1.55h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z";
const SEARCH = [ring(10.75, 10.75, 6.25), path("M15.5 15.5 20 20")] as const;
const PIN = [
  path("M9 3.75h6"),
  path("M10 3.75v4.9L7 12v1.5h10V12l-3-3.35v-4.9"),
  path("M12 13.5v6.75"),
];

export const ICONS = {
  ...CORE_ICONS,
  // Navigation and views
  layoutGrid: [
    box(4, 4, 6.5, 6.5, 2),
    box(13.5, 4, 6.5, 6.5, 2),
    box(4, 13.5, 6.5, 6.5, 2),
    box(13.5, 13.5, 6.5, 6.5, 2),
  ],
  folders: [
    path("M7 4.5h2.4l1.4 1.4h6.7a2 2 0 0 1 2 2v6.6"),
    path("M3.5 10a2 2 0 0 1 2-2h2.8l1.5 1.5h6.2a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H5.5a2 2 0 0 1-2-2z"),
  ],
  pin: PIN,
  pinOff: [...PIN, path("M4.5 4.5l15 15")],
  trash: [
    path("M4.5 7h15"),
    path("M9.5 7V5.5A1.5 1.5 0 0 1 11 4h2a1.5 1.5 0 0 1 1.5 1.5V7"),
    path("M6.5 7l.8 11.15A2 2 0 0 0 9.3 20h5.4a2 2 0 0 0 2-1.85L17.5 7"),
    path("M10.25 11v5"),
    path("M13.75 11v5"),
  ],
  settings: [
    path(
      "M10.34 5.1 10.67 3.1h2.66l.33 2 2.05.85 1.64-1.18 1.88 1.88-1.18 1.64.85 2.05 2 .33v2.66l-2 .33-.85 2.05 1.18 1.64-1.88 1.88-1.64-1.18-2.05.85-.33 2h-2.66l-.33-2-2.05-.85-1.64 1.18-1.88-1.88 1.18-1.64-.85-2.05-2-.33v-2.66l2-.33.85-2.05-1.18-1.64 1.88-1.88 1.64 1.18z",
    ),
    ring(12, 12, 2.75),
  ],
  library: [path("M5.5 4.5v15"), path("M9.5 4.5v15"), path("M13.75 5.25l4.75 14")],

  // Content types
  image: [box(3.5, 4.5, 17, 15, 3), dot(9, 9.5, 1.6), path("M4 17.5l4.5-4.5 4 4 2.5-2.5 5 5")],
  post: [
    path(
      "M6.5 4.5h11a3 3 0 0 1 3 3V14a3 3 0 0 1-3 3h-6L7 20v-3h-.5a3 3 0 0 1-3-3V7.5a3 3 0 0 1 3-3z",
    ),
    path("M8 9.25h8"),
    path("M8 12.5h5"),
  ],
  link: [
    path("M10 14a4 4 0 0 0 5.66 0l3-3A4 4 0 0 0 13 5.34l-1 1"),
    path("M14 10a4 4 0 0 0-5.66 0l-3 3A4 4 0 0 0 11 18.66l1-1"),
  ],
  video: [
    box(3.5, 5, 17, 14, 3),
    path("M10.5 9.6v4.8a.5.5 0 0 0 .75.43l4-2.4a.5.5 0 0 0 0-.86l-4-2.4a.5.5 0 0 0-.75.43z"),
  ],
  quote: [
    path("M10 13.5H6.5a2 2 0 0 1-2-2V9.5a2 2 0 0 1 2-2H8a2 2 0 0 1 2 2v4c0 2.3-1.3 3.7-3.5 4.5"),
    path("M19.5 13.5H16a2 2 0 0 1-2-2V9.5a2 2 0 0 1 2-2h1.5a2 2 0 0 1 2 2v4c0 2.3-1.3 3.7-3.5 4.5"),
  ],
  fileText: [
    path("M7 3.5h6.5L18 8v10.5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2z"),
    path("M13.5 3.5V8H18"),
    path("M8.5 12.5h7"),
    path("M8.5 16h5"),
  ],
  globe: [
    ring(12, 12, 8.5),
    path("M3.5 12h17"),
    path(
      "M12 3.5c2.25 2.4 3.4 5.25 3.4 8.5s-1.15 6.1-3.4 8.5c-2.25-2.4-3.4-5.25-3.4-8.5s1.15-6.1 3.4-8.5z",
    ),
  ],
  play: [path("M8 6.3v11.4a1 1 0 0 0 1.5.86l9.3-5.7a1 1 0 0 0 0-1.72L9.5 5.44A1 1 0 0 0 8 6.3z")],

  // Actions
  plus: [path("M12 5v14"), path("M5 12h14")],
  check: [path("M5 12.5 9.5 17 19 7.5")],
  ellipsis: [dot(6, 12, 1.6), dot(12, 12, 1.6), dot(18, 12, 1.6)],
  search: SEARCH,
  searchX: [...SEARCH, path("M8.5 8.5l4.5 4.5"), path("M13 8.5 8.5 13")],
  zoomIn: [...SEARCH, path("M10.75 8.25v5"), path("M8.25 10.75h5")],
  pencil: [path("M15.25 5.25a2.1 2.1 0 0 1 3 3L8.5 18l-4 1 1-4z"), path("M13.5 7l3.5 3.5")],
  copy: [
    path("M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5"),
    box(8.5, 8.5, 11.5, 11.5, 2.5),
  ],
  externalLink: [
    path("M18.5 13.5v4a2 2 0 0 1-2 2h-10a2 2 0 0 1-2-2v-10a2 2 0 0 1 2-2h4"),
    path("M14 4.5h5.5V10"),
    path("M19.5 4.5l-8 8"),
  ],
  download: [path("M12 4.5V15"), path("M7.5 10.5 12 15l4.5-4.5"), path(TRAY)],
  upload: [path("M12 15V4.5"), path("M7.5 9 12 4.5 16.5 9"), path(TRAY)],
  arrowDownToLine: [path("M12 4v11"), path("M7 10.5l5 5 5-5"), path("M5.5 20h13")],
  rotateCcw: [path("M4.5 12a7.5 7.5 0 1 0 2.2-5.3L4.5 9"), path("M4.5 4.5V9H9")],
  folderPlus: [path(FOLDER), path("M12 10.5v5"), path("M9.5 13h5")],
  folderMinus: [path(FOLDER), path("M9.5 13h5")],
  folderInput: [path(FOLDER), path("M8.5 13h6"), path("M12.5 10.5 15 13l-2.5 2.5")],
  archiveRestore: [
    box(3.5, 4, 17, 4.5, 1.5),
    path("M5 8.5v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-9"),
    path("M12 17.5v-6"),
    path("M9.5 14 12 11.5 14.5 14"),
  ],
  listFilter: [path("M4.5 7h15"), path("M7 12h10"), path("M9.5 17h5")],
  chevronDown: [path("M7 10l5 5 5-5")],
  chevronLeft: [path("M14.5 7l-5 5 5 5")],
  chevronRight: [path("M9.5 7l5 5-5 5")],

  // Appearance and storage
  sun: [
    ring(12, 12, 3.5),
    path("M12 3.25v1.5"),
    path("M12 19.25v1.5"),
    path("M3.25 12h1.5"),
    path("M19.25 12h1.5"),
    path("M5.8 5.8l1.05 1.05"),
    path("M17.15 17.15l1.05 1.05"),
    path("M5.8 18.2l1.05-1.05"),
    path("M17.15 6.85l1.05-1.05"),
  ],
  moon: [path("M19.5 14.5a7.5 7.5 0 0 1-10-10 7.5 7.5 0 1 0 10 10z")],
  monitor: [box(3.5, 4.5, 17, 11.5, 2.5), path("M9 20h6"), path("M12 16v4")],
  hardDrive: [
    box(3.5, 13, 17, 6.5, 2.5),
    path("M5.5 13l2-6.3A2 2 0 0 1 9.4 5.3h5.2a2 2 0 0 1 1.9 1.4l2 6.3"),
    dot(16.5, 16.25, 1),
  ],
} satisfies Record<string, IconNode>;

export type IconName = keyof typeof ICONS;
