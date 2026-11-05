// Copy for /about. Only things that are true today: what the service does, how matching works (the
// rules in src/lib/matching), what is shared, and who runs it. No invented history, numbers or bio.

import { site } from "@/config/site";
import { matchEmailFooter } from "@/content/email";

export const aboutCopy = {
  title: `about | ${site.name}`,
  description:
    "boston area bestie helps adults in boston make new friends with a free email intro every thursday. how matching works and who runs it.",
  breadcrumb: "about",
  heading: "about",
  sections: [
    {
      heading: "what this is",
      body: [
        "boston area bestie helps adults in boston make new friends. you answer a few questions once, and every thursday we email you an intro to someone new, sometimes a small group.",
        "it's free, 18+ and for friendship only.",
      ],
    },
    {
      heading: "how matching works",
      body: [
        "who you want to meet and the age range you picked have to work both ways, so you only meet people who'd pick you too. then we look at where you live, what you're into, what kind of friend you want and when you're free.",
        "if nobody fits well in a given week, we wait rather than send you a so-so intro.",
      ],
    },
    {
      heading: "what your match sees",
      body: [
        "your first name, age, pronouns, neighborhood and email, and only after you've said yes to sharing them. never your phone number or your birth date.",
      ],
      link: { label: "read the privacy policy", href: site.links.privacy },
    },
    {
      heading: "who runs it",
      body: [`${site.name} is run by ${matchEmailFooter.company}, ${matchEmailFooter.postalAddress}.`],
    },
    {
      heading: "get in touch",
      body: [`questions, press or partnerships: ${site.legal.email}.`],
    },
  ],
  /**
   * The founder's own words. Empty renders nothing: fill in a real name and a 2 to 3 sentence bio
   * (and optionally a photo in /public) before it shows. Never make one up.
   */
  founder: { heading: "who's behind it", name: "", bio: "", photo: "", photoAlt: "" },
} as const;
