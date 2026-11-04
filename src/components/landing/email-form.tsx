"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { site } from "@/config/site";
import { emailFormCopy } from "@/content/landing";
import { track } from "@/lib/analytics";
import { getAttribution } from "@/lib/attribution";
import { checkEmail, detectSchool } from "@/lib/email";
import { rememberSignupEmail, signupHref } from "@/lib/link-handoff";
import { useKeyboardLift } from "./use-keyboard-lift";

type Placement = "hero" | "bottom";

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

    // The email goes to /signup through sessionStorage, never the address bar.
    rememberSignupEmail(email);
    window.location.assign(signupHref(site.signupPath, window.location.origin, window.location.search, site.utmDefaults));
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
        className={`relative w-full max-w-xl ${lifted ? "z-40" : ""}`}
      >
        {/*
          action/method only matter before hydration (slow phones): a native submit then goes
          straight to the signup page with ?email=, which /signup reads once and then removes
          from the address bar.
        */}
        <form
          noValidate
          action={site.signupPath}
          method="get"
          onSubmit={handleSubmit}
          // Over the dark overlay the form gets a paper backing; a spread shadow adds no layout.
          className={`grid grid-cols-[1fr_auto] gap-2 rounded-[6px] ${lifted ? "bg-bestie-paper shadow-[0_0_0_8px_var(--bestie-paper)]" : ""}`}
        >
          <div className="flex h-13 items-center rounded-[6px] bg-bestie-paper ring-1 ring-bestie-ink/35 transition-shadow duration-200 ease-soft focus-within:ring-2 focus-within:ring-bestie-accent-strong">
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
              className="h-full w-full min-w-0 bg-transparent px-4 text-base text-bestie-ink placeholder:text-bestie-ink-soft focus:outline-none"
            />
          </div>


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
            className={`grid transition-[grid-template-rows] duration-300 ease-soft motion-reduce:transition-none col-span-2 ${
              error ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
            }`}
          >
            <p className="body-5 min-h-0 overflow-hidden text-bestie-error">
              <span className="block pb-1">{error}</span>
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
            className={`button-md h-13 w-auto col-start-2 row-start-1 rounded-[6px] bg-bestie-pink-strong px-4 sm:px-6 text-white transition duration-200 ease-soft hover:bg-bestie-ink focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-bestie-ink active:scale-[0.98] disabled:cursor-wait disabled:opacity-70 motion-reduce:transition-none`}
          >
            {submitting ? emailFormCopy.submittingLabel : emailFormCopy.submitLabel}
          </button>
        </form>
        <p id={hintId} className="caption-2 mt-3 text-pretty text-bestie-ink-soft">
          {emailFormCopy.hint}
        </p>
      </div>
    </>
  );
}
