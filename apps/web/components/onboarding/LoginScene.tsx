'use client';

import { useId } from 'react';
import { useLoginBackground } from '@/lib/client/useLoginBackground';

/** [x, y, angle, size] of each leaf along the stem, bottom to top. */
const LEAVES = [
  [205, 800, -152, 1.5],
  [262, 690, -18, 1.62],
  [300, 560, -160, 1.38],
  [352, 452, -26, 1.3],
  [392, 342, -166, 1.08],
  [448, 250, -34, 0.98],
  [492, 172, -100, 0.86],
] as const;

/** The drawing itself. Ops shows the same one, small, as the original to go back to. */
export function LoginSprig({ className = 'login-sprig' }: { className?: string }) {
  const leaf = useId();
  return (
    <svg viewBox="0 0 700 900" preserveAspectRatio="xMidYMax meet" className={className}>
      <defs>
        <linearGradient id={leaf} x1="0" y1="0" x2="1" y2="0">
          <stop stopColor="var(--color-primary-300)" stopOpacity=".1" />
          <stop offset="1" stopColor="var(--color-primary-200)" stopOpacity=".5" />
        </linearGradient>
      </defs>
      <path d="M150 920C210 760 300 600 360 430S450 230 492 172" className="fill-none stroke-primary-200/50" strokeWidth="5" strokeLinecap="round" />
      {LEAVES.map(([x, y, angle, size], i) => (
        <g key={y} transform={`translate(${x} ${y}) rotate(${angle}) scale(${size})`}>
          <g className="login-leaf" style={{ animationDelay: `${i * 70}ms` }}>
            <path d="M0 0C28-52 92-66 158-14C104 40 40 44 0 0Z" fill={`url(#${leaf})`} />
            <path d="M6 0C50-8 96-12 140-13" className="fill-none stroke-on-dark/25" strokeWidth="1.6" strokeLinecap="round" />
          </g>
        </g>
      ))}
    </svg>
  );
}

/**
 * Backdrop of the auth hero: one oversized sprig, the leaf of the logo and of the home page dividers.
 * A photo set in Ops replaces it. Decorative only.
 */
export function LoginScene() {
  const { url, hasPhoto } = useLoginBackground();

  if (hasPhoto && url) {
    return (
      <div className="login-scene" aria-hidden>
        {/* eslint-disable-next-line @next/next/no-img-element -- admin photo with a runtime URL */}
        <img src={url} alt="" className="login-scene-photo" fetchPriority="high" decoding="async" />
      </div>
    );
  }
  return (
    <div className="login-scene" aria-hidden>
      <LoginSprig />
    </div>
  );
}
