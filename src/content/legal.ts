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

// Assent happens where the notice is: the send/skip buttons at the end of the /signup chat sit
// next to "by tapping send or skip you agree to our terms of service" (src/content/signup.ts).
// Massachusetts enforces online terms only with reasonable notice and a clear act of assent
// (Kauders v. Uber, 2021), so don't claim assent anywhere that shows no such notice.
// Section numbers are referenced in the text below (19 = arbitration); renumber with care.
const terms: LegalDoc = {
  title: "terms of service",
  summary: `The agreement between you and ${entity} for using ${name}.`,
  intro: [
    `These Terms of Service ("Terms") are a binding agreement between you and ${entity} ("${entity}", "we", "us" or "our"), which operates ${name} at ${domain}, the related sign-up, photo and selfie pages, and the text-message service that sends you introductions (together, the "Service").`,
    `You accept these Terms when you tap a button next to a notice that links to them, such as the send or skip button at the end of sign-up, and each time you use the Service after that. If you do not agree, do not sign up or use the Service. Please also read our Privacy Policy, which explains how we handle your information.`,
    `IMPORTANT: Section 19 requires most disputes between you and us to be resolved by individual binding arbitration, not in court, and waives your right to a jury trial and to take part in a class action. You can opt out of arbitration within 30 days, as explained in Section 19.`,
  ],
  sections: [
    {
      id: "definitions",
      heading: "1. a few definitions",
      blocks: [
        {
          list: [
            `"Member" means anyone who has signed up for the Service, including you.`,
            `"Introduction" means a suggestion, usually by text message, that you and another member meet.`,
            `"Your content" means the information you give us, as described in Section 10.`,
            `"Face check" means the photo and live selfie check described in Section 4.`,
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
        `You sign up with a work or school email address, and you must confirm that you control it: we email you a link that works once and expires ${VERIFY_TTL_MINUTES} minutes after we send it, and you can ask for a new one. We only introduce members who have confirmed their email, and we delete sign-ups that are not confirmed within 7 days. Using a work or school address does not mean your employer or school is connected to us, and we never contact them. You agree to:`,
        {
          list: [
            "give accurate, current and complete information, and keep it up to date by emailing " + email + " from the address you signed up with (filling in the sign-up form again does not change a profile you already created);",
            "use only your own email address, phone number and photos;",
            "keep one account per person and not share, sell or transfer it; and",
            "tell us right away at " + email + " if you think someone else is using your account.",
          ],
        },
      ],
    },
    {
      id: "face-check",
      heading: "4. photo and selfie check",
      blocks: [
        "After you confirm your email, we ask you to add 1 to 3 photos of yourself and take a live selfie, turning your head when asked, so we can confirm you are a real person and that your photos show you. You agree to the check separately, on the photo page, before we process any photo, and our Privacy Policy explains what we keep and when we delete it. When you take part, you agree that:",
        {
          list: [
            "you will upload only photos of yourself, in which you are the only person, that you have the right to use, and never photos of anyone else or of a child;",
            "your selfie will be you, live, in front of your own camera, and not a photo, video, screen, mask, or edited or computer-generated image;",
            "we may ask you to retake the selfie, ask a person on our team to review your photos and selfie, and decide not to verify you; and",
            "we may require you to pass the check before we introduce you to anyone.",
          ],
        },
        "The software never turns anyone down on its own: when it cannot confirm a match, a person on our team decides. Passing the check means your selfie looked like the photos you gave us. It is not an identity check or a background check. We do not verify anyone's identity documents, character, criminal history or intentions, and we do not guarantee that any member is who they say they are.",
      ],
    },
    {
      id: "how-it-works",
      heading: "5. how introductions work",
      blocks: [
        "Based on the preferences you share, we suggest introductions to other members, usually by text message on Wednesdays. Introductions are mutual: we only connect two people when both would welcome it. If you do not want to be introduced to a particular member again, email " + email + " and we will stop.",
        "We decide who to introduce, and when, at our discretion. We do not promise any number of introductions, any particular match, or that any friendship will result, and we may change, pause or stop offering any part of the Service at any time.",
      ],
    },
    {
      id: "texts",
      heading: "6. text messages",
      blocks: [
        `When you give us your mobile number and check the consent box, you agree to receive recurring text messages from ${name} at that number, including introductions and other account messages. Messages may be sent using automated technology. We will not send you marketing texts unless you separately agree to them.`,
        {
          list: [
            "Message frequency varies.",
            "Message and data rates may apply, based on your mobile plan.",
            "Reply STOP, or a similar word such as QUIT, END, CANCEL, UNSUBSCRIBE, REVOKE or OPT OUT, at any time to stop receiving messages. You can also opt out by emailing " + email + ". We will send one message confirming that you have opted out and will honor your request promptly. Because introductions are sent by text, opting out means you will not receive new introductions.",
            "Reply HELP for help, or email " + email + ".",
            "Carriers are not liable for delayed or undelivered messages.",
          ],
        },
        "Agreeing to receive texts is not a condition of buying anything. If you change or give up your mobile number, tell us or reply STOP first so we do not text the next owner of that number.",
      ],
    },
    {
      id: "conduct",
      heading: "7. community rules",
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
            "try to fool the face check, for example with someone else's photos, a photo or video of a face, a mask, or an edited or computer-generated image;",
            "record, photograph or film other members without their permission, or share other members' personal information, contact details or messages without their permission;",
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
      heading: "8. meeting people in person",
      blocks: [
        "You are solely responsible for your interactions with other members, online and in person. We do not screen members beyond the email and face checks above, we cannot control members' behavior, and we are not responsible for it. We strongly encourage you to:",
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
      heading: "9. problems between members",
      blocks: [
        `If you have a dispute with another member, or with anyone you meet through the Service, it is between you and them. To the fullest extent the law allows, you release ${entity} and its owners, employees and agents from all claims, demands and damages of every kind, known or unknown, arising out of or connected with such disputes, including anything that happens when members meet. This release does not cover claims about our own gross negligence, willful misconduct or fraud, or anything else the law does not allow to be released.`,
      ],
    },
    {
      id: "content",
      heading: "10. your content",
      blocks: [
        `"Your content" means the information you give us, such as your first name, neighborhood, preferences, the interests you type in, your answer about your perfect Saturday, your intro question, and the photos and selfie you give us for the face check. You keep ownership of your content.`,
        `You give ${entity} a non-exclusive, royalty-free, worldwide license to host, store, use, copy and display your content only as needed to operate, improve and protect the Service, including sharing parts of your profile with members you are introduced to. Your photos and selfie are covered by this license only for running the face check and keeping the community safe, as our Privacy Policy describes: we do not show them to other members, use them in marketing, or sell them. This license ends when your content is deleted from our systems, except for copies we must keep by law or that remain in routine backups for a limited time.`,
        "You promise that your content is accurate, belongs to you or you have the right to share it, and does not break the law or anyone else's rights.",
      ],
    },
    {
      id: "ours",
      heading: "11. our service and brand",
      blocks: [
        `The Service, including its design, text, graphics, software and the ${name} name, belongs to ${entity} or its licensors and is protected by intellectual property laws. We give you a personal, revocable, non-transferable right to use the Service for its intended purpose under these Terms. If you send us feedback or ideas, we may use them without owing you anything.`,
      ],
    },
    {
      id: "fees",
      heading: "12. fees",
      blocks: [
        "The Service is free. If we ever add paid features, we will show you the price and terms before you pay, and we will not charge you unless you agree to them.",
      ],
    },
    {
      id: "privacy",
      heading: "13. privacy",
      blocks: [
        "Our Privacy Policy explains what we collect, how we use it and the choices you have, including how the face check handles your photos and selfie. It is part of these Terms.",
      ],
    },
    {
      id: "termination",
      heading: "14. leaving or being removed",
      blocks: [
        `You can stop using the Service at any time. To delete your account, email ${email} from the address you signed up with, and we will delete your information as our Privacy Policy describes. We may suspend or remove your account, or refuse service, at any time if we believe you have broken these Terms, created risk for other members or for us, or if we stop offering the Service. Sections 9 through 11 and 15 through 23 continue to apply after your account ends.`,
      ],
    },
    {
      id: "third-parties",
      heading: "15. third-party services",
      blocks: [
        "The Service relies on other companies, such as hosting, database, email and messaging providers, and may link to sites we do not control. We are not responsible for third-party services, and your use of them may be governed by their own terms.",
      ],
    },
    {
      id: "disclaimers",
      heading: "16. disclaimers",
      blocks: [
        `THE SERVICE IS PROVIDED "AS IS" AND "AS AVAILABLE." TO THE FULLEST EXTENT ALLOWED BY LAW, ${entity.toUpperCase()} DISCLAIMS ALL WARRANTIES, EXPRESS OR IMPLIED, INCLUDING WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, TITLE AND NON-INFRINGEMENT. WE DO NOT WARRANT THAT THE SERVICE WILL BE UNINTERRUPTED, SECURE OR ERROR-FREE, THAT THE EMAIL OR FACE CHECK WILL BE ACCURATE, OR THAT ANY INTRODUCTION WILL BE SUITABLE OR SAFE. WE MAKE NO PROMISE ABOUT THE CONDUCT OF ANY MEMBER.`,
      ],
    },
    {
      id: "liability",
      heading: "17. limitation of liability",
      blocks: [
        `TO THE FULLEST EXTENT ALLOWED BY LAW, ${entity.toUpperCase()} AND ITS OWNERS, EMPLOYEES AND AGENTS WILL NOT BE LIABLE FOR ANY INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL, EXEMPLARY OR PUNITIVE DAMAGES, OR FOR ANY LOSS OF PROFITS, DATA OR GOODWILL, OR FOR ANY DAMAGES ARISING FROM THE CONDUCT OF ANY MEMBER OR ANY MEETING BETWEEN MEMBERS, EVEN IF WE WERE TOLD SUCH DAMAGES WERE POSSIBLE. OUR TOTAL LIABILITY FOR ALL CLAIMS RELATING TO THE SERVICE IS LIMITED TO ONE HUNDRED U.S. DOLLARS (US $100).`,
        "These limits do not apply to liability for our gross negligence, willful misconduct or fraud, or to any other liability that cannot be limited by law. Some states do not allow certain disclaimers or limits on liability, so some of the above may not apply to you, and nothing in these Terms takes away rights you have under consumer protection laws that cannot be waived.",
      ],
    },
    {
      id: "indemnity",
      heading: "18. indemnity",
      blocks: [
        `You agree to defend, indemnify and hold harmless ${entity} and its owners, employees and agents from any claims, losses and expenses (including reasonable attorneys' fees) arising from your content, your use of the Service, your interactions with other members, or your breach of these Terms or the law. We may take over the defense of any such claim, and you will cooperate with us.`,
      ],
    },
    {
      id: "arbitration",
      heading: "19. dispute resolution and arbitration",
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
      heading: "20. governing law and venue",
      blocks: [
        `These Terms are governed by the laws of the Commonwealth of ${governingState}, without regard to its conflict-of-law rules, except that Section 19 is governed by the Federal Arbitration Act. Any claim not subject to arbitration must be brought in the state or federal courts located in ${venue}, and you and we consent to their jurisdiction.`,
      ],
    },
    {
      id: "changes",
      heading: "21. changes to these terms",
      blocks: [
        "We may update these Terms from time to time. We will post the new version on this page and change the date at the top. If a change is material, we will give you reasonable notice, for example by text or email, before it takes effect. If you keep using the Service after the change takes effect, you accept the updated Terms. Changes to Section 19 will not apply to disputes we already knew about before the change.",
      ],
    },
    {
      id: "general",
      heading: "22. general",
      blocks: [
        "These Terms, together with the Privacy Policy and Cookie Policy, are the entire agreement between you and us about the Service. If any part is found unenforceable, the rest stays in effect. Our failure to enforce a provision is not a waiver. You may not assign these Terms without our consent; we may assign them in connection with a merger, sale or reorganization. Nothing in these Terms creates a partnership, employment or agency relationship.",
        "You agree that we may send you notices and other communications electronically, by email, by text or by posting them on the Service, and that they satisfy any legal requirement that a communication be in writing. We are not responsible for delays or failures caused by events beyond our reasonable control. Section headings are for convenience only.",
      ],
    },
    {
      id: "contact",
      heading: "23. contact",
      blocks: [`Questions about these Terms, or a legal notice for us? Email ${entity} at ${email}.`],
    },
  ],
};

const privacy: LegalDoc = {
  title: "privacy policy",
  summary: `What ${name} collects, why, who we share it with, and the choices you have.`,
  intro: [
    `This Privacy Policy explains how ${entity} ("we", "us" or "our") handles personal information when you use ${name}, including ${domain}, our sign-up pages and our text-message service (the "Service"). It applies together with our Terms of Service.`,
  ],
  sections: [
    {
      id: "collect",
      heading: "1. what we collect",
      blocks: [
        "Information you give us:",
        {
          list: [
            "Email address: your work or school email, used to confirm you are a real person and to contact you about your account. We never email your coworkers or classmates.",
            "Email confirmation records: whether and when you confirmed your email, and for each confirmation link we send, a one-way hash of its code (never the code itself), when it was sent, when it expires and whether it was used.",
            "Mobile phone number: used to text you introductions and account messages.",
            "First name: shown to members you are introduced to.",
            "Birthday: used to confirm you are 18 or older and to work out your age for matching. Members you are introduced to may see your age, never your birth date.",
            "Gender and pronouns: used to make introductions mutual (we only introduce you to people who chose to meet your gender, and you only meet the genders you chose) and to refer to you correctly in your intro. Members you are introduced to see your pronouns.",
            "Neighborhood and how far you would travel: used to suggest friends near you.",
            "Friend preferences: who you would like to meet and the age range you would like them to be, the kinds of friends you are looking for, your interests (including any you type in), how long you have lived in Boston, whether you prefer one-on-one or group plans, your social energy, when you are usually free, how often you would like to meet, whether you tend to make the plans, and your optional answer about your perfect Saturday.",
            "Life updates (optional): if you choose to tell us, things like a new job, a new baby or being recently single, used only to suggest friends in a similar season of life.",
            "Your intro question (optional): a question you would like a new friend to ask you. We include it in your introductions, so members you are introduced to see it.",
            "Confirmations: that you agreed to receive texts, with the time you agreed.",
            "Photos of you and a live selfie, for the photo and selfie check in section 2, with the time you agreed to it and its result.",
            "Messages you send us, for example by text or email.",
          ],
        },
        `Confirming your email: after you sign up, we send one email to the address you gave us with a link to confirm it is yours. The link works once and expires ${VERIFY_TTL_MINUTES} minutes after we send it. Opening the link does not confirm anything by itself; you confirm by tapping the button on the page it opens. You can ask for a new link, up to 3 per hour. If you do not confirm within 7 days, we delete your sign-up. The email contains no tracking pixels or tracked links.`,
        "Information collected automatically:",
        {
          list: [
            "Campaign information: if you arrive from an ad or a tracked link, the campaign parameters in the address (utm_source, utm_medium, utm_campaign, utm_content, utm_term) and ad click identifiers (gclid, gbraid, wbraid, fbclid, ttclid, sccid). These are kept in your browser's local storage and sent to us when you submit your email and when you sign up, so we can tell which campaigns bring people in.",
            "The page that referred you to us, and your browser's user-agent string (browser and device type).",
            `IP address: used briefly in memory to limit repeated form submissions and prevent abuse. We do not save it with your account. Our hosting provider may keep short-lived server logs for security and reliability. These include IP addresses and the addresses of pages you load, and the sign-up page address contains your email. The confirmation page address contains your one-time link code, which stops working once used or after ${VERIFY_TTL_MINUTES} minutes.`,
          ],
        },
      ],
    },
    {
      id: "selfie",
      heading: "2. photo and selfie check",
      blocks: [
        "To keep the community real, right after you confirm your email we ask you to upload 1 to 3 photos of yourself and take a live selfie, turning your head when asked. We compare the selfie with your photos to confirm you are a real, live person and that the photos show you. The comparison uses the geometry of your face, which some laws treat as biometric information. We ask for your clear consent before we process any photo, and:",
        {
          list: [
            "we run the check ourselves, with open-source software on our hosting provider's servers. No identity-verification company receives your photos or selfie;",
            "your camera turns on only when you tap to start, and only the still frames you snap are sent to us. We never record video or sound;",
            "we turn a face into numbers only for the moment of the comparison and never store them. We keep no face template or other biometric identifier;",
            "we keep your photos (re-saved without their embedded data, such as location), the result (passed, waiting for review or not passed), a single match score that cannot be used to recognize you, and the time you agreed;",
            "if the result is clear, we do not keep your selfie at all. If it is a close call, or the check still fails after one retake, a person on our team compares your selfie with your photos. We keep that selfie only for the review and delete it once they decide, and in any case within 30 days;",
            "if you cannot use a camera, you can send your photos for a person to review instead;",
            "if we cannot verify you, we delete your photos and any selfie within a few days of the decision. If you do not finish the check, we delete your photos within 9 days of starting it;",
            "we use your photos, selfie and result only to run this check and keep the community safe, and we never sell, lease, trade or otherwise profit from them or from biometric information.",
          ],
        },
      ],
    },
    {
      id: "use",
      heading: "3. how we use information",
      blocks: [
        {
          list: [
            "To create and verify your account and keep it secure, including emailing you a link to confirm your email address and running the photo and selfie check in section 2.",
            "To suggest and send introductions that match your preferences.",
            "To text and email you about introductions, your account and changes to the Service.",
            "To keep members safe, investigate reports, and prevent fraud, spam and abuse.",
            "To understand which campaigns and features work, and to improve the Service.",
            "To comply with the law and enforce our Terms.",
          ],
        },
      ],
    },
    {
      id: "share",
      heading: "4. who we share it with",
      blocks: [
        "We do not sell your personal information, and we do not share it for cross-context behavioral advertising. We share it only as follows:",
        {
          list: [
            "Members you are introduced to see your first name, your age (never your birth date), your intro question if you wrote one, and the other profile details shared with an introduction. They never see your email address. Your phone number is only shared if you choose to share it.",
            "Service providers that process data on our behalf under contract, such as Vercel (website hosting, including the servers that run the photo and selfie check), Supabase (database and file storage, which holds your photos and any selfie kept for review), Resend (email delivery, which receives your email address and the confirmation email we send you) and our text-message provider. They may only use it to provide services to us.",
            "Authorities or others when we believe in good faith it is required by law, or needed to protect someone's safety or our rights.",
            "A buyer or successor if we are involved in a merger, acquisition or sale of assets, subject to this policy.",
          ],
        },
        "Text messaging: we do not share your mobile number or text-message consent with third parties or affiliates for their marketing or promotional purposes.",
      ],
    },
    {
      id: "retention",
      heading: "5. how long we keep it",
      blocks: [
        {
          list: [
            "Account and profile information: while your account is open. When you ask us to delete your account, we delete it within 30 days, except where the law requires us to keep it.",
            "Waitlist emails from people who never finish signing up: up to 12 months from when you first gave us your email, then deleted.",
            "Sign-ups whose email is never confirmed: deleted 7 days after you sign up.",
            `Email confirmation links: each link works once and expires ${VERIFY_TTL_MINUTES} minutes after we send it. We delete the record of a used or expired link about a day later.`,
            "Photos for the photo and selfie check: while your account is open. Deleted within a few days if we cannot verify you, and within 9 days of starting if you do not finish the check.",
            "Selfies: not kept after a clear result. A selfie kept for a person's review is deleted once they decide, and in any case within 30 days.",
            "The result, match score and consent time of your photo and selfie check: while your account is open.",
            "Records of your text-message consent and opt-outs: for as long as the law requires, typically up to 4 years, to show we followed texting rules.",
            "Backups: deleted data may stay in encrypted backups for up to 30 more days before it is overwritten.",
          ],
        },
      ],
    },
    {
      id: "choices",
      heading: "6. your choices and rights",
      blocks: [
        {
          list: [
            "Texts: reply STOP to any message to stop texts, or HELP for help.",
            `Access, correction and deletion: email ${email} from the address you signed up with, and we will respond within 45 days. This is also how you change your profile: submitting the sign-up form again keeps your original answers.`,
            "Browser storage: you can clear your browser's site data to remove the campaign information stored on your device. The email kept in session storage for the resend button, and the code for your photo and selfie check, are removed when you close the tab.",
          ],
        },
        "Depending on where you live, you may have additional rights, such as to know what we hold about you, to get a copy, to correct or delete it, and to appeal our decision on a request. You can use any of these rights by emailing us. We will verify your request by confirming you control the email address on the account, and we will not treat you differently for using your rights. Because we do not sell or share personal information for targeted advertising, we treat Global Privacy Control signals as a confirmation of that choice.",
      ],
    },
    {
      id: "security",
      heading: "7. security",
      blocks: [
        "We protect your information with encryption in transit (HTTPS), access controls that limit who can read the database, and the principle of collecting only what we need. No system is perfectly secure, so we cannot guarantee absolute security. If a breach affects your personal information, we will notify you as the law requires.",
      ],
    },
    {
      id: "children",
      heading: "8. children",
      blocks: [
        `The Service is only for adults 18 and older. We do not knowingly collect information from anyone under 18. If you believe someone under 18 has signed up, email ${email} and we will delete their information.`,
      ],
    },
    {
      id: "us-only",
      heading: "9. where we process data",
      blocks: [
        "We are based in the United States and process and store information in the United States. If you use the Service from somewhere else, you understand your information will be transferred to the United States.",
      ],
    },
    {
      id: "changes",
      heading: "10. changes to this policy",
      blocks: [
        "We will post any updates on this page and change the date at the top. If a change is material, we will give you notice before it takes effect, for example by text or email.",
      ],
    },
    {
      id: "contact",
      heading: "11. contact",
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
            "Sign-up hand-off (page address, essential): your email and campaign parameters are carried from the landing page to the sign-up page in the page address so you do not have to type them again.",
            "Resend button (session storage, essential): after you sign up, we keep your email under the key \"bestie_verify_email\" in your browser's session storage so the \"send me a new link\" button knows where to send it. It is never put in a page address, and your browser deletes it when you close the tab.",
            "Photo and selfie check (session storage, essential): after you confirm your email, we keep a one-time code under the key \"bestie_face_token\" in your browser's session storage so the photo and selfie pages know which check is yours. It is never put in a page address, it stops working 24 hours after you confirm, and your browser deletes it when you close the tab.",
          ],
        },
        "We do not currently set any advertising or analytics cookies, and we do not load third-party ad pixels or analytics scripts. If we add any in the future, we will update this policy first and, where the law requires, ask for your consent.",
      ],
    },
    {
      id: "choices",
      heading: "3. your choices",
      blocks: [
        "You can block or delete cookies and local storage in your browser settings. Sign-up still works without the campaign storage; we just will not know which campaign brought you to us.",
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
