import type { ReactNode } from "react";

type SectionHeadingProps = {
  /** Used by the parent section's aria-labelledby. */
  id: string;
  children: ReactNode;
  /** Small handwritten line above the heading. */
  eyebrow?: string;
  className?: string;
};

export function SectionHeading({ id, children, eyebrow, className = "" }: SectionHeadingProps) {
  return (
    <div className={`text-center ${className}`}>
      {eyebrow ? (
        <p className="font-hand text-xl text-bestie-accent-strong sm:text-2xl">{eyebrow}</p>
      ) : null}
      <h2
        id={id}
        className="font-display text-4xl leading-[1.05] font-semibold tracking-tight text-balance text-bestie-ink lowercase sm:text-5xl lg:text-6xl"
      >
        {children}
      </h2>
    </div>
  );
}
