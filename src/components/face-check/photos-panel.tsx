"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { useHydrated } from "@/components/verify/use-hydrated";
import { AlertCircle, ArrowRight, Camera, Check, ChevronLeft, Lock, Plus, X } from "@/components/icons";
import { site } from "@/config/site";
import { photosPage as copy } from "@/content/face-check";
import { chatCopy } from "@/content/signup";
import { MAX_PHOTOS, PHOTO_MAX_SIDE, readFaceToken } from "@/lib/face-check";
import { fileToJpegBase64 } from "@/lib/image-upload";
import { isTokenShape } from "@/lib/verify";
import { postFaceCheck } from "./api";
import { BestieSays, BestieTitle, FlowCard, FlowHeader, focusRing, iconButton, primaryButton } from "./flow-frame";
import { SessionNotice, type SessionProblem } from "./session-notice";

type PhotoError = keyof typeof copy.photoErrors;
type Status = "idle" | "uploading" | "ok";
type Picked = { id: number; file: File; url: string; status: Status; error: PhotoError | null };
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
  if (problem) return <SessionNotice problem={problem} step={copy.step} />;

  const busy = uploading !== null;

  function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []).slice(0, MAX_PHOTOS - photos.length);
    e.target.value = "";
    const added = files.map((file): Picked => {
      const url = URL.createObjectURL(file);
      urlsRef.current.push(url);
      return { id: nextIdRef.current++, file, url, status: "idle", error: null };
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

  function mark(target: number, patch: Partial<Pick<Picked, "status" | "error">>) {
    setPhotos((prev) => prev.map((p) => (p.id === target ? { ...p, ...patch } : p)));
  }

  async function upload() {
    if (busyRef.current || !isTokenShape(token)) return;
    if (photos.length === 0) return setBanner("none");
    if (!consent) return setBanner("consent");
    busyRef.current = true;
    setBanner(null);
    setPhotos((prev) => prev.map((p) => ({ ...p, status: "idle", error: null })));

    let done = true;
    for (const [i, p] of photos.entries()) {
      setUploading(i + 1);
      mark(p.id, { status: "uploading" });
      let photo: string;
      try {
        photo = await fileToJpegBase64(p.file, PHOTO_MAX_SIDE);
      } catch {
        mark(p.id, { status: "idle", error: "not_an_image" });
        done = false;
        break;
      }
      const result = await postFaceCheck("/api/face-check/photos", { token, slot: i + 1, consent: true, photo });
      if (result.kind === "ok") {
        mark(p.id, { status: "ok" });
        continue;
      }
      done = false;
      mark(p.id, { status: "idle" });
      if (result.kind === "session") setSession(result.problem);
      else if (result.kind === "rejected" && isPhotoError(result.reason)) mark(p.id, { error: result.reason });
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

  const openPicker = () => inputRef.current?.click();
  const errors = photos.flatMap((p, i) => (p.error ? [{ id: p.id, text: copy.errorFor(i + 1, copy.photoErrors[p.error]) }] : []));

  return (
    <FlowCard>
      <FlowHeader
        start={
          <Link href="/" aria-label={copy.homeLabel} className={`${iconButton} active:bg-bestie-bg ${focusRing}`}>
            <ChevronLeft />
          </Link>
        }
        title={<BestieTitle name={chatCopy.botName} sub={chatCopy.botSub} />}
        step={copy.step}
        progress={50}
      />

      <section aria-labelledby="face-heading" className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-4 pt-4 pb-3">
        <h1 id="face-heading" tabIndex={-1} className="sr-only">
          {copy.heading}
        </h1>
        <BestieSays>{copy.intro}</BestieSays>

        <ul aria-label={copy.gridLabel} className="grid aspect-[3/2] shrink-0 grid-cols-3 grid-rows-2 gap-2">
          {Array.from({ length: MAX_PHOTOS }, (_, i) => {
            const p = photos[i];
            const big = i === 0;
            const cell = `relative overflow-hidden motion-safe:animate-rise ${big ? "col-span-2 row-span-2 rounded-[22px]" : "rounded-[18px]"}`;
            const delay = { animationDelay: `${i * 40}ms` };

            if (!p) {
              const next = i === photos.length;
              if (!next) {
                return (
                  <li key={`empty-${i}`} aria-hidden="true" className={`${cell} bg-bestie-paper/50 shadow-[inset_0_0_0_1.5px_rgb(109_63_192/0.22),inset_0_3px_8px_rgb(76_40_140/0.1)]`} style={delay} />
                );
              }
              return (
                <li key={`add-${i}`} className={cell} style={delay}>
                  <button
                    type="button"
                    onClick={openPicker}
                    disabled={!hydrated || busy}
                    aria-label={big ? undefined : copy.pickMore}
                    className={`flex size-full flex-col items-center justify-center gap-1.5 rounded-[inherit] bg-bestie-paper text-bestie-accent-strong shadow-[inset_0_0_0_1.5px_rgb(109_63_192/0.45),0_8px_18px_-10px_rgb(76_40_140/0.38)] transition-transform active:scale-[0.97] disabled:opacity-60 motion-reduce:transition-none ${focusRing}`}
                  >
                    <span aria-hidden="true" className={`grid place-items-center rounded-full bg-bestie-bg ${big ? "size-14" : "size-9"}`}>
                      {big ? <Camera size={26} /> : <Plus size={18} strokeWidth={2.4} />}
                    </span>
                    {big ? (
                      <>
                        <span className="text-[15px] font-semibold text-bestie-ink">{copy.pick}</span>
                        <span className="px-4 text-center text-xs text-bestie-ink-soft">{copy.firstHint}</span>
                      </>
                    ) : (
                      <span aria-hidden="true" className="text-[13px] font-semibold text-bestie-ink">
                        {copy.add}
                      </span>
                    )}
                  </button>
                </li>
              );
            }

            return (
              <li
                key={p.id}
                className={`${cell} bg-bestie-bg-deep ${p.error ? "ring-3 ring-bestie-error" : ""}`}
                style={delay}
              >
                <Image src={p.url} alt={copy.photoAlt(i + 1)} fill unoptimized sizes="240px" className="object-cover" />
                {p.status === "uploading" ? (
                  <div className="absolute inset-0 grid place-items-center bg-bestie-night/35">
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 bg-[linear-gradient(110deg,transparent_30%,rgb(255_255_255/0.35)_50%,transparent_70%)] bg-[length:250%_100%] motion-safe:animate-shimmer"
                    />
                    <span className="relative flex flex-col items-center gap-1 text-xs font-semibold text-white">
                      <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true" className="-rotate-90">
                        <circle cx="18" cy="18" r="15" fill="none" stroke="rgb(255 255 255 / 0.3)" strokeWidth="3.5" />
                        <circle
                          cx="18"
                          cy="18"
                          r="15"
                          fill="none"
                          stroke="#fff"
                          strokeWidth="3.5"
                          strokeLinecap="round"
                          pathLength={100}
                          strokeDasharray="28 72"
                          className="motion-safe:animate-orbit-fast"
                        />
                      </svg>
                      {copy.checking}
                    </span>
                  </div>
                ) : null}
                {p.status === "ok" ? (
                  <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full bg-bestie-night/60 px-2 py-0.5 text-xs font-semibold text-bestie-mint backdrop-blur-sm motion-safe:animate-pop">
                    <Check size={12} />
                    {copy.checked}
                  </span>
                ) : null}
                {p.error ? (
                  <span aria-hidden="true" className="absolute bottom-2 left-2 grid size-6 place-items-center rounded-full bg-bestie-error text-white">
                    <AlertCircle size={14} />
                  </span>
                ) : null}
                <button
                  type="button"
                  onClick={() => remove(p.id)}
                  disabled={busy}
                  aria-label={copy.remove(i + 1)}
                  className={`absolute top-0 right-0 grid size-11 place-items-center disabled:opacity-50 ${focusRing}`}
                >
                  <span aria-hidden="true" className="grid size-7 place-items-center rounded-full bg-bestie-night/55 text-white backdrop-blur-sm">
                    <X size={14} strokeWidth={2.6} />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <input ref={inputRef} type="file" accept="image/*" multiple hidden onChange={onPick} />

        {errors.length > 0 ? (
          <ul className="flex flex-col gap-1.5">
            {errors.map((e) => (
              <li key={e.id} role="alert" className="flex items-start gap-1.5 text-sm leading-5 font-semibold text-bestie-error">
                <span className="mt-0.5 shrink-0">
                  <AlertCircle size={16} />
                </span>
                {e.text}
              </li>
            ))}
          </ul>
        ) : null}

        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-2xl bg-bestie-paper/75 px-3 py-2.5 text-[13px] leading-snug shadow-lift">
            <p className="mb-1 flex items-center gap-1.5 font-semibold text-bestie-ok">
              <Check size={14} />
              {copy.tips.doTitle}
            </p>
            <p className="text-bestie-ink-soft">{copy.tips.doText}</p>
          </div>
          <div className="rounded-2xl bg-bestie-paper/75 px-3 py-2.5 text-[13px] leading-snug shadow-lift">
            <p className="mb-1 flex items-center gap-1.5 font-semibold text-bestie-error">
              <X size={14} strokeWidth={3} />
              {copy.tips.skipTitle}
            </p>
            <p className="text-bestie-ink-soft">{copy.tips.skipText}</p>
          </div>
        </div>

        <label
          className={`relative flex cursor-pointer items-start gap-2.5 rounded-2xl bg-bestie-paper p-3 text-[13px] leading-[1.45] shadow-lift ${
            banner === "consent" ? "ring-2 ring-bestie-error" : ""
          }`}
        >
          {/* A real, visible checkbox (styled), so every input method and test tool can tick it. */}
          <span className="relative mt-px grid size-[22px] shrink-0 place-items-center">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => {
                setConsent(e.target.checked);
                if (e.target.checked && banner === "consent") setBanner(null);
              }}
              disabled={busy}
              aria-describedby={`${id}-consent-detail`}
              className={`peer size-[22px] cursor-pointer appearance-none rounded-[7px] border-2 border-bestie-ink-soft bg-bestie-paper transition-colors checked:border-bestie-accent-strong checked:bg-bestie-accent-strong motion-reduce:transition-none ${focusRing}`}
            />
            <span aria-hidden="true" className="pointer-events-none absolute text-white opacity-0 peer-checked:opacity-100">
              <Check size={14} />
            </span>
          </span>
          <span>
            <span className="block text-[15px] font-semibold text-bestie-ink">{copy.consent.label}</span>
            <span id={`${id}-consent-detail`} className="mt-1 block text-bestie-ink-soft">
              {copy.consent.detail}{" "}
              <Link href={`${site.links.privacy}#selfie`} target="_blank" className={`rounded-sm font-semibold text-bestie-ink underline underline-offset-2 ${focusRing}`}>
                {copy.consent.link}
              </Link>
            </span>
          </span>
        </label>
      </section>

      <div className="relative z-10 flex flex-col gap-2 border-t border-bestie-ink/10 bg-bestie-paper/85 px-4 pt-3 pb-[max(16px,env(safe-area-inset-bottom))] backdrop-blur-md">
        <div className="flex items-center justify-between text-[13px] leading-[18px]">
          <span className="font-bold text-bestie-accent-strong tabular-nums">{copy.count(photos.length)}</span>
          <span className="inline-flex items-center gap-1.5 text-bestie-ink-soft">
            <Lock size={13} />
            {copy.onlyUs}
          </span>
        </div>
        <button type="button" onClick={upload} disabled={!hydrated || busy} aria-busy={busy} className={`${primaryButton} ${focusRing}`}>
          {uploading !== null ? copy.uploading(uploading, photos.length) : copy.continue}
          {uploading === null ? <ArrowRight /> : null}
        </button>
        <p role="alert" className="text-center text-sm font-semibold text-bestie-error empty:hidden">
          {banner ? copy.errors[banner] : ""}
        </p>
      </div>
    </FlowCard>
  );
}
