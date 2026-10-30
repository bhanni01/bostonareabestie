"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { site } from "@/config/site";
import { emailFormCopy } from "@/content/landing";
import { track } from "@/lib/analytics";
import { getAttribution } from "@/lib/attribution";
import { checkEmail, detectSchool } from "@/lib/email";
import { useKeyboardLift } from "./use-keyboard-lift";

type Placement = "hero" | "bottom";

function buildSignupUrl(email: string): string {
  const url = new URL(site.signupPath, window.location.origin);
  url.searchParams.set("email", email);

  const current = new URLSearchParams(window.location.search);
  for (const [key, value] of current) {
    if (key.startsWith("utm_") && value) url.searchParams.set(key, value);
  }
  for (const [key, value] of Object.entries(site.utmDefaults)) {
    if (!current.get(key)) url.searchParams.set(key, value);
  }

  return url.origin === window.location.origin
    ? `${url.pathname}${url.search}${url.hash}`
    : url.toString();
}

export function EmailForm({ placement }: { placement: Placement }) {
  const inputId = `${placement}-email`;
  const errorId = `${placement}-email-error`;
  const hintId = `${placement}-email-hint`;

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submittingRef = useRef(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const honeypotRef = useRef<HTMLInputElement>(null);

  const { lifted, onFocus, onBlur, dismiss } = useKeyboardLift({ wrapperRef, inputRef });

  // Back-button from /signup restores this page from bfcache; unlock the form.
  useEffect(() => {
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) {
        submittingRef.current = false;
        setSubmitting(false);
      }
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  function handleChange() {
    if (error) setError(null);
  }

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submittingRef.current) return;

    const result = checkEmail(inputRef.current?.value ?? "");
    if (!result.ok) {
      setError(emailFormCopy.malformedError);
      inputRef.current?.focus();
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setError(null);

    const { email, domain, kind } = result;
    track("landing_email_submitted", {
      placement,
      email_domain: domain,
      email_kind: kind,
      school: detectSchool(domain),
    });

    fetch("/api/enroll", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        referrer: document.referrer || null,
        attribution: getAttribution(),
        bestie_hp: honeypotRef.current?.value ?? "",
      }),
      keepalive: true,
    }).catch(() => {});

    window.location.assign(buildSignupUrl(email));
  }

  return (
    <>
      {/*
        Portaled to <body> so no ancestor stacking context (transform, filter, z-index,
        backdrop-filter) can shrink the fixed overlay to a section. `lifted` only turns on
        from a focus event, so this never renders during SSR or hydration.
      */}
      {lifted &&
        createPortal(
          <div aria-hidden="true" className="fixed inset-0 z-30 bg-black/80" onClick={dismiss} />,
          document.body,
        )}
      <div
        ref={wrapperRef}
        className={`relative mx-auto w-full max-w-md ${
          lifted ? "z-40" : ""
        }`}
      >
        {/*
          action/method only matter before hydration (slow phones): a native submit then goes
          straight to the signup page with the email, which is where we were headed anyway.
        */}
        <form
          noValidate
          action={site.signupPath}
          method="get"
          onSubmit={handleSubmit}
          // Over the dark overlay, frosted glass turns murky grey; go solid paper instead.
          className={`glass-card flex flex-col rounded-[32px] p-4 ${lifted ? "bg-bestie-paper!" : ""}`}
        >
          <div className="flex h-[46px] items-center rounded-[16px] bg-black/5 transition-shadow focus-within:ring-2 focus-within:ring-bestie-accent-strong">
            <input
              ref={inputRef}
              id={inputId}
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              // Uncontrolled on purpose: hydration would wipe text typed before it finished.
              onChange={handleChange}
              onFocus={onFocus}
              onBlur={onBlur}
              placeholder={emailFormCopy.placeholder}
              aria-label={emailFormCopy.inputLabel}
              aria-invalid={error ? true : undefined}
              aria-describedby={`${hintId} ${errorId}`}
              className="h-full w-full min-w-0 bg-transparent px-4 text-center text-[16px] text-bestie-ink placeholder:text-bestie-ink-soft focus:outline-none"
            />
          </div>

          <p id={hintId} className="mt-2 px-2 text-center text-xs text-bestie-ink-soft">
            {emailFormCopy.hint}
          </p>

          {/* Honeypot: real people never see or fill this. Not "company": browsers autofill that. */}
          <input
            ref={honeypotRef}
            type="text"
            name="bestie_hp"
            tabIndex={-1}
            aria-hidden="true"
            autoComplete="off"
            defaultValue=""
            className="pointer-events-none absolute -left-[9999px] h-px w-px opacity-0"
          />

          <div
            id={errorId}
            aria-live="polite"
            className={`grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none ${
              error ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
            }`}
          >
            <p className="min-h-0 overflow-hidden text-center text-sm font-medium text-bestie-error">
              <span className="block pt-3">{error}</span>
            </p>
          </div>

          <button
            type="submit"
            disabled={submitting}
            // While lifted, a tap here would blur the input first, drop the lift and move the
            // button out from under the finger. Keeping focus keeps the layout still.
            onMouseDown={(e) => {
              if (lifted) e.preventDefault();
            }}
            className="mt-3 h-[46px] w-full rounded-[16px] bg-bestie-accent px-4 font-bold text-bestie-ink transition hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-ink active:scale-[0.99] disabled:cursor-wait disabled:opacity-70 motion-reduce:transition-none"
          >
            {submitting ? emailFormCopy.submittingLabel : emailFormCopy.submitLabel}
          </button>
        </form>
      </div>
    </>
  );
}
