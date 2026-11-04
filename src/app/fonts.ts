import { Fraunces, Hanken_Grotesk, Source_Serif_4 } from "next/font/google";

// Source Serif 4: the landing's one font (docs/design/SIMPLE.md), for headings, body, buttons and
// the form. Variable, with the optical size axis so big headlines get the display cut. The landing
// page applies it with `sourceSerif.className` on its wrapper, so other routes never preload it.
export const sourceSerif = Source_Serif_4({
  subsets: ["latin"],
  axes: ["opsz"],
  display: "swap",
});

// Fraunces: headings on the other pages (/welcome, /verify, /all-set, legal, 404). Not preloaded,
// so the landing, which never uses it, never downloads it.
export const fraunces = Fraunces({
  variable: "--font-fraunces",
  subsets: ["latin"],
  axes: ["opsz", "SOFT", "WONK"],
  display: "swap",
  preload: false,
});

// Hanken Grotesk: body and UI on every page except the landing, and the /signup chat.
export const hanken = Hanken_Grotesk({
  variable: "--font-hanken",
  subsets: ["latin"],
  display: "swap",
});
