// Legal documents rendered by src/app/legal/[doc]/page.tsx.
// Entity, contact email, governing law and effective date come from site.legal.
// Keep these documents true to what the code actually does (see docs/REA-FINDINGS.md and
// src/lib/server/store.ts): if data collection, vendors or texting change, update them here.

import { site } from "@/config/site";
import { VERIFY_TTL_MINUTES } from "@/lib/verify";

export type LegalBlock = string | { list: string[] };
export type LegalSection = { id: string; heading: string; blocks: LegalBlock[] };
export type LegalDoc = {
  title: string;
  summary: string;
  intro: LegalBlock[];
  sections: LegalSection[];
};

const { entity, email, governingState, venue } = site.legal;
const name = site.name;
const domain = site.domain;
// Intro emails come from this address (MATCH_FROM_EMAIL in src/lib/server/intro-email.ts).
const introFrom = `bestie@${domain}`;

// Assent happens where the notice is: the send/skip buttons at the end of the /signup chat sit
// next to "by tapping send or skip you agree to our terms of service" (src/content/signup.ts).
// Massachusetts enforces online terms only with reasonable notice and a clear act of assent
// (Kauders v. Uber, 2021), so don't claim assent anywhere that shows no such notice.
// Section numbers are referenced in the text below (19 = arbitration); renumber with care.
const terms: LegalDoc = {
  title: "terms of service",
  summary: `The agreement between you and ${entity} for using ${name}.`,
  intro: [
    `These Terms of Service ("Terms") are a binding agreement between you and ${entity} ("${entity}", "we", "us" or "our"), which operates ${name} at ${domain}, the related sign-up pages, and the email service (and, later, text messages) that sends you introductions (together, the "Service").`,
    `You accept these Terms when you tap a button next to a notice that links to them, such as the send or skip button at the end of sign-up, and each time you use the Service after that. If you do not agree, do not sign up or use the Service. Please also read our Privacy Policy, which explains how we handle your information.`,
    `IMPORTANT: Section 18 requires most disputes between you and us to be resolved by individual binding arbitration, not in court, and waives your right to a jury trial and to take part in a class action. You can opt out of arbitration within 30 days, as explained in Section 19.`,
  ],
  sections: [
    {
      id: "definitions",
      heading: "1. a few definitions",
      blocks: [
        {
          list: [
            `"Member" means anyone who has signed up for the Service, including you.`,
            `"Introduction" means an email we send to you and one or more other members suggesting that you meet.`,
            `"Your content" means the information you give us, as described in Section 9.`,
          ],
        },
      ],
    },
    {
      id: "eligibility",
      heading: "2. who can use the service",
      blocks: [
        "To use the Service you must:",
        {
          list: [
            "be at least 18 years old;",
            "be able to form a binding contract;",
            "live in, or plan to spend time in, the greater Boston area, or join the waitlist for another city;",
            "not be barred from using the Service under applicable law, and not have been previously removed from the Service by us; and",
            "not be a registered sex offender or have been convicted of a violent or sexual offense.",
          ],
        },
        `${name} is for making friends only. It is not a dating service, and you must not use it to look for romantic or sexual relationships.`,
      ],
    },
    {
      id: "account",
      heading: "3. your account and email check",
      blocks: [
        `You sign up with an email address, and you must confirm that you control it. Any email address works, including a personal one; a work or school address gives us more context for introductions, but it is not required. We email you a link that works once and expires ${VERIFY_TTL_MINUTES} minutes after we send it, and you can ask for a new one. We only introduce members who have confirmed their email, and we delete sign-ups that are not confirmed within 7 days. Using a work or school address does not mean your employer or school is connected to us, and we never contact them. You agree to:`,
        {
          list: [
            "give accurate, current and complete information, and keep it up to date by emailing " + email + " from the address you signed up with (you can also fill in the sign-up form again: your new answers replace your profile once you confirm the link we email you);",
            "use only your own email address and phone number;",
            "keep one account per person and not share, sell or transfer it; and",
            "tell us right away at " + email + " if you think someone else is using your account.",
          ],
        },
      ],
    },
    {
      id: "how-it-works",
      heading: "4. how introductions work",
      blocks: [
        `We suggest introductions based on the preferences both you and the other member gave us, such as who you want to meet, the age range you chose, your neighborhood, how far you would travel and your interests. Introductions are mutual: we only introduce members who each fit the other's stated preferences. We send introductions by email from ${introFrom}, usually on Thursdays; we may also send them by text message in the future.`,
        `Each introduction email goes to everyone in that introduction and shows each person's first name, age (never the birth date), pronouns, neighborhood and email address, plus their intro question if they wrote one and why we think you would get along. It never includes your phone number. By joining, you agree that the members you are introduced to will see these details about you. If you joined before November 3, 2026, we will not include you in introductions until you agree to this by tapping the link in the email we send you about it.`,
        "To pause or stop introductions, email " + email + " or reply to an introduction email. If you do not want to be introduced to a particular member again, email " + email + " and we will stop.",
        "We decide who to introduce, and when, at our discretion. We do not promise any number of introductions, any particular match, or that any friendship will result, and we may change, pause or stop offering any part of the Service at any time.",
      ],
    },
    {
      id: "texts",
      heading: "5. text messages",
      blocks: [
        `When you give us your mobile number and check the consent box, you agree to receive recurring text messages from ${name} at that number, including account messages and, if we start sending them by text, introductions. Messages may be sent using automated technology. We will not send you marketing texts unless you separately agree to them.`,
        {
          list: [
            "Message frequency varies.",
            "Message and data rates may apply, based on your mobile plan.",
            "Reply STOP, or a similar word such as QUIT, END, CANCEL, UNSUBSCRIBE, REVOKE or OPT OUT, at any time to stop receiving messages. You can also opt out by emailing " + email + ". We will send one message confirming that you have opted out and will honor your request promptly. Opting out of texts does not stop introductions, which we send by email. To pause introductions, email " + email + ".",
            "Reply HELP for help, or email " + email + ".",
            "Carriers are not liable for delayed or undelivered messages.",
          ],
        },
        "Agreeing to receive texts is not a condition of buying anything. If you change or give up your mobile number, tell us or reply STOP first so we do not text the next owner of that number.",
      ],
    },
    {
      id: "conduct",
      heading: "6. community rules",
      blocks: [
        "Be kind, honest and respectful. You agree not to:",
        {
          list: [
            "harass, threaten, bully, stalk, intimidate or discriminate against anyone;",
            "pursue romantic or sexual contact with people you meet through the Service;",
            "keep contacting a member after they have asked you to stop;",
            "send spam, chain messages or sales pitches, or recruit people into businesses, schemes or causes;",
            "ask anyone for money, financial information or other sensitive personal information;",
            "impersonate any person, or misrepresent your age, employer, school or identity;",
            "record, photograph or film other members without their permission, or share other members' personal information, contact details or messages without their permission;",
            "use the contact details you get in an introduction for anything other than getting to know that member, such as adding them to mailing lists, group chats or marketing;",
            "use the Service for anything illegal, or encourage others to break the law;",
            "scrape, copy, reverse engineer, overload or interfere with the Service, or use bots or automated means to access it; or",
            "try to get around any suspension, removal or technical limit we put in place, including by opening another account.",
          ],
        },
        "We may investigate suspected violations and take any action we think is appropriate, including removing you from the Service and reporting conduct to law enforcement. We are not obligated to monitor members, messages or meetings.",
      ],
    },
    {
      id: "safety",
      heading: "7. meeting people in person",
      blocks: [
        "You are solely responsible for your interactions with other members, online and in person. We do not screen members beyond the email check above, we cannot control members' behavior, and we are not responsible for it. We strongly encourage you to:",
        {
          list: [
            "meet for the first time in a busy public place;",
            "tell a friend where you are going and who you are meeting;",
            "arrange your own transportation and stay in control of your belongings; and",
            "leave any situation that feels wrong, and report it to us at " + email + ". If you are in danger, call 911.",
          ],
        },
        "You understand that meeting new people involves risk, and you choose to do so at your own risk.",
      ],
    },
    {
      id: "release",
      heading: "8. problems between members",
      blocks: [
        `If you have a dispute with another member, or with anyone you meet through the Service, it is between you and them. To the fullest extent the law allows, you release ${entity} and its owners, employees and agents from all claims, demands and damages of every kind, known or unknown, arising out of or connected with such disputes, including anything that happens when members meet. This release does not cover claims about our own gross negligence, willful misconduct or fraud, or anything else the law does not allow to be released.`,
      ],
    },
    {
      id: "content",
      heading: "9. your content",
      blocks: [
        `"Your content" means the information you give us, such as your first name, neighborhood, preferences, the interests you type in, your answer about your perfect Saturday, and your intro question. You keep ownership of your content.`,
        `You give ${entity} a non-exclusive, royalty-free, worldwide license to host, store, use, copy and display your content only as needed to operate, improve and protect the Service, including sharing your profile and contact details with members you are introduced to, as Section 4 describes. This license ends when your content is deleted from our systems, except for copies we must keep by law or that remain in routine backups for a limited time.`,
        "You promise that your content is accurate, belongs to you or you have the right to share it, and does not break the law or anyone else's rights.",
      ],
    },
    {
      id: "ours",
      heading: "10. our service and brand",
      blocks: [
        `The Service, including its design, text, graphics, software and the ${name} name, belongs to ${entity} or its licensors and is protected by intellectual property laws. We give you a personal, revocable, non-transferable right to use the Service for its intended purpose under these Terms. If you send us feedback or ideas, we may use them without owing you anything.`,
      ],
    },
    {
      id: "fees",
      heading: "11. fees",
      blocks: [
        "The Service is free. If we ever add paid features, we will show you the price and terms before you pay, and we will not charge you unless you agree to them.",
      ],
    },
    {
      id: "privacy",
      heading: "12. privacy",
      blocks: [
        "Our Privacy Policy explains what we collect, how we use it and the choices you have. It is part of these Terms.",
      ],
    },
    {
      id: "termination",
      heading: "13. leaving or being removed",
      blocks: [
        `You can stop using the Service at any time. To delete your account, email ${email} from the address you signed up with, and we will delete your information as our Privacy Policy describes. We may suspend or remove your account, or refuse service, at any time if we believe you have broken these Terms, created risk for other members or for us, or if we stop offering the Service. Sections 9 through 11 and 15 through 23 continue to apply after your account ends.`,
      ],
    },
    {
      id: "third-parties",
      heading: "14. third-party services",
      blocks: [
        "The Service relies on other companies, such as hosting, database, email and messaging providers, and may link to sites we do not control. We are not responsible for third-party services, and your use of them may be governed by their own terms.",
      ],
    },
    {
      id: "disclaimers",
      heading: "15. disclaimers",
      blocks: [
        `THE SERVICE IS PROVIDED "AS IS" AND "AS AVAILABLE." TO THE FULLEST EXTENT ALLOWED BY LAW, ${entity.toUpperCase()} DISCLAIMS ALL WARRANTIES, EXPRESS OR IMPLIED, INCLUDING WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, TITLE AND NON-INFRINGEMENT. WE DO NOT WARRANT THAT THE SERVICE WILL BE UNINTERRUPTED, SECURE OR ERROR-FREE, THAT THE EMAIL CHECK WILL CONFIRM WHO ANY MEMBER IS, OR THAT ANY INTRODUCTION WILL BE SUITABLE OR SAFE. WE MAKE NO PROMISE ABOUT THE CONDUCT OF ANY MEMBER.`,
      ],
    },
    {
      id: "liability",
      heading: "16. limitation of liability",
      blocks: [
        `TO THE FULLEST EXTENT ALLOWED BY LAW, ${entity.toUpperCase()} AND ITS OWNERS, EMPLOYEES AND AGENTS WILL NOT BE LIABLE FOR ANY INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL, EXEMPLARY OR PUNITIVE DAMAGES, OR FOR ANY LOSS OF PROFITS, DATA OR GOODWILL, OR FOR ANY DAMAGES ARISING FROM THE CONDUCT OF ANY MEMBER OR ANY MEETING BETWEEN MEMBERS, EVEN IF WE WERE TOLD SUCH DAMAGES WERE POSSIBLE. OUR TOTAL LIABILITY FOR ALL CLAIMS RELATING TO THE SERVICE IS LIMITED TO ONE HUNDRED U.S. DOLLARS (US $100).`,
        "These limits do not apply to liability for our gross negligence, willful misconduct or fraud, or to any other liability that cannot be limited by law. Some states do not allow certain disclaimers or limits on liability, so some of the above may not apply to you, and nothing in these Terms takes away rights you have under consumer protection laws that cannot be waived.",
      ],
    },
    {
      id: "indemnity",
      heading: "17. indemnity",
      blocks: [
        `You agree to defend, indemnify and hold harmless ${entity} and its owners, employees and agents from any claims, losses and expenses (including reasonable attorneys' fees) arising from your content, your use of the Service, your interactions with other members, or your breach of these Terms or the law. We may take over the defense of any such claim, and you will cooperate with us.`,
      ],
    },
    {
      id: "arbitration",
      heading: "18. dispute resolution and arbitration",
      blocks: [
        `Informal resolution first. Before starting any claim, you agree to email ${email} with your name, contact details and a description of the dispute, and to try in good faith to resolve it with us for at least 60 days. We will do the same before bringing a claim against you.`,
        "Binding arbitration. If we cannot resolve the dispute informally, you and we agree that any dispute, claim or controversy arising out of or relating to these Terms or the Service (including whether it must be arbitrated) will be resolved by binding individual arbitration administered by the American Arbitration Association (AAA) under its Consumer Arbitration Rules, before a single arbitrator. The Federal Arbitration Act governs this section. Hearings may take place by video or phone, or in the county where you live. Payment of arbitration fees will follow the AAA Consumer Arbitration Rules.",
        "Mass filings. If 25 or more demands for arbitration that raise similar claims are filed against us, or by us, using the same or coordinated lawyers or organizations, the AAA's supplementary rules and fee schedule for mass arbitrations will apply to them.",
        "Exceptions. Either party may bring an individual claim in small claims court if it qualifies, and either party may ask a court for an injunction to stop infringement or misuse of intellectual property.",
        "Class action waiver. You and we may only bring claims in an individual capacity, and not as a plaintiff or class member in any class, collective or representative proceeding. The arbitrator may not combine more than one person's claims. If this waiver is found unenforceable for a particular claim, that claim (and only that claim) must be decided in court, after any individual arbitration is finished.",
        `Opting out. You can reject this arbitration agreement by emailing ${email} within 30 days after you first agree to these Terms, with the subject line "Arbitration Opt-Out" and your name and the email address you signed up with. Opting out does not affect any other part of these Terms.`,
        "Jury trial waiver. If a dispute is decided in court rather than arbitration, you and we waive any right to a jury trial to the extent the law allows.",
      ],
    },
    {
      id: "law",
      heading: "19. governing law and venue",
      blocks: [
        `These Terms are governed by the laws of the Commonwealth of ${governingState}, without regard to its conflict-of-law rules, except that Section 18 is governed by the Federal Arbitration Act. Any claim not subject to arbitration must be brought in the state or federal courts located in ${venue}, and you and we consent to their jurisdiction.`,
      ],
    },
    {
      id: "changes",
      heading: "20. changes to these terms",
      blocks: [
        "We may update these Terms from time to time. We will post the new version on this page and change the date at the top. If a change is material, we will give you reasonable notice, for example by text or email, before it takes effect. If you keep using the Service after the change takes effect, you accept the updated Terms. Changes to Section 18 will not apply to disputes we already knew about before the change.",
      ],
    },
    {
      id: "general",
      heading: "21. general",
      blocks: [
        "These Terms, together with the Privacy Policy and Cookie Policy, are the entire agreement between you and us about the Service. If any part is found unenforceable, the rest stays in effect. Our failure to enforce a provision is not a waiver. You may not assign these Terms without our consent; we may assign them in connection with a merger, sale or reorganization. Nothing in these Terms creates a partnership, employment or agency relationship.",
        "You agree that we may send you notices and other communications electronically, by email, by text or by posting them on the Service, and that they satisfy any legal requirement that a communication be in writing. We are not responsible for delays or failures caused by events beyond our reasonable control. Section headings are for convenience only.",
      ],
    },
    {
      id: "contact",
      heading: "22. contact",
      blocks: [`Questions about these Terms, or a legal notice for us? Email ${entity} at ${email}.`],
    },
  ],
};

