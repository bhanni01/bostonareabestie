// Copy for the face check: /photos and /selfie. Components render this; they should not hardcode
// strings. Keep it true to src/content/legal.ts (privacy, section 2).

import { site } from "@/config/site";
import { MAX_PHOTOS } from "@/lib/face-check";

/** Session states both pages share: no token in this tab, token expired, or check already decided. */
export const faceSession = {
  missing: {
    heading: "let's start from your email",
    body: "this page only works in the tab where you confirmed your email. open the confirmation link again, or write to us and we'll sort it out.",
  },
  expired: {
    heading: "this check timed out",
    body: `face checks last 24 hours after you confirm your email. write to ${site.legal.email} and we'll send you a fresh start.`,
  },
  closed: {
    passed: {
      heading: "you're already verified",
      body: "your photos and selfie matched. watch for your first intro on a wednesday.",
    },
    needs_review: {
      heading: "a human is on it",
      body: "a real person is looking at your photos and selfie. we'll text you within 2 days.",
    },
    failed: {
      heading: "we couldn't verify you",
      body: `your photos and selfie didn't match. if you think we got it wrong, write to ${site.legal.email}.`,
    },
  },
  contactLabel: "email us",
  homeLabel: "back home",
} as const;

export const photosPage = {
  title: "add your photos",
  kicker: "show us it's you",
  heading: "add your photos",
  intro: `pick 1 to ${MAX_PHOTOS} recent photos where it's just you and your face is clear. next, a quick live selfie so we can match them.`,
  pick: "choose photos",
  pickMore: "add another photo",
  remove: (n: number) => `remove photo ${n}`,
  photoAlt: (n: number) => `your photo ${n}`,
  slotsLeft: (left: number) => (left === 1 ? "room for 1 more" : `room for ${left} more`),
  consent: {
    label: "i agree to the face check",
    detail:
      "we compare your live selfie with these photos using the geometry of your face, to confirm they're really you. we keep the photos and a match score, never a face template. if a person needs to double-check, they see your selfie, and we delete it within 30 days.",
    link: "how we handle it",
  },
  continue: "continue to selfie",
  uploading: (n: number, total: number) => `checking photo ${n} of ${total}…`,
  photoErrors: {
    no_face: "we couldn't find a face in this one. try a clearer photo.",
    many_faces: "there's more than one person here. pick a solo photo.",
    face_too_small: "your face is too small in this one. try a closer photo.",
    not_an_image: "we couldn't open this file. try a jpg or png.",
  },
  errors: {
    consent: "tick the box so we can check your photos.",
    none: "add at least one photo first.",
    rateLimited: "whoa, that's a lot at once. give it a minute, then try again.",
    unavailable: "we're having trouble right now. try again in a minute.",
    server: "something broke on our end. give it another try.",
    network: "we couldn't reach the server. check your connection and try again.",
  },
} as const;
