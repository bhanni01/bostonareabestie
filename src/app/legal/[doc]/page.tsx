import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { site } from "@/config/site";

type Section = { heading: string; body: string[] };
type LegalDoc = { title: string; summary: string; sections: Section[] };

const PLACEHOLDER =
  "This is placeholder text. Replace with counsel-reviewed terms before launch.";

const docs = {
  terms: {
    title: "terms of service",
    summary: `The rules for using ${site.name}.`,
    sections: [
      {
        heading: "1. who can use the service",
        body: [
          `${site.name} is for people 18 and older in or near greater Boston who want to make friends. It is not a dating service.`,
        ],
      },
      {
        heading: "2. your account",
        body: [
          "You sign up with a work or school email and pass a live selfie check. Keep your details accurate and do not share your account.",
        ],
      },
      {
        heading: "3. how intros work",
        body: [
          "We text you introductions to other members, usually on Wednesdays. Intros are mutual. We do not guarantee any number of intros or any particular outcome.",
        ],
      },
      {
        heading: "4. community rules",
        body: [
          "Be kind and respectful. No harassment, hate, spam, solicitation or romantic pursuit. We may remove anyone who breaks these rules.",
        ],
      },
      {
        heading: "5. meeting in person",
        body: [
          "Meet in public places and use your own judgment. We verify identity signals, not character, and are not responsible for members' conduct.",
        ],
      },
      {
        heading: "6. text messages",
        body: [
          "By giving us your phone number you agree to receive intro and account texts. Reply STOP to opt out. Message and data rates may apply.",
        ],
      },
      { heading: "7. ending your account", body: ["You can leave at any time. We may suspend accounts that violate these terms."] },
      { heading: "8. disclaimers and liability", body: ["The service is provided as is, to the extent the law allows."] },
      { heading: "9. changes", body: ["We will post updated terms here and note the date they change."] },
      { heading: "10. contact", body: [`Questions? Reach us through ${site.domain}.`] },
    ],
  },
  privacy: {
    title: "privacy policy",
    summary: `What ${site.name} collects, why, and what you can do about it.`,
    sections: [
      {
        heading: "1. what we collect",
        body: [
          "Email address: your work or school email, used to verify you are real and to sign you in. We never email your coworkers or classmates.",
          "Phone number: used to text you intros and account messages.",
          "First name: shown to people you are introduced to.",
          "Neighborhood: used to suggest friends near you.",
          "Friend preferences: who you want to meet and how you like to spend your time, used to match intros.",
          "Ad click IDs and UTM parameters: if you arrive from an ad or campaign link, we save identifiers (gclid, gbraid, wbraid, fbclid, ttclid, sccid) and utm_source, utm_medium and utm_campaign to measure which campaigns work.",
          "IP address: checked when you submit a form, to rate-limit abuse. We do not store it long-term.",
        ],
      },
      {
        heading: "2. selfie check",
        body: [
          "We keep only the result of the live selfie check. We do not store a face template or the selfie itself.",
        ],
      },
      {
        heading: "3. how we use it",
        body: [
          "To verify accounts, make and send intros, keep the community safe, prevent abuse and understand which marketing brings people in.",
        ],
      },
      {
        heading: "4. who we share it with",
        body: [
          "Members you are introduced to see your first name and the details you choose to share. Service providers that host our app, send texts or measure ads process data on our behalf. We do not sell your personal information.",
        ],
      },
      { heading: "5. how long we keep it", body: ["We keep account data while your account is open and delete it within a reasonable period after you close it, unless the law requires otherwise."] },
      { heading: "6. your choices", body: ["You can ask to see, correct or delete your data, and you can opt out of texts by replying STOP."] },
      { heading: "7. children", body: ["The service is for adults 18+. We do not knowingly collect data from anyone younger."] },
      { heading: "8. changes", body: ["We will post updates here and note the date they change."] },
      { heading: "9. contact", body: [`Privacy questions? Reach us through ${site.domain}.`] },
    ],
  },
  cookies: {
    title: "cookie policy",
    summary: `How ${site.name} uses cookies and similar tech.`,
    sections: [
      {
        heading: "1. what cookies are",
        body: ["Small files your browser stores so a site can remember things between pages or visits."],
      },
      {
        heading: "2. essential storage",
        body: ["We store the minimum needed for sign-up to work, such as carrying your email and campaign parameters from this page to the sign-up step."],
      },
      {
        heading: "3. analytics and advertising",
        body: ["If enabled, ad platform pixels may set cookies to tell us whether an ad led to a sign-up. Ad click IDs from the page URL are saved with your sign-up."],
      },
      { heading: "4. your choices", body: ["You can block or delete cookies in your browser settings. Some parts of sign-up may not work without essential storage."] },
      { heading: "5. contact", body: [`Questions? Reach us through ${site.domain}.`] },
    ],
  },
} satisfies Record<string, LegalDoc>;

type DocSlug = keyof typeof docs;

const isDocSlug = (value: string): value is DocSlug => Object.hasOwn(docs, value);

type Props = { params: Promise<{ doc: string }> };

export function generateStaticParams(): { doc: DocSlug }[] {
  return (Object.keys(docs) as DocSlug[]).map((doc) => ({ doc }));
}

// Cache Components is on, so `dynamicParams = false` is not allowed.
// Unknown slugs render on request and hit notFound() instead.

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { doc } = await params;
  if (!isDocSlug(doc)) return {};
  const { title, summary } = docs[doc];
  return {
    title: `${title} | ${site.name}`,
    description: summary,
    alternates: { canonical: `/legal/${doc}` },
  };
}

// Blocking on purpose: unknown slugs must answer with a real 404 status, which needs
// notFound() before any HTML streams. Known slugs are fully prerendered (generateStaticParams),
// so navigations to them are instant anyway. Without this, partialPrefetching flags the
// params read outside <Suspense> in dev. See route-segment-config/instant.md.
export const instant = false;

export default async function LegalPage({ params }: Props) {
  const { doc } = await params;
  if (!isDocSlug(doc)) notFound();
  const { title, summary, sections } = docs[doc];

  return (
    <div className="px-4 py-10 sm:px-6 sm:py-16">
      <header className="mx-auto max-w-2xl">
        <Link
          href="/"
          className="font-display text-xl font-semibold text-bestie-ink lowercase hover:underline underline-offset-4 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-accent-strong"
        >
          ← {site.brand}
        </Link>
      </header>

      <main id="main" className="mx-auto mt-10 max-w-2xl rounded-3xl bg-bestie-paper px-5 py-10 shadow-sm sm:px-10 sm:py-14">
        <article>
          <h1 className="font-display text-4xl font-semibold tracking-tight text-bestie-ink lowercase sm:text-5xl">
            {title}
          </h1>
          <p className="mt-3 text-bestie-ink-soft">{summary}</p>

          <p
            role="note"
            className="mt-6 rounded-xl border-2 border-dashed border-bestie-accent-strong/60 bg-bestie-bg px-4 py-3 text-sm font-semibold text-bestie-ink"
          >
            {PLACEHOLDER}
          </p>

          {sections.map((section) => (
            <section key={section.heading} className="mt-10">
              <h2 className="font-display text-2xl font-semibold text-bestie-ink lowercase">
                {section.heading}
              </h2>
              {section.body.map((para) => (
                <p key={para} className="mt-3 leading-relaxed text-pretty text-bestie-ink-soft">
                  {para}
                </p>
              ))}
            </section>
          ))}
        </article>
      </main>
    </div>
  );
}
