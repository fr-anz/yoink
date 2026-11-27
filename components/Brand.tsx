/**
 * The yoink! brand (docs/brand): the peeking cat and the hand-drawn wordmark.
 * The cat keeps its brand colours (ink with a white rim) in both themes, so it
 * stays visible on dark surfaces. The wordmark follows the text colour.
 */

const INK = "#18181b";

/** The peeking cat. Decorative: pair it with the wordmark or a text label. */
export function BrandMark({ size = 24, className = "" }: { size?: number; className?: string }) {
  return (
    <svg
      aria-hidden
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill={INK}
      className={`shrink-0 ${className}`}
    >
      <path fill="white" d="M4.4 47.5 9 42l44-5 5 9-5 6-11 1-4 .3-15 .9-4 1-13-4Z" />
      <g stroke="white" strokeWidth="2" strokeLinejoin="round" paintOrder="stroke fill">
        <path d="M5.7 27.5C4.9 22.8 4.1 11.1 7.2 9.9C9.8 8.8 18.1 14 22.1 16.9C28 14.5 34 13.7 39.6 14.8C43.1 10.6 50.1 4.3 53 5.3C55.8 6.3 55.8 17.4 55.4 22.2C60.9 29.3 63 38.4 59.1 45.2Q58.3 46.9 56.6 48.8C55.4 43.6 51.5 41 47.1 41.7C40.7 42.6 38.4 48.1 39.5 53.8C34.5 55.3 28.2 55.9 23.7 55.1C24.2 49 20.8 44.6 15.4 44C10.7 43.4 6.6 46 5.1 50.2C1.2 45.3 1.3 35.1 5.7 27.5Z" />
        <path d="M5.3 54.6C5.5 49.2 9.6 46 14.2 46.5C18.7 46.8 21.8 50.9 21.1 55.4Q20.6 60.1 15.5 59.6Q16 58.3 15.7 56.4Q15.5 55.6 15.1 56.5L13.9 59.8Q11.9 60.5 10.2 59.6Q10.9 57.8 10.5 56.1Q10.3 55.4 9.9 56.2L8.8 59Q5.1 58.8 5.3 54.6Z" />
        <path d="M41.8 51.5C41.7 47.4 44.4 44.4 48 44.1C52 43.6 55.1 46.8 55.3 51.3Q55.7 55.2 51.8 56Q51.9 54.4 51.3 53.2Q50.9 52.3 50.7 53.4L50.4 56.6Q48.6 57.5 47 56.9Q47.2 55.1 46.6 53.9Q46.2 53.1 46.1 54L45.7 56.7Q41.9 56.2 41.8 51.5Z" />
      </g>
      <g transform="rotate(-6 33 32)">
        <g fill="white">
          <ellipse cx="23" cy="32" rx="7.4" ry="8.2" />
          <ellipse cx="44" cy="31" rx="6.8" ry="7.6" />
          <path d="M31.3 39.4Q34.2 38.2 37.1 39.2C38 39.6 36.3 42.8 34.6 43Q33.1 43 31.1 40.7Q30.5 39.8 31.3 39.4Z" />
        </g>
        <ellipse cx="25.7" cy="30.7" rx="3.5" ry="4.5" />
        <ellipse cx="46.4" cy="29.8" rx="3.2" ry="4.1" />
      </g>
    </svg>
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
