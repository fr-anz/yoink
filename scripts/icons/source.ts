/**
 * yoink!'s icon set, as drawings. `bun run icons` (`scripts/icons/build.ts`) flattens
 * each one into a single filled path and writes `lib/icons-core.ts` and `lib/icons.ts`.
 *
 * The style is solid and soft: chunky rounded corners, lean details.
 * - 24×24 grid. Shapes fill 2–22; tiles are squircles (`squircle`, radius 5.5–8.5).
 * - Every line and every cut-out detail is 1.5 px (`LINE`), with round caps and joins.
 * - Details are cut out of the fill (`cut`, `hole`); they are never a second colour.
 * - Filled outlines with corners get `soft` so no corner is sharp.
 * - Glyphs that are only lines (chevrons, plus, link, download) stay 1.5 px lines.
 *
 * An icon is a list of steps applied in order: `add` and `line` add area, `cut` and
 * `hole` remove it. A step can be rotated with `rotate`.
 */

export const LINE = 1.5;

export type Step = {
  mode: "add" | "cut";
  d: string;
  /** Stroke the path at this width (round caps and joins) instead of filling it. */
  stroke?: number;
  /** Fill the path and round its corners by stroking it at this width too. */
  soften?: number;
  /** Rotation in degrees around the grid centre. */
  rotate?: number;
};

// --- Steps -----------------------------------------------------------------------

/** Filled area. */
export const add = (d: string, soften = 0): Step => ({ mode: "add", d, soften });
/** A 1.5 px line (or `width`). */
export const line = (d: string, width = LINE): Step => ({ mode: "add", d, stroke: width });
/** A 1.5 px line cut out of what is drawn so far (or `width`, e.g. a gap around a shape). */
export const cut = (d: string, width = LINE): Step => ({ mode: "cut", d, stroke: width });
/** A filled shape cut out of what is drawn so far. */
export const hole = (d: string, soften = 0): Step => ({ mode: "cut", d, soften });
export const rotate = (deg: number, steps: Step[]): Step[] =>
  steps.map((s) => ({ ...s, rotate: deg }));

/** How much `soften` rounds a filled shape's corners. */
const SOFT = 2;
const SOFTER = 2.5;

// --- Shapes ----------------------------------------------------------------------

const n = (v: number) => Number(v.toFixed(3)).toString();

/** A circle as a path. */
export const circle = (cx: number, cy: number, r: number) =>
  `M${n(cx - r)} ${n(cy)}a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0z`;

/**
 * A smooth (squircle) corner at (cx, cy): it starts `r` before the corner along the
 * incoming direction (dx1, dy1) and ends `r` after it along the outgoing one.
 */
export function corner(
  cx: number,
  cy: number,
  [dx1, dy1]: [number, number],
  [dx2, dy2]: [number, number],
  r: number,
) {
  const before = (k: number) => `${n(cx - dx1 * k * r)} ${n(cy - dy1 * k * r)}`;
  const after = (k: number) => `${n(cx + dx2 * k * r)} ${n(cy + dy2 * k * r)}`;
  const mid = `${n(cx + (dx2 - dx1) * 0.146 * r)} ${n(cy + (dy2 - dy1) * 0.146 * r)}`;
  return `C${before(0.529)} ${before(0.293)} ${mid}C${after(0.293)} ${after(0.529)} ${after(1)}`;
}

const R: [number, number] = [1, 0];
const D: [number, number] = [0, 1];
const L: [number, number] = [-1, 0];
const U: [number, number] = [0, -1];

/** A tile with squircle corners. */
export const squircle = (x: number, y: number, w: number, h: number, r: number) => {
  const X = x + w;
  const Y = y + h;
  return (
    `M${n(x + r)} ${n(y)}H${n(X - r)}${corner(X, y, R, D, r)}V${n(Y - r)}${corner(X, Y, D, L, r)}` +
    `H${n(x + r)}${corner(x, Y, L, U, r)}V${n(y + r)}${corner(x, y, U, R, r)}Z`
  );
};

