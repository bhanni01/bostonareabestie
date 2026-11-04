"use client";

// /signup asks one question per screen, in the look of a text thread: bestie's lines for the
// question as bubbles, then that question's reply controls. Answering slides the next screen in;
// back slides the previous one in with the earlier answer still picked. All answers live in one
// state object and go to POST /api/signup together after the last question.

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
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
  withAnswer,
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
import { AgeAnswer, Assent, ChoiceAnswer, MultiAnswer, PhoneAnswer, TextAnswer, type Option } from "./chat-answers";
import { ArrowRight, ChevronLeft, Heart, Lock } from "@/components/icons";

type Phase = "asking" | "submitting" | "done" | "failed";
type Msg = { key: string; text: string };
type Notice = { id: number; step: StepId | null; text: string };
/** A question, or "end": sending, then done or failed. */
type ScreenKey = StepId | "end";

/** Steps answered by typing: their input docks at the bottom of the screen, by the keyboard. */
const TYPED_STEPS: ReadonlySet<ScreenKey> = new Set<ScreenKey>(["email", "firstName", "birthday", "phone", "icebreaker"]);
/** 1 moves forward, -1 goes back. */
type Dir = 1 | -1;
/** Everything one screen shows, so the screen on its way out can be drawn as it was. */
type View = {
  key: ScreenKey;
  heading: string;
  /** The first question also carries bestie's greeting. */
  first: boolean;
  answers: Answers;
  phase: Phase;
  notice: Notice | null;
  typing: boolean;
};
type Leaving = View & { dir: Dir };

/** How long the old screen takes to leave. Matches --animate-screen-out in globals.css. */
const EXIT_MS = 160;
/** Bestie "types" for a moment before each new question. Short: it is a feel, not a wait. */
const TYPING_MS = 450;
const TYPING_REDUCED_MS = 200;

const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-accent-strong";
const iconButton = `grid size-11 shrink-0 place-items-center rounded-full text-bestie-ink transition-colors active:bg-bestie-bg motion-reduce:transition-none ${focusRing}`;
const cta = `inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full bg-bestie-accent-strong px-6 text-base font-semibold text-white shadow-clay-accent transition-shadow active:shadow-clay-down motion-reduce:transition-none ${focusRing}`;

const asOptions = <T extends string>(values: readonly T[]) => values.map((v) => ({ value: v, label: v }));
const NEIGHBORHOOD_OPTIONS = asOptions(neighborhoods);
const BESTIE_TYPE_OPTIONS = asOptions(bestieTypes.items);
const INTEREST_OPTIONS = asOptions(interestOptions);
const SATURDAY_OPTIONS = asOptions(saturdayOptions);

/** The option an earlier answer picked, if it is still one of them. */
function pickedOf<T extends string>(options: readonly Option<T>[], value: string | undefined): T | undefined {
  return options.find((o) => o.value === value)?.value;
}

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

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

type ScreenProps = {
  id: string;
  heading: string;
  headingRef?: RefObject<HTMLHeadingElement | null>;
  lines: readonly Msg[];
  typing: boolean;
  reply: ReactNode;
  /** While bestie types, the controls keep their space (nothing jumps) but stay hidden and inert. */
  replyHidden: boolean;
  /** Typed answers dock at the bottom; tap answers sit under the question. */
  docked: boolean;
  /** false while it slides out: inert and hidden from assistive tech. */
  live: boolean;
  /** Slide in or out. Off for the screen the page loads with. */
  animate: boolean;
  dir: Dir;
};

