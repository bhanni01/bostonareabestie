import type { Metadata, Viewport } from "next";
import { Hanken_Grotesk } from "next/font/google";
import Link from "next/link";
import { Suspense } from "react";
import { site } from "@/config/site";
import { signupPage } from "@/content/landing";
import { chatCopy } from "@/content/signup";
import { checkWorkEmail } from "@/lib/email";
import { ChatSignup } from "./chat-signup";

// The chat's fallback for Söhne (see --font-chat in globals.css). Only this route loads it.
const hanken = Hanken_Grotesk({
  variable: "--font-hanken",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: `${signupPage.title} · ${site.name}`,
  robots: { index: false, follow: false },
  alternates: { canonical: "/signup" },
};

export const viewport: Viewport = {
  themeColor: site.themeColor,
  width: "device-width",
  initialScale: 1,
  // Android Chrome shrinks the page for the keyboard, so the reply bar stays visible.
  // iOS ignores this; chat-signup.tsx follows the visual viewport there instead.
  interactiveWidget: "resizes-content",
};

type SearchParams = Promise<{ [key: string]: string | string[] | undefined }>;

export default function SignupPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <main
      id="main"
      className={`${hanken.variable} sm:flex sm:min-h-dvh sm:items-center sm:justify-center sm:p-6`}
    >
      <h1 className="sr-only">{signupPage.heading}</h1>
      <Link
        href="/"
        className="absolute top-8 left-10 hidden rounded-md font-display text-2xl font-semibold tracking-tight text-bestie-ink lowercase focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-bestie-ink lg:block"
        style={{ fontVariationSettings: '"SOFT" 100, "WONK" 1' }}
      >
        {site.name}
      </Link>
      <p className="absolute top-9 right-10 hidden text-sm font-semibold text-bestie-ink-soft lg:block">
        {chatCopy.desktopTagline}
      </p>

      {/* searchParams is request-time data, so it streams behind a fallback. */}
      <Suspense fallback={<ChatSkeleton />}>
        <ChatWithEmail searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function ChatWithEmail({ searchParams }: { searchParams: SearchParams }) {
  const raw = (await searchParams).email;
  const value = Array.isArray(raw) ? raw[0] : raw;
  const check = checkWorkEmail(value ?? "");
  return <ChatSignup initialEmail={check.ok ? check.email : ""} />;
}

function ChatSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="chat-surface fixed inset-x-0 top-0 flex h-dvh flex-col overflow-hidden sm:static sm:h-[min(844px,calc(100dvh-48px))] sm:w-[420px] sm:rounded-[36px] sm:shadow-[0_40px_80px_-30px_rgb(46_26_79/0.55)] sm:ring-1 sm:ring-white/70"
    >
      <div className="h-[92px] border-b border-bestie-ink/10 bg-bestie-paper/80" />
      <div className="flex flex-1 flex-col gap-2 p-4">
        {[0, 1].map((i) => (
          <div key={i} className="h-11 w-3/4 animate-pulse rounded-[20px] bg-bestie-paper/80 motion-reduce:animate-none" />
        ))}
      </div>
      <div className="h-[76px] border-t border-bestie-ink/10 bg-bestie-paper/85" />
    </div>
  );
}
