"use client";

// The reply area of each /signup screen, one component per kind of answer. Each is keyed by
// its step in chat-signup.tsx, so going back remounts it with the earlier answer picked.
// None of them takes focus: chat-signup.tsx moves focus to each new screen's heading.

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { site } from "@/config/site";
import { signupPage } from "@/content/landing";
import { agePresets, chatCopy } from "@/content/signup";
import { LIMITS, SIGNUP_MESSAGES } from "@/lib/signup-schema";
import { ageLabel, formatPhoneDigits, phoneDigitsFrom } from "@/lib/signup-chat";
import { AlertCircle, ArrowUp, Check, Minus, Plus } from "@/components/icons";

const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-accent-strong";

const chip = `inline-flex max-w-full min-h-11 items-center gap-1.5 rounded-full border-[1.5px] border-bestie-accent-strong/55 bg-bestie-paper px-4 py-2.5 text-left text-[15px] leading-snug font-semibold text-bestie-accent-strong shadow-lift transition-[background-color,color,box-shadow] duration-200 active:bg-bestie-bg active:shadow-clay-down disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none aria-pressed:border-bestie-accent-strong aria-pressed:bg-bestie-accent-strong aria-pressed:text-white aria-pressed:shadow-clay-accent motion-reduce:transition-none ${focusRing}`;

const ghostChip = `inline-flex min-h-11 items-center rounded-full border-[1.5px] border-dashed border-bestie-ink/35 px-4 py-2.5 text-[15px] font-semibold text-bestie-ink transition-colors active:bg-bestie-bg aria-pressed:border-solid aria-pressed:border-bestie-ink aria-pressed:bg-bestie-ink aria-pressed:text-bestie-paper motion-reduce:transition-none ${focusRing}`;

const roundSend = `grid size-11 shrink-0 place-items-center rounded-full bg-bestie-accent-strong text-white shadow-clay-accent transition-[background-color,box-shadow] duration-200 active:shadow-clay-down disabled:cursor-not-allowed disabled:bg-bestie-accent disabled:shadow-none motion-reduce:transition-none ${focusRing}`;

const pillSend = `inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full bg-bestie-accent-strong px-[18px] text-[15px] font-semibold text-white shadow-clay-accent transition-[background-color,box-shadow] duration-200 active:shadow-clay-down disabled:cursor-not-allowed disabled:bg-bestie-accent disabled:shadow-none motion-reduce:transition-none ${focusRing}`;

const linkButton = `min-h-11 rounded-full px-2 text-[15px] font-semibold text-bestie-ink underline decoration-bestie-ink/35 underline-offset-4 ${focusRing}`;

const field = `h-12 w-full min-w-0 flex-1 rounded-full border-[1.5px] border-bestie-ink/20 bg-bestie-paper px-[18px] text-base text-bestie-ink shadow-[inset_0_2px_4px_rgb(4_50_80/0.08)] transition-colors placeholder:text-bestie-ink-soft aria-[invalid=true]:border-bestie-error motion-reduce:transition-none ${focusRing}`;

const caption = "ml-2 text-[13px] leading-[18px] font-semibold text-bestie-ink-soft";

const countText = "pl-1 text-[13px] leading-5 font-semibold tabular-nums text-bestie-accent-strong";

// Long chip lists scroll inside the reply bar. Each question has its own screen, so a list can
// take about half of it. A list with a text field stays short: the keyboard shrinks the screen.
const tallList = "max-h-[min(400px,48dvh)]";
const shortList = "max-h-[196px]";

export type Option<T extends string> = { readonly value: T; readonly label: string };

function ErrorLine({ id, message }: { id: string; message: string | null }) {
  // Always mounted, so screen readers hear the message when it appears.
  return (
    <p id={id} aria-live="polite" className="ml-2 flex items-start gap-1.5 text-sm leading-5 font-semibold text-bestie-error empty:hidden">
      {message ? (
        <>
          <span className="mt-0.5 shrink-0">
            <AlertCircle size={16} />
          </span>
          <span>{message}</span>
        </>
      ) : null}
    </p>
  );
}

