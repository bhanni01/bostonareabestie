import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { site } from "@/config/site";
import { checkWorkEmail } from "@/lib/email";
import { SignupForm } from "./signup-form";

export const metadata: Metadata = {
  title: `tell us about your kind of bestie · ${site.name}`,
  robots: { index: false, follow: false },
  alternates: { canonical: "/signup" },
};

type SearchParams = Promise<{ [key: string]: string | string[] | undefined }>;

export default function SignupPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <>
      <header className="mx-auto flex h-16 max-w-6xl items-center px-4 sm:h-20 sm:px-6">
        <Link
          href="/"
          aria-label={`${site.name} home`}
          className="rounded-md font-display text-2xl font-semibold tracking-tight text-bestie-ink lowercase focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-bestie-ink sm:text-3xl"
          style={{ fontVariationSettings: '"SOFT" 100, "WONK" 1' }}
        >
          {site.brand}
        </Link>
      </header>

      <main id="main" className="mx-auto max-w-xl px-4 pb-20 pt-2 sm:px-6 sm:pt-6">
        <p className="text-center font-hand text-2xl leading-none text-bestie-accent-strong sm:text-3xl">
          step 2 of 2
        </p>
        <h1
          className="mt-3 text-center font-display text-[clamp(2.25rem,8vw,3.75rem)] font-semibold leading-[0.95] tracking-[-0.03em] text-balance text-bestie-ink lowercase"
          style={{ fontVariationSettings: '"SOFT" 100, "WONK" 1' }}
        >
          tell us about your kind of bestie
        </h1>
        <p className="mx-auto mt-4 max-w-md text-center text-base leading-relaxed text-pretty text-bestie-ink-soft">
          takes about a minute. we use this to pick your wednesday intros.
        </p>

        <div className="mt-8">
          {/* searchParams is request-time data, so it streams behind a fallback. */}
          <Suspense fallback={<FormSkeleton />}>
            <SignupFormWithEmail searchParams={searchParams} />
          </Suspense>
        </div>
      </main>
    </>
  );
}

async function SignupFormWithEmail({ searchParams }: { searchParams: SearchParams }) {
  const raw = (await searchParams).email;
  const value = Array.isArray(raw) ? raw[0] : raw;
  const check = checkWorkEmail(value ?? "");
  return <SignupForm initialEmail={check.ok ? check.email : ""} />;
}

function FormSkeleton() {
  return (
    <div aria-hidden="true" className="glass-card rounded-[32px] p-5 sm:p-7">
      <div className="flex flex-col gap-5">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="h-[46px] animate-pulse rounded-[16px] bg-black/5 motion-reduce:animate-none" />
        ))}
      </div>
    </div>
  );
}