const privacy: LegalDoc = {
  title: "privacy policy",
  summary: `What ${name} collects, why, who we share it with, and the choices you have.`,
  intro: [
    `This Privacy Policy explains how ${entity} ("we", "us" or "our") handles personal information when you use ${name}, including ${domain}, our sign-up pages and the introductions we send by email (and, later, by text) (the "Service"). It applies together with our Terms of Service.`,
  ],
  sections: [
    {
      id: "collect",
      heading: "1. what we collect",
      blocks: [
        "Information you give us:",
        {
          list: [
            "Email address: any email address you choose, used to confirm you are a real person, to send you introductions and to contact you about your account. Members you are introduced to see it in the introduction email. We also note whether it is a school (.edu), work or personal address, and use that for matching. We never email your coworkers or classmates.",
            "Life stage: where you are in life and whether you are open to meeting people at a different stage, used for matching. If you sign up with a school email, we ask whether you are a student or a working professional. If you sign up with a personal email, we ask whether you are in college, a working professional or something else. If you sign up with a work email, we treat you as a working professional and do not ask.",
            "Email confirmation records: whether and when you confirmed your email, and for each confirmation link we send, a one-way hash of its code (never the code itself), when it was sent, when it expires and whether it was used. Until you confirm, the answers you sent are kept with that link and only become your profile when you confirm it.",
            "Mobile phone number: used to text you account messages and, if we start sending them by text, introductions. We never show it to other members.",
            "First name: shown to members you are introduced to.",
            "Birthday: used to confirm you are 18 or older and to work out your age for matching. Members you are introduced to may see your age, never your birth date.",
            "Gender and pronouns: used to make introductions mutual (we only introduce you to people who chose to meet your gender, and you only meet the genders you chose) and to refer to you correctly in your intro. Members you are introduced to see your pronouns.",
            "Neighborhood and how far you would travel: used to suggest friends near you. Members you are introduced to see your neighborhood.",
            "Friend preferences: who you would like to meet and the age range you would like them to be, the kinds of friends you are looking for, your interests (including any you type in), how long you have lived in Boston, whether you prefer one-on-one or group plans, your social energy, when you are usually free, how often you would like to meet, whether you tend to make the plans, and your optional answer about your perfect Saturday.",
            "Life updates (optional): if you choose to tell us, things like a new job, a new baby or being recently single, used only to suggest friends in a similar season of life.",
            "Your intro question (optional): a question you would like a new friend to ask you. We include it in your introductions, so members you are introduced to see it.",
            "Confirmations: that you agreed to receive texts, with the time you agreed, and when you agreed that members you are introduced to may see your profile and contact details (when you confirmed your email, or, if you joined earlier, when you tapped the link in our email asking you). For that link we keep only a one-way hash of its code.",
            "Introduction records: each round of introductions, who was in each introduction, its match score and reasons, whether and when the email was sent, and which members have already been introduced, so we do not introduce the same people twice.",
            "Messages you send us, for example by text or email.",
          ],
        },
        `Confirming your email: after you sign up, we send one email to the address you gave us with a link to confirm it is yours. The link works once and expires ${VERIFY_TTL_MINUTES} minutes after we send it. Opening the link does not confirm anything by itself; you confirm by tapping the button on the page it opens. You can ask for a new link, up to 3 per hour; a new link replaces the earlier ones. Your answers become your profile only when you confirm, so a person who types your email can't confirm a profile for you. If you do not confirm, we delete the answers you sent within 7 days. The email contains no tracking pixels or tracked links.`,
        "Information collected automatically:",
        {
          list: [
            "Bot check: when you send the sign-up form or ask for a new confirmation link, Cloudflare Turnstile checks signals from your browser and device to tell people from bots. Cloudflare says Turnstile does not read what you type into the form. We only receive a pass or fail. See Cloudflare's Turnstile Privacy Addendum at https://www.cloudflare.com/turnstile-privacy-policy/.",
            "Campaign information: if you arrive from an ad or a tracked link, the campaign parameters in the address (utm_source, utm_medium, utm_campaign, utm_content, utm_term) and ad click identifiers (gclid, gbraid, wbraid, fbclid, ttclid, sccid). These are kept in your browser's local storage and sent to us when you submit your email and when you sign up, so we can tell which campaigns bring people in.",
            "The page that referred you to us, and your browser's user-agent string (browser and device type).",
            `IP address: used briefly in memory to limit repeated form submissions and prevent abuse. We do not save it with your account. Our hosting provider may keep short-lived server logs for security and reliability. These include IP addresses and the addresses of pages you load. We do not put your email in page addresses. The one-time codes in our confirmation and permission links sit after the "#" in the link, a part your browser never sends to servers, so they do not reach these logs.`,
          ],
        },
      ],
    },
    {
      id: "use",
      heading: "2. how we use information",
      blocks: [
        {
          list: [
            "To create and verify your account and keep it secure, including emailing you a link to confirm your email address.",
            "To suggest and send introductions that match your preferences and those of the members you are introduced to.",
            "To email you introductions, and to email or text you about your account and changes to the Service.",
            "If you give us your email but don't finish signing up, to send you one reminder to finish. Every reminder says how to stop emails from us, and we stop when you ask.",
            "To keep members safe, investigate reports, and prevent fraud, spam and abuse.",
            "To understand which campaigns and features work, and to improve the Service.",
            "To comply with the law and enforce our Terms.",
          ],
        },
      ],
    },
    {
      id: "share",
      heading: "3. who we share it with",
      blocks: [
        "We do not sell your personal information, and we do not share it for cross-context behavioral advertising. We share it only as follows:",
        {
          list: [
            "Members you are introduced to: each introduction email goes to everyone in that introduction and shows your first name, age (never your birth date), pronouns, neighborhood and email address, your intro question if you wrote one, and why we think you would get along. They never see your phone number. They can then contact you directly. We only introduce members who agreed to share these details.",
            "Service providers that process data on our behalf under contract, such as Vercel (website hosting), Supabase (database), Resend (email delivery, which receives your email address and every email we send you: confirmation links, notices about this policy, and introduction emails, which contain the profile and contact details listed above for everyone in that introduction), Cloudflare (Turnstile, the bot check on our sign-up and new-link forms) and our text-message provider. They may only use it to provide services to us.",
            "Authorities or others when we believe in good faith it is required by law, or needed to protect someone's safety or our rights.",
            "A buyer or successor if we are involved in a merger, acquisition or sale of assets, subject to this policy.",
          ],
        },
        "Text messaging: we do not share your mobile number or text-message consent with third parties or affiliates for their marketing or promotional purposes.",
      ],
    },
    {
      id: "retention",
      heading: "4. how long we keep it",
      blocks: [
        {
          list: [
            "Account and profile information: while your account is open. When you ask us to delete your account, we delete it within 30 days, except where the law requires us to keep it.",
            "Waitlist emails from people who never finish signing up: up to 12 months from when you first gave us your email, then deleted.",
            "Sign-ups whose email is never confirmed: the answers you sent are deleted about a day after the last confirmation link expires, and in any case within 7 days of signing up.",
            `Email confirmation links: each link works once and expires ${VERIFY_TTL_MINUTES} minutes after we send it. We delete the record of a used or expired link about a day later.`,
            "Introduction records (rounds, introductions and who was introduced to whom): kept while your account exists and deleted with it.",
            "Introduction emails we have sent: copies stay in the inboxes of the members you were introduced to, and in ours if they reply. We cannot recall them, and deleting your account does not remove them.",
            "Records of your text-message consent (your number, when you agreed, and which version of the consent wording you saw): kept apart from your profile for 4 years, even after you delete your account, to show we followed texting rules. Then deleted.",
            "Backups: deleted data may stay in encrypted backups for up to 30 more days before it is overwritten.",
          ],
        },
      ],
    },
    {
      id: "choices",
      heading: "5. your choices and rights",
      blocks: [
        {
          list: [
            "Introductions: email " + email + " or reply to an introduction email to pause or stop them.",
            "Texts: reply STOP to any message to stop texts, or HELP for help.",
            `Access, correction and deletion: email ${email} from the address you signed up with, and we will respond within 45 days. You can also change your profile by filling in the sign-up form again: your new answers replace the old ones once you confirm the link we email you.`,
            "Browser storage: you can clear your browser's site data to remove the campaign information stored on your device. The email and the codes kept in session storage for the sign-up and resend steps are removed when you close the tab.",
          ],
        },
        "Depending on where you live, you may have additional rights, such as to know what we hold about you, to get a copy, to correct or delete it, and to appeal our decision on a request. You can use any of these rights by emailing us. We will verify your request by confirming you control the email address on the account, and we will not treat you differently for using your rights. Because we do not sell or share personal information for targeted advertising, we treat Global Privacy Control signals as a confirmation of that choice.",
      ],
    },
    {
      id: "security",
      heading: "6. security",
      blocks: [
        "We protect your information with encryption in transit (HTTPS), access controls that limit who can read the database, and the principle of collecting only what we need. No system is perfectly secure, so we cannot guarantee absolute security. If a breach affects your personal information, we will notify you as the law requires.",
      ],
    },
    {
      id: "children",
      heading: "7. children",
      blocks: [
        `The Service is only for adults 18 and older. We do not knowingly collect information from anyone under 18. If you believe someone under 18 has signed up, email ${email} and we will delete their information.`,
      ],
    },
    {
      id: "us-only",
      heading: "8. where we process data",
      blocks: [
        "We are based in the United States and process and store information in the United States. If you use the Service from somewhere else, you understand your information will be transferred to the United States.",
      ],
    },
    {
      id: "changes",
      heading: "9. changes to this policy",
      blocks: [
        "We will post any updates on this page and change the date at the top. If a change is material, we will give you notice before it takes effect, for example by text or email.",
      ],
    },
    {
      id: "contact",
      heading: "10. contact",
      blocks: [`Privacy questions or requests? Email ${entity} at ${email}.`],
    },
  ],
};

