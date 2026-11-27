import frogMark from "../docs/brand/icon.svg?url";

/** Decorative frog mark, paired with the wordmark or a text label. */
export function BrandMark({ size = 24, className = "" }: { size?: number; className?: string }) {
  return (
    <img
      src={frogMark}
      alt=""
      width={size}
      height={size}
      draggable={false}
      className={`shrink-0 ${className}`}
    />
  );
}

/** The hand-drawn "yoink!" lettering, cropped to its strokes. Its accessible name is "yoink!". */
export function Wordmark({ height = 16, className = "" }: { height?: number; className?: string }) {
  // Strokes span x 9–133 and y 8–57 (5.5 px wide), plus the dots.
  const [x, y, w, h] = [5, 4, 132, 56];
  return (
    <svg
      role="img"
      aria-label="yoink!"
      height={height}
      width={(height * w) / h}
      viewBox={`${x} ${y} ${w} ${h}`}
      className={className}
    >
      <path
        d="M9 20v12q0 10 9 10t9-10V20m0 14v10q0 13-14 13 M53 31q0-11-9-11t-9 11 9 11 9-11Z M63 21v21 M74 42V21m0 10q0-11 9-11t9 11v11 M103 8v34m1-10 12-12m-10 10 12 12 M133 9l-3 22"
        fill="none"
        stroke="currentColor"
        strokeWidth="5.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <g fill="currentColor">
        <circle cx="63" cy="10" r="3" />
        <circle cx="129" cy="41" r="3.4" />
      </g>
    </svg>
  );
}
