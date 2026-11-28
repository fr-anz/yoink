/**
 * The dock's icons as plain SVG elements: the same drawings as the extension
 * pages (`lib/icons.ts`), built without React because the dock runs in every tab.
 */
import { CORE_ICONS, ICON_ATTRS } from "../../lib/icons-core";

/** The icons the dock uses, by the role they play there. */
const DOCK_ICONS = {
  sparkles: "sparkles",
  inbox: "inbox",
  loader: "loader",
  undo: "undo",
  check: "circleCheck",
  alert: "circleAlert",
  info: "info",
  x: "x",
  video: "video",
} satisfies Record<string, keyof typeof CORE_ICONS>;

export type IconName = keyof typeof DOCK_ICONS;

const SVG_NS = "http://www.w3.org/2000/svg";

/** Build an icon from the shared set (24×24 grid, round strokes in the text colour). */
export function icon(
  doc: Document,
  name: IconName,
  size: number,
  className?: string,
): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, "svg");
  const attrs: Record<string, string> = {
    ...ICON_ATTRS,
    width: String(size),
    height: String(size),
    "aria-hidden": "true",
  };
  if (className) attrs.class = className;
  for (const [k, v] of Object.entries(attrs)) svg.setAttribute(k, v);
  for (const [tag, nodeAttrs] of CORE_ICONS[DOCK_ICONS[name]]) {
    const child = doc.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(nodeAttrs)) child.setAttribute(k, v);
    svg.append(child);
  }
  return svg;
}
