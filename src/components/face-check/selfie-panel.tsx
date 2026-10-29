"use client";

import Link from "next/link";
import { useLayoutEffect, useRef, useState } from "react";
import { useHydrated } from "@/components/verify/use-hydrated";
import { selfiePage as copy } from "@/content/face-check";
import { isChallengeStep, readFaceToken, SELFIE_MAX_SIDE, type ChallengeStep } from "@/lib/face-check";
import { canvasToJpegBase64, drawScaled } from "@/lib/image-upload";
import { isTokenShape } from "@/lib/verify";
import { postFaceCheck, type FaceApiResult } from "./api";
import { SessionNotice, type SessionProblem } from "./session-notice";
import { Heading, Kicker } from "./type";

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

const primaryButton =
  "h-[52px] w-full rounded-[16px] bg-bestie-accent px-5 text-lg font-bold text-bestie-ink transition hover:bg-bestie-accent/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-accent-strong disabled:cursor-not-allowed disabled:opacity-70 motion-reduce:transition-none";
const quietButton =
  "mx-auto rounded-md text-sm font-semibold text-bestie-ink underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-accent-strong disabled:opacity-60";
const pillLink =
  "inline-flex h-[46px] items-center rounded-full bg-bestie-ink px-6 font-bold text-bestie-paper transition hover:bg-bestie-ink/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-ink motion-reduce:transition-none";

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
  if (problem) return <SessionNotice problem={problem} kicker={copy.kicker} />;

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
      const frames = [...phase.frames, { step, image }];
      if (frames.length < phase.round.steps.length) return setPhase({ ...phase, frames, note: null });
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
  const bannerRegion = (
    <p role="alert" className="text-center text-sm font-medium text-bestie-error empty:hidden">
      {bannerText}
    </p>
  );

  if (phase.kind === "passed" || phase.kind === "review") {
    const text = copy[phase.kind];
    return (
      <section aria-labelledby="face-heading">
        <Kicker text={copy.kicker} />
        <Heading id="face-heading">{text.heading}</Heading>
        <p className="mx-auto mt-4 max-w-md text-center text-base leading-relaxed text-pretty text-bestie-ink-soft sm:text-lg">
          {text.body}
        </p>
        <div className="mt-8 text-center">
          <Link href="/" className={pillLink}>
            {copy.homeLabel}
          </Link>
        </div>
      </section>
    );
  }

  if (phase.kind === "live" || phase.kind === "checking") {
    const live = phase.kind === "live" ? phase : null;
    const step = live ? live.round.steps[live.frames.length] : null;
    const total = live ? live.round.steps.length : 0;
    return (
      <section aria-labelledby="face-heading">
        <Kicker text={copy.kicker} />
        <Heading id="face-heading">{copy.heading}</Heading>
        <div className="glass-card mt-8 flex flex-col gap-4 rounded-[32px] p-4 sm:p-6">
          <div className="relative aspect-[3/4] overflow-hidden rounded-[24px] bg-bestie-ink">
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
              className="size-full -scale-x-100 object-cover"
            />
            <div aria-hidden="true" className="pointer-events-none absolute inset-[12%] rounded-[50%] border-4 border-dashed border-bestie-paper/70" />
            {phase.kind === "checking" ? (
              <div className="absolute inset-0 flex items-center justify-center bg-bestie-ink/60 px-6 text-center text-lg font-bold text-bestie-paper">
                {copy.checking}
              </div>
            ) : null}
          </div>

          <div aria-live="polite" className="text-center">
            {live && step ? (
              <>
                <p className="text-sm font-semibold text-bestie-ink-soft">{copy.stepCount(live.frames.length + 1, total)}</p>
                <p className="mt-1 font-display text-2xl font-semibold text-bestie-ink lowercase">{copy.steps[step]}</p>
              </>
            ) : null}
          </div>

          {live ? (
            <ol aria-hidden="true" className="flex justify-center gap-2">
              {live.round.steps.map((s, i) => (
                <li key={s} className={`size-2.5 rounded-full ${i < live.frames.length ? "bg-bestie-accent-strong" : "bg-bestie-ink/20"}`} />
              ))}
            </ol>
          ) : null}

          {live?.note ? <p className="text-center text-sm font-medium text-bestie-ink">{copy.again[live.note]}</p> : null}
          {live && live.retakesLeft !== null && live.retakesLeft > 0 ? (
            <p className="text-center text-xs text-bestie-ink-soft">{copy.retakesLeft(live.retakesLeft)}</p>
          ) : null}

          <button type="button" onClick={snap} disabled={!live || !videoReady} className={primaryButton}>
            {copy.snap}
          </button>
          {bannerRegion}
        </div>
      </section>
    );
  }

  // intro, starting, denied, no_camera, busy
  const notice = phase.kind === "denied" ? copy.denied : phase.kind === "no_camera" ? copy.noCamera : phase.kind === "busy" ? copy.busy : null;
  const starting = phase.kind === "starting";
  return (
    <section aria-labelledby="face-heading">
      <Kicker text={copy.kicker} />
      <Heading id="face-heading">{notice ? notice.heading : copy.heading}</Heading>
      <p className="mx-auto mt-4 max-w-md text-center text-base leading-relaxed text-pretty text-bestie-ink-soft sm:text-lg">
        {notice ? notice.body : copy.intro}
      </p>
      <div className="glass-card mt-8 flex flex-col gap-4 rounded-[32px] p-5 sm:p-7">
        {notice ? null : (
          <ul className="flex flex-wrap justify-center gap-2">
            {copy.tips.map((tip) => (
              <li key={tip} className="rounded-full bg-white/50 px-3 py-1.5 text-sm font-medium text-bestie-ink">
                {tip}
              </li>
            ))}
          </ul>
        )}
        {phase.kind === "no_camera" ? null : (
          <button type="button" onClick={start} disabled={!hydrated || starting} aria-busy={starting} className={primaryButton}>
            {starting ? copy.starting : notice ? copy.denied.retry : copy.start}
          </button>
        )}
        <button type="button" onClick={sendForReview} disabled={!hydrated || sendingReview || starting} className={quietButton}>
          {sendingReview ? copy.noCameraSending : copy.noCameraOffer}
        </button>
        {bannerRegion}
        {banner === "noPhotos" ? (
          <div className="text-center">
            <Link href="/photos" className={pillLink}>
              {copy.addPhotos}
            </Link>
          </div>
        ) : null}
      </div>
    </section>
  );
}
