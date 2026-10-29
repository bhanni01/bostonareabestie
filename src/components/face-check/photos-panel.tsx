"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { useHydrated } from "@/components/verify/use-hydrated";
import { site } from "@/config/site";
import { photosPage as copy } from "@/content/face-check";
import { MAX_PHOTOS, PHOTO_MAX_SIDE, readFaceToken } from "@/lib/face-check";
import { fileToJpegBase64 } from "@/lib/image-upload";
import { isTokenShape } from "@/lib/verify";
import { postFaceCheck } from "./api";
import { SessionNotice, type SessionProblem } from "./session-notice";
import { Heading, Kicker } from "./type";

type PhotoError = keyof typeof copy.photoErrors;
type Picked = { id: number; file: File; url: string; error: PhotoError | null };
type Banner = keyof typeof copy.errors;

function isPhotoError(reason: string): reason is PhotoError {
  return reason in copy.photoErrors;
}

/**
 * Pick 1 to 3 photos, agree to the check, then upload them as slots 1..n (the server starts the set
 * over at slot 1, so a retry never leaves stale photos). The face-check token comes from
 * sessionStorage, set by /verify, and only exists after hydration.
 */
export function PhotosPanel() {
  const hydrated = useHydrated();
  const id = useId();
  const [photos, setPhotos] = useState<Picked[]>([]);
  const [consent, setConsent] = useState(false);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [uploading, setUploading] = useState<number | null>(null);
  const [session, setSession] = useState<SessionProblem | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const busyRef = useRef(false);
  const nextIdRef = useRef(1);
  const urlsRef = useRef<string[]>([]);

  // Object URLs for the previews are released when they are removed, and all of them on unmount.
  useEffect(() => {
    const urls = urlsRef.current;
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  const token = hydrated ? readFaceToken() : null;
  const problem: SessionProblem | null = session ?? (hydrated && !isTokenShape(token) ? { kind: "missing" } : null);
  if (problem) return <SessionNotice problem={problem} kicker={copy.kicker} />;

  const left = MAX_PHOTOS - photos.length;
  const busy = uploading !== null;

  function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []).slice(0, MAX_PHOTOS - photos.length);
    e.target.value = "";
    const added = files.map((file) => {
      const url = URL.createObjectURL(file);
      urlsRef.current.push(url);
      return { id: nextIdRef.current++, file, url, error: null };
    });
    setPhotos((prev) => [...prev, ...added].slice(0, MAX_PHOTOS));
    setBanner(null);
  }

  function remove(target: number) {
    setPhotos((prev) => {
      const gone = prev.find((p) => p.id === target);
      if (gone) URL.revokeObjectURL(gone.url);
      return prev.filter((p) => p.id !== target);
    });
  }

  function markError(target: number, error: PhotoError) {
    setPhotos((prev) => prev.map((p) => (p.id === target ? { ...p, error } : p)));
  }

  async function upload() {
    if (busyRef.current || !isTokenShape(token)) return;
    if (photos.length === 0) return setBanner("none");
    if (!consent) return setBanner("consent");
    busyRef.current = true;
    setBanner(null);
    setPhotos((prev) => prev.map((p) => ({ ...p, error: null })));

    let done = true;
    for (const [i, p] of photos.entries()) {
      setUploading(i + 1);
      let photo: string;
      try {
        photo = await fileToJpegBase64(p.file, PHOTO_MAX_SIDE);
      } catch {
        markError(p.id, "not_an_image");
        done = false;
        break;
      }
      const result = await postFaceCheck("/api/face-check/photos", { token, slot: i + 1, consent: true, photo });
      if (result.kind === "ok") continue;
      done = false;
      if (result.kind === "session") setSession(result.problem);
      else if (result.kind === "rejected" && isPhotoError(result.reason)) markError(p.id, result.reason);
      else if (result.kind === "rejected" && result.reason === "no_consent") setBanner("consent");
      else setBanner(result.kind === "failed" ? result.message : "server");
      break;
    }

    setUploading(null);
    busyRef.current = false;
    // A full page load, not router.push: Permissions-Policy belongs to the document, so a
    // client-side navigation would keep this page's camera=() and the camera would be refused.
    if (done) window.location.assign(new URL("/selfie", window.location.origin).href);
  }

  return (
    <section aria-labelledby="face-heading">
      <Kicker text={copy.kicker} />
      <Heading id="face-heading">{copy.heading}</Heading>
      <p className="mx-auto mt-4 max-w-md text-center text-base leading-relaxed text-pretty text-bestie-ink-soft sm:text-lg">
        {copy.intro}
      </p>

      <div className="glass-card mt-8 flex flex-col gap-5 rounded-[32px] p-5 sm:p-7">
        {photos.length > 0 ? (
          <ul className="grid grid-cols-3 gap-3">
            {photos.map((p, i) => (
              <li key={p.id} className="flex flex-col gap-1.5">
                <div
                  className={`relative aspect-square overflow-hidden rounded-[16px] bg-bestie-bg-deep ${p.error ? "ring-2 ring-bestie-error" : ""}`}
                >
                  <Image src={p.url} alt={copy.photoAlt(i + 1)} fill unoptimized sizes="160px" className="object-cover" />
                  <button
                    type="button"
                    onClick={() => remove(p.id)}
                    disabled={busy}
                    aria-label={copy.remove(i + 1)}
                    className="absolute top-1.5 right-1.5 flex size-8 items-center justify-center rounded-full bg-bestie-ink/80 text-lg leading-none font-bold text-bestie-paper transition hover:bg-bestie-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-accent-strong disabled:opacity-50 motion-reduce:transition-none"
                  >
                    <span aria-hidden="true">×</span>
                  </button>
                </div>
                <p id={`${id}-photo-${p.id}`} role={p.error ? "alert" : undefined} className="text-xs leading-snug font-medium text-bestie-error empty:hidden">
                  {p.error ? copy.photoErrors[p.error] : ""}
                </p>
              </li>
            ))}
          </ul>
        ) : null}

        {left > 0 ? (
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={!hydrated || busy}
              className="inline-flex h-[46px] items-center rounded-full border-2 border-bestie-ink px-5 font-bold text-bestie-ink transition hover:bg-bestie-ink/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-accent-strong disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none"
            >
              {photos.length === 0 ? copy.pick : copy.pickMore}
            </button>
            {photos.length > 0 ? <span className="text-sm text-bestie-ink-soft">{copy.slotsLeft(left)}</span> : null}
            <input ref={inputRef} type="file" accept="image/*" multiple hidden onChange={onPick} />
          </div>
        ) : null}

        <div className="flex gap-3">
          <input
            id={`${id}-consent`}
            type="checkbox"
            checked={consent}
            onChange={(e) => {
              setConsent(e.target.checked);
              if (e.target.checked && banner === "consent") setBanner(null);
            }}
            disabled={busy}
            aria-describedby={`${id}-consent-detail`}
            className="mt-1 size-5 shrink-0 accent-bestie-accent-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-accent-strong"
          />
          <div>
            <label htmlFor={`${id}-consent`} className="font-bold text-bestie-ink">
              {copy.consent.label}
            </label>
            <p id={`${id}-consent-detail`} className="mt-1 text-sm leading-relaxed text-bestie-ink-soft">
              {copy.consent.detail}{" "}
              <Link
                href={`${site.links.privacy}#selfie`}
                className="font-semibold text-bestie-ink underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-accent-strong"
              >
                {copy.consent.link}
              </Link>
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={upload}
          disabled={!hydrated || busy}
          aria-busy={busy}
          className="h-[52px] rounded-[16px] bg-bestie-accent px-5 text-lg font-bold text-bestie-ink transition hover:bg-bestie-accent/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-accent-strong disabled:cursor-not-allowed disabled:opacity-70 motion-reduce:transition-none"
        >
          {uploading !== null ? copy.uploading(uploading, photos.length) : copy.continue}
        </button>
        <p role="alert" className="text-center text-sm font-medium text-bestie-error empty:hidden">
          {banner ? copy.errors[banner] : ""}
        </p>
      </div>
    </section>
  );
}
