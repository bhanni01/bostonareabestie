"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { emailFormCopy, resendCopy as copy } from "@/content/landing";
import { checkEmail } from "@/lib/email";
import { HONEYPOT_FIELD } from "@/lib/honeypot";
import { retryAfterSeconds } from "@/lib/retry-after";
import { readVerifyEmail, readVerifyHandle } from "@/lib/verify";
import { useTurnstile } from "@/components/turnstile/use-turnstile";
import { useHydrated } from "./use-hydrated";

const noopSubscribe = () => () => {};
const COOLDOWN_MS = 30_000;

const inputBox =
  "h-[46px] w-full rounded-[16px] bg-black/5 px-4 text-[16px] text-bestie-ink placeholder:text-bestie-ink-soft transition-shadow focus:outline-none focus:ring-2 focus:ring-bestie-accent-strong aria-[invalid=true]:ring-2 aria-[invalid=true]:ring-bestie-error motion-reduce:transition-none";

type Status = { kind: "idle" } | { kind: "sending" } | { kind: "sent" } | { kind: "error"; message: string };

/**
 * "send me a new link". New signups resend by a secret, never by email: the handle the signup
 * left in sessionStorage (on /welcome), or `linkToken`, the spent or expired token from the link
 * the person just opened (on /verify). Without either it asks for the email, which only works
 * for signups saved before migration 007. The API answers the same 200 whether or not a link
 * went out, so the confirmation copy is deliberately vague.
 */
export function ResendForm({ linkToken = null }: { linkToken?: string | null }) {
  const id = useId();
  const hydrated = useHydrated();
  // Read once React owns the DOM: the server snapshot is null, so hydration matches.
  const stored = useSyncExternalStore(noopSubscribe, readVerifyEmail, () => null);
  const storedHandle = useSyncExternalStore(noopSubscribe, readVerifyHandle, () => null);
  const handle = linkToken ?? storedHandle;
  const [typed, setTyped] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const busyRef = useRef(false);
  const honeypotRef = useRef<HTMLInputElement>(null);
  const { containerRef: turnstileRef, getToken: getTurnstileToken } = useTurnstile("resend");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busyRef.current) return;

    const check = handle ? null : checkEmail(stored ?? typed);
    if (check && !check.ok) {
      setFieldError(emailFormCopy.malformedError);
      return;
    }
    setFieldError(null);
    busyRef.current = true;
    setStatus({ kind: "sending" });

    try {
      // Fresh bot-check token per attempt; null is left out and the server decides.
      const turnstileToken = (await getTurnstileToken()) ?? undefined;
      const res = await fetch("/api/verify/resend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(handle ? { handle } : { email: check?.email }),
          [HONEYPOT_FIELD]: honeypotRef.current?.value ?? "",
          turnstileToken,
        }),
      });
      if (res.ok) {
        setStatus({ kind: "sent" });
        // Hold the button for a bit so a double tap doesn't burn the hourly cap.
        timerRef.current = setTimeout(() => {
          busyRef.current = false;
          setStatus((s) => (s.kind === "sent" ? { kind: "idle" } : s));
        }, COOLDOWN_MS);
        return;
      }
      setStatus({
        kind: "error",
        message:
          res.status === 429
            ? copy.errors.rateLimited(retryAfterSeconds(res.headers.get("Retry-After")))
            : res.status === 403
              ? copy.errors.botCheck
              : copy.errors.server,
      });
    } catch {
      setStatus({ kind: "error", message: copy.errors.network });
    }
    busyRef.current = false;
  }

  const sending = status.kind === "sending";
  const sent = status.kind === "sent";
  const inputId = `${id}-email`;
  const errorId = `${id}-error`;

  return (
    <form noValidate onSubmit={onSubmit} aria-busy={sending} className="relative flex flex-col gap-3">
      {stored || handle ? (
        <p className="text-sm text-bestie-ink-soft">{stored ? copy.storedNote : copy.linkNote}</p>
      ) : (
        <div className="flex flex-col gap-2">
          <label htmlFor={inputId} className="text-sm font-bold text-bestie-ink">
            {copy.emailLabel}
          </label>
          <input
            id={inputId}
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            placeholder={copy.emailPlaceholder}
            disabled={!hydrated}
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
              setFieldError(null);
            }}
            aria-invalid={fieldError ? true : undefined}
            aria-describedby={errorId}
            className={inputBox}
          />
          <p id={errorId} className="text-sm font-medium text-bestie-error empty:hidden">
            {fieldError ?? ""}
          </p>
        </div>
      )}

      {/* Honeypot, same field as the other forms. */}
      <input
        ref={honeypotRef}
        type="text"
        name={HONEYPOT_FIELD}
        tabIndex={-1}
        aria-hidden="true"
        autoComplete="off"
        defaultValue=""
        className="pointer-events-none absolute -left-[9999px] h-px w-px opacity-0"
      />

      {/* Turnstile: invisible unless Cloudflare needs a click. */}
      <div ref={turnstileRef} className="empty:hidden" />

      <button
        type="submit"
        disabled={!hydrated || sending || sent}
        className="h-[46px] rounded-[16px] bg-bestie-accent px-5 font-bold text-bestie-ink transition hover:bg-bestie-accent/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-accent-strong disabled:cursor-not-allowed disabled:opacity-70 motion-reduce:transition-none"
      >
        {sending ? copy.submittingLabel : sent ? copy.sentLabel : copy.submitLabel}
      </button>

      <p role="status" className="text-sm leading-relaxed text-bestie-ink empty:sr-only">
        {sent ? copy.sent : ""}
      </p>
      <p role="alert" className="text-sm font-medium text-bestie-error empty:hidden">
        {status.kind === "error" ? status.message : ""}
      </p>
    </form>
  );
}
