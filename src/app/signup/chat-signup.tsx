"use client";

// /signup as a text thread: bestie asks one thing at a time, most answers are one tap,
// and every answer stays in the thread as the person's own bubble. All answers live in
// one state object and go to POST /api/signup together after the last question.

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useTurnstile } from "@/components/turnstile/use-turnstile";
import { useHydrated } from "@/components/verify/use-hydrated";
import { site } from "@/config/site";
import { bestieTypes, emailFormCopy, neighborhoods, signupPage } from "@/content/landing";
import {
  availabilityOptions,
  chatCopy,
  genderOptions,
  hangSizeOptions,
  interestOptions,
  lifeNowOptions,
  openToOtherStagesOptions,
  pronounOptions,
  saturdayOptions,
  socialBatteryOptions,
  tenureOptions,
  travelOptions,
} from "@/content/signup";
import { track } from "@/lib/analytics";
import { getAttribution } from "@/lib/attribution";
import { checkEmail } from "@/lib/email";
import { HONEYPOT_FIELD } from "@/lib/honeypot";
import { retryAfterSeconds } from "@/lib/retry-after";
import {
  answerSummary,
  birthDigitsFrom,
  birthDigitsToIso,
  botLines,
  chapterOf,
  doneLines,
  emailKindOf,
  formatBirthDigits,
  SECONDS_PER_STEP,
  stepForField,
  stepsFor,
  toPayload,
  type Answers,
  type StepId,
} from "@/lib/signup-chat";
import {
  checkBirthDate,
  checkFirstName,
  checkIcebreaker,
  lifeStageOptionsFor,
  LIMITS,
  MEET_OPTIONS,
  normalizeInterest,
  SIGNUP_FIELDS,
  SIGNUP_MESSAGES,
  validateSignup,
  type SignupErrors,
} from "@/lib/signup-schema";
import { isTokenShape, rememberVerifyEmail, rememberVerifyHandle } from "@/lib/verify";
import { AgeAnswer, Assent, ChoiceAnswer, MultiAnswer, PhoneAnswer, TextAnswer } from "./chat-answers";
import { ArrowRight, ChevronLeft, Heart, Lock } from "@/components/icons";

type Phase = "asking" | "submitting" | "done" | "failed";
type Msg = { key: string; who: "bot" | "me"; text: string };
type Notice = { id: number; step: StepId | null; text: string };

const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-accent-strong";
const iconButton = `grid size-11 shrink-0 place-items-center rounded-full text-bestie-ink transition-colors active:bg-bestie-bg motion-reduce:transition-none ${focusRing}`;
const cta = `inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full bg-bestie-accent-strong px-6 text-base font-semibold text-white shadow-clay-accent transition-shadow active:shadow-clay-down motion-reduce:transition-none ${focusRing}`;

const asOptions = <T extends string>(values: readonly T[]) => values.map((v) => ({ value: v, label: v }));
const NEIGHBORHOOD_OPTIONS = asOptions(neighborhoods);
const BESTIE_TYPE_OPTIONS = asOptions(bestieTypes.items);
const INTEREST_OPTIONS = asOptions(interestOptions);
const SATURDAY_OPTIONS = asOptions(saturdayOptions);

/** Starting age range: a few years either side of the person's own age. */
function defaultAges(birthDigits: string | undefined): { min: number; max: number } {
  const birth = checkBirthDate(birthDigitsToIso(birthDigits ?? "") ?? "");
  const age = birth.ok && birth.age !== undefined ? birth.age : 28;
  const min = Math.max(LIMITS.ageMin, Math.min(age - 4, LIMITS.ageMax - 1));
  const max = Math.min(LIMITS.ageMax, Math.max(age + 6, min + 1));
  return { min, max };
}

function fieldErrors(body: unknown): SignupErrors | null {
  if (!body || typeof body !== "object" || !("errors" in body)) return null;
  const raw = body.errors;
  if (!raw || typeof raw !== "object") return null;
  const out: SignupErrors = {};
  for (const f of SIGNUP_FIELDS) {
    const v: unknown = (raw as Record<string, unknown>)[f];
    if (typeof v === "string") out[f] = v;
  }
  return out;
}

/**
 * Phones only: size the chat to the visual viewport so the reply bar stays above the
 * on-screen keyboard (iOS overlays the keyboard instead of resizing the page).
 */
