"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { verifyPage as copy } from "@/content/landing";
import { tokenFromLocation } from "@/lib/link-handoff";
import { isVerifyStatus, type VerifyStatus } from "@/lib/verify";
import { ResendForm } from "./resend-form";
import { useHydrated } from "./use-hydrated";

type State =
  | { kind: "idle" }
  | { kind: "submitting" }
  | { kind: "error"; message: string }
  /** linkToken: the expired link's token, so "send me a new link" can resend the same answers. */
  | { kind: "result"; status: VerifyStatus; linkToken?: string };

const headingClass =
  "mt-3 text-center font-display text-[clamp(2.5rem,9vw,4.25rem)] font-semibold leading-[0.95] tracking-[-0.03em] text-balance text-bestie-ink lowercase focus:outline-none";
const headingStyle = { fontVariationSettings: '"SOFT" 100, "WONK" 1' } as const;

function Kicker({ text }: { text: string }) {
  return (
    <p className="text-center font-hand text-2xl leading-none text-bestie-accent-strong sm:text-3xl">{text}</p>
  );
}

const noopSubscribe = () => () => {};

/** Where a confirmed link goes: answers in and email confirmed, so the profile exists. */
const ALL_SET_PATH = "/all-set";

// The token, read once per page load from `#token=` (or an older `?token=` link). Kept here
// because the address bar is cleared straight after, so a later read would find nothing.
let linkToken: string | null | undefined;
function readLinkToken(): string | null {
  linkToken ??= tokenFromLocation(window.location.search, window.location.hash);
  return linkToken;
}

/** Clears the token from the address bar and history, so it isn't shared, synced or reused. */
function dropTokenFromUrl() {
  try {
    window.history.replaceState(window.history.state, "", "/verify");
  } catch {
    // Old browsers without replaceState: harmless, the token is single use.
  }
}

/**
 * The confirm button. The page is static and the token never reaches the server until the
 * button's POST: it lives in the URL fragment, is read in the browser, and is cleared from the
 * address bar as soon as the page loads, whether or not the person confirms.
 */
export function VerifyPanel() {
  const hydrated = useHydrated();
  // undefined in the server HTML and during hydration.
  const token = useSyncExternalStore(noopSubscribe, readLinkToken, () => undefined);
  const [state, setState] = useState<State>({ kind: "idle" });
  const busyRef = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const router = useRouter();

  useEffect(() => {
    if (token !== undefined && (window.location.search || window.location.hash)) dropTokenFromUrl();
  }, [token]);

  // A link worth confirming: fetch /all-set ahead, so the move after a success is instant.
  useEffect(() => {
    if (token) router.prefetch(ALL_SET_PATH);
  }, [token, router]);

  function show(next: State) {
    setState(next);
    // Move focus to the new heading so screen readers announce the outcome.
    requestAnimationFrame(() => headingRef.current?.focus());
  }

  async function confirm() {
    if (busyRef.current) return;
    if (!token) return;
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
        show({ kind: "result", status, ...(status === "expired" ? { linkToken: token } : {}) });
        // replace, not push: Back must not land on the spent confirm button. The verified
        // result stays on screen, with a link, until /all-set takes over.
        if (status === "verified") router.replace(ALL_SET_PATH);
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

  // No token in the link at all: say so straight away, no button.
  const view: State = token === null && state.kind === "idle" ? { kind: "result", status: "invalid" } : state;

  if (view.kind === "result") {
    const result = copy.results[view.status];
    const verified = view.status === "verified";
    return (
      <section aria-labelledby="verify-heading">
        <Kicker text={verified ? copy.kickerVerified : copy.kicker} />
        <h1 id="verify-heading" ref={headingRef} tabIndex={-1} className={headingClass} style={headingStyle}>
          {result.heading}
        </h1>
        <p className="mx-auto mt-4 max-w-md text-center text-base leading-relaxed text-pretty text-bestie-ink-soft sm:text-lg">
          {result.body}
        </p>

        {verified ? (
          <div className="mt-8 text-center">
            <Link
              href={ALL_SET_PATH}
              replace
              className="inline-flex h-[46px] items-center rounded-full bg-bestie-ink px-6 font-bold text-bestie-paper transition hover:bg-bestie-ink/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-ink motion-reduce:transition-none"
            >
              {copy.allSetLink}
            </Link>
          </div>
        ) : (
          <div className="glass-card mt-8 rounded-[32px] p-5 sm:p-7">
            <h2 className="mb-3 font-bold text-bestie-ink">{copy.resendHeading}</h2>
            <ResendForm linkToken={view.linkToken ?? null} />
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