/** A folder: a squircle body with a tab on the top left. */
export const folder = (x: number, y: number, w: number, h: number, r: number) => {
  const X = x + w;
  const Y = y + h;
  const top = y + 2.5; // where the tab meets the body
  return (
    `M${n(x)} ${n(y + 3.75)}A3.75 3.75 0 0 1 ${n(x + 3.75)} ${n(y)}h2.6a2.5 2.5 0 0 1 1.77.73` +
    `L${n(x + 9.9)} ${n(top)}H${n(X - r)}${corner(X, top, R, D, r)}V${n(Y - r)}` +
    `${corner(X, Y, D, L, r)}H${n(x + r)}${corner(x, Y, L, U, r)}Z`
  );
};

/** A gear with rounded teeth (round them further with `soften`). */
export function gear(teeth = 8, outer = 8.1, inner = 6.3, width = 0.42) {
  const pts: string[] = [];
  const half = Math.PI / teeth;
  for (let i = 0; i < teeth; i++) {
    const a = (2 * Math.PI * i) / teeth - Math.PI / 2;
    for (const [ang, r] of [
      [a - half * width * 1.25, inner],
      [a - half * width * 0.75, outer],
      [a + half * width * 0.75, outer],
      [a + half * width * 1.25, inner],
    ] as const) {
      pts.push(`${n(12 + r * Math.cos(ang))} ${n(12 + r * Math.sin(ang))}`);
    }
  }
  return `M${pts.join("L")}Z`;
}

/** A four-point sparkle centred on (cx, cy) with radius r. */
const sparkle = (cx: number, cy: number, r: number) => {
  const k = r * 0.25; // how far the curves pull in toward the centre
  return (
    `M${n(cx)} ${n(cy - r)}C${n(cx + k * 0.4)} ${n(cy - k)} ${n(cx + k)} ${n(cy - k * 0.4)} ${n(cx + r)} ${n(cy)}` +
    `C${n(cx + k)} ${n(cy + k * 0.4)} ${n(cx + k * 0.4)} ${n(cy + k)} ${n(cx)} ${n(cy + r)}` +
    `C${n(cx - k * 0.4)} ${n(cy + k)} ${n(cx - k)} ${n(cy + k * 0.4)} ${n(cx - r)} ${n(cy)}` +
    `C${n(cx - k)} ${n(cy - k * 0.4)} ${n(cx - k * 0.4)} ${n(cy - k)} ${n(cx)} ${n(cy - r)}Z`
  );
};

// --- Shared parts ----------------------------------------------------------------

/** An open tray: the base of download and upload. */
const TRAY = "M3 15v.5c0 2.8 0 4.2.9 5.1.9.9 2.3.9 5.1.9h6c2.8 0 4.2 0 5.1-.9.9-.9.9-2.3.9-5.1V15";
const DISC = circle(12, 12, 10);
const LENS = circle(11, 11, 8.75);
const HANDLE = "M16.75 16.75l4.75 4.75";
const FOLDER = folder(2, 3.5, 20, 18, 6);
const PIN = rotate(40, [
  add(
    "M8.25 4.25a2 2 0 0 1 2-2h3.5a2 2 0 0 1 2 2v.1a1.6 1.6 0 0 1-.9 1.45l-.35.17v3.3l2.75 2.5a2.6 2.6 0 0 1 .85 1.93v.3a1.5 1.5 0 0 1-1.5 1.5H7.4a1.5 1.5 0 0 1-1.5-1.5v-.3a2.6 2.6 0 0 1 .85-1.93l2.75-2.5v-3.3l-.35-.17a1.6 1.6 0 0 1-.9-1.45z",
    SOFT,
  ),
  line("M12 15v6.5"),
]);

// --- The set ---------------------------------------------------------------------