// ---- free text --------------------------------------------------------------

type TextAnswerProps = {
  id: string;
  label: string;
  placeholder: string;
  initial: string;
  type?: "text" | "email" | "tel";
  inputMode?: "text" | "email" | "numeric" | "tel";
  autoComplete: string;
  autoCapitalize?: "none" | "words" | "sentences";
  maxLength: number;
  /** Raw input to what we keep (digits for the masked fields). */
  parse?: (raw: string) => string;
  /** Kept value to what the field shows. */
  show?: (value: string) => string;
  /** The message when the value can't be sent yet. `eager` shows it while typing. */
  check: (value: string) => { error: string | null; eager?: boolean };
  onSend: (value: string) => void;
  skipLabel?: string;
  onSkip?: () => void;
  before?: ReactNode;
  after?: ReactNode;
};

export function TextAnswer({
  id,
  label,
  placeholder,
  initial,
  type = "text",
  inputMode = "text",
  autoComplete,
  autoCapitalize,
  maxLength,
  parse,
  show,
  check,
  onSend,
  skipLabel,
  onSkip,
  before,
  after,
}: TextAnswerProps) {
  const [value, setValue] = useState(initial);
  const [tried, setTried] = useState(false);
  const errorId = `${id}-error`;

  const { error, eager } = check(value);
  const shown = error !== null && (tried || eager) ? error : null;

  function send() {
    if (error !== null) {
      setTried(true);
      return;
    }
    onSend(value);
  }

  return (
    <div className="flex flex-col gap-2.5">
      {before}
      <label htmlFor={id} className={caption}>
        {label}
      </label>
      <div className="flex items-center gap-2">
        <input
          id={id}
          type={type}
          inputMode={inputMode}
          autoComplete={autoComplete}
          autoCapitalize={autoCapitalize}
          autoCorrect={type === "text" && autoCapitalize !== "none" ? undefined : "off"}
          spellCheck={type === "text" && autoCapitalize !== "none"}
          enterKeyHint="send"
          placeholder={placeholder}
          maxLength={maxLength}
          value={show ? show(value) : value}
          onChange={(e) => {
            setValue(parse ? parse(e.target.value) : e.target.value);
            setTried(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              send();
            }
          }}
          aria-invalid={shown ? true : undefined}
          aria-describedby={errorId}
          className={field}
        />
        <button type="button" onClick={send} disabled={value.trim() === ""} aria-label={chatCopy.send} className={roundSend}>
          <ArrowUp />
        </button>
      </div>
      <ErrorLine id={errorId} message={shown} />
      {onSkip ? (
        <button type="button" onClick={onSkip} className={`${linkButton} self-center`}>
          {skipLabel}
        </button>
      ) : null}
      {after}
    </div>
  );
}

// ---- phone + text consent ---------------------------------------------------

export function PhoneAnswer({
  initialDigits,
  initialConsent,
  onSend,
}: {
  initialDigits: string;
  initialConsent: boolean;
  onSend: (digits: string) => void;
}) {
  // Unticked by default: texting consent has to be an action, not a default.
  const [consent, setConsent] = useState(initialConsent);

  return (
    <TextAnswer
      id="signup-phone"
      label={chatCopy.fields.phone.label}
      placeholder={chatCopy.fields.phone.placeholder}
      initial={initialDigits}
      type="tel"
      inputMode="tel"
      autoComplete="tel-national"
      maxLength={14}
      parse={phoneDigitsFrom}
      show={formatPhoneDigits}
      check={(d) => {
        if (d.length < 10) return { error: SIGNUP_MESSAGES.phoneInvalid };
        if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(d)) return { error: SIGNUP_MESSAGES.phoneInvalid, eager: true };
        if (!consent) return { error: SIGNUP_MESSAGES.smsConsent };
        return { error: null };
      }}
      onSend={onSend}
      before={
        <label className="relative flex cursor-pointer items-start gap-2.5 rounded-2xl bg-bestie-paper p-3 text-[13px] leading-[1.45] text-bestie-ink shadow-lift">
          {/* A real, visible checkbox (styled), so every input method and test tool can tick it. */}
          <span className="relative mt-px grid size-[22px] shrink-0 place-items-center">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              className={`peer size-[22px] cursor-pointer appearance-none rounded-[7px] border-2 border-bestie-ink-soft bg-bestie-paper transition-colors checked:border-bestie-accent-strong checked:bg-bestie-accent-strong motion-reduce:transition-none ${focusRing}`}
            />
            <span aria-hidden="true" className="pointer-events-none absolute text-white opacity-0 peer-checked:opacity-100">
              <Check size={14} />
            </span>
          </span>
          <span>{signupPage.form.smsLabel(site.name)}</span>
        </label>
      }
    />
  );
}

