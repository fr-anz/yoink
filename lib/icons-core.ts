/**
 * The core of the icon set (`lib/icons.ts`): the shared helpers and attributes, plus
 * the icons the floating dock uses. It is its own module so the dock, which loads in
 * every tab, bundles only these few drawings and not the whole set.
 */
export type IconNode = ReadonlyArray<
  readonly [tag: string, attrs: Readonly<Record<string, string>>]
>;

export const path = (d: string) => ["path", { d }] as const;
export const dot = (cx: number, cy: number, r = 1.15) =>
  [
    "circle",
    { cx: `${cx}`, cy: `${cy}`, r: `${r}`, fill: "currentColor", stroke: "none" },
  ] as const;
export const ring = (cx: number, cy: number, r: number) =>
  ["circle", { cx: `${cx}`, cy: `${cy}`, r: `${r}` }] as const;
export const box = (x: number, y: number, w: number, h: number, rx: number) =>
  ["rect", { x: `${x}`, y: `${y}`, width: `${w}`, height: `${h}`, rx: `${rx}` }] as const;

export const CORE_ICONS = {
  inbox: [
    path("M3.75 13h4.5l1.5 2.5h4.5l1.5-2.5h4.5"),
    path(
      "M6.1 6.3A2 2 0 0 1 7.95 5h8.1a2 2 0 0 1 1.85 1.3l2.35 6.2v5a2 2 0 0 1-2 2H5.75a2 2 0 0 1-2-2v-5z",
    ),
  ],
  x: [path("M7 7l10 10"), path("M17 7 7 17")],
  undo: [path("M9 13.5 4.5 9 9 4.5"), path("M4.5 9h10a5 5 0 0 1 0 10H11")],
  info: [ring(12, 12, 8.5), path("M12 11v5"), dot(12, 8)],
  circleCheck: [ring(12, 12, 8.5), path("M8.5 12.25l2.3 2.3 4.7-4.7")],
  circleAlert: [ring(12, 12, 8.5), path("M12 7.75v5"), dot(12, 16)],
  loader: [path("M20 12a8 8 0 1 1-5.5-7.6")],
  video: [
    box(3.5, 5, 17, 14, 3),
    path("M10.5 9.6v4.8a.5.5 0 0 0 .75.43l4-2.4a.5.5 0 0 0 0-.86l-4-2.4a.5.5 0 0 0-.75.43z"),
  ],
  sparkles: [
    path(
      "M11 3.5c.6 3.9 2.6 5.9 6.5 6.5-3.9.6-5.9 2.6-6.5 6.5-.6-3.9-2.6-5.9-6.5-6.5 3.9-.6 5.9-2.6 6.5-6.5z",
    ),
    path(
      "M18 14.5c.3 1.4.85 1.95 2.25 2.25-1.4.3-1.95.85-2.25 2.25-.3-1.4-.85-1.95-2.25-2.25 1.4-.3 1.95-.85 2.25-2.25z",
    ),
  ],
} satisfies Record<string, IconNode>;

/** Shared SVG attributes: 24 grid, 1.75 px round strokes in the current text colour. */
export const ICON_ATTRS = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  "stroke-width": "1.75",
  "stroke-linecap": "round",
  "stroke-linejoin": "round",
} as const;
