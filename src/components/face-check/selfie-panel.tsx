"use client";

import Link from "next/link";
import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { useHydrated } from "@/components/verify/use-hydrated";
import {
  ArrowRight,
  Camera,
  CameraOff,
  ChevronLeft,
  ChevronsLeft,
  ChevronsRight,
  Glasses,
  Hourglass,
  Lock,
  ScanFace,
  Sun,
  X,
} from "@/components/icons";
import { selfiePage as copy } from "@/content/face-check";
import { isChallengeStep, readFaceToken, SELFIE_MAX_SIDE, type ChallengeStep } from "@/lib/face-check";
import { canvasToJpegBase64, drawScaled } from "@/lib/image-upload";
import { isTokenShape } from "@/lib/verify";
import { postFaceCheck, type FaceApiResult } from "./api";
import { FlowCard, FlowHeader, focusRing, focusRingDark, iconButton, primaryButton, quietButton } from "./flow-frame";
import { SessionNotice, type SessionProblem } from "./session-notice";

type Note = keyof typeof copy.again;
type Banner = keyof typeof copy.errors | "noPhotos";
type Frame = { step: ChallengeStep; image: string };
type Round = { challenge: string; steps: ChallengeStep[] };
type Failure = Exclude<FaceApiResult, { kind: "ok" }>;

type Phase =
  | { kind: "intro" }
  | { kind: "starting" }
  | { kind: "denied" }
  | { kind: "no_camera" }
  | { kind: "busy" }
  | { kind: "live"; round: Round; frames: Frame[]; note: Note | null; retakesLeft: number | null }
  | { kind: "checking" }
  | { kind: "passed" }
  | { kind: "review" };

function isNote(v: unknown): v is Note {
  return typeof v === "string" && v in copy.again;
}

function readRound(body: Record<string, unknown>): Round | null {
  const { challenge, steps } = body;
  if (!isTokenShape(challenge) || !Array.isArray(steps) || !steps.every(isChallengeStep)) return null;
  return { challenge, steps };
}

const TIP_ICONS = [Sun, Glasses, ScanFace] as const;

// The face oval in a 3:4 viewBox (300 x 400): center 50% 46%, radii 30.5% x 28.5%, the same as
// the face-scrim mask in globals.css. Drawn rotated -90deg so strokes start at the top.
const OVAL = { cx: 150, cy: 184, rx: 114, ry: 91.5 } as const;
const OVAL_BOX = "left-[19.5%] top-[17.5%] h-[57%] w-[61%]";

function Ring({ className, style }: { className: string; style?: CSSProperties }) {
  return (
    <ellipse
      cx={OVAL.cx}
      cy={OVAL.cy}
      rx={OVAL.rx}
      ry={OVAL.ry}
      transform={`rotate(-90 ${OVAL.cx} ${OVAL.cy})`}
      pathLength={100}
      fill="none"
      className={className}
      style={style}
    />
  );
}

/**
 * The live selfie. The server picks the steps (straight, then both turns in random order); the
 * camera stays on for the whole round, one frame per step, and the frames go up together. The
 * preview is mirrored like a mirror, but captured frames are not: the server's yaw sign expects
 * the raw camera image (src/lib/server/face/bands.ts, LEFT_TURN_SIGN).
 */