function useFitVisualViewport(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    const vv = window.visualViewport;
    if (!el || !vv || typeof window.matchMedia !== "function") return;
    const phone = window.matchMedia("(max-width: 39.99rem)");
    let frame = 0;
    const apply = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!phone.matches) {
          el.style.height = "";
          el.style.transform = "";
          return;
        }
        el.style.height = `${vv.height}px`;
        el.style.transform = vv.offsetTop ? `translateY(${vv.offsetTop}px)` : "";
      });
    };
    apply();
    vv.addEventListener("resize", apply);
    vv.addEventListener("scroll", apply);
    phone.addEventListener("change", apply);
    return () => {
      cancelAnimationFrame(frame);
      vv.removeEventListener("resize", apply);
      vv.removeEventListener("scroll", apply);
      phone.removeEventListener("change", apply);
      el.style.height = "";
      el.style.transform = "";
    };
  }, [ref]);
}

function BotBubble({ text, first, tail }: { text: string; first: boolean; tail: boolean }) {
  return (
    <div className={`flex items-end gap-2 ${first ? "mt-3" : ""}`}>
      {tail ? (
        <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-full bg-bestie-accent-strong text-white shadow-clay-accent">
          <Heart size={14} />
        </span>
      ) : (
        <span aria-hidden="true" className="w-7 shrink-0" />
      )}
      <p
        className={`m-0 max-w-[78%] rounded-[20px] bg-bestie-paper px-3.5 py-2.5 text-base leading-[1.4] [overflow-wrap:anywhere] text-bestie-ink shadow-lift motion-safe:animate-bubble-in ${tail ? "rounded-bl-md" : ""}`}
      >
        {text}
      </p>
    </div>
  );
}

function MyBubble({ text }: { text: string }) {
  return (
    <div className="mt-3 flex justify-end">
      <p className="m-0 max-w-[78%] rounded-[20px] rounded-br-md bg-bestie-accent-strong px-3.5 py-2.5 text-base leading-[1.4] [overflow-wrap:anywhere] text-white shadow-clay-accent motion-safe:animate-bubble-in">
        {text}
      </p>
    </div>
  );
}

function TypingBubble() {
  return (
    <div className="mt-3 flex items-end gap-2">
      <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-full bg-bestie-accent-strong text-white shadow-clay-accent">
        <Heart size={14} />
      </span>
      <p role="status" className="m-0 inline-flex gap-1 rounded-[20px] rounded-bl-md bg-bestie-paper px-4 py-[15px] shadow-lift motion-safe:animate-bubble-in">
        <span className="sr-only">{chatCopy.typing}</span>
        {[0, 150, 300].map((delay) => (
          <span
            key={delay}
            aria-hidden="true"
            className="size-[7px] rounded-full bg-bestie-ink-soft opacity-40 motion-safe:animate-typing-dot"
            style={{ animationDelay: `${delay}ms` }}
          />
        ))}
      </p>
    </div>
  );
}

function Waiting() {
  return (
    <div
      aria-hidden="true"
      className="flex h-12 items-center rounded-full border-[1.5px] border-bestie-ink/10 bg-bestie-paper/60 px-[18px] text-[15px] text-bestie-ink-soft"
    >
      {chatCopy.typingComposer}
    </div>
  );
}

