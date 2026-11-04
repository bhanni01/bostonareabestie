import { site } from "@/config/site";

// The logo: two dots (you and a new friend) over one smile. Plain SVG, so it works in pages,
// generated icons (next/og) and anywhere else. Drawn on an 80x80 grid.
const { ink: INK, accentStrong: PINK } = site.colors;

export function LogoMark({ size = 24, title }: { size?: number; title?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 80 80"
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      <circle cx="27" cy="34" r="10" fill={INK} />
      <circle cx="53" cy="34" r="10" fill={PINK} />
      <path d="M20 54 Q40 68 60 54" fill="none" stroke={INK} strokeWidth="7" strokeLinecap="round" />
    </svg>
  );
}