export function SelfiePanel() {
  const hydrated = useHydrated();
  const [phase, setPhase] = useState<Phase>({ kind: "intro" });
  const [session, setSession] = useState<SessionProblem | null>(null);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [videoReady, setVideoReady] = useState(false);
  const [sendingReview, setSendingReview] = useState(false);
  // Counts snaps across rounds, so the flash and ring pulse remount (and replay) on every snap.
  const [shots, setShots] = useState(0);
  const camera = useRef<{ stream: MediaStream | null }>({ stream: null });
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const busyRef = useRef(false);

  // Turn the camera off on unmount, and when Cache Components hides this route on navigation.
  useLayoutEffect(() => {
    const holder = camera.current;
    return () => {
      holder.stream?.getTracks().forEach((t) => t.stop());
      holder.stream = null;
    };
  }, []);

  const token = hydrated ? readFaceToken() : null;
  const problem: SessionProblem | null = session ?? (hydrated && !isTokenShape(token) ? { kind: "missing" } : null);
  if (problem) return <SessionNotice problem={problem} step={copy.step} />;

  function stopCamera() {
    camera.current.stream?.getTracks().forEach((t) => t.stop());
    camera.current.stream = null;
    setVideoReady(false);
  }

  function fail(result: Failure) {
    stopCamera();
    if (result.kind === "session") return setSession(result.problem);
    setBanner(result.kind === "rejected" && result.reason === "no_photos" ? "noPhotos" : result.kind === "failed" ? result.message : "server");
    setPhase({ kind: "intro" });
  }

  async function newRound(note: Note | null, retakesLeft: number | null) {
    const result = await postFaceCheck("/api/face-check/challenge", { token });
    if (result.kind !== "ok") return fail(result);
    const round = readRound(result.body);
    if (!round) return fail({ kind: "failed", message: "server" });
    setPhase({ kind: "live", round, frames: [], note, retakesLeft });
    // The preview was paused while the last round was checked.
    videoRef.current?.play().catch(() => {});
  }

  async function start() {
    if (busyRef.current || !isTokenShape(token)) return;
    busyRef.current = true;
    setBanner(null);
    setPhase({ kind: "starting" });
    try {
      if (!navigator.mediaDevices?.getUserMedia) return setPhase({ kind: "no_camera" });
      try {
        camera.current.stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
      } catch (err) {
        const name = err instanceof DOMException ? err.name : "";
        if (name === "NotAllowedError" || name === "SecurityError") return setPhase({ kind: "denied" });
        if (name === "NotFoundError" || name === "OverconstrainedError") return setPhase({ kind: "no_camera" });
        return setPhase({ kind: "busy" });
      }
      await newRound(null, null);
    } finally {
      busyRef.current = false;
    }
  }

  /** The × in the camera header: camera off, back to the intro. Not while a round is being checked. */
  function cancel() {
    if (busyRef.current) return;
    stopCamera();
    setPhase({ kind: "intro" });
  }

  async function submit(round: Round, frames: Frame[]) {
    const result = await postFaceCheck("/api/face-check/selfie", { token, challenge: round.challenge, frames });
    if (result.kind === "ok") {
      if (result.body.result === "passed" || result.body.result === "needs_review") {
        stopCamera();
        return setPhase({ kind: result.body.result === "passed" ? "passed" : "review" });
      }
      const left = typeof result.body.retakesLeft === "number" ? result.body.retakesLeft : null;
      return newRound(isNote(result.body.retakeReason) ? result.body.retakeReason : "bad_frames", left);
    }
    if (result.kind === "rejected" && (result.reason === "bad_challenge" || result.reason === "bad_frames")) {
      return newRound(result.reason === "bad_challenge" ? "expired" : "bad_frames", null);
    }
    fail(result);
  }

  async function snap() {
    const video = videoRef.current;
    if (phase.kind !== "live" || busyRef.current || !video || !video.videoWidth) return;
    busyRef.current = true;
    try {
      const step = phase.round.steps[phase.frames.length];
      // drawImage reads the raw camera frame: the CSS mirror on the preview doesn't apply.
      const image = await canvasToJpegBase64(drawScaled(video, video.videoWidth, video.videoHeight, SELFIE_MAX_SIDE));
      setShots((n) => n + 1);
      const frames = [...phase.frames, { step, image }];
      if (frames.length < phase.round.steps.length) return setPhase({ ...phase, frames, note: null });
      // Freeze the preview on the last shot while the server checks the round.
      video.pause();
      setPhase({ kind: "checking" });
      await submit(phase.round, frames);
    } catch {
      fail({ kind: "failed", message: "server" });
    } finally {
      busyRef.current = false;
    }
  }

  async function sendForReview() {
    if (busyRef.current || !isTokenShape(token)) return;
    busyRef.current = true;
    setSendingReview(true);
    setBanner(null);
    const result = await postFaceCheck("/api/face-check/selfie", { token, noCamera: true });
    setSendingReview(false);
    busyRef.current = false;
    if (result.kind !== "ok") return fail(result);
    stopCamera();
    setPhase({ kind: "review" });
  }

  const bannerText = banner === "noPhotos" ? copy.noPhotos : banner ? copy.errors[banner] : "";
  const bannerRegion = (dark: boolean) => (
    <p role="alert" className={`text-center text-sm font-semibold empty:hidden ${dark ? "text-bestie-rose" : "text-bestie-error"}`}>
      {bannerText}
    </p>
  );
  const backToPhotos = (dark: boolean) => (
    <Link href="/photos" aria-label={copy.backLabel} className={`${iconButton} ${dark ? `active:bg-white/10 ${focusRingDark}` : `active:bg-bestie-bg ${focusRing}`}`}>
      <ChevronLeft />
    </Link>
  );
  const title = <p className="text-center text-base font-semibold">{copy.stage}</p>;

  // ---- passed / review: the result, on the dark stage ------------------------------------------
  if (phase.kind === "passed" || phase.kind === "review") {
    const passed = phase.kind === "passed";
    const text = copy[phase.kind];
    return (
      <FlowCard dark>
        <FlowHeader dark start={<span className="size-11 shrink-0" />} title={title} step={copy.step} progress={100} />
        <section
          aria-labelledby="face-heading"
          className="relative flex flex-1 flex-col items-center justify-center gap-5 overflow-y-auto bg-[radial-gradient(ellipse_70%_45%_at_50%_38%,rgb(109_63_192/0.45),transparent_70%)] px-6 pb-6 text-center"
        >
          <div className="relative grid size-28 place-items-center">
            {passed ? (
              <span aria-hidden="true" className="absolute top-1/2 left-1/2">
                {Array.from({ length: 12 }, (_, i) => (
                  <span key={i} className="absolute top-0 left-0 size-0" style={{ transform: `rotate(${i * 30}deg)` }}>
                    <span
                      className={`absolute -top-1 -left-1 size-2 rounded-full opacity-0 ${
                        i % 3 === 0 ? "bg-bestie-lilac" : i % 3 === 1 ? "bg-bestie-mint" : "bg-white"
                      } ${i % 2 === 0 ? "motion-safe:animate-burst" : "motion-safe:animate-burst-short"}`}
                    />
                  </span>
                ))}
              </span>
            ) : null}
            <span
              aria-hidden="true"
              className={`grid size-24 place-items-center rounded-full border-4 border-white shadow-[0_16px_40px_-10px_rgb(109_63_192/0.9)] motion-safe:animate-pop ${
                passed ? "bg-bestie-accent-strong" : "bg-bestie-lilac text-bestie-night"
              }`}
            >
              {passed ? (
                <svg width="48" height="48" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    d="M20 6 9 17l-5-5"
                    pathLength={100}
                    fill="none"
                    stroke="#fff"
                    strokeWidth={3.2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeDasharray={100}
                    className="[stroke-dashoffset:100] motion-safe:animate-draw motion-reduce:[stroke-dashoffset:0]"
                  />
                </svg>
              ) : (
                <Hourglass size={40} />
              )}
            </span>
          </div>
          {/* On a pass the words wait for the check and burst; on a review they follow the badge. */}
          <div className="motion-safe:animate-rise" style={{ animationDelay: passed ? "380ms" : "120ms" }}>
            <h1 id="face-heading" tabIndex={-1} className="text-[28px] leading-tight font-semibold focus:outline-none">
              {text.heading}
            </h1>
            <p className="mx-auto mt-2 max-w-xs text-base leading-relaxed text-white/80">{text.body}</p>
          </div>
        </section>
        <div className="px-4 pt-3 pb-[max(16px,env(safe-area-inset-bottom))]">
          <Link
            href="/"
            className={`inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full bg-white px-6 text-base font-semibold text-bestie-ink transition-transform active:scale-[0.985] motion-reduce:transition-none ${focusRingDark}`}
          >
            {copy.homeLabel}
            <ArrowRight />
          </Link>
        </div>
      </FlowCard>
    );
  }

  // ---- live / checking: the camera -------------------------------------------------------------
  if (phase.kind === "live" || phase.kind === "checking") {
    const live = phase.kind === "live" ? phase : null;
    const step = live ? live.round.steps[live.frames.length] : null;
    const total = live ? live.round.steps.length : 0;
    const done = live ? live.frames.length : total;
    const fill = live ? (live.frames.length / Math.max(1, total)) * 100 : 100;
    return (
      <FlowCard dark>
        <FlowHeader
          dark
          start={
            <button type="button" onClick={cancel} disabled={!live} aria-label={copy.stopLabel} className={`${iconButton} active:bg-white/10 disabled:opacity-40 ${focusRingDark}`}>
              <X />
            </button>
          }
          title={title}
          step={copy.step}
          progress={live ? 50 + Math.round((done / Math.max(1, total)) * 40) : 92}
        />
        <section aria-labelledby="face-heading" className="flex min-h-0 flex-1 flex-col">
          <h1 id="face-heading" className="sr-only">
            {copy.heading}
          </h1>
          {/* The viewfinder is always 3:4, as large as fits, so the oval mask and ring line up. */}
          <div className="relative flex min-h-0 flex-1 items-center justify-center [container-type:size]">
            <div className="relative aspect-[3/4] w-[min(100cqw,75cqh)] overflow-hidden bg-[radial-gradient(ellipse_70%_60%_at_50%_40%,#4a2f7c,#120a22)]">
              <video
                ref={(el) => {
                  videoRef.current = el;
                  const stream = camera.current.stream;
                  if (el && stream && el.srcObject !== stream) el.srcObject = stream;
                }}
                autoPlay
                muted
                playsInline
                onLoadedMetadata={() => setVideoReady(true)}
                aria-label={copy.videoLabel}
                className={`absolute inset-0 size-full -scale-x-100 object-cover transition-[filter] duration-300 motion-reduce:transition-none ${
                  live ? "" : "blur-[5px] brightness-[0.85] saturate-[0.7]"
                }`}
              />
              <div aria-hidden="true" className="face-scrim pointer-events-none absolute inset-0" />

              {live ? null : (
                <div aria-hidden="true" className={`pointer-events-none absolute ${OVAL_BOX} overflow-hidden rounded-[50%]`}>
                  <div className="h-1/4 w-full border-b-2 border-white bg-linear-to-b from-transparent to-bestie-lilac/40 motion-safe:animate-scan" />
                </div>
              )}

              <svg aria-hidden="true" viewBox="0 0 300 400" className="pointer-events-none absolute inset-0 size-full">
                <Ring className="stroke-white/20 [stroke-width:5]" />
                <Ring
                  className={`[stroke-width:5] [stroke-linecap:round] [stroke-dasharray:100] transition-[stroke-dashoffset] duration-500 ease-out motion-reduce:transition-none ${
                    live?.note ? "stroke-bestie-rose" : "stroke-bestie-lilac"
                  }`}
                  style={{ strokeDashoffset: 100 - fill }}
                />
                {live ? null : <Ring className="stroke-white [stroke-width:5] [stroke-linecap:round] [stroke-dasharray:9_91] motion-safe:animate-orbit-fast" />}
              </svg>

              {/* Turns: the preview is mirrored, so "your left" is on the left of the screen. */}
              {step === "left" ? (
                <span aria-hidden="true" className="absolute top-[46%] left-[5%] -translate-y-1/2 text-white motion-safe:animate-nudge-left">
                  <ChevronsLeft size={36} />
                </span>
              ) : null}
              {step === "right" ? (
                <span aria-hidden="true" className="absolute top-[46%] right-[5%] -translate-y-1/2 text-white motion-safe:animate-nudge-right">
                  <ChevronsRight size={36} />
                </span>
              ) : null}

              {shots > 0 ? (
                <>
                  <div key={`pulse-${shots}`} aria-hidden="true" className={`pointer-events-none absolute ${OVAL_BOX} rounded-[50%] border-4 border-white opacity-0 motion-safe:animate-ring-pulse`} />
                  <div key={`flash-${shots}`} aria-hidden="true" className="pointer-events-none absolute inset-0 bg-white opacity-0 motion-safe:animate-flash" />
                </>
              ) : null}

              {/* Full-width row so the pill can use the whole viewfinder width (left-1/2 would cap it at half). */}
              <div className="absolute inset-x-0 top-3 flex justify-center px-4">
                {/* While checking, the words under the viewfinder say it, so the pill only speaks to screen readers. */}
                <div aria-live="polite" className={live && step ? "rounded-2xl bg-white/16 px-4 py-1.5 text-center backdrop-blur-md" : "sr-only"}>
                  {live && step ? (
                    <>
                      <p className="text-xs leading-4 font-semibold text-white/75">{copy.stepCount(live.frames.length + 1, total)}</p>
                      <p key={`${live.round.challenge}-${step}`} className="text-base leading-snug font-semibold motion-safe:animate-bubble-in">
                        {copy.steps[step]}
                      </p>
                    </>
                  ) : (
                    <p className="text-[15px] font-semibold">{copy.checking}</p>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-col items-center gap-2.5 px-5 pt-3 pb-[max(16px,env(safe-area-inset-bottom))]">
            {live ? (
              <>
                {live.note ? (
                  <p role="status" className="rounded-2xl bg-bestie-rose/15 px-3 py-2 text-center text-sm font-semibold text-bestie-rose motion-safe:animate-rise">
                    {copy.again[live.note]}
                  </p>
                ) : (
                  <p className="text-sm text-white/78">{copy.liveHint}</p>
                )}
                {live.retakesLeft !== null && live.retakesLeft > 0 ? (
                  <p className="text-xs text-white/72">{copy.retakesLeft(live.retakesLeft)}</p>
                ) : null}
                <ol aria-hidden="true" className="flex gap-2">
                  {live.round.steps.map((s, i) => (
                    <li
                      key={s}
                      className={`size-2 rounded-full transition-colors motion-reduce:transition-none ${
                        i < live.frames.length ? "bg-bestie-lilac" : i === live.frames.length ? "bg-white" : "bg-white/25"
                      }`}
                    />
                  ))}
                </ol>
                <div className="grid w-full grid-cols-[1fr_auto_1fr] items-center">
                  <button
                    type="button"
                    onClick={cancel}
                    className={`justify-self-start rounded-full bg-white/10 px-4 py-2.5 text-[15px] font-semibold active:bg-white/20 ${focusRingDark}`}
                  >
                    {copy.cancel}
                  </button>
                  <button
                    type="button"
                    onClick={snap}
                    disabled={!videoReady}
                    className={`group grid size-[78px] place-items-center rounded-full border-4 border-white disabled:opacity-40 ${focusRingDark}`}
                  >
                    <span className="sr-only">{copy.snap}</span>
                    <span aria-hidden="true" className="size-[60px] rounded-full bg-white transition-transform group-active:scale-90 motion-reduce:transition-none" />
                  </button>
                  <span aria-hidden="true" />
                </div>
              </>
            ) : (
              <>
                <p className="flex items-center gap-2 text-[15px] font-semibold">
                  {copy.checking}
                </p>
                <p className="text-sm text-white/78">{copy.checkingHint}</p>
              </>
            )}
            <p className="inline-flex items-center gap-1.5 text-xs text-white/72">
              <Lock size={13} />
              {copy.privacyShort}
            </p>
            {bannerRegion(true)}
          </div>
        </section>
      </FlowCard>
    );
  }

  // ---- denied / no camera / busy: dark, with a way forward -------------------------------------
  const notice = phase.kind === "denied" ? copy.denied : phase.kind === "no_camera" ? copy.noCamera : phase.kind === "busy" ? copy.busy : null;
  if (notice) {
    return (
      <FlowCard dark>
        <FlowHeader dark start={backToPhotos(true)} title={title} step={copy.step} progress={50} />
        <section aria-labelledby="face-heading" className="flex flex-1 flex-col items-center justify-center gap-4 overflow-y-auto px-7 text-center">
          <span aria-hidden="true" className="grid size-24 place-items-center rounded-full bg-white/8 text-bestie-rose shadow-[inset_0_0_0_2px_rgb(255_179_199/0.4)] motion-safe:animate-pop">
            <CameraOff size={40} />
          </span>
          <h1 id="face-heading" tabIndex={-1} className="text-2xl font-semibold focus:outline-none">
            {notice.heading}
          </h1>
          <p className="text-base leading-relaxed text-white/80">{notice.body}</p>
        </section>
        <div className="flex flex-col gap-1 px-5 pt-3 pb-[max(16px,env(safe-area-inset-bottom))]">
          {phase.kind === "no_camera" ? null : (
            <button type="button" onClick={start} disabled={!hydrated} className={`${primaryButton} ${focusRingDark}`}>
              {copy.denied.retry}
            </button>
          )}
          <button type="button" onClick={sendForReview} disabled={!hydrated || sendingReview} className={`${quietButton} decoration-white/40 ${focusRingDark}`}>
            {sendingReview ? copy.noCameraSending : copy.noCameraOffer}
          </button>
          {bannerRegion(true)}
        </div>
      </FlowCard>
    );
  }

  // ---- intro / starting: light, what to expect -------------------------------------------------
  const starting = phase.kind === "starting";
  return (
    <FlowCard>
      <FlowHeader start={backToPhotos(false)} title={title} step={copy.step} progress={50} />
      <section aria-labelledby="face-heading" className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 pt-5 pb-3">
        <div aria-hidden="true" className="relative mx-auto h-[200px] w-[160px] shrink-0">
          <svg viewBox="0 0 180 220" className="absolute -inset-2.5 size-[calc(100%+20px)]">
            <ellipse
              cx="90"
              cy="110"
              rx="86"
              ry="106"
              pathLength={100}
              fill="none"
              className="stroke-bestie-accent-strong [stroke-width:2.5] [stroke-linecap:round] [stroke-dasharray:1.4_2.6] motion-safe:animate-orbit"
            />
          </svg>
          <div className="absolute inset-0 grid place-items-center overflow-hidden rounded-[50%] bg-[radial-gradient(ellipse_at_50%_35%,#fff,#ece4fa_70%)] text-bestie-accent-strong shadow-lift">
            <div className="absolute inset-x-[10%] top-0 h-9 border-b-2 border-bestie-accent-strong bg-linear-to-b from-transparent to-bestie-accent-strong/40 motion-safe:animate-hero-scan" />
            <ScanFace size={60} strokeWidth={1.6} />
          </div>
        </div>
        <div className="text-center motion-safe:animate-rise">
          <h1 id="face-heading" tabIndex={-1} className="text-[28px] leading-tight font-semibold tracking-[-0.01em] focus:outline-none">
            {copy.heading}
          </h1>
          <p className="mt-1.5 text-base leading-relaxed text-bestie-ink-soft">{copy.intro}</p>
        </div>
        <ul className="flex flex-col gap-2.5">
          {copy.tips.map((tip, i) => {
            const Icon = TIP_ICONS[i] ?? ScanFace;
            return (
              <li
                key={tip}
                className="flex items-center gap-3 rounded-2xl bg-bestie-paper/80 px-3 py-2.5 text-[15px] font-semibold shadow-lift motion-safe:animate-rise"
                style={{ animationDelay: `${100 + i * 40}ms` }}
              >
                <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-xl bg-bestie-bg text-bestie-accent-strong">
                  <Icon size={20} />
                </span>
                {tip}
              </li>
            );
          })}
        </ul>
        <p className="flex gap-2.5 rounded-2xl bg-bestie-accent-strong/8 px-3.5 py-3 text-[13px] leading-relaxed">
          <span aria-hidden="true" className="mt-0.5 shrink-0 text-bestie-accent-strong">
            <Lock size={16} />
          </span>
          {copy.privacy}
        </p>
      </section>
      <div className="flex flex-col gap-1 border-t border-bestie-ink/10 bg-bestie-paper/85 px-4 pt-3 pb-[max(16px,env(safe-area-inset-bottom))] backdrop-blur-md">
        <button type="button" onClick={start} disabled={!hydrated || starting} aria-busy={starting} className={`${primaryButton} ${focusRing}`}>
          <Camera />
          {starting ? copy.starting : copy.start}
        </button>
        <button type="button" onClick={sendForReview} disabled={!hydrated || sendingReview || starting} className={`${quietButton} decoration-bestie-ink/35 ${focusRing}`}>
          {sendingReview ? copy.noCameraSending : copy.noCameraOffer}
        </button>
        <p className="text-center text-xs text-bestie-ink-soft">{copy.cameraNote}</p>
        {bannerRegion(false)}
        {banner === "noPhotos" ? (
          <Link href="/photos" className={`${primaryButton} ${focusRing}`}>
            {copy.addPhotos}
          </Link>
        ) : null}
      </div>
    </FlowCard>
  );
}
