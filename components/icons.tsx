import { createElement, type CSSProperties, type SVGProps } from "react";

import { ICON_ATTRS, ICONS, type IconName } from "../lib/icons";

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, "ref"> {
  /** Width and height in px (default 24). */
  size?: number;
  strokeWidth?: number;
  style?: CSSProperties;
}

/** Any icon in the set, e.g. for a prop that takes "which icon". */
export type IconComponent = (props: IconProps) => React.JSX.Element;

/** The drawing rules live with the data in `lib/icons.ts`. */
function make(name: IconName, displayName: string): IconComponent {
  const Icon = ({ size = 24, strokeWidth, children: _children, ...props }: IconProps) =>
    createElement(
      "svg",
      {
        width: size,
        height: size,
        viewBox: ICON_ATTRS.viewBox,
        fill: ICON_ATTRS.fill,
        stroke: ICON_ATTRS.stroke,
        strokeWidth: strokeWidth ?? Number(ICON_ATTRS["stroke-width"]),
        strokeLinecap: ICON_ATTRS["stroke-linecap"],
        strokeLinejoin: ICON_ATTRS["stroke-linejoin"],
        // Decorative unless the caller names it.
        "aria-hidden": props["aria-label"] ? undefined : true,
        ...props,
      },
      ICONS[name].map(([tag, attrs], i) => createElement(tag, { key: i, ...attrs })),
    );
  Icon.displayName = displayName;
  return Icon;
}

// Exported under the names the app already used, so call sites read the same.
export const ArchiveRestore = make("archiveRestore", "ArchiveRestore");
export const ArrowDownToLine = make("arrowDownToLine", "ArrowDownToLine");
export const Check = make("check", "Check");
export const ChevronDown = make("chevronDown", "ChevronDown");
export const ChevronLeft = make("chevronLeft", "ChevronLeft");
export const ChevronRight = make("chevronRight", "ChevronRight");
export const CircleAlert = make("circleAlert", "CircleAlert");
export const CircleCheck = make("circleCheck", "CircleCheck");
export const Copy = make("copy", "Copy");
export const Download = make("download", "Download");
export const Ellipsis = make("ellipsis", "Ellipsis");
export const ExternalLink = make("externalLink", "ExternalLink");
export const FileText = make("fileText", "FileText");
export const Film = make("video", "Film");
export const FolderInput = make("folderInput", "FolderInput");
export const FolderMinus = make("folderMinus", "FolderMinus");
export const FolderPlus = make("folderPlus", "FolderPlus");
export const Folders = make("folders", "Folders");
export const Globe = make("globe", "Globe");
export const HardDrive = make("hardDrive", "HardDrive");
export const Image = make("image", "Image");
export const Inbox = make("inbox", "Inbox");
export const Info = make("info", "Info");
export const LayoutGrid = make("layoutGrid", "LayoutGrid");
export const Library = make("library", "Library");
export const Link = make("link", "Link");
export const ListFilter = make("listFilter", "ListFilter");
export const Loader2 = make("loader", "Loader2");
export const MessageSquare = make("post", "MessageSquare");
export const Monitor = make("monitor", "Monitor");
export const Moon = make("moon", "Moon");
export const Pencil = make("pencil", "Pencil");
export const Pin = make("pin", "Pin");
export const PinOff = make("pinOff", "PinOff");
export const Play = make("play", "Play");
export const Plus = make("plus", "Plus");
export const Quote = make("quote", "Quote");
export const RotateCcw = make("rotateCcw", "RotateCcw");
export const Search = make("search", "Search");
export const SearchX = make("searchX", "SearchX");
export const Settings = make("settings", "Settings");
export const Sun = make("sun", "Sun");
export const Trash2 = make("trash", "Trash2");
export const Undo2 = make("undo", "Undo2");
export const Upload = make("upload", "Upload");
export const X = make("x", "X");
export const ZoomIn = make("zoomIn", "ZoomIn");
