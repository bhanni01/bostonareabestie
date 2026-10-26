"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type ReactNode,
} from "react";
import { site } from "@/config/site";
import { bestieTypes, neighborhoods, signupPage } from "@/content/landing";
import { track } from "@/lib/analytics";
import { getAttribution } from "@/lib/attribution";
import { charLength } from "@/lib/text";
import {
  LIMITS,
  MEET_OPTIONS,
  normalizeUsPhone,
  SIGNUP_FIELDS,
  validateSignup,
  type SignupErrors,
  type SignupField,
} from "@/lib/signup-schema";

const legalLink =
  "rounded-sm font-medium text-bestie-ink underline underline-offset-4 hover:text-bestie-accent-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-accent-strong";

const inputBox =
  "h-[46px] w-full rounded-[16px] bg-black/5 px-4 text-[16px] text-bestie-ink placeholder:text-bestie-ink-soft transition-shadow focus:outline-none focus:ring-2 focus:ring-bestie-accent-strong aria-[invalid=true]:ring-2 aria-[invalid=true]:ring-bestie-error";

const labelText = "text-sm font-bold text-bestie-ink";

const copy = signupPage.form;

const noopSubscribe = () => () => {};
/** false in the server HTML and during hydration, true once React owns the DOM. */
function useHydrated(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
}

function formatPhone(raw: string): string {
  const e164 = normalizeUsPhone(raw);
  if (!e164) return raw;
  const d = e164.slice(2);
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
}

/** Retry-After in whole seconds (delta-seconds or HTTP date), or null if absent or junk. */
function retryAfterSeconds(header: string | null): number | null {
  if (!header) return null;
  const trimmed = header.trim();
  const seconds = /^\d+$/.test(trimmed)
    ? Number(trimmed)
    : (Date.parse(trimmed) - Date.now()) / 1000;
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  return Math.min(Math.ceil(seconds), 3600);
}

function FieldError({ id, message }: { id: string; message?: string }) {
  return (
    <p id={id} className="min-h-0 text-sm font-medium text-bestie-error empty:hidden">
      {message ?? ""}
    </p>
  );
}

function Field({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={htmlFor} className={labelText}>
          {label}
        </label>
        {hint}
      </div>
      {children}
    </div>
  );
}

