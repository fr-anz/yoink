import { Pin } from "lucide-react";
import type { CSSProperties } from "react";

import { useBlobUrl } from "../hooks/useBlobUrl";

const PAPER_SLOTS = [
  "left-[9%] top-[13%] -rotate-[7deg]",
  "left-[29%] top-[8%] rotate-[2deg]",
  "left-[49%] top-[14%] rotate-[8deg]",
];

function Paper({ hash, slot }: { hash?: string; slot: number }) {
  const src = useBlobUrl(hash);
  return (
    <div
      className={`absolute aspect-[4/3] w-[44%] overflow-hidden rounded-[9px] border-[3px] border-white bg-white shadow-[0_4px_10px_-2px_rgb(0_0_0/0.25)] transition-transform duration-300 ease-spring group-hover/folder:-translate-y-[14%] group-data-[over=true]/folder:-translate-y-[26%] ${PAPER_SLOTS[slot]}`}
      style={{ transitionDelay: `${slot * 35}ms` }}
    >
      {src && (
        <img
          src={src}
          alt=""
          draggable={false}
          className="h-full w-full animate-fade object-cover"
        />
      )}
    </div>
  );
}

/**
 * A category as a physical folder. The papers peeking out are the newest
 * saved previews, so the folder shows what is inside before it is opened.
 * Hover (or a drag over it) tips the front open; the papers rise.
 */
export function FolderTile({
  icon,
  color,
  count,
  thumbs,
  pinned = false,
  over = false,
  size = "lg",
  className = "",
}: {
  icon?: string;
  color?: string;
  count: number;
  /** Up to three preview blob hashes, newest first. */
  thumbs: readonly string[];
  pinned?: boolean;
  /** Something is being dragged over the folder. */
  over?: boolean;
  size?: "sm" | "lg";
  className?: string;
}) {
  const c = color || "#8e8e93";
  const back = `color-mix(in oklab, ${c} 82%, black)`;
  // An empty folder shows no paper; a folder with items but no previews shows one blank sheet.
  const papers: Array<string | undefined> = thumbs.length
    ? thumbs.slice(0, 3)
    : count > 0
      ? [undefined]
      : [];
  return (
    <div
      data-over={over}
      className={`group/folder relative aspect-[6/5] w-full [perspective:900px] ${className}`}
      style={{ "--folder": c } as CSSProperties}
    >
      <div
        className="absolute top-0 left-0 h-[22%] w-[40%] rounded-t-[14px]"
        style={{ background: back }}
      />
      <div
        className="absolute top-0 left-[30%] h-[22%] w-[16%] origin-bottom-left skew-x-[32deg] rounded-tr-[10px]"
        style={{ background: back }}
      />
      <div
        className="absolute inset-x-0 top-[9%] bottom-[2%] rounded-[18px] shadow-[inset_0_1px_0_rgb(255_255_255/0.25)]"
        style={{ background: back }}
      />
      {papers.map((hash, i) => (
        <Paper key={hash ?? i} hash={hash} slot={papers.length === 1 ? 1 : i} />
      ))}
      <div
        className="absolute inset-x-0 bottom-0 flex h-[64%] origin-bottom flex-col items-start justify-between rounded-[18px] p-[9%] text-left text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.45),0_12px_24px_-12px_rgb(0_0_0/0.45)] transition-transform duration-300 ease-spring group-hover/folder:[transform:rotateX(-12deg)] group-data-[over=true]/folder:[transform:rotateX(-22deg)]"
        style={{
          background: `linear-gradient(180deg, color-mix(in oklab, ${c} 62%, white) 0%, ${c} 100%)`,
        }}
      >
        <div className="flex w-full items-start justify-between">
          <span className={`leading-none drop-shadow-sm ${size === "sm" ? "text-lg" : "text-2xl"}`}>
            {icon || "📁"}
          </span>
          {pinned && (
            <span
              title="Pinned to the drop dock"
              className="flex size-6 items-center justify-center rounded-full bg-white/25 backdrop-blur-sm"
            >
              <Pin size={12} className="rotate-45" fill="currentColor" />
            </span>
          )}
        </div>
        <span
          className={`font-medium tabular-nums opacity-90 ${size === "sm" ? "text-[10px]" : "text-xs"}`}
        >
          {count.toLocaleString()} {count === 1 ? "item" : "items"}
        </span>
      </div>
    </div>
  );
}
