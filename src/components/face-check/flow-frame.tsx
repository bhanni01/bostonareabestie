import type { ReactNode } from "react";
import { Heart } from "@/components/icons";

// The phone-sized frame shared by /photos and /selfie, matching the /signup chat: full screen on
// phones, a centered card from 640px up. Light for choosing photos, dark (night) for the camera.

export const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-accent-strong";
export const focusRingDark =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-lilac";

export const iconButton = `grid size-11 shrink-0 place-items-center rounded-full transition-colors motion-reduce:transition-none`;

export const primaryButton = `inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full bg-bestie-accent-strong px-6 text-base font-semibold text-white shadow-clay-accent transition-[box-shadow,transform] active:scale-[0.985] active:shadow-clay-down disabled:cursor-not-allowed disabled:bg-bestie-accent disabled:shadow-none motion-reduce:transition-none`;

export const quietButton =
  "min-h-11 self-center rounded-full px-3 text-[15px] font-semibold underline underline-offset-4 disabled:opacity-60";

export function FlowCard({ dark = false, children }: { dark?: boolean; children: ReactNode }) {
  return (
    <div
      className={`fixed inset-x-0 top-0 flex h-dvh flex-col overflow-hidden font-chat sm:static sm:h-[min(844px,calc(100dvh-48px))] sm:w-[420px] sm:rounded-[36px] sm:shadow-[0_40px_80px_-30px_rgb(46_26_79/0.55)] sm:ring-1 sm:ring-white/70 ${
        dark ? "bg-bestie-night text-white" : "chat-surface text-bestie-ink"
      }`}
    >
      {children}
    </div>
  );
}

/** Top bar: a back control, a title, a step chip, and a progress bar for the two-step check. */
export function FlowHeader({
  dark = false,
  start,
  title,
  step,
  progress,
}: {
  dark?: boolean;
  start: ReactNode;
  title: ReactNode;
  step: string;
  progress: number;
}) {
  return (
    <header
      className={`relative z-10 px-3 pt-[max(10px,env(safe-area-inset-top))] pb-2.5 ${
        dark ? "" : "border-b border-bestie-ink/10 bg-bestie-paper/80 backdrop-blur-md"
      }`}
    >
      <div className="flex items-center gap-2">
        {start}
        <div className="min-w-0 flex-1">{title}</div>
        <span
          className={`shrink-0 rounded-full px-2.5 py-1 text-xs leading-4 font-semibold ${
            dark ? "bg-white/12 text-white/80" : "bg-bestie-bg text-bestie-ink-soft"
          }`}
        >
          {step}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={step}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progress}
        className={`mx-1 mt-2 h-1 overflow-hidden rounded-full ${dark ? "bg-white/14" : "bg-bestie-ink/10"}`}
      >
        <div
          className={`h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none ${
            dark ? "bg-linear-to-r from-bestie-lilac to-white" : "bg-linear-to-r from-bestie-accent to-bestie-accent-strong"
          }`}
          style={{ width: `${progress}%` }}
        />
      </div>
    </header>
  );
}

/** Bestie's contact block, the same as the chat header. */
export function BestieTitle({ name, sub }: { name: string; sub: string }) {
  return (
    <span className="flex items-center gap-2.5">
      <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full bg-bestie-accent-strong text-white shadow-clay-accent">
        <Heart size={20} />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="text-base leading-5 font-semibold">{name}</span>
        <span className="truncate text-xs leading-4 text-bestie-ink-soft">{sub}</span>
      </span>
    </span>
  );
}

/** One message from bestie, like a chat bubble. */
export function BestieSays({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-end gap-2">
      <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-full bg-bestie-accent-strong text-white shadow-clay-accent">
        <Heart size={14} />
      </span>
      <p className="m-0 max-w-[85%] rounded-[20px] rounded-bl-md bg-bestie-paper px-3.5 py-2.5 text-base leading-[1.4] text-bestie-ink shadow-lift motion-safe:animate-bubble-in">
        {children}
      </p>
    </div>
  );
}