// ---- one tap ----------------------------------------------------------------

/**
 * One tap answers and moves on. Coming back, the earlier pick (or the skip) shows pressed, and
 * tapping any chip, that one included, answers again.
 */
export function ChoiceAnswer<T extends string>({
  options,
  groupLabel,
  onPick,
  selected,
  skipLabel,
  onSkip,
  skipped = false,
  scroll = false,
}: {
  options: readonly Option<T>[];
  groupLabel: string;
  onPick: (value: T) => void;
  selected?: T;
  skipLabel?: string;
  onSkip?: () => void;
  skipped?: boolean;
  scroll?: boolean;
}) {
  const groupRef = useRef<HTMLDivElement>(null);

  // A long list opens scrolled to the earlier pick, so it is visible without hunting for it.
  useEffect(() => {
    const group = groupRef.current;
    const on = group?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!scroll || !group || !on) return;
    group.scrollTop += on.getBoundingClientRect().top - group.getBoundingClientRect().top - 8;
  }, [scroll]);

  return (
    <div
      ref={groupRef}
      role="group"
      aria-label={groupLabel}
      className={`flex flex-wrap justify-end gap-2 p-0.5 ${scroll ? `${tallList} overflow-y-auto overscroll-contain` : ""}`}
    >
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === selected} onClick={() => onPick(o.value)} className={chip}>
          {o.label}
        </button>
      ))}
      {onSkip ? (
        <button type="button" aria-pressed={skipped} onClick={onSkip} className={ghostChip}>
          {skipLabel}
        </button>
      ) : null}
    </div>
  );
}

// ---- pick several -----------------------------------------------------------

type Custom<T extends string> = {
  label: string;
  placeholder: string;
  addLabel: string;
  maxLength: number;
  /** Turns typed text into a value, or null if it can't be one. */
  make: (raw: string) => T | null;
  invalid: string;
};

