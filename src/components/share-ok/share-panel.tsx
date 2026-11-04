"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useHydrated } from "@/components/verify/use-hydrated";
import { shareOkPage as copy } from "@/content/share-ok";
import { tokenFromLocation } from "@/lib/link-handoff";
import { isShareOkStatus, SHARE_OK_PATH, type ShareOkStatus } from "@/lib/share-ok";

type State =
  | { kind: "idle" }
  | { kind: "submitting" }
  | { kind: "error"; message: string }
  | { kind: "result"; status: ShareOkStatus };

const headingClass =
  "mt-3 text-center font-display text-[clamp(2.5rem,9vw,4.25rem)] font-semibold leading-[0.95] tracking-[-0.03em] text-balance text-bestie-ink lowercase focus:outline-none";

const noopSubscribe = () => () => {};

// Read once per page load, because the address bar is cleared straight after.
let linkToken: string | null | undefined;
function readLinkToken(): string | null {
  linkToken ??= tokenFromLocation(window.location.search, window.location.hash);
  return linkToken;
}

function dropTokenFromUrl() {
  try {
    window.history.replaceState(window.history.state, "", SHARE_OK_PATH);
  } catch {
    // Old browsers without replaceState: harmless, the token is single use.
  }
}

/**
 * The yes button. The token lives in the URL fragment, is read in the browser, and is cleared
 * from the address bar as soon as the page loads. It reaches the server only in the POST.
 */
export function SharePanel() {
  const hydrated = useHydrated();
  const token = useSyncExternalStore(noopSubscribe, readLinkToken, () => undefined);
  const [state, setState] = useState<State>({ kind: "idle" });
  const busyRef = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (token !== undefined && (window.location.search || window.location.hash)) dropTokenFromUrl();
  }, [token]);

  async function confirm() {
    if (busyRef.current || !token) return;
    busyRef.current = true;
    setState({ kind: "submitting" });
    try {
      const res = await fetch("/api/share-ok", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
        referrerPolicy: "no-referrer",
      });
      const body: unknown = await res.json().catch(() => null);
      const status =
        res.ok && body && typeof body === "object" && "status" in body && isShareOkStatus(body.status)
          ? body.status
          : null;
      if (status) {
        setState({ kind: "result", status });
        requestAnimationFrame(() => headingRef.current?.focus());
      } else {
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

  const view: State = token === null && state.kind === "idle" ? { kind: "result", status: "invalid" } : state;

  if (view.kind === "result") {
    const result = copy.results[view.status];
    return (
      <section aria-labelledby="share-heading">
        <p className="text-center font-hand text-2xl leading-none text-bestie-accent-strong sm:text-3xl">{copy.kicker}</p>
        <h1 id="share-heading" ref={headingRef} tabIndex={-1} className={headingClass}>
          {result.heading}
        </h1>
        <p className="mx-auto mt-4 max-w-md text-center text-base leading-relaxed text-pretty text-bestie-ink-soft sm:text-lg">
          {result.body}
        </p>
        <div className="mt-8 text-center">
          <Link
            href="/"
            className="inline-flex h-[46px] items-center rounded-full bg-bestie-ink px-6 font-bold text-bestie-paper transition hover:bg-bestie-ink/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-ink motion-reduce:transition-none"
          >
            {copy.home}
          </Link>
        </div>
      </section>
    );
  }

  const submitting = state.kind === "submitting";
  return (
    <section aria-labelledby="share-heading">
      <p className="text-center font-hand text-2xl leading-none text-bestie-accent-strong sm:text-3xl">{copy.kicker}</p>
      <h1 id="share-heading" ref={headingRef} tabIndex={-1} className={headingClass}>
        {copy.heading}
      </h1>
      <p className="mx-auto mt-4 max-w-md text-center text-base leading-relaxed text-pretty text-bestie-ink-soft sm:text-lg">
        {copy.intro}
      </p>
      <div className="glass-card mt-8 flex flex-col gap-3 rounded-[32px] p-5 sm:p-7">
        <button
          type="button"
          onClick={confirm}
          disabled={!hydrated || submitting || !token}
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
