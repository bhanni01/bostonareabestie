import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowLeftRight,
  BellRing,
  Calendar,
  Check,
  ChevronLeft,
  Heart,
  MessageCircle,
  Smile,
} from "@/components/icons";
import { site } from "@/config/site";
import { allSetPage as copy, hero } from "@/content/landing";
import { hanken } from "../fonts";
import { NextThursday } from "./next-thursday";

// Where /verify sends people once their link is confirmed: every question answered, email
// confirmed, so the profile exists. Styled as the /signup chat's closing screen. Static and
// noindex; nothing on it is personal, so opening it directly shows nothing private.

export const metadata: Metadata = {
  title: `${copy.title} · ${site.name}`,
  robots: { index: false, follow: false },
  alternates: { canonical: "/all-set" },
};

const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-accent-strong";
const iconButton = `grid size-11 shrink-0 place-items-center rounded-full text-bestie-ink transition-colors active:bg-bestie-bg motion-reduce:transition-none ${focusRing}`;
const cta = `inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full bg-bestie-accent-strong px-6 text-base font-semibold text-white shadow-clay-accent transition-shadow active:shadow-clay-down motion-reduce:transition-none ${focusRing}`;

type StepIconName = (typeof copy.nextSteps)[number]["icon"];

function StepIcon({ name }: { name: StepIconName }) {
  switch (name) {
    case "text":
      return <MessageCircle size={18} />;
    case "mutual":
      return <ArrowLeftRight size={18} />;
    case "hi":
      return <Smile size={18} />;
    case "notify":
      return <BellRing size={18} />;
    default: {
      const never: never = name;
      return never;
    }
  }
}

/** Bestie's avatar with a check: pops in, then one soft ring pulses out. */
function Celebration() {
  return (
    <div aria-hidden="true" className="relative mx-auto size-[72px] motion-safe:animate-pop">
      <span className="absolute inset-0 rounded-full opacity-0 ring-[6px] ring-bestie-accent-strong/30 motion-safe:animate-ring-pulse motion-safe:[animation-delay:380ms]" />
      <span className="grid size-full place-items-center rounded-full bg-bestie-accent-strong text-white shadow-clay-accent">
        <Heart size={30} />
      </span>
      <span className="absolute -right-1 -bottom-1 grid size-7 place-items-center rounded-full bg-bestie-paper text-bestie-ok shadow-lift">
        <Check size={14} />
      </span>
    </div>
  );
}

/** Same bubble as bestie's in the /signup chat. */
function BotBubble({ text, tail }: { text: string; tail: boolean }) {
  return (
    <div className="flex items-end gap-2">
      {tail ? (
        <span
          aria-hidden="true"
          className="grid size-7 shrink-0 place-items-center rounded-full bg-bestie-accent-strong text-white shadow-clay-accent"
        >
          <Heart size={14} />
        </span>
      ) : (
        <span aria-hidden="true" className="w-7 shrink-0" />
      )}
      <p
        className={`m-0 max-w-[85%] rounded-[20px] bg-bestie-paper px-3.5 py-2.5 text-base leading-[1.4] [overflow-wrap:anywhere] text-bestie-ink shadow-lift ${tail ? "rounded-bl-md" : ""}`}
      >
        {text}
      </p>
    </div>
  );
}

export default function AllSetPage() {
  return (
    <main
      id="main"
      className={`${hanken.variable} sm:flex sm:min-h-dvh sm:items-center sm:justify-center sm:p-6`}
    >
      <Link
        href="/"
        className="absolute top-8 left-10 hidden min-h-11 items-center rounded-md font-display text-2xl font-semibold tracking-tight text-bestie-ink lowercase focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-bestie-ink lg:inline-flex"
        style={{ fontVariationSettings: '"SOFT" 100, "WONK" 1' }}
      >
        {site.name}
      </Link>
      <p className="absolute top-9 right-10 hidden text-sm font-semibold text-bestie-ink-soft lg:block">
        {hero.microcopy}
      </p>

      <div className="chat-surface flex min-h-dvh flex-col font-chat text-bestie-ink sm:min-h-[min(844px,calc(100dvh-48px))] sm:w-[420px] sm:overflow-hidden sm:rounded-[36px] sm:shadow-[0_40px_80px_-30px_rgb(46_26_79/0.55)] sm:ring-1 sm:ring-white/70">
        <header className="sticky top-0 z-10 border-b border-bestie-ink/10 bg-bestie-paper/80 px-3 pt-[max(10px,env(safe-area-inset-top))] pb-2.5 backdrop-blur-md">
          <div className="flex items-center gap-2">
            <Link href="/" aria-label={copy.homeAria} className={iconButton}>
              <ChevronLeft />
            </Link>
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <span
                aria-hidden="true"
                className="grid size-10 shrink-0 place-items-center rounded-full bg-bestie-accent-strong text-white shadow-clay-accent"
              >
                <Heart size={20} />
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="text-base leading-5 font-semibold">{site.brand.toLowerCase()}</span>
                <span className="truncate text-xs leading-4 text-bestie-ink-soft">{site.name.toLowerCase()}</span>
              </span>
            </div>
          </div>
        </header>

        <div className="flex flex-1 flex-col justify-center px-5 pt-6 pb-6">
          <Celebration />

          <div className="motion-safe:animate-rise motion-safe:[animation-delay:100ms]">
            <p className="mt-4 text-center text-[15px] leading-5 font-semibold text-bestie-accent-strong">
              {copy.kicker}
            </p>
            <h1 className="mx-auto mt-1.5 max-w-[15ch] text-center text-[32px] leading-[1.08] font-bold tracking-[-0.02em] text-balance">
              {copy.heading}
            </h1>
            <p className="mx-auto mt-4 flex w-fit items-center gap-2 rounded-full bg-bestie-paper px-4 py-2 text-[15px] leading-5 font-semibold text-bestie-accent-strong shadow-lift">
              <Calendar size={18} />
              <NextThursday />
            </p>
          </div>

          <div className="motion-safe:animate-rise motion-safe:[animation-delay:220ms]">
            <section aria-label={copy.messagesLabel} className="mt-6 flex flex-col gap-1">
              {copy.messages.map((text, i) => (
                <BotBubble key={text} text={text} tail={i === copy.messages.length - 1} />
              ))}
            </section>

            <section
              aria-labelledby="all-set-next"
              className="mt-5 rounded-[24px] bg-bestie-paper/85 p-5 shadow-lift ring-1 ring-white/70"
            >
              <h2 id="all-set-next" className="text-base leading-5 font-bold">
                {copy.nextHeading}
              </h2>
              <ol className="mt-3.5 flex flex-col gap-3.5">
                {copy.nextSteps.map((step) => (
                  <li key={step.title} className="flex gap-3">
                    <span
                      aria-hidden="true"
                      className="grid size-9 shrink-0 place-items-center rounded-full bg-bestie-bg text-bestie-accent-strong shadow-clay-down"
                    >
                      <StepIcon name={step.icon} />
                    </span>
                    <div className="min-w-0">
                      <h3 className="text-[15px] leading-5 font-semibold">{step.title}</h3>
                      <p className="mt-0.5 text-[15px] leading-[1.4] text-bestie-ink-soft">{step.body}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          </div>
        </div>

        <div className="border-t border-bestie-ink/10 bg-bestie-paper/85 px-4 pt-3 pb-[max(16px,env(safe-area-inset-bottom))] backdrop-blur-md">
          <Link href="/" className={cta}>
            {copy.homeLabel}
          </Link>
        </div>
      </div>
    </main>
  );
}