export function MultiAnswer<T extends string>({
  options,
  initial,
  min,
  max,
  showMax = false,
  groupLabel,
  onSend,
  skipLabel,
  onSkip,
  custom,
}: {
  options: readonly Option<T>[];
  initial: readonly T[];
  min: number;
  max: number;
  showMax?: boolean;
  groupLabel: string;
  onSend: (values: T[]) => void;
  skipLabel?: string;
  onSkip?: () => void;
  custom?: Custom<T>;
}) {
  const [picked, setPicked] = useState<T[]>(() => [...initial]);
  // Earlier custom answers come back as chips of their own.
  const [added, setAdded] = useState<T[]>(() => initial.filter((v) => !options.some((o) => o.value === v)));
  const [draft, setDraft] = useState("");
  const [draftError, setDraftError] = useState<string | null>(null);

  const all: Option<T>[] = [...options, ...added.map((v) => ({ value: v, label: v }))];
  const count = picked.length;
  const hint =
    count < min ? chatCopy.pickMore(min - count) : showMax ? chatCopy.pickedOf(count, max) : chatCopy.picked(count);

  function toggle(v: T) {
    setPicked((prev) => (prev.includes(v) ? prev.filter((x) => x !== v) : prev.length >= max ? prev : [...prev, v]));
  }

  function addOwn() {
    if (!custom) return;
    const v = custom.make(draft);
    if (v === null) {
      setDraftError(custom.invalid);
      return;
    }
    if (!all.some((o) => o.value === v)) setAdded((prev) => [...prev, v]);
    setPicked((prev) => (prev.includes(v) || prev.length >= max ? prev : [...prev, v]));
    setDraft("");
    setDraftError(null);
  }

  return (
    <div className="flex flex-col gap-2.5">
      <div
        role="group"
        aria-label={groupLabel}
        className={`flex flex-wrap justify-end gap-2 overflow-y-auto overscroll-contain p-0.5 ${custom ? shortList : tallList}`}
      >
        {all.map((o) => {
          const on = picked.includes(o.value);
          return (
            <button
              key={o.value}
              type="button"
              aria-pressed={on}
              disabled={!on && count >= max}
              onClick={() => toggle(o.value)}
              className={`${chip} group`}
            >
              <span
                aria-hidden="true"
                className="grid size-[18px] shrink-0 place-items-center rounded-full bg-bestie-bg text-bestie-accent-strong group-aria-pressed:bg-white"
              >
                {on ? <Check size={12} /> : <Plus size={12} strokeWidth={3} />}
              </span>
              {o.label}
            </button>
          );
        })}
      </div>

      {custom ? (
        <>
          <label htmlFor="signup-own" className={caption}>
            {custom.label}
          </label>
          <div className="flex items-center gap-2">
            <input
              id="signup-own"
              type="text"
              autoComplete="off"
              enterKeyHint="done"
              maxLength={custom.maxLength}
              placeholder={custom.placeholder}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                setDraftError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addOwn();
                }
              }}
              aria-invalid={draftError ? true : undefined}
              aria-describedby="signup-own-error"
              className={field}
            />
            <button
              type="button"
              onClick={addOwn}
              disabled={draft.trim() === ""}
              aria-label={custom.addLabel}
              className={`${roundSend} bg-bestie-paper text-bestie-accent-strong shadow-lift disabled:bg-bestie-paper/50 disabled:text-bestie-accent`}
            >
              <Plus />
            </button>
          </div>
          <ErrorLine id="signup-own-error" message={draftError} />
        </>
      ) : null}

      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-1">
          {onSkip ? (
            <button type="button" onClick={onSkip} className={linkButton}>
              {skipLabel}
            </button>
          ) : null}
          <span aria-live="polite" className={countText}>
            {hint}
          </span>
        </div>
        <button type="button" onClick={() => onSend(picked)} disabled={count < min} className={pillSend}>
          {chatCopy.send}
          <ArrowUp size={18} />
        </button>
      </div>
    </div>
  );
}

// ---- age range --------------------------------------------------------------