const cookies: LegalDoc = {
  title: "cookie policy",
  summary: `How ${name} uses cookies, local storage and similar technology.`,
  intro: [
    `This Cookie Policy explains how ${entity} uses cookies and similar technology on ${domain}. It is part of our Privacy Policy.`,
  ],
  sections: [
    {
      id: "what",
      heading: "1. what these technologies are",
      blocks: [
        "Cookies are small files a website stores in your browser. Local storage is a similar browser feature that lets a site remember information on your device. Both can be used to keep a site working or to measure how people use it.",
      ],
    },
    {
      id: "what-we-use",
      heading: "2. what we use",
      blocks: [
        {
          list: [
            "Campaign storage (local storage, essential): when you arrive from an ad or tracked link, we save the campaign parameters and ad click identifiers from the address, with the time they were captured, under the key \"bestie_attribution\". It stays on your device until you clear your browser data, and it is sent to us only when you submit your email or the sign-up form.",
            "Sign-up hand-off (session storage, essential): when you enter your email on the home page, we keep it under the key \"bestie_signup_email\" in your browser's session storage so the sign-up page does not ask for it again. Campaign parameters travel in the page address; your email never does. Your browser deletes it when you close the tab.",
            "Resend button (session storage, essential): after you sign up, we keep your email under the key \"bestie_verify_email\" in your browser's session storage so the \"send me a new link\" button knows where to send it. Next to it, under \"bestie_verify_handle\", we keep a random code that lets that button send a new link for the exact answers you sent. Neither is ever put in a page address, and your browser deletes both when you close the tab.",
            "Bot check (Cloudflare Turnstile, essential): the sign-up and new-link forms load Cloudflare's Turnstile script and a small frame from challenges.cloudflare.com. When we tested it, it set no cookies and stored nothing on our site. Inside its own frame, on Cloudflare's domain, it keeps one local storage entry named \"cf.turnstile.u\". See Cloudflare's Turnstile Privacy Addendum at https://www.cloudflare.com/turnstile-privacy-policy/.",
          ],
        },
        "The email confirmation page and the page that records your permission to share contact details read their one-time code from the part of the link after \"#\", which your browser never sends to servers.",
        "We do not currently set any advertising or analytics cookies, and we do not load third-party ad pixels or analytics scripts. If we add any in the future, we will update this policy first and, where the law requires, ask for your consent.",
      ],
    },
    {
      id: "choices",
      heading: "3. your choices",
      blocks: [
        "You can block or delete cookies and local storage in your browser settings. Sign-up still works without the campaign storage; we just will not know which campaign brought you to us. If you block Cloudflare's bot check, the sign-up and new-link forms may not go through.",
      ],
    },
    {
      id: "changes",
      heading: "4. changes",
      blocks: ["We will post any updates on this page and change the date at the top."],
    },
    {
      id: "contact",
      heading: "5. contact",
      blocks: [`Questions? Email ${entity} at ${email}.`],
    },
  ],
};

export const legalDocs = { terms, privacy, cookies } as const;
export type LegalSlug = keyof typeof legalDocs;