/** The icons the floating dock uses: built into their own module so the dock stays small. */
export const CORE = {
  inbox: [add(squircle(2, 2, 20, 20, 8.5)), cut("M1 13h6.25l1.9 2.75h5.7l1.9-2.75H23")],
  x: [line("M6.5 6.5l11 11"), line("M17.5 6.5l-11 11")],
  undo: [line("M9 14.5 4 9.5l5-5"), line("M4 9.5h10.5a5.5 5.5 0 0 1 0 11H11")],
  info: [add(DISC), cut("M12 11v6"), hole(circle(12, 7.75, 1))],
  circleCheck: [add(DISC), cut("M8.25 12.25l2.5 2.5 5-5")],
  circleAlert: [add(DISC), cut("M12 7v6"), hole(circle(12, 16.25, 1))],
  loader: [line("M21 12a9 9 0 1 1-6.2-8.56")],
  video: [
    add(squircle(2, 4, 20, 16, 7.5)),
    hole(
      "M10.4 9.7v4.6a.75.75 0 0 0 1.12.65l3.9-2.3a.75.75 0 0 0 0-1.3l-3.9-2.3a.75.75 0 0 0-1.12.65z",
      SOFT,
    ),
  ],
  sparkles: [add(sparkle(10.5, 10.25, 6), SOFTER), add(sparkle(18.25, 16.9, 1.9), SOFT)],
} satisfies Record<string, Step[]>;

