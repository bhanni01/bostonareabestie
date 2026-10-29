"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { verifyPage as copy } from "@/content/landing";
import { rememberFaceToken } from "@/lib/face-check";
import { isTokenShape, isVerifyStatus, type VerifyStatus } from "@/lib/verify";
import { ResendForm } from "./resend-form";
import { useHydrated } from "./use-hydrated";

type State =
  | { kind: "idle" }
  | { kind: "submitting" }
  | { kind: "error"; message: string }
  /** faceCheck: the server started a face check and its token is in sessionStorage. */
  | { kind: "result"; status: VerifyStatus; faceCheck: boolean };

const headingClass =
  "mt-3 text-center font-display text-[clamp(2.5rem,9vw,4.25rem)] font-semibold leading-[0.95] tracking-[-0.03em] text-balance text-bestie-ink lowercase focus:outline-none";
const headingStyle = { fontVariationSettings: '"SOFT" 100, "WONK" 1' } as const;

function Kicker({ text }: { text: string }) {
  return (
    <p className="text-center font-hand text-2xl leading-none text-bestie-accent-strong sm:text-3xl">{text}</p>
  );
}

/** Drops ?token= from the address bar and history once it is spent, so it isn't shared or reused. */
function dropTokenFromUrl() {
  try {
    window.history.replaceState(window.history.state, "", "/verify");
  } catch {
    // Old browsers without replaceState: harmless, the token is single use.
  }
}

/**
 * The confirm button. The server only tells this component whether the URL holds a
 * well-formed token; the token itself is read from location at click time, so it never
 * appears in the server-rendered HTML or the RSC payload.
 */
export function VerifyPanel({ hasToken }: { hasToken: boolean }) {
  const hydrated = useHydrated();
  const [state, setState] = useState<State>(
    hasToken ? { kind: "idle" } : { kind: "result", status: "invalid", faceCheck: false },
  );
  const busyRef = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  function show(next: State) {
    setState(next);
    // Move focus to the new heading so screen readers announce the outcome.
    requestAnimationFrame(() => headingRef.current?.focus());
  }

  async function confirm() {
    if (busyRef.current) return;
    const token = new URLSearchParams(window.location.search).get("token");
    if (!isTokenShape(token)) {
      dropTokenFromUrl();
      show({ kind: "result", status: "invalid", faceCheck: false });
      return;
    }
    busyRef.current = true;
    setState({ kind: "submitting" });
    try {
      const res = await fetch("/api/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
        referrerPolicy: "no-referrer",
      });
      const body: unknown = await res.json().catch(() => null);
      const status =
        res.ok && body && typeof body === "object" && "status" in body && isVerifyStatus(body.status)
          ? body.status
          : null;
      if (status) {
        dropTokenFromUrl();
        const faceToken =
          status === "verified" && body && typeof body === "object" && "faceToken" in body && isTokenShape(body.faceToken)
            ? body.faceToken
            : null;
        if (faceToken) rememberFaceToken(faceToken);
        show({ kind: "result", status, faceCheck: faceToken !== null });
      } else {
        // Errors keep focus on the button; the alert region announces them.
        setState({
          kind: "error",
          message:
            res.status === 429
              ? copy.errors.rateLimited
              : res.status === 503
                ? copy.errors.unavailable
                : copy.errors.server,
        });
      }
    } catch {
      setState({ kind: "error", message: copy.errors.network });
    }
    busyRef.current = false;
  }

  if (state.kind === "result") {
    const result = copy.results[state.status];
    const verified = state.status === "verified";
    return (
      <section aria-labelledby="verify-heading">
        <Kicker text={verified ? copy.kickerVerified : copy.kicker} />
        <h1 id="verify-heading" ref={headingRef} tabIndex={-1} className={headingClass} style={headingStyle}>
          {result.heading}
        </h1>
        <p className="mx-auto mt-4 max-w-md text-center text-base leading-relaxed text-pretty text-bestie-ink-soft sm:text-lg">
          {result.body}
        </p>

        {verified && state.faceCheck ? (
          <div className="glass-card mt-8 flex flex-col gap-4 rounded-[32px] p-5 sm:p-7">
            <h2 className="font-bold text-bestie-ink">{copy.faceCheck.heading}</h2>
            <p className="leading-relaxed text-bestie-ink-soft">{copy.faceCheck.body}</p>
            <Link
              href="/photos"
              className="flex h-[52px] items-center justify-center rounded-[16px] bg-bestie-accent px-5 text-lg font-bold text-bestie-ink transition hover:bg-bestie-accent/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-accent-strong motion-reduce:transition-none"
            >
              {copy.faceCheck.button}
            </Link>
          </div>
        ) : verified ? (
          <>
            <ol className="glass-card mt-8 flex flex-col gap-5 rounded-[32px] p-5 sm:p-7">
              {copy.nextSteps.map((step, i) => (
                <li key={step.title} className="flex gap-4">
                  <span
                    aria-hidden="true"
                    className="flex size-9 shrink-0 items-center justify-center rounded-full bg-bestie-ink font-display text-lg font-semibold text-bestie-paper"
                  >
                    {i + 1}
                  </span>
                  <div>
                    <h2 className="font-bold text-bestie-ink">{step.title}</h2>
                    <p className="mt-1 leading-relaxed text-bestie-ink-soft">{step.body}</p>
                  </div>
                </li>
              ))}
            </ol>
            <div className="mt-8 text-center">
              <Link
                href="/"
                className="inline-flex h-[46px] items-center rounded-full bg-bestie-ink px-6 font-bold text-bestie-paper transition hover:bg-bestie-ink/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-ink motion-reduce:transition-none"
              >
                {copy.homeLabel}
              </Link>
            </div>
          </>
        ) : (
          <div className="glass-card mt-8 rounded-[32px] p-5 sm:p-7">
            <h2 className="mb-3 font-bold text-bestie-ink">{copy.resendHeading}</h2>
            <ResendForm />
          </div>
        )}
      </section>
    );
  }

  const submitting = state.kind === "submitting";
  return (
    <section aria-labelledby="verify-heading">
      <Kicker text={copy.kicker} />
      <h1 id="verify-heading" ref={headingRef} tabIndex={-1} className={headingClass} style={headingStyle}>
        {copy.heading}
      </h1>
      <p className="mx-auto mt-4 max-w-md text-center text-base leading-relaxed text-pretty text-bestie-ink-soft sm:text-lg">
        {copy.intro}
      </p>
      <div className="glass-card mt-8 flex flex-col gap-3 rounded-[32px] p-5 sm:p-7">
        <button
          type="button"
          onClick={confirm}
          disabled={!hydrated || submitting}
          aria-busy={submitting}
          className="h-[52px] rounded-[16px] bg-bestie-accent px-5 text-lg font-bold text-bestie-ink transition hover:bg-bestie-accent/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-accent-strong disabled:cursor-not-allowed disabled:opacity-70 motion-reduce:transition-none"
        >
          {submitting ? copy.submitting : copy.button}
        </button>
        <p role="alert" className="text-center text-sm font-medium text-bestie-error empty:hidden">
          {state.kind === "error" ? state.message : ""}
        </p>
      </div>
    </section>
  );
}
