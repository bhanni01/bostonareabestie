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
  // Chat-style page (photos-panel.tsx).
  stage: "your photos",
  step: "step 1 of 2",
  homeLabel: "back home",
  privacyLabel: "how we handle your photos (opens in a new tab)",
  firstHint: "start with your clearest photo",
  add: "add",
  gridLabel: "your photos",
  checking: "checking",
  checked: "looks good",
  count: (n: number) => `${n} of ${MAX_PHOTOS}`,
  onlyUs: "only used for your face check",
  errorFor: (n: number, message: string) => `photo ${n}: ${message}`,
  tips: {
    doTitle: "works best",
    doText: "your face, good light, just you",
    skipTitle: "skip",
    skipText: "sunglasses, group shots, heavy filters",
  },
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

export const selfiePage = {
  title: "live selfie",
  kicker: "last step",
  heading: "quick live selfie",
  intro: "we'll ask you to look straight, then turn your head each way. it takes about 20 seconds.",
  tips: ["find good light", "take off sunglasses and hats", "keep your whole face in the frame"],
  start: "turn on my camera",
  starting: "waking up your camera…",
  noCameraOffer: "can't use a camera? send my photos for review",
  noCameraSending: "sending…",
  steps: {
    straight: "look straight at the camera",
    left: "turn your head to your left",
    right: "now turn it to your right",
  },
  stepCount: (n: number, total: number) => `step ${n} of ${total}`,
  snap: "snap",
  videoLabel: "your camera preview",
  checking: "checking your selfie…",
  retakesLeft: (n: number) => (n === 1 ? "1 retake left" : `${n} retakes left`),
  denied: {
    heading: "we need your camera",
    body: "your browser blocked the camera. allow it for this site in your browser settings, then try again.",
    retry: "try again",
  },
  noCamera: {
    heading: "no camera found",
    body: "we couldn't find a camera on this device. you can switch to your phone, or send your photos to a real person for review.",
  },
  busy: {
    heading: "your camera is busy",
    body: "another app might be using it. close it, then try again.",
  },
  again: {
    expired: "that took a little long, so here's a fresh round.",
    bad_frames: "those shots didn't come through. let's go again.",
    no_face: "we lost your face in one of the shots. stay in the frame and try again.",
    many_faces: "someone else got in the shot. try again on your own.",
    face_too_small: "you're a bit far away. move closer and try again.",
    pose: "we couldn't see the head turn. turn a little further before you snap.",
    different_person: "the shots didn't all look like the same person. try again in one go.",
    low_score: "your selfie didn't quite match your photos. try better light, and no sunglasses or hat.",
  },
  passed: {
    heading: "you're verified",
    body: "your selfie matches your photos. watch for your first intro on a wednesday.",
  },
  review: {
    heading: "a human is on it",
    body: "a real person will look at your photos and selfie. we'll text you within 2 days.",
  },
  noPhotos: "add your photos first.",
  addPhotos: "add photos",
  homeLabel: "back home",
  // Camera-style page (selfie-panel.tsx).
  stage: "selfie check",
  step: "step 2 of 2",
  backLabel: "back to your photos",
  stopLabel: "turn off the camera and go back",
  cancel: "cancel",
  privacy:
    "we compare it with your photos to confirm it's really you. we keep a match score, never a face template. if a person needs to double-check, they see your selfie, and we delete it within 30 days.",
  privacyShort: "we keep a match score, never a face template",
  cameraNote: "your browser will ask to use your camera",
  liveHint: "line up with the oval, then tap the button",
  checkingHint: "this takes a few seconds, keep this page open",
  doneLabel: "done",
  errors: {
    rateLimited: "whoa, that's a lot at once. give it a minute, then try again.",
    unavailable: "we're having trouble right now. try again in a minute.",
    server: "something broke on our end. give it another try.",
    network: "we couldn't reach the server. check your connection and try again.",
  },
} as const;
