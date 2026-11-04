// Which photo an email shows, from what the person told us. The owner's rule:
// - 35 or older, or wants to meet everyone: the walking photo
// - wants to meet women (and is a woman, or we don't know yet): the two friends
// - wants to meet men (and is a man, or we don't know yet): the road trip
// - anything else: the walking photo
// Gender is never guessed from a name. Early signups have no gender or age yet, so for them the
// "who do you want to meet" answer decides.

export type EmailPhoto = "walk" | "friends" | "roadTrip";

export type PhotoFacts = {
  age: number | null;
  gender: string | null;
  meet: string | null;
};

/** Leads gave us only an email, so the three photos take turns by lead id. */
export function leadPhotoFor(leadId: number): EmailPhoto {
  const photos: readonly EmailPhoto[] = ["walk", "friends", "roadTrip"];
  return photos[Math.abs(Math.floor(leadId)) % photos.length] ?? "walk";
}

export function emailPhotoFor({ age, gender, meet }: PhotoFacts): EmailPhoto {
  if ((age !== null && age >= 35) || meet === "everyone") return "walk";
  if (meet === "women" && (gender === "woman" || gender === null)) return "friends";
  if (meet === "men" && (gender === "man" || gender === null)) return "roadTrip";
  return "walk";
}