export function AgeAnswer({
  initialMin,
  initialMax,
  onSend,
}: {
  initialMin: number;
  initialMax: number;
  onSend: (min: number, max: number) => void;
}) {
  const MIN = LIMITS.ageMin;
  const MAX = LIMITS.ageMax;
  const [lo, setLo] = useState(initialMin);
  const [hi, setHi] = useState(initialMax);
  const a = chatCopy.ages;
  const span = MAX - MIN;

  const stepper = `grid size-11 place-items-center rounded-full bg-bestie-paper text-bestie-accent-strong shadow-lift transition-shadow active:shadow-clay-down disabled:cursor-not-allowed disabled:bg-bestie-paper/50 disabled:text-bestie-accent disabled:shadow-none motion-reduce:transition-none ${focusRing}`;

  return (
    <div role="group" aria-label={a.groupLabel} className="flex flex-col gap-2.5">
      <div className="flex justify-between">
        {(
          [
            { id: "young", label: a.youngest, value: lo, down: a.lowerYoungest, up: a.raiseYoungest,
              onDown: () => setLo(Math.max(MIN, lo - 1)), onUp: () => setLo(Math.min(hi - 1, lo + 1)),
              downOff: lo <= MIN, upOff: lo + 1 >= hi },
            { id: "old", label: a.oldest, value: hi, down: a.lowerOldest, up: a.raiseOldest,
              onDown: () => setHi(Math.max(lo + 1, hi - 1)), onUp: () => setHi(Math.min(MAX, hi + 1)),
              downOff: hi - 1 <= lo, upOff: hi >= MAX },
          ] as const
        ).map((s) => (
          <div key={s.id} className="flex flex-col items-center gap-0.5">
            <span id={`age-${s.id}`} className="text-xs leading-4 font-semibold text-bestie-ink-soft">
              {s.label}
            </span>
            <div className="flex items-center gap-1">
              <button type="button" aria-label={s.down} onClick={s.onDown} disabled={s.downOff} className={stepper}>
                <Minus size={18} />
              </button>
              <output aria-labelledby={`age-${s.id}`} className="min-w-[52px] text-center text-[28px] leading-none font-semibold tabular-nums">
                {ageLabel(s.value)}
              </output>
              <button type="button" aria-label={s.up} onClick={s.onUp} disabled={s.upOff} className={stepper}>
                <Plus size={18} />
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="relative h-10">
        <div className="absolute inset-x-[13px] top-[17px] h-1.5 rounded-full bg-bestie-ink/12 shadow-[inset_0_1px_2px_rgb(8_40_58/0.14)]">
          <div
            className="absolute inset-y-0 rounded-full bg-linear-to-r from-bestie-accent to-bestie-accent-strong"
            style={{ left: `${((lo - MIN) / span) * 100}%`, width: `${((hi - lo) / span) * 100}%` }}
          />
        </div>
        <input
          type="range"
          min={MIN}
          max={MAX}
          step={1}
          value={lo}
          onChange={(e) => setLo(Math.min(Number(e.target.value), hi - 1))}
          aria-label={a.sliderYoungest}
          className={`chat-range ${lo > (MIN + MAX) / 2 ? "z-10" : ""}`}
        />
        <input
          type="range"
          min={MIN}
          max={MAX}
          step={1}
          value={hi}
          onChange={(e) => setHi(Math.max(Number(e.target.value), lo + 1))}
          aria-label={a.sliderOldest}
          aria-valuetext={ageLabel(hi)}
          className="chat-range"
        />
      </div>

      <div role="group" aria-label={a.presetsLabel} className="grid grid-cols-3 gap-2">
        {agePresets.map((p) => {
          const on = lo === p.min && hi === p.max;
          return (
            <button
              key={p.label}
              type="button"
              aria-pressed={on}
              onClick={() => {
                setLo(p.min);
                setHi(p.max);
              }}
              className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full border-[1.5px] border-bestie-accent-strong/55 bg-bestie-paper text-sm font-semibold text-bestie-accent-strong transition-colors aria-pressed:border-bestie-ink aria-pressed:bg-bestie-ink aria-pressed:text-bestie-paper motion-reduce:transition-none ${focusRing}`}
            >
              {on ? <Check size={14} /> : null}
              {p.label}
            </button>
          );
        })}
      </div>

      <div className="flex items-center justify-between gap-3">
        <span className={countText}>{chatCopy.answers.ages(lo, ageLabel(hi))}</span>
        <button type="button" onClick={() => onSend(lo, hi)} className={pillSend}>
          {chatCopy.send}
          <ArrowUp size={18} />
        </button>
      </div>
    </div>
  );
}

// ---- terms assent (shown with the last question, beside its send and skip) ---

export function Assent() {
  const link = `rounded-sm font-semibold text-bestie-ink underline underline-offset-4 ${focusRing}`;
  const c = chatCopy.assent;
  return (
    <p className="text-center text-[13px] leading-relaxed text-bestie-ink-soft">
      {c.sharing} {c.before}{" "}
      <Link href={site.links.terms} target="_blank" className={link}>
        {c.terms}
      </Link>
      {c.middle}{" "}
      <Link href={site.links.privacy} target="_blank" className={link}>
        {c.privacy}
      </Link>
      .
    </p>
  );
}
