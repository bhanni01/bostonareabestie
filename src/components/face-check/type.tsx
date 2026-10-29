import type { ReactNode, Ref } from "react";

// Kicker and headline for the face-check pages, the same type as /verify.

export function Kicker({ text }: { text: string }) {
  return <p className="text-center font-hand text-2xl leading-none text-bestie-accent-strong sm:text-3xl">{text}</p>;
}

export function Heading({ id, children, ref }: { id: string; children: ReactNode; ref?: Ref<HTMLHeadingElement> }) {
  return (
    <h1
      id={id}
      ref={ref}
      tabIndex={-1}
      className="mt-3 text-center font-display text-[clamp(2.5rem,9vw,4.25rem)] font-semibold leading-[0.95] tracking-[-0.03em] text-balance text-bestie-ink lowercase focus:outline-none"
      style={{ fontVariationSettings: '"SOFT" 100, "WONK" 1' }}
    >
      {children}
    </h1>
  );
}
