import { useId } from 'react';

/**
 * The Aryaksha emblem: the Devanagari letter अ, first letter of "aksha" (axis),
 * leaning 23.44 degrees like Earth's own axis. Its lower curve is an orbit, with a satellite on it.
 */
export default function AryakshaMark({ size = 42 }: { size?: number }) {
  const gradient = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" role="img" aria-label="Aryaksha emblem">
      <defs>
        <linearGradient id={gradient} x1="6" y1="6" x2="58" y2="58" gradientUnits="userSpaceOnUse">
          <stop stopColor="#f6dfa6" /><stop offset=".45" stopColor="#d9a74a" /><stop offset="1" stopColor="#b57d2a" />
        </linearGradient>
      </defs>
      <g transform="translate(32 32) scale(.9) rotate(23.44) translate(-33.5 -33)" stroke={`url(#${gradient})`} strokeWidth="6">
        <path d="M12.5 17A10 10 0 1 1 22 30.5A12.5 12.5 0 1 1 8.6 46M22 30.5H47M47 9V57M36 9H59" />
        <circle cx="8.6" cy="45" r="5.2" fill="#7fd6be" stroke="none" />
      </g>
    </svg>
  );
}

/** Original lettering. Every A carries a crossbar set at the 23.44 degree axial tilt. */
export function AryakshaWordmark({ height = 20 }: { height?: number }) {
  const letterA = <><path d="M0 40L16 2L32 40" /><path d="M4.4 31.5L24.6 22.7" /></>;
  return (
    <svg className="wordmark" height={height} viewBox="-1 -3 306 46" fill="none" stroke="currentColor" strokeWidth="6.4" aria-hidden="true">
      <g transform="translate(3 0)">{letterA}</g>
      <path transform="translate(45 0)" d="M3 40V3H16A9.5 9.5 0 0 1 16 22H3M15 22L27 40" />
      <path transform="translate(78 0)" d="M0 0L15 21L30 0M15 21V40" />
      <g transform="translate(112 0)">{letterA}</g>
      <path transform="translate(154 0)" d="M3 0V40M27 0L4 23M12 16L28 40" />
      <path transform="translate(190 0)" d="M27 9A9 9 0 0 0 18.5 3H12A8.5 8.5 0 0 0 12 20H18.5A8.5 8.5 0 0 1 18.5 37H11A9 9 0 0 1 2 31" />
      <path transform="translate(229 0)" d="M3 0V40M29 0V40M3 20H29" />
      <g transform="translate(269 0)">{letterA}</g>
    </svg>
  );
}