export function ChatSignup({ initialEmail }: { initialEmail: string }) {
  const hydrated = useHydrated();

  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Answers>(() => (initialEmail ? { email: initialEmail } : {}));
  // A work email answers the life stage question, so the list follows the email.
  const steps = stepsFor(initialEmail !== "", answers.email);
  const [typing, setTyping] = useState(false);
  const [phase, setPhase] = useState<Phase>("asking");
  const [notice, setNotice] = useState<Notice | null>(null);
  // No autofocus on first load: on a phone that would pop the keyboard over the greeting.
  const [interacted, setInteracted] = useState(false);

  const timerRef = useRef<number | undefined>(undefined);
  const noticeId = useRef(0);
  const submittingRef = useRef(false);
  const honeypotRef = useRef<HTMLInputElement>(null);
  const { containerRef: turnstileRef, getToken: getTurnstileToken } = useTurnstile("signup");
  const threadRef = useRef<HTMLDivElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);

  useFitVisualViewport(shellRef);

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  // Cache Components keeps this route mounted (hidden in <Activity>) after we go to
  // /welcome. Release the guard when it hides so a failed attempt can be retried later.
  useLayoutEffect(
    () => () => {
      submittingRef.current = false;
    },
    [],
  );

  const step = steps[Math.min(index, steps.length - 1)];

  // ---- the thread --------------------------------------------------------------
  const msgs: Msg[] = [];
  const answeredCount = phase === "asking" ? index : steps.length;
  for (let i = 0; i < answeredCount; i++) {
    const s = steps[i];
    botLines(s, answers, i === 0).forEach((text, k) => msgs.push({ key: `${s}-b${k}`, who: "bot", text }));
    msgs.push({ key: `${s}-me`, who: "me", text: answerSummary(s, answers) });
  }
  if (phase === "asking" && !typing) {
    botLines(step, answers, index === 0).forEach((text, k) => msgs.push({ key: `${step}-b${k}`, who: "bot", text }));
    if (notice && notice.step === step) msgs.push({ key: `notice-${notice.id}`, who: "bot", text: notice.text });
  }
  if (phase === "failed" && notice) {
    msgs.push({ key: `notice-${notice.id}`, who: "bot", text: `${chatCopy.failed} ${notice.text}` });
  }
  if (phase === "done" && !typing) {
    doneLines(answers).forEach((text, k) => msgs.push({ key: `done-b${k}`, who: "bot", text }));
  }

  const msgCount = msgs.length;
  useEffect(() => {
    const el = threadRef.current;
    if (!el) return;
    const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ top: el.scrollHeight, behavior: reduce ? "auto" : "smooth" });
  }, [msgCount, typing, phase, index]);

  // ---- progress ---------------------------------------------------------------
  const finished = phase === "done";
  const pct = Math.round(((phase === "asking" ? index : steps.length) / steps.length) * 100);
  const chapter = finished ? chatCopy.chapters.done : chapterOf(step);
  const timeLeft = chatCopy.timeLeft(finished ? 0 : (steps.length - index) * SECONDS_PER_STEP);

  // ---- actions ----------------------------------------------------------------
  function startTyping() {
    window.clearTimeout(timerRef.current);
    setTyping(true);
    const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    timerRef.current = window.setTimeout(() => setTyping(false), reduce ? 200 : 700);
  }

  function advance(patch: Partial<Answers>) {
    const next = { ...answers, ...patch };
    setAnswers(next);
    setNotice(null);
    setInteracted(true);
    track("signup_step", { step, index });
    // The email step comes before the life stage one, so a new email never moves this index.
    const nextSteps = stepsFor(initialEmail !== "", next.email);
    if (index >= nextSteps.length - 1) {
      void submit(next);
      return;
    }
    setIndex(index + 1);
    startTyping();
  }

  function back() {
    window.clearTimeout(timerRef.current);
    setTyping(false);
    setNotice(null);
    if (phase === "failed") {
      // Everything is answered: reopen the last question.
      setPhase("asking");
      return;
    }
    setIndex((i) => Math.max(0, i - 1));
  }

  function fail(text: string) {
    noticeId.current += 1;
    setPhase("failed");
    setTyping(false);
    setNotice({ id: noticeId.current, step: null, text });
  }

  /** Reopen the first question that has an error, with bestie saying what to fix. */
  function reopen(errors: SignupErrors) {
    const field = SIGNUP_FIELDS.find((f) => errors[f]);
    const target = field ? stepForField(field) : null;
    const at = target ? steps.indexOf(target) : -1;
    if (!field || !target || at < 0) {
      fail(signupPage.form.errors.check);
      return;
    }
    noticeId.current += 1;
    window.clearTimeout(timerRef.current);
    setTyping(false);
    setPhase("asking");
    setIndex(at);
    setNotice({ id: noticeId.current, step: target, text: errors[field] ?? signupPage.form.errors.check });
  }

  async function submit(a: Answers) {
    if (submittingRef.current) return;
    const local = validateSignup({ ...toPayload(a), attribution: getAttribution() });
    if (!local.ok) {
      reopen(local.errors);
      return;
    }

    submittingRef.current = true;
    window.clearTimeout(timerRef.current);
    setPhase("submitting");
    setTyping(true);
    const errs = signupPage.form.errors;

    try {
      // A fresh bot-check token for every attempt (they last 300 s and work once). null is fine:
      // it's left out of the body and the server decides.
      const turnstileToken = (await getTurnstileToken()) ?? undefined;
      const res = await fetch("/api/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...local.data, [HONEYPOT_FIELD]: honeypotRef.current?.value ?? "", turnstileToken }),
      });

      if (res.ok) {
        track("signup_submitted", {
          meet: local.data.meet,
          neighborhood: local.data.neighborhood,
          bestie_type_count: local.data.bestieTypes.length,
          interest_count: local.data.interests.length,
        });
        // /welcome offers "resend" without the address ever going in a URL. The handle lets it
        // ask for a new link for exactly these answers.
        rememberVerifyEmail(local.data.email);
        const ok: unknown = await res.json().catch(() => null);
        const handle = ok && typeof ok === "object" && "handle" in ok ? ok.handle : null;
        if (isTokenShape(handle)) rememberVerifyHandle(handle);
        setPhase("done");
        startTyping();
        return; // keep the guard: this profile is saved
      }

      const body: unknown = await res.json().catch(() => null);
      const errors = res.status === 400 ? fieldErrors(body) : null;
      if (errors && Object.keys(errors).length > 0) reopen(errors);
      else if (res.status === 429) fail(errs.rateLimited(retryAfterSeconds(res.headers.get("Retry-After"))));
      else if (res.status === 413) fail(errs.tooLarge);
      else if (res.status === 403) fail(errs.botCheck);
      else if (res.status === 503) fail(errs.unavailable);
      else fail(errs.server);
    } catch {
      fail(errs.network);
    }
    submittingRef.current = false;
  }

  // ---- the reply area -----------------------------------------------------------
  function composer() {
    if (!hydrated || typing || phase === "submitting") return <Waiting />;
    if (phase === "done") {
      return (
        <Link href="/welcome" className={cta}>
          {chatCopy.done.cta}
          <ArrowRight />
        </Link>
      );
    }
    if (phase === "failed") {
      return (
        <button type="button" onClick={() => void submit(answers)} className={cta}>
          {chatCopy.retry}
        </button>
      );
    }

    const focus = interacted;
    const g = chatCopy.groups;
    const f = chatCopy.fields;
    switch (step) {
      case "email":
        return (
          <TextAnswer
            key={step}
            id="signup-email"
            label={f.email.label}
            placeholder={f.email.placeholder}
            initial={answers.email ?? ""}
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            maxLength={254}
            check={(v) => ({ error: checkEmail(v).ok ? null : emailFormCopy.malformedError })}
            focusOnMount={focus}
            onSend={(v) => {
              const r = checkEmail(v);
              if (r.ok) advance({ email: r.email });
            }}
          />
        );
      case "firstName":
        return (
          <TextAnswer
            key={step}
            id="signup-name"
            label={f.firstName.label}
            placeholder={f.firstName.placeholder}
            initial={answers.firstName ?? ""}
            autoComplete="given-name"
            autoCapitalize="words"
            maxLength={LIMITS.firstNameMax}
            check={(v) => {
              const r = checkFirstName(v);
              return { error: r.ok ? null : r.error };
            }}
            focusOnMount={focus}
            onSend={(v) => {
              const r = checkFirstName(v);
              if (r.ok) advance({ firstName: r.value });
            }}
          />
        );
      case "birthday":
        return (
          <TextAnswer
            key={step}
            id="signup-birthday"
            label={f.birthday.label}
            placeholder={f.birthday.placeholder}
            initial={answers.birthDigits ?? ""}
            inputMode="numeric"
            autoComplete="bday"
            maxLength={14}
            parse={birthDigitsFrom}
            show={formatBirthDigits}
            check={(d) => {
              const iso = birthDigitsToIso(d);
              if (!iso) return { error: SIGNUP_MESSAGES.birthDateMissing };
              const r = checkBirthDate(iso);
              return { error: r.ok ? null : r.error, eager: true };
            }}
            focusOnMount={focus}
            onSend={(d) => advance({ birthDigits: d })}
          />
        );
      case "gender":
        return (
          <ChoiceAnswer key={step} options={genderOptions} groupLabel={g.gender} focusOnMount={focus} onPick={(v) => advance({ gender: v })} />
        );
      case "pronouns":
        return (
          <ChoiceAnswer key={step} options={pronounOptions} groupLabel={g.pronouns} focusOnMount={focus} onPick={(v) => advance({ pronouns: v })} />
        );
      case "lifeStage":
        return (
          <ChoiceAnswer
            key={step}
            options={lifeStageOptionsFor(emailKindOf(answers) ?? "personal")}
            groupLabel={g.lifeStage}
            focusOnMount={focus}
            onPick={(v) => advance({ lifeStage: v })}
          />
        );
      case "neighborhood":
        return (
          <ChoiceAnswer
            key={step}
            options={NEIGHBORHOOD_OPTIONS}
            groupLabel={g.neighborhood}
            scroll
            focusOnMount={focus}
            onPick={(v) => advance({ neighborhood: v })}
          />
        );
      case "travel":
        return (
          <ChoiceAnswer key={step} options={travelOptions} groupLabel={g.travel} focusOnMount={focus} onPick={(v) => advance({ travel: v })} />
        );
      case "tenure":
        return (
          <ChoiceAnswer key={step} options={tenureOptions} groupLabel={g.tenure} focusOnMount={focus} onPick={(v) => advance({ tenure: v })} />
        );
      case "lifeNow":
        return (
          <MultiAnswer
            key={step}
            options={lifeNowOptions}
            initial={answers.lifeNow ?? []}
            min={1}
            max={lifeNowOptions.length}
            groupLabel={g.lifeNow}
            skipLabel={chatCopy.skip.lifeNow}
            onSkip={() => advance({ lifeNow: [] })}
            focusOnMount={focus}
            onSend={(v) => advance({ lifeNow: v })}
          />
        );
      case "meet":
        return (
          <ChoiceAnswer key={step} options={MEET_OPTIONS} groupLabel={g.meet} focusOnMount={focus} onPick={(v) => advance({ meet: v })} />
        );
      case "ageRange": {
        const start =
          answers.ageMin !== undefined && answers.ageMax !== undefined
            ? { min: answers.ageMin, max: answers.ageMax }
            : defaultAges(answers.birthDigits);
        return (
          <AgeAnswer
            key={step}
            initialMin={start.min}
            initialMax={start.max}
            focusOnMount={focus}
            onSend={(min, max) => advance({ ageMin: min, ageMax: max })}
          />
        );
      }
      case "openToOtherStages":
        return (
          <ChoiceAnswer
            key={step}
            options={openToOtherStagesOptions}
            groupLabel={g.openToOtherStages}
            focusOnMount={focus}
            onPick={(v) => advance({ openToOtherStages: v === "yes" })}
          />
        );
      case "bestieTypes":
        return (
          <MultiAnswer
            key={step}
            options={BESTIE_TYPE_OPTIONS}
            initial={answers.bestieTypes ?? []}
            min={1}
            max={LIMITS.bestieTypesMax}
            showMax
            groupLabel={g.bestieTypes}
            focusOnMount={focus}
            onSend={(v) => advance({ bestieTypes: v })}
          />
        );
      case "interests":
        return (
          <MultiAnswer
            key={step}
            options={INTEREST_OPTIONS}
            initial={answers.interests ?? []}
            min={LIMITS.interestsMin}
            max={LIMITS.interestsMax}
            groupLabel={g.interests}
            custom={{
              label: f.ownInterest.label,
              placeholder: f.ownInterest.placeholder,
              addLabel: f.ownInterest.add,
              maxLength: LIMITS.interestMax,
              make: normalizeInterest,
              invalid: SIGNUP_MESSAGES.interestLong,
            }}
            focusOnMount={focus}
            onSend={(v) => advance({ interests: v })}
          />
        );
      case "saturday":
        return (
          <ChoiceAnswer
            key={step}
            options={SATURDAY_OPTIONS}
            groupLabel={g.saturday}
            skipLabel={chatCopy.skip.saturday}
            onSkip={() => advance({ saturday: "" })}
            focusOnMount={focus}
            onPick={(v) => advance({ saturday: v })}
          />
        );
      case "hangSize":
        return (
          <ChoiceAnswer key={step} options={hangSizeOptions} groupLabel={g.hangSize} focusOnMount={focus} onPick={(v) => advance({ hangSize: v })} />
        );
      case "socialBattery":
        return (
          <ChoiceAnswer
            key={step}
            options={socialBatteryOptions}
            groupLabel={g.socialBattery}
            focusOnMount={focus}
            onPick={(v) => advance({ socialBattery: v })}
          />
        );
      case "availability":
        return (
          <MultiAnswer
            key={step}
            options={availabilityOptions}
            initial={answers.availability ?? []}
            min={1}
            max={availabilityOptions.length}
            groupLabel={g.availability}
            focusOnMount={focus}
            onSend={(v) => advance({ availability: v })}
          />
        );
      case "phone":
        return (
          <PhoneAnswer
            key={step}
            initialDigits={answers.phoneDigits ?? ""}
            initialConsent={answers.smsConsent === true}
            focusOnMount={focus}
            onSend={(digits) => advance({ phoneDigits: digits, smsConsent: true })}
          />
        );
      case "icebreaker":
        return (
          <TextAnswer
            key={step}
            id="signup-icebreaker"
            label={f.icebreaker.label}
            placeholder={f.icebreaker.placeholder}
            initial={answers.icebreaker ?? ""}
            autoComplete="off"
            autoCapitalize="sentences"
            maxLength={LIMITS.icebreakerMax}
            check={(v) => {
              const r = checkIcebreaker(v);
              return { error: r.ok ? null : r.error, eager: true };
            }}
            focusOnMount={focus}
            onSend={(v) => {
              const r = checkIcebreaker(v);
              if (r.ok) advance({ icebreaker: r.value });
            }}
            skipLabel={chatCopy.skip.icebreaker}
            onSkip={() => advance({ icebreaker: "" })}
            after={<Assent />}
          />
        );
      default: {
        const never: never = step;
        return never;
      }
    }
  }

  const showBack = (phase === "asking" && index > 0) || phase === "failed";

  return (
    <div
      ref={shellRef}
      className="chat-surface fixed inset-x-0 top-0 flex h-dvh flex-col overflow-hidden font-chat text-bestie-ink sm:static sm:h-[min(844px,calc(100dvh-48px))] sm:w-[420px] sm:rounded-[36px] sm:shadow-[0_40px_80px_-30px_rgb(46_26_79/0.55)] sm:ring-1 sm:ring-white/70"
    >
      <header className="relative z-10 border-b border-bestie-ink/10 bg-bestie-paper/80 px-3 pt-[max(10px,env(safe-area-inset-top))] pb-2.5 backdrop-blur-md">
        <div className="flex items-center gap-2">
          {showBack ? (
            <button type="button" onClick={back} aria-label={chatCopy.backLabel} className={iconButton}>
              <ChevronLeft />
            </button>
          ) : (
            <Link href="/" aria-label={chatCopy.homeLabel} className={iconButton}>
              <ChevronLeft />
            </Link>
          )}
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full bg-bestie-accent-strong text-white shadow-clay-accent">
              <Heart size={20} />
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="text-base leading-5 font-semibold">{chatCopy.botName}</span>
              <span className="truncate text-xs leading-4 text-bestie-ink-soft">{chatCopy.botSub}</span>
            </span>
          </div>
          <Link href={site.links.privacy} target="_blank" aria-label={chatCopy.privacyLabel} className={iconButton}>
            <Lock />
          </Link>
        </div>
        <div
          role="progressbar"
          aria-label={chatCopy.progressLabel}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
          className="mx-1 mt-2 h-1 overflow-hidden rounded-full bg-bestie-ink/10"
        >
          <div
            className="h-full rounded-full bg-linear-to-r from-bestie-accent to-bestie-accent-strong transition-[width] duration-500 motion-reduce:transition-none"
            style={{ width: `${pct}%` }}
          />
        </div>
        <p className="mx-1 mt-1.5 flex justify-between text-xs leading-4 font-semibold text-bestie-ink-soft">
          <span>{chapter}</span>
          <span>{timeLeft}</span>
        </p>
      </header>

      <div
        ref={threadRef}
        role="log"
        aria-label={chatCopy.threadLabel}
        className="relative flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto overscroll-contain px-3 pt-1 pb-4"
      >
        {msgs.map((m, i) => {
          if (m.who === "me") return <MyBubble key={m.key} text={m.text} />;
          const prev = msgs[i - 1];
          const next = msgs[i + 1];
          return (
            <BotBubble
              key={m.key}
              text={m.text}
              first={!prev || prev.who !== "bot"}
              tail={!(next && next.who === "bot") && !(typing && i === msgs.length - 1)}
            />
          );
        })}
        {typing ? <TypingBubble /> : null}
      </div>

      <div className="relative z-10 flex flex-col gap-2.5 border-t border-bestie-ink/10 bg-bestie-paper/85 px-4 pt-3 pb-[max(16px,env(safe-area-inset-bottom))] backdrop-blur-md">
        {/* Turnstile: invisible unless Cloudflare needs a click, then it shows here, by the reply bar. */}
        <div ref={turnstileRef} className="empty:hidden" />
        {composer()}
      </div>

      {/*
        Honeypot: real people never see or fill this. Same field name as the landing form.
        Not called "company": Safari and password managers autofill that.
      */}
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
    </div>
  );
}
