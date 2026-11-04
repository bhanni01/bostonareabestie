import Image from "next/image";
import { hero } from "@/content/landing";
import { AttributionCapture } from "@/lib/attribution";
import photo from "../../../public/photos/friends-running.jpg";
import { EmailForm } from "./email-form";

// The page's one picture (docs/design/SIMPLE.md). The two friends sit about 22-65% across, so the
// crop centers a little left of middle to keep both in frame on narrow screens.
const PHOTO_POSITION = "44% 55%";

export function Hero() {
  return (
    // No z-index or transform on any ancestor of the email form: either would trap its lifted
    // z-index under the keyboard overlay, which is portaled to <body>.
    <section
      aria-labelledby="hero-heading"
      className="flex flex-1 flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]"
    >
      <AttributionCapture />

      {/* Text on plain white, never over the photo. On desktop it sits centered in the left half, and
          the hero plus the footer fill the screen at any size, from a laptop to a 27-inch monitor. */}
      <div className="px-4 pt-8 pb-9 sm:px-6 sm:pt-12 lg:w-full lg:max-w-[40rem] lg:self-center lg:justify-self-center lg:px-12 lg:py-20 2xl:max-w-[50rem]">
        <h1
          id="hero-heading"
          className="max-w-[13ch] text-[2.25rem] leading-[1.05] font-semibold tracking-[-0.02em] text-balance text-bestie-ink sm:text-6xl lg:text-[5rem] 2xl:text-[6.5rem]"
        >
          {hero.headline}
        </h1>
        <p className="mt-3 max-w-[30rem] text-[1.0625rem] leading-snug text-pretty text-bestie-ink-soft sm:mt-5 sm:text-xl 2xl:text-2xl">
          {hero.pitch}
        </p>
        <div className="mt-6 sm:mt-8">
          <EmailForm placement="hero" />
        </div>
      </div>

      {/* Full bleed: fills the rest of the first screen on phones, the whole right half on desktop. */}
      <div className="relative min-h-60 w-full flex-1 lg:h-full">
        <Image
          src={photo}
          alt={hero.photoAlt}
          fill
          preload
          placeholder="blur"
          sizes="(min-width: 1024px) 53vw, 100vw"
          className="object-cover"
          style={{ objectPosition: PHOTO_POSITION }}
        />
      </div>
    </section>
  );
}
