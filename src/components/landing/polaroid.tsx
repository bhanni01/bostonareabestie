import Image from "next/image";
import type { ReactNode } from "react";

type PolaroidProps = {
  caption: string;
  tilt: number;
  /** Optional real photo. When absent, `children` (an illustrated scene) fills the frame. */
  src?: string;
  children?: ReactNode;
  className?: string;
};

export function Polaroid({ caption, tilt, src, children, className = "" }: PolaroidProps) {
  return (
    <figure
      // Fixed padding: a % padding resolves against the containing block, which on desktop is
      // the whole hero (polaroids are absolutely positioned there), not the frame itself.
      className={`bg-bestie-paper p-2 pb-0 sm:p-2.5 sm:pb-0 xl:p-3 xl:pb-0 shadow-[0_1px_2px_rgb(74_22_34/0.12),0_16px_30px_-12px_rgb(74_22_34/0.35)] ${className}`}
      style={{ transform: `rotate(${tilt}deg)` }}
    >
      <div className="relative aspect-square w-full overflow-hidden bg-bestie-bg-deep">
        {src ? (
          <Image src={src} alt={caption} fill sizes="(min-width: 1280px) 220px, (min-width: 1024px) 170px, 140px" className="object-cover" />
        ) : (
          (children ?? <SceneFallback />)
        )}
        {/* faint print sheen */}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-white/15 via-transparent to-black/10" />
      </div>
      <figcaption className="flex min-h-[2.6em] items-center justify-center px-1 py-[0.35em] text-center text-balance font-hand text-base sm:text-lg xl:text-xl leading-tight text-bestie-ink">
        {caption}
      </figcaption>
    </figure>
  );
}

function SceneFallback() {
  return <div className="absolute inset-0 bg-gradient-to-b from-bestie-accent to-bestie-bg-deep" />;
}

/** Hanover St. pastry run: striped awning, brick, a tied box and two cannoli. */
export function CannoliScene({ label }: { label: string }) {
  return (
    <svg viewBox="0 0 200 200" role="img" aria-label={label} className="absolute inset-0 h-full w-full">
      <defs>
        <pattern id="bricks" width="24" height="12" patternUnits="userSpaceOnUse">
          <rect width="24" height="12" fill="#b4574a" />
          <path d="M0 0.5 H24 M0 6.5 H24 M6 0.5 V6.5 M18 6.5 V12" stroke="#94433a" strokeWidth="1" />
        </pattern>
        <linearGradient id="cannoli-table" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#e9d4b8" />
          <stop offset="1" stopColor="#d8bc98" />
        </linearGradient>
      </defs>

      {/* brick storefront + window */}
      <rect width="200" height="140" fill="url(#bricks)" />
      <rect x="28" y="56" width="144" height="74" rx="2" fill="#2f3b44" />
      <rect x="34" y="62" width="64" height="62" fill="#f3d9a6" opacity="0.9" />
      <rect x="102" y="62" width="64" height="62" fill="#f3d9a6" opacity="0.75" />
      <circle cx="66" cy="84" r="7" fill="#fffaf2" opacity="0.8" />
      <circle cx="134" cy="88" r="9" fill="#fffaf2" opacity="0.6" />

      {/* striped scalloped awning */}
      <g>
        {Array.from({ length: 10 }, (_, i) => (
          <rect key={i} x={i * 20} y="18" width="20" height="26" fill={i % 2 ? "#fffaf2" : "#c8324b"} />
        ))}
        {Array.from({ length: 10 }, (_, i) => (
          <circle key={i} cx={i * 20 + 10} cy="44" r="10" fill={i % 2 ? "#fffaf2" : "#c8324b"} />
        ))}
        <rect y="12" width="200" height="8" fill="#8e1f33" />
      </g>

      {/* cafe table */}
      <rect y="140" width="200" height="60" fill="url(#cannoli-table)" />
      <path d="M0 140 H200" stroke="#bfa07c" strokeWidth="2" />

      {/* pastry box tied with string */}
      <g transform="translate(22 128)">
        <path d="M0 22 L10 0 H78 L88 22 Z" fill="#f7f1e8" />
        <rect y="22" width="88" height="38" fill="#fffaf2" />
        <path d="M44 0 V60 M0 40 H88" stroke="#c8324b" strokeWidth="1.6" />
        <path d="M44 0 q-8 -10 -14 -2 q6 6 14 2 q8 -10 14 -2 q-6 6 -14 2" fill="none" stroke="#c8324b" strokeWidth="1.6" />
      </g>

      {/* two cannoli on a paper square */}
      <g transform="translate(118 150) rotate(-8)">
        <rect x="-4" y="6" width="74" height="34" fill="#fffaf2" opacity="0.9" />
        {[0, 18].map((dy) => (
          <g key={dy} transform={`translate(0 ${dy})`}>
            <rect x="8" y="4" width="50" height="14" rx="7" fill="#c98a4b" />
            <path d="M14 6 l4 10 M24 6 l4 10 M34 6 l4 10 M44 6 l4 10" stroke="#a96d36" strokeWidth="1.2" />
            <ellipse cx="8" cy="11" rx="5" ry="7" fill="#fff6e6" />
            <ellipse cx="58" cy="11" rx="5" ry="7" fill="#fff6e6" />
            <circle cx="6" cy="9" r="1.2" fill="#4a2a1a" />
            <circle cx="9" cy="13" r="1.2" fill="#4a2a1a" />
            <circle cx="60" cy="10" r="1.2" fill="#4a2a1a" />
            <circle cx="57" cy="14" r="1.2" fill="#4a2a1a" />
          </g>
        ))}
        <path d="M-2 40 l2 -4" stroke="#fff" strokeWidth="1" />
      </g>
    </svg>
  );
}

