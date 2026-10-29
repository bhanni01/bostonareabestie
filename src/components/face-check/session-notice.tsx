"use client";

import Link from "next/link";
import { ChevronLeft } from "@/components/icons";
import { site } from "@/config/site";
import { faceSession as copy } from "@/content/face-check";
import { chatCopy } from "@/content/signup";
import type { FaceCheckStatus } from "@/lib/face-check";
import { BestieSays, BestieTitle, FlowCard, FlowHeader, focusRing, iconButton, primaryButton } from "./flow-frame";

export type SessionProblem =
  | { kind: "missing" }
  | { kind: "expired" }
  | { kind: "closed"; status: Exclude<FaceCheckStatus, "open"> };

/** What /photos and /selfie show instead of the form when there is no usable check in this tab. */
export function SessionNotice({ problem, step }: { problem: SessionProblem; step: string }) {
  const text = problem.kind === "closed" ? copy.closed[problem.status] : copy[problem.kind];
  const offerContact = problem.kind !== "closed" || problem.status === "failed";
  return (
    <FlowCard>
      <FlowHeader
        start={
          <Link href="/" aria-label={copy.homeLabel} className={`${iconButton} active:bg-bestie-bg ${focusRing}`}>
            <ChevronLeft />
          </Link>
        }
        title={<BestieTitle name={chatCopy.botName} sub={chatCopy.botSub} />}
        step={step}
        progress={problem.kind === "closed" ? 100 : 0}
      />
      <section aria-labelledby="face-heading" className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 pt-5 pb-4">
        <h1 id="face-heading" tabIndex={-1} className="sr-only">
          {text.heading}
        </h1>
        <BestieSays>{text.heading}</BestieSays>
        <BestieSays>{text.body}</BestieSays>
      </section>
      <div className="flex flex-col gap-2 border-t border-bestie-ink/10 bg-bestie-paper/85 px-4 pt-3 pb-[max(16px,env(safe-area-inset-bottom))] backdrop-blur-md">
        {offerContact ? (
          <a href={`mailto:${site.legal.email}`} className={`${primaryButton} ${focusRing}`}>
            {copy.contactLabel}
          </a>
        ) : null}
        <Link
          href="/"
          className={`inline-flex min-h-11 items-center justify-center rounded-full text-[15px] font-semibold underline underline-offset-4 ${focusRing}`}
        >
          {copy.homeLabel}
        </Link>
      </div>
    </FlowCard>
  );
}
