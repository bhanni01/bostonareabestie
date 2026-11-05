// Copy for /faq. Every answer repeats something the site, the signup chat or the legal pages already
// say; nothing here may promise more than they do. The same text feeds the FAQPage JSON-LD, so what
// Google reads is word for word what the page shows.

import { site } from "@/config/site";
import { introEmailCopy } from "@/content/email";

const email = site.legal.email;

export const faqCopy = {
  title: `faq | ${site.name}`,
  description:
    "how boston area bestie works: a free friend intro in boston every thursday, who can join, what your match sees, and how to pause or delete your account.",
  breadcrumb: "faq",
  heading: "faq",
  intro: `short answers. anything else, email ${email}.`,
  items: [
    {
      q: "what is boston area bestie?",
      a: "a free way to meet new friends in boston. you answer a few questions, and every thursday we email you an intro to someone new, sometimes a small group.",
    },
    {
      q: "how does it work?",
      a: "enter your email on the home page and answer a short chat: who you'd like to meet, what you're into, where you live and when you're free. then tap the link we email you to confirm it's your address. intros go out on thursdays.",
    },
    {
      q: "is it free?",
      a: "yes. if we ever add paid features, we'll show you the price first and won't charge you unless you agree.",
    },
    {
      q: "who can join?",
      a: "adults 18 and older in and around boston, including people about to move here. it's for friendship only, not dating.",
    },
    {
      q: "which email should i use?",
      a: "any email works. a work or school address gives us more to go on when we match you, but you don't need one. we never contact your employer or school.",
    },
    {
      q: "how do you pick who i meet?",
      a: "we look at who you said you want to meet, the age range you picked, where you live, what you're into and when you're free. we don't promise a match every week.",
    },
    {
      q: "what does my match see about me?",
      a: "your first name, age (never your birth date), pronouns, neighborhood and email, your intro question if you wrote one, and why we think you'll get along. never your phone number. we only share this after you've said yes to sharing it.",
    },
    {
      q: "what if i don't get a match this week?",
      a: "you stay in, and we look again next thursday. the more people sign up, the better the matches get, so sending a friend our way helps.",
    },
    {
      q: "any tips for the first meetup?",
      a: introEmailCopy.safety,
    },
    {
      q: "how do i pause or delete my account?",
      a: `to pause or stop intros, reply to any intro email or write to ${email}. to delete your account, email ${email} from the address you signed up with and we'll delete it within 30 days.`,
    },
  ],
} as const;