/** Charles River at dusk from the Esplanade: low sun, sailboats, Cambridge skyline. */
export function EsplanadeScene({ label }: { label: string }) {
  return (
    <svg viewBox="0 0 200 200" role="img" aria-label={label} className="absolute inset-0 h-full w-full">
      <defs>
        <linearGradient id="esp-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f08a9d" />
          <stop offset="0.55" stopColor="#f6b07c" />
          <stop offset="1" stopColor="#ffd9a0" />
        </linearGradient>
        <linearGradient id="esp-water" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#e7908f" />
          <stop offset="1" stopColor="#7a4a6e" />
        </linearGradient>
      </defs>

      <rect width="200" height="122" fill="url(#esp-sky)" />
      <circle cx="122" cy="112" r="26" fill="#fff1c9" />
      <circle cx="122" cy="112" r="36" fill="#fff1c9" opacity="0.25" />

      {/* far-bank skyline */}
      <path
        d="M0 122 V108 H14 V100 H22 V108 H34 V94 H40 V88 H44 V94 H50 V108 H66 V104 H80 V110 H150 V98 H158 V92 H164 V98 H172 V106 H186 V102 H200 V122 Z"
        fill="#9b5370"
        opacity="0.85"
      />

      {/* river with sun path */}
      <rect y="122" width="200" height="78" fill="url(#esp-water)" />
      <g stroke="#ffe7b8" strokeLinecap="round">
        <path d="M104 130 H140" strokeWidth="2.5" opacity="0.9" />
        <path d="M110 138 H134" strokeWidth="2" opacity="0.75" />
        <path d="M100 146 H146" strokeWidth="1.5" opacity="0.55" />
        <path d="M114 155 H130" strokeWidth="1.5" opacity="0.45" />
        <path d="M106 165 H138" strokeWidth="1" opacity="0.35" />
      </g>

      {/* sailboats */}
      <g fill="#fffaf2">
        <path d="M46 132 L46 104 L62 130 Z" />
        <path d="M44 132 L40 112 L45 112 Z" opacity="0.85" />
        <path d="M36 134 H66 L62 138 H40 Z" fill="#5a2a44" />
        <path d="M164 128 L164 110 L174 127 Z" opacity="0.9" />
        <path d="M158 129 H178 L175 132 H161 Z" fill="#5a2a44" />
      </g>

      {/* esplanade bank, lamp post and a leaning tree */}
      <path d="M0 176 Q60 168 120 178 T200 174 V200 H0 Z" fill="#4f2a45" />
      <g stroke="#3b1f34" strokeLinecap="round">
        <path d="M150 178 V146" strokeWidth="2" />
        <path d="M146 146 H154" strokeWidth="2" />
      </g>
      <circle cx="150" cy="143" r="3" fill="#ffe7b8" />
      <path d="M22 180 C24 160 20 150 28 132" stroke="#3b1f34" strokeWidth="3" fill="none" strokeLinecap="round" />
      <g fill="#5c2f4c">
        <circle cx="28" cy="126" r="16" />
        <circle cx="14" cy="134" r="11" />
        <circle cx="42" cy="134" r="10" />
      </g>
    </svg>
  );
}