export const ICONS = {
  // Navigation and views
  layoutGrid: [
    add(squircle(2, 2, 8.75, 8.75, 3.5)),
    add(squircle(13.25, 2, 8.75, 8.75, 3.5)),
    add(squircle(2, 13.25, 8.75, 8.75, 3.5)),
    add(squircle(13.25, 13.25, 8.75, 8.75, 3.5)),
  ],
  folders: [
    add(folder(5, 2, 17, 15, 5)),
    cut(folder(2, 6.5, 17, 15.5, 5), 3),
    add(folder(2, 6.5, 17, 15.5, 5)),
  ],
  pin: PIN,
  pinOff: [...PIN, cut("M3 3l18 18", 4.5), line("M3 3l18 18")],
  trash: [
    line("M3 6.25h18"),
    line("M8.75 6.25V5.5a3 3 0 0 1 3-3h.5a3 3 0 0 1 3 3v.75"),
    add("M6.4 9.25h11.2l-.8 9.2a2.75 2.75 0 0 1-2.75 2.5H9.95a2.75 2.75 0 0 1-2.75-2.5z", SOFTER),
    cut("M10.25 12.5v4.5"),
    cut("M13.75 12.5v4.5"),
  ],
  settings: [add(gear(), SOFTER), hole(circle(12, 12, 2.75))],
  library: [
    add(squircle(2.5, 3, 4.5, 18, 2)),
    add(squircle(8.75, 3, 4.5, 18, 2)),
    ...rotate(-18, [add(squircle(16.25, 3.5, 4.5, 17, 2))]),
  ],

  // Content types
  image: [
    add(squircle(2, 2.75, 20, 18.5, 8)),
    hole(circle(8.5, 8.75, 1.75)),
    cut("M1 18.5 7.5 12.5l4.5 4 3-2.75 8 6.5"),
  ],
  post: [
    add(squircle(2, 2.5, 20, 16, 7)),
    add("M6.5 16.5 5.4 21.1a.6.6 0 0 0 .92.64L11.5 18z", SOFT),
    cut("M7.5 8.75h9"),
    cut("M7.5 12.5h5.5"),
  ],
  link: [
    line("M10 14a4 4 0 0 0 5.66 0l3-3A4 4 0 0 0 13 5.34l-1 1"),
    line("M14 10a4 4 0 0 0-5.66 0l-3 3A4 4 0 0 0 11 18.66l1-1"),
  ],
  text: [add(squircle(2, 2, 20, 20, 8.5)), cut("M7.5 8.5h9"), cut("M12 8.5v8")],
  fileText: [add(squircle(3.5, 2, 17, 20, 6.5)), cut("M8 8h8"), cut("M8 12h8"), cut("M8 16h4.5")],
  globe: [
    add(DISC),
    cut("M2 12h20"),
    cut("M12 2c2.6 2.75 3.9 6.1 3.9 10S14.6 19.25 12 22c-2.6-2.75-3.9-6.1-3.9-10S9.4 4.75 12 2z"),
  ],
  play: [
    add(
      "M7 5.3v13.4a1.5 1.5 0 0 0 2.27 1.29l11.1-6.7a1.5 1.5 0 0 0 0-2.58L9.27 4.01A1.5 1.5 0 0 0 7 5.3z",
      SOFT,
    ),
  ],

  // Actions
  plus: [line("M12 5v14"), line("M5 12h14")],
  check: [line("M5 12.5 9.5 17 19 7")],
  ellipsis: [add(circle(5, 12, 2)), add(circle(12, 12, 2)), add(circle(19, 12, 2))],
  search: [add(LENS), line(HANDLE)],
  searchX: [add(LENS), line(HANDLE), cut("M8.75 8.75l4.5 4.5"), cut("M13.25 8.75l-4.5 4.5")],
  zoomIn: [add(LENS), line(HANDLE), cut("M11 8v6"), cut("M8 11h6")],
  pencil: [
    add(
      "M15.6 4.9a2.6 2.6 0 0 1 3.5 3.5L9.6 17.9a3.5 3.5 0 0 1-1.5.9l-3.3.95a.8.8 0 0 1-1-1l.95-3.3a3.5 3.5 0 0 1 .9-1.5z",
      SOFT,
    ),
    cut("M13 7.25l3.75 3.75"),
  ],
  copy: [
    add(squircle(2, 2, 14.5, 14.5, 5.5)),
    cut(squircle(7.5, 7.5, 14.5, 14.5, 5.5), 3),
    add(squircle(7.5, 7.5, 14.5, 14.5, 5.5)),
  ],
  externalLink: [
    line("M21 13.5V15a6 6 0 0 1-6 6H9a6 6 0 0 1-6-6V9a6 6 0 0 1 6-6h1.5"),
    line("M15 3h6v6"),
    line("M21 3l-8.5 8.5"),
  ],
  download: [line("M12 2.75V15"), line("M7.5 10.75 12 15.25l4.5-4.5"), line(TRAY)],
  upload: [line("M12 15.25V3"), line("M7.5 7.25 12 2.75l4.5 4.5"), line(TRAY)],
  arrowDownToLine: [line("M12 3v13"), line("M7.5 11.75 12 16.25l4.5-4.5"), line("M5 21h14")],
  rotateCcw: [line("M3.5 12A8.5 8.5 0 1 0 6 6L3.5 8.5"), line("M3.5 3.5v5h5")],
  folderPlus: [add(FOLDER), cut("M12 11.75v5.5"), cut("M9.25 14.5h5.5")],
  folderMinus: [add(FOLDER), cut("M9.25 14.5h5.5")],
  folderInput: [add(FOLDER), cut("M8.5 14.5h6.5"), cut("M12.75 12l2.5 2.5-2.5 2.5")],
  archiveRestore: [
    add(squircle(2, 2.5, 20, 5.5, 2.5)),
    add(`M3.5 9.5h17v5.5${corner(20.5, 21, D, L, 6)}H9.5${corner(3.5, 21, L, U, 6)}Z`),
    cut("M12 18v-5.5"),
    cut("M9.5 15 12 12.5l2.5 2.5"),
  ],
  listFilter: [line("M4 7h16"), line("M7 12h10"), line("M10 17h4")],
  chevronDown: [line("M7 10l5 5 5-5")],
  chevronLeft: [line("M14.5 7l-5 5 5 5")],
  chevronRight: [line("M9.5 7l5 5-5 5")],

  // Appearance and storage
  sun: [
    add(circle(12, 12, 4.75)),
    line("M12 2v1.5"),
    line("M12 20.5V22"),
    line("M2 12h1.5"),
    line("M20.5 12H22"),
    line("M4.93 4.93 6 6"),
    line("M18 18l1.07 1.07"),
    line("M4.93 19.07 6 18"),
    line("M18 6l1.07-1.07"),
  ],
  moon: [add("M21 14.6A9 9 0 1 1 9.4 3a7 7 0 0 0 11.6 11.6z", SOFT)],
  monitor: [add(squircle(2, 2.5, 20, 14.5, 6)), line("M12 17v4"), line("M8 21h8")],
  hardDrive: [
    line("M4.5 12.5 6.6 6A3 3 0 0 1 9.45 4h5.1a3 3 0 0 1 2.85 2l2.1 6.5"),
    add(squircle(2, 12, 20, 9.5, 4.5)),
    hole(circle(17, 16.75, 1)),
    cut("M6.5 16.75h5"),
  ],
} satisfies Record<string, Step[]>;