export function SignupForm({ initialEmail }: { initialEmail: string }) {
  const router = useRouter();
  const emailLocked = initialEmail !== "";

  const [email, setEmail] = useState(initialEmail);
  const [firstName, setFirstName] = useState("");
  const [phone, setPhone] = useState("");
  const [meet, setMeet] = useState("");
  const [neighborhood, setNeighborhood] = useState("");
  const [types, setTypes] = useState<string[]>([]);
  const [saturday, setSaturday] = useState("");
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [smsConsent, setSmsConsent] = useState(false);

  const [errors, setErrors] = useState<SignupErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const formErrorRef = useRef<HTMLParagraphElement>(null);
  const honeypotRef = useRef<HTMLInputElement>(null);

  // Until hydration finishes, React would overwrite anything typed into these controlled
  // fields (and a ticked box would look ticked while state says unticked). A native submit
  // would also put the answers in the URL. So the fields stay disabled until React is live.
  const hydrated = useHydrated();

  // Cache Components keeps this route mounted (hidden in <Activity>) after router.push to
  // /welcome. Reset the busy state when it hides so Back shows a working button.
  useLayoutEffect(() => {
    return () => {
      submittingRef.current = false;
      setSubmitting(false);
    };
  }, []);

  // Each field's first focusable element has id `${field}` or `${field}-0`.
  function focusField(field: SignupField) {
    const el = document.getElementById(field) ?? document.getElementById(`${field}-0`);
    el?.focus();
  }

  function clearError(field: SignupField) {
    if (errors[field]) setErrors((prev) => ({ ...prev, [field]: undefined }));
  }

  function showErrors(next: SignupErrors) {
    setErrors(next);
    const first = SIGNUP_FIELDS.find((f) => f !== "attribution" && next[f]);
    if (first) {
      // Wait a frame so aria-invalid/describedby are rendered before focus.
      requestAnimationFrame(() => focusField(first));
    } else {
      // Nothing we render a field error for (attribution, or a key this form doesn't know):
      // never fail silently.
      showFormError(next.attribution ?? copy.errors.check);
    }
  }

  function showFormError(message: string) {
    setFormError(message);
    requestAnimationFrame(() => formErrorRef.current?.focus());
  }

  function toggleType(item: string) {
    clearError("bestieTypes");
    setTypes((prev) => {
      if (prev.includes(item)) return prev.filter((t) => t !== item);
      if (prev.length >= LIMITS.bestieTypesMax) return prev;
      return [...prev, item];
    });
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submittingRef.current) return;
    setFormError(null);

    const payload = {
      firstName,
      email,
      phone,
      meet,
      neighborhood,
      bestieTypes: types,
      saturday,
      ageConfirmed,
      smsConsent,
      attribution: getAttribution(),
    };

    const local = validateSignup(payload);
    if (!local.ok) {
      showErrors(local.errors);
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setErrors({});

    try {
      const res = await fetch("/api/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...local.data, bestie_hp: honeypotRef.current?.value ?? "" }),
      });

      if (res.ok) {
        track("signup_submitted", {
          meet: local.data.meet,
          neighborhood: local.data.neighborhood,
          bestie_type_count: local.data.bestieTypes.length,
        });
        router.push("/welcome");
        return; // keep the button busy while navigating
      }

      const body: unknown = await res.json().catch(() => null);
      if (
        res.status === 400 &&
        body &&
        typeof body === "object" &&
        "errors" in body &&
        body.errors &&
        typeof body.errors === "object"
      ) {
        showErrors(body.errors as SignupErrors);
      } else if (res.status === 429) {
        showFormError(copy.errors.rateLimited(retryAfterSeconds(res.headers.get("Retry-After"))));
      } else if (res.status === 413) {
        showFormError(copy.errors.tooLarge);
      } else if (res.status === 503) {
        showFormError(copy.errors.unavailable);
      } else {
        showFormError(copy.errors.server);
      }
    } catch {
      showFormError(copy.errors.network);
    }

    submittingRef.current = false;
    setSubmitting(false);
  }

  const atMax = types.length >= LIMITS.bestieTypesMax;
  // Code points, like the server (an emoji is 1, not 2). No maxLength on the textarea:
  // the browser counts UTF-16 units there and would cut emoji answers short.
  const saturdayLength = charLength(saturday);
  const saturdayOver = saturdayLength - LIMITS.saturdayMax;
  const err = (f: SignupField) => (errors[f] ? true : undefined);

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      aria-busy={submitting}
      className="glass-card relative rounded-[32px] p-5 sm:p-7"
    >
      <fieldset disabled={!hydrated} className="flex min-w-0 flex-col gap-6">
        {/* email */}
        {emailLocked ? (
          <Field
            label={copy.emailLabel}
            htmlFor="email"
            hint={
              <Link
                href="/#hero-email"
                className="shrink-0 rounded text-sm font-bold text-bestie-accent-strong underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-ink"
              >
                {copy.changeEmail}
                <span className="sr-only">{copy.changeEmailSr}</span>
              </Link>
            }
          >
            {/* Prefilled from step 1. Read-only, but still focusable and announced. */}
            <input
              id="email"
              name="email"
              type="email"
              readOnly
              value={email}
              aria-invalid={err("email")}
              aria-describedby="email-error"
              className={`${inputBox} truncate`}
            />
            <FieldError id="email-error" message={errors.email} />
          </Field>
        ) : (
          <Field label={copy.emailLabel} htmlFor="email">
            <input
              id="email"
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder={copy.emailPlaceholder}
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                clearError("email");
              }}
              aria-invalid={err("email")}
              aria-describedby="email-error"
              className={inputBox}
            />
            <FieldError id="email-error" message={errors.email} />
          </Field>
        )}

        {/* first name */}
        <Field label={copy.firstNameLabel} htmlFor="firstName">
          <input
            id="firstName"
            name="firstName"
            type="text"
            autoComplete="given-name"
            maxLength={LIMITS.firstNameMax}
            value={firstName}
            onChange={(e) => {
              setFirstName(e.target.value);
              clearError("firstName");
            }}
            aria-invalid={err("firstName")}
            aria-describedby="firstName-error"
            className={inputBox}
          />
          <FieldError id="firstName-error" message={errors.firstName} />
        </Field>

        {/* phone */}
        <Field label={copy.phoneLabel} htmlFor="phone">
          <input
            id="phone"
            name="phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel-national"
            placeholder={copy.phonePlaceholder}
            value={phone}
            onChange={(e) => {
              setPhone(e.target.value);
              clearError("phone");
            }}
            onBlur={() => setPhone((p) => formatPhone(p))}
            aria-invalid={err("phone")}
            aria-describedby="phone-hint phone-error"
            className={inputBox}
          />
          <p id="phone-hint" className="text-sm text-bestie-ink-soft">
            {copy.phoneHint}
          </p>
          <FieldError id="phone-error" message={errors.phone} />
        </Field>

        {/* who to meet */}
        <fieldset
          className="flex flex-col gap-2"
          aria-invalid={err("meet")}
          aria-describedby="meet-error"
        >
          <legend className={`${labelText} mb-2`}>{copy.meetLegend}</legend>
          <div className="grid grid-cols-2 gap-2">
            {MEET_OPTIONS.map((o, i) => (
              <label
                key={o.value}
                className="flex min-h-[46px] cursor-pointer items-center justify-center rounded-[16px] bg-black/5 px-3 py-1 text-center text-[15px] leading-tight font-medium text-bestie-ink transition has-checked:bg-bestie-ink has-checked:text-bestie-paper has-focus-visible:ring-2 has-focus-visible:ring-bestie-accent-strong motion-reduce:transition-none"
              >
                <input
                  id={`meet-${i}`}
                  type="radio"
                  name="meet"
                  value={o.value}
                  checked={meet === o.value}
                  onChange={() => {
                    setMeet(o.value);
                    clearError("meet");
                  }}
                  aria-describedby="meet-error"
                  className="sr-only"
                />
                {o.label}
              </label>
            ))}
          </div>
          <FieldError id="meet-error" message={errors.meet} />
        </fieldset>

        {/* neighborhood */}
        <Field label={copy.neighborhoodLabel} htmlFor="neighborhood">
          <select
            id="neighborhood"
            name="neighborhood"
            value={neighborhood}
            onChange={(e) => {
              setNeighborhood(e.target.value);
              clearError("neighborhood");
            }}
            aria-invalid={err("neighborhood")}
            aria-describedby="neighborhood-error"
            className={`${inputBox} appearance-none bg-[length:12px] bg-[right_1rem_center] bg-no-repeat`}
            style={{
              backgroundImage:
                "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 8'%3E%3Cpath d='M1 1l5 5 5-5' fill='none' stroke='%232e1a4f' stroke-width='1.6'/%3E%3C/svg%3E\")",
            }}
          >
            <option value="" disabled>
              {copy.neighborhoodPlaceholder}
            </option>
            {neighborhoods.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
          <FieldError id="neighborhood-error" message={errors.neighborhood} />
        </Field>

        {/* bestie types */}
        {/*
          The legend must be the fieldset's first child or it does not name the group, so the
          live counter sits inside it (the group is announced as "what kind of bestie? 2/5 picked").
        */}
        <fieldset
          className="flex flex-col gap-2"
          aria-invalid={err("bestieTypes")}
          aria-describedby="bestieTypes-error"
        >
          <legend className={`${labelText} mb-2 flex w-full items-baseline justify-between gap-3`}>
            <span>{copy.typesLegend}</span>
            <span
              id="bestieTypes-hint"
              aria-live="polite"
              className="text-sm font-normal tabular-nums text-bestie-ink-soft"
            >
              {types.length}/{LIMITS.bestieTypesMax} {copy.typesPicked}
            </span>
          </legend>
          {/* Two even columns on phones (pills of mixed widths stack one per row there). */}
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
            {bestieTypes.items.map((item, i) => {
              const checked = types.includes(item);
              const disabled = !checked && atMax;
              return (
                <label
                  key={item}
                  className={`flex min-h-[46px] cursor-pointer items-center justify-center rounded-[16px] border border-bestie-ink/15 bg-white/50 px-3 py-2 text-center text-sm leading-tight font-medium text-bestie-ink sm:min-h-0 sm:justify-start sm:rounded-full sm:px-4 sm:text-[15px] transition has-checked:border-bestie-ink has-checked:bg-bestie-ink has-checked:text-bestie-paper has-focus-visible:ring-2 has-focus-visible:ring-bestie-accent-strong motion-reduce:transition-none ${
                    disabled ? "cursor-not-allowed opacity-45" : ""
                  }`}
                >
                  <input
                    id={`bestieTypes-${i}`}
                    type="checkbox"
                    name="bestieTypes"
                    value={item}
                    checked={checked}
                    disabled={disabled}
                    onChange={() => toggleType(item)}
                    className="sr-only"
                  />
                  {/* Glue the emoji to the last word so it never wraps onto a line alone. */}
                  {item.replace(/ (?=\S+$)/, "\u00a0")}
                </label>
              );
            })}
          </div>
          <FieldError id="bestieTypes-error" message={errors.bestieTypes} />
        </fieldset>

        {/* saturday */}
        <Field
          label={copy.saturdayLabel}
          htmlFor="saturday"
          hint={
            <span
              id="saturday-count"
              className={`text-sm tabular-nums ${
                saturdayOver > 0 ? "font-bold text-bestie-error" : "text-bestie-ink-soft"
              }`}
            >
              {saturdayLength}/{LIMITS.saturdayMax}
              {saturdayOver > 0 && <span className="sr-only"> {copy.saturdayOver(saturdayOver)}</span>}
            </span>
          }
        >
          <textarea
            id="saturday"
            name="saturday"
            rows={3}
            placeholder={copy.saturdayPlaceholder}
            value={saturday}
            onChange={(e) => {
              setSaturday(e.target.value);
              clearError("saturday");
            }}
            aria-invalid={err("saturday") ?? (saturdayOver > 0 ? true : undefined)}
            aria-describedby="saturday-count saturday-error"
            className={`${inputBox} h-auto resize-none py-3 leading-relaxed`}
          />
          <FieldError id="saturday-error" message={errors.saturday} />
        </Field>

        {/* consents */}
        <div className="flex flex-col gap-3">
          <div>
            <label className="flex cursor-pointer items-start gap-3 text-[15px] leading-snug text-bestie-ink">
              <input
                id="ageConfirmed"
                type="checkbox"
                name="ageConfirmed"
                checked={ageConfirmed}
                onChange={(e) => {
                  setAgeConfirmed(e.target.checked);
                  clearError("ageConfirmed");
                }}
                aria-invalid={err("ageConfirmed")}
                aria-describedby="ageConfirmed-error"
                className="mt-0.5 size-5 shrink-0 accent-bestie-accent-strong"
              />
              <span>{copy.ageLabel}</span>
            </label>
            <FieldError id="ageConfirmed-error" message={errors.ageConfirmed} />
          </div>
          <div>
            <label className="flex cursor-pointer items-start gap-3 text-[15px] leading-snug text-bestie-ink">
              <input
                id="smsConsent"
                type="checkbox"
                name="smsConsent"
                checked={smsConsent}
                onChange={(e) => {
                  setSmsConsent(e.target.checked);
                  clearError("smsConsent");
                }}
                aria-invalid={err("smsConsent")}
                aria-describedby="smsConsent-error"
                className="mt-0.5 size-5 shrink-0 accent-bestie-accent-strong"
              />
              <span>{copy.smsLabel(site.name)}</span>
            </label>
            <FieldError id="smsConsent-error" message={errors.smsConsent} />
          </div>
        </div>

        {/*
          Honeypot: real people never see or fill this. Same field name as the landing form.
          Not called "company": Safari and password managers autofill that.
        */}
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

        <p
          ref={formErrorRef}
          tabIndex={-1}
          role="alert"
          className="text-center text-sm font-medium text-bestie-error empty:hidden focus:outline-none"
        >
          {formError ?? ""}
        </p>

        {/* Clickwrap assent: required for the terms (and their arbitration clause) to bind. */}
        <p className="text-center text-sm leading-relaxed text-bestie-ink-soft">
          {copy.assentBefore}{" "}
          <Link href={site.links.terms} target="_blank" className={legalLink}>
            {copy.assentTerms}
          </Link>
          {copy.assentMiddle}{" "}
          <Link href={site.links.privacy} target="_blank" className={legalLink}>
            {copy.assentPrivacy}
          </Link>
          .
        </p>

        <button
          type="submit"
          disabled={submitting}
          className="h-[50px] w-full rounded-[16px] bg-bestie-accent px-4 font-bold text-bestie-ink transition hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-ink active:scale-[0.99] disabled:cursor-wait disabled:opacity-70 motion-reduce:transition-none"
        >
          {submitting ? copy.submittingLabel : copy.submitLabel}
        </button>
      </fieldset>
    </form>
  );
}
