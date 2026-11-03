import { Hanken_Grotesk } from "next/font/google";

// The fallback for Söhne in --font-chat (globals.css), loaded only by the routes that use it:
// the /signup chat and /all-set. Put `hanken.variable` on the route's root.
export const hanken = Hanken_Grotesk({
  variable: "--font-hanken",
  subsets: ["latin"],
  display: "swap",
});
