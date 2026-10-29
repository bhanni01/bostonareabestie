"use client";

import Link from "next/link";
import { site } from "@/config/site";
import { faceSession as copy } from "@/content/face-check";
import type { FaceCheckStatus } from "@/lib/face-check";
import { Heading, Kicker } from "./type";

export type SessionProblem =
  | { kind: "missing" }
  | { kind: "expired" }
  | { kind: "closed"; status: Exclude<FaceCheckStatus, "open"> };

/** What /photos and /selfie show instead of the form when there is no usable check in this tab. */
export function SessionNotice({ problem, kicker }: { problem: SessionProblem; kicker: string }) {
  const text = problem.kind === "closed" ? copy.closed[problem.status] : copy[problem.kind];
  const offerContact = problem.kind !== "closed" || problem.status === "failed";
  return (
    <section aria-labelledby="face-heading">
      <Kicker text={kicker} />
      <Heading id="face-heading">{text.heading}</Heading>
      <p className="mx-auto mt-4 max-w-md text-center text-base leading-relaxed text-pretty text-bestie-ink-soft sm:text-lg">
        {text.body}
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        {offerContact ? (
          <a
            href={`mailto:${site.legal.email}`}
            className="inline-flex h-[46px] items-center rounded-full border-2 border-bestie-ink px-6 font-bold text-bestie-ink transition hover:bg-bestie-ink/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-ink motion-reduce:transition-none"
          >
            {copy.contactLabel}
          </a>
        ) : null}
        <Link
          href="/"
          className="inline-flex h-[46px] items-center rounded-full bg-bestie-ink px-6 font-bold text-bestie-paper transition hover:bg-bestie-ink/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-ink motion-reduce:transition-none"
        >
          {copy.homeLabel}
        </Link>
      </div>
    </section>
  );
}