/** One question: bestie's bubbles from the top; tap answers under them, typed answers docked at the bottom. */
function Screen({ id, heading, headingRef, lines, typing, reply, replyHidden, docked, live, animate, dir }: ScreenProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  // Keep the question in view when its lines arrive and when the keyboard shrinks the screen.
  useEffect(() => {
    const box = scrollRef.current;
    const content = contentRef.current;
    if (!box || !content || typeof ResizeObserver === "undefined") return;
    const pin = () => {
      box.scrollTop = box.scrollHeight;
    };
    const observer = new ResizeObserver(pin);
    observer.observe(box);
    observer.observe(content);
    return () => observer.disconnect();
  }, []);

  const place = live ? "relative z-10 flex-1" : "pointer-events-none absolute inset-0 z-0 motion-reduce:hidden";
  const replyBox = (
    <div
      inert={replyHidden}
      className={`flex flex-col gap-2.5 transition-opacity duration-200 motion-reduce:transition-none ${replyHidden ? "opacity-0" : ""}`}
    >
      {reply}
    </div>
  );
  const motion = !animate ? "" : live ? "motion-safe:animate-screen-in motion-reduce:animate-fade-in" : "motion-safe:animate-screen-out";

  return (
    <section
      aria-labelledby={`${id}-heading`}
      aria-hidden={live ? undefined : true}
      inert={!live}
      className={`flex min-h-0 flex-col ${place} ${dir === 1 ? "[--screen-dir:1]" : "[--screen-dir:-1]"} ${motion}`}
    >
      <h2 id={`${id}-heading`} ref={headingRef} tabIndex={-1} className="sr-only">
        {heading}
      </h2>
      {/* Bestie's lines start at the top. Tap answers sit right under them; typed answers (name,
          birthday, email, phone, intro question) dock at the bottom, next to the keyboard. */}
      <div ref={scrollRef} className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-3 pt-6 pb-4 sm:pt-10">
        <div ref={contentRef} className="flex flex-col">
          <div className="flex flex-col gap-1">
            {lines.map((m, i) => (
              <BotBubble key={m.key} text={m.text} first={i === 0} tail={i === lines.length - 1} />
            ))}
            {typing ? <TypingBubble /> : null}
          </div>
          {docked ? null : <div className="mt-5 px-1">{replyBox}</div>}
        </div>
      </div>
      {docked ? (
        <div className="relative z-10 border-t border-bestie-ink/10 bg-bestie-paper/85 px-4 pt-3 pb-[max(16px,env(safe-area-inset-bottom))] backdrop-blur-md">
          {replyBox}
        </div>
      ) : null}
    </section>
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
  // Nothing moves focus or animates until the first answer: on a phone, focus on load would
  // pop the keyboard over the greeting.
  const [interacted, setInteracted] = useState(false);
  const [dir, setDir] = useState<Dir>(1);
  const [leaving, setLeaving] = useState<Leaving | null>(null);

  const timerRef = useRef<number | undefined>(undefined);
  const leaveTimerRef = useRef<number | undefined>(undefined);
  const noticeId = useRef(0);
  const submittingRef = useRef(false);
  const honeypotRef = useRef<HTMLInputElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const { containerRef: turnstileRef, getToken: getTurnstileToken } = useTurnstile("signup");
  const shellRef = useRef<HTMLDivElement>(null);

  useFitVisualViewport(shellRef);

  useEffect(
    () => () => {
      window.clearTimeout(timerRef.current);
      window.clearTimeout(leaveTimerRef.current);
    },
    [],
  );

  // Cache Components keeps this route mounted (hidden in <Activity>) after we go to
  // /welcome. Release the guard when it hides so a failed attempt can be retried later, and
  // drop a half-run transition or typing pause whose timer the hide just cleared.
  useLayoutEffect(
    () => () => {
      submittingRef.current = false;
      setLeaving(null);
      setTyping(false);
    },
    [],
  );

  const step = steps[Math.min(index, steps.length - 1)];
  const asking = phase === "asking";
  const screenKey: ScreenKey = asking ? step : "end";
  const view: View = {
    key: screenKey,
    heading: asking
      ? chatCopy.screens.question(index + 1, steps.length)
      : phase === "done"
        ? chatCopy.chapters.done
        : phase === "failed"
          ? chatCopy.failed
          : chatCopy.screens.sending,
    first: index === 0,
    answers,
    phase,
    notice,
    typing,
  };

  // Each new screen takes focus on its heading, so keyboard and screen reader users land on the
  // new question instead of on the control that just disappeared.
  useEffect(() => {
    if (interacted) headingRef.current?.focus({ preventScroll: true });
  }, [screenKey, interacted]);

  // ---- progress ---------------------------------------------------------------
  const finished = phase === "done";
  const pct = Math.round(((asking ? index : steps.length) / steps.length) * 100);
  const chapter = finished ? chatCopy.chapters.done : chapterOf(step);
  const timeLeft = chatCopy.timeLeft(finished ? 0 : (steps.length - index) * SECONDS_PER_STEP);

  // ---- moving between screens ---------------------------------------------------
  function startTyping() {
    window.clearTimeout(timerRef.current);
    setTyping(true);
    timerRef.current = window.setTimeout(() => setTyping(false), prefersReducedMotion() ? TYPING_REDUCED_MS : TYPING_MS);
  }

  /** Slide `from` (the screen showing now) out toward `d`; the caller sets the next one. */
  function slideOut(d: Dir, from: View) {
    window.clearTimeout(leaveTimerRef.current);
    setDir(d);
    setLeaving({ ...from, dir: d });
    leaveTimerRef.current = window.setTimeout(() => setLeaving(null), EXIT_MS + 40);
  }

  function advance(patch: Partial<Answers>) {
    const next = withAnswer(answers, patch);
    setAnswers(next);
    setNotice(null);
    setInteracted(true);
    track("signup_step", { step, index });
    // On its way out the screen shows the new pick, not the old one.
    const from: View = { ...view, answers: next, notice: null };
    // Only the email can change the list, and it comes before the life stage question, so a
    // new email never moves this index.
    const nextSteps = stepsFor(initialEmail !== "", next.email);
    if (index >= nextSteps.length - 1) {
      void submit(next, from);
      return;
    }
    slideOut(1, from);
    setIndex(index + 1);
    startTyping();
  }

  function back() {
    window.clearTimeout(timerRef.current);
    setInteracted(true);
    slideOut(-1, view);
    setTyping(false);
    setNotice(null);
    if (phase === "failed") {
      // Everything is answered: reopen the last question.
      setPhase("asking");
      return;
    }
    setIndex((i) => Math.max(0, i - 1));
  }

  function fail(text: string, from: View) {
    noticeId.current += 1;
    if (from.key !== "end") slideOut(1, from);
    setPhase("failed");
    setTyping(false);
    setNotice({ id: noticeId.current, step: null, text });
  }

  /** Reopen the first question that has an error, with bestie saying what to fix. */
  function reopen(errors: SignupErrors, from: View) {
    const field = SIGNUP_FIELDS.find((f) => errors[f]);
    const target = field ? stepForField(field) : null;
    const at = target ? steps.indexOf(target) : -1;
    if (!field || !target || at < 0) {
      fail(signupPage.form.errors.check, from);
      return;
    }
    noticeId.current += 1;
    window.clearTimeout(timerRef.current);
    if (from.key !== target) slideOut(-1, from);
    setTyping(false);
    setPhase("asking");
    setIndex(at);
    setNotice({ id: noticeId.current, step: target, text: errors[field] ?? signupPage.form.errors.check });
  }

  /** `from` is the screen showing when this was called: the last question, or the end screen on a retry. */
  async function submit(a: Answers, from: View) {
    if (submittingRef.current) return;
    const local = validateSignup({ ...toPayload(a), attribution: getAttribution() });
    if (!local.ok) {
      reopen(local.errors, from);
      return;
    }

    submittingRef.current = true;
    window.clearTimeout(timerRef.current);
    if (from.key !== "end") slideOut(1, from);
    setPhase("submitting");
    setTyping(true);
    const errs = signupPage.form.errors;
    // What shows while the request is out, for anything that moves on from it.
    const sending: View = { ...from, key: "end", heading: chatCopy.screens.sending, answers: a, phase: "submitting", notice: null, typing: true };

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
      if (errors && Object.keys(errors).length > 0) reopen(errors, sending);
      else if (res.status === 429) fail(errs.rateLimited(retryAfterSeconds(res.headers.get("Retry-After"))), sending);
      else if (res.status === 413) fail(errs.tooLarge, sending);
      else if (res.status === 403) fail(errs.botCheck, sending);
      else if (res.status === 503) fail(errs.unavailable, sending);
      else fail(errs.server, sending);
    } catch {
      fail(errs.network, sending);
    }
    submittingRef.current = false;
  }

  // ---- what a screen shows ------------------------------------------------------
  function linesOf(v: View): Msg[] {
    if (v.typing) return [];
    if (v.key === "end") {
      if (v.phase === "done") return doneLines(v.answers).map((text, k) => ({ key: `done-${k}`, text }));
      if (v.phase === "failed" && v.notice) return [{ key: `notice-${v.notice.id}`, text: `${chatCopy.failed} ${v.notice.text}` }];
      return [];
    }
    const lines: Msg[] = botLines(v.key, v.answers, v.first).map((text, k) => ({ key: `${v.key}-${k}`, text }));
    if (v.notice && v.notice.step === v.key) lines.push({ key: `notice-${v.notice.id}`, text: v.notice.text });
    return lines;
  }

  function replyOf(v: View): ReactNode {
    if (!hydrated) return <Waiting />;
    if (v.key !== "end") return controls(v.key, v.answers);
    if (v.phase === "done" && !v.typing) {
      return (
        <Link href="/welcome" className={cta}>
          {chatCopy.done.cta}
          <ArrowRight />
        </Link>
      );
    }
    if (v.phase === "failed") {
      return (
        <button type="button" onClick={() => void submit(answers, view)} className={cta}>
          {chatCopy.retry}
        </button>
      );
    }
    return <Waiting />;
  }

  function controls(s: StepId, a: Answers): ReactNode {
    const g = chatCopy.groups;
    const f = chatCopy.fields;
    switch (s) {
      case "email":
        return (
          <TextAnswer
            key={s}
            id="signup-email"
            label={f.email.label}
            placeholder={f.email.placeholder}
            initial={a.email ?? ""}
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            maxLength={254}
            check={(v) => ({ error: checkEmail(v).ok ? null : emailFormCopy.malformedError })}
            onSend={(v) => {
              const r = checkEmail(v);
              if (r.ok) advance({ email: r.email });
            }}
          />
        );
      case "firstName":
        return (
          <TextAnswer
            key={s}
            id="signup-name"
            label={f.firstName.label}
            placeholder={f.firstName.placeholder}
            initial={a.firstName ?? ""}
            autoComplete="given-name"
            autoCapitalize="words"
            maxLength={LIMITS.firstNameMax}
            check={(v) => {
              const r = checkFirstName(v);
              return { error: r.ok ? null : r.error };
            }}
            onSend={(v) => {
              const r = checkFirstName(v);
              if (r.ok) advance({ firstName: r.value });
            }}
          />
        );
      case "birthday":
        return (
          <TextAnswer
            key={s}
            id="signup-birthday"
            label={f.birthday.label}
            placeholder={f.birthday.placeholder}
            initial={a.birthDigits ?? ""}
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
            onSend={(d) => advance({ birthDigits: d })}
          />
        );
      case "gender":
        return <ChoiceAnswer key={s} options={genderOptions} groupLabel={g.gender} selected={a.gender} onPick={(v) => advance({ gender: v })} />;
      case "pronouns":
        return (
          <ChoiceAnswer key={s} options={pronounOptions} groupLabel={g.pronouns} selected={a.pronouns} onPick={(v) => advance({ pronouns: v })} />
        );
      case "lifeStage": {
        const options = lifeStageOptionsFor(emailKindOf(a) ?? "personal");
        return (
          <ChoiceAnswer
            key={s}
            options={options}
            groupLabel={g.lifeStage}
            selected={pickedOf(options, a.lifeStage)}
            onPick={(v) => advance({ lifeStage: v })}
          />
        );
      }
      case "neighborhood":
        return (
          <ChoiceAnswer
            key={s}
            options={NEIGHBORHOOD_OPTIONS}
            groupLabel={g.neighborhood}
            selected={a.neighborhood}
            scroll
            onPick={(v) => advance({ neighborhood: v })}
          />
        );
      case "travel":
        return <ChoiceAnswer key={s} options={travelOptions} groupLabel={g.travel} selected={a.travel} onPick={(v) => advance({ travel: v })} />;
      case "tenure":
        return <ChoiceAnswer key={s} options={tenureOptions} groupLabel={g.tenure} selected={a.tenure} onPick={(v) => advance({ tenure: v })} />;
      case "lifeNow":
        return (
          <MultiAnswer
            key={s}
            options={lifeNowOptions}
            initial={a.lifeNow ?? []}
            min={1}
            max={lifeNowOptions.length}
            groupLabel={g.lifeNow}
            skipLabel={chatCopy.skip.lifeNow}
            onSkip={() => advance({ lifeNow: [] })}
            onSend={(v) => advance({ lifeNow: v })}
          />
        );
      case "meet":
        return <ChoiceAnswer key={s} options={MEET_OPTIONS} groupLabel={g.meet} selected={a.meet} onPick={(v) => advance({ meet: v })} />;
      case "ageRange": {
        const start = a.ageMin !== undefined && a.ageMax !== undefined ? { min: a.ageMin, max: a.ageMax } : defaultAges(a.birthDigits);
        return (
          <AgeAnswer key={s} initialMin={start.min} initialMax={start.max} onSend={(min, max) => advance({ ageMin: min, ageMax: max })} />
        );
      }
      case "openToOtherStages":
        return (
          <ChoiceAnswer
            key={s}
            options={openToOtherStagesOptions}
            groupLabel={g.openToOtherStages}
            selected={a.openToOtherStages === undefined ? undefined : a.openToOtherStages ? "yes" : "no"}
            onPick={(v) => advance({ openToOtherStages: v === "yes" })}
          />
        );
      case "bestieTypes":
        return (
          <MultiAnswer
            key={s}
            options={BESTIE_TYPE_OPTIONS}
            initial={a.bestieTypes ?? []}
            min={1}
            max={LIMITS.bestieTypesMax}
            showMax
            groupLabel={g.bestieTypes}
            onSend={(v) => advance({ bestieTypes: v })}
          />
        );
      case "interests":
        return (
          <MultiAnswer
            key={s}
            options={INTEREST_OPTIONS}
            initial={a.interests ?? []}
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
            onSend={(v) => advance({ interests: v })}
          />
        );
      case "saturday":
        return (
          <ChoiceAnswer
            key={s}
            options={SATURDAY_OPTIONS}
            groupLabel={g.saturday}
            selected={pickedOf(SATURDAY_OPTIONS, a.saturday)}
            skipLabel={chatCopy.skip.saturday}
            onSkip={() => advance({ saturday: "" })}
            skipped={a.saturday === ""}
            onPick={(v) => advance({ saturday: v })}
          />
        );
      case "hangSize":
        return (
          <ChoiceAnswer key={s} options={hangSizeOptions} groupLabel={g.hangSize} selected={a.hangSize} onPick={(v) => advance({ hangSize: v })} />
        );
      case "socialBattery":
        return (
          <ChoiceAnswer
            key={s}
            options={socialBatteryOptions}
            groupLabel={g.socialBattery}
            selected={a.socialBattery}
            onPick={(v) => advance({ socialBattery: v })}
          />
        );
      case "availability":
        return (
          <MultiAnswer
            key={s}
            options={availabilityOptions}
            initial={a.availability ?? []}
            min={1}
            max={availabilityOptions.length}
            groupLabel={g.availability}
            onSend={(v) => advance({ availability: v })}
          />
        );
      case "phone":
        return (
          <PhoneAnswer
            key={s}
            initialDigits={a.phoneDigits ?? ""}
            initialConsent={a.smsConsent === true}
            onSend={(digits) => advance({ phoneDigits: digits, smsConsent: true })}
          />
        );
      case "icebreaker":
        // The last question: its send and skip both submit, so the terms assent sits right under them.
        return (
          <TextAnswer
            key={s}
            id="signup-icebreaker"
            label={f.icebreaker.label}
            placeholder={f.icebreaker.placeholder}
            initial={a.icebreaker ?? ""}
            autoComplete="off"
            autoCapitalize="sentences"
            maxLength={LIMITS.icebreakerMax}
            check={(v) => {
              const r = checkIcebreaker(v);
              return { error: r.ok ? null : r.error, eager: true };
            }}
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
        const never: never = s;
        return never;
      }
    }
  }

  function screen(v: View, live: boolean, d: Dir) {
    return (
      <Screen
        key={v.key}
        id={`screen-${v.key}`}
        heading={v.heading}
        headingRef={live ? headingRef : undefined}
        lines={linesOf(v)}
        typing={v.typing}
        reply={replyOf(v)}
        replyHidden={v.key !== "end" && v.typing}
        docked={TYPED_STEPS.has(v.key)}
        live={live}
        animate={interacted}
        dir={d}
      />
    );
  }

  // The leaving screen first: React matches screens by key, so it keeps its state (a typed
  // answer, picked chips) while it slides out.
  const screens = leaving && leaving.key !== screenKey ? [screen(leaving, false, leaving.dir), screen(view, true, dir)] : [screen(view, true, dir)];

  // Read out the new question once bestie has "typed" it. Empty on load: the page reads normally then.
  const announcement = interacted ? linesOf(view).map((m) => m.text).join(" ") : "";

  const showBack = (asking && index > 0) || phase === "failed";

  return (
    <div
      ref={shellRef}
      className="chat-surface fixed inset-x-0 top-0 flex h-dvh flex-col overflow-hidden font-chat text-bestie-ink sm:static sm:h-[min(844px,calc(100dvh-48px))] sm:w-[420px] sm:rounded-[36px] sm:shadow-[0_40px_80px_-30px_rgb(8_40_58/0.55)] sm:ring-1 sm:ring-white/70"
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
          aria-valuetext={asking ? chatCopy.screens.question(index + 1, steps.length) : chapter}
          className="mx-1 mt-2 h-1 overflow-hidden rounded-full bg-bestie-ink/10"
        >
          <div
            className="h-full rounded-full bg-linear-to-r from-bestie-accent to-bestie-accent-strong transition-[width] duration-500 motion-reduce:transition-none"
            style={{ width: `${pct}%` }}
          />
        </div>
        <p className="mx-1 mt-1.5 flex items-center gap-2 text-xs leading-4 font-semibold text-bestie-ink-soft">
          <span className="min-w-0 flex-1 truncate">{chapter}</span>
          {asking ? (
            <>
              <span className="text-bestie-accent-strong tabular-nums">{chatCopy.stepOf(index + 1, steps.length)}</span>
              <span aria-hidden="true" className="size-1 shrink-0 rounded-full bg-current opacity-50" />
            </>
          ) : null}
          <span className="shrink-0">{timeLeft}</span>
        </p>
      </header>

      <div className="relative isolate flex min-h-0 flex-1 flex-col overflow-hidden">{screens}</div>

      {/* Turnstile: invisible unless Cloudflare needs a click, then it shows here, under the reply bar. */}
      <div
        ref={turnstileRef}
        className="bg-bestie-paper/85 px-4 pb-[max(12px,env(safe-area-inset-bottom))] backdrop-blur-md empty:hidden"
      />

      {/* Polite, so it waits for the heading that just took focus. */}
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>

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
