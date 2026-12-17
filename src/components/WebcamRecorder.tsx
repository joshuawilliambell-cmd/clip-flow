"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Camera,
  Circle,
  Pause,
  Play,
  Square,
  SwitchCamera,
  Trash2,
  Check,
  X,
} from "lucide-react";
import { clsx } from "clsx";
import { HelpTip } from "@/components/HelpTip";
import { PanelSteps, StepCircle } from "@/components/PanelStep";
import { WebcamTeleprompterOverlay } from "@/components/WebcamTeleprompterOverlay";
import { useIsLandscape, useIsMobile } from "@/hooks/useIsMobile";
import { claimStudioCamera } from "@/lib/camera-events";
import { useVisualViewport } from "@/hooks/useVisualViewport";
import { useStudioOptional } from "@/lib/studio-context";
import type { VideoOrientation } from "@/lib/template";
import {
  frameAspectClass,
  orientationLabel,
} from "@/lib/orientation-ui";
import { formatClock } from "@/lib/timeline";

type WebcamRecorderProps = {
  onCaptured: (
    file: File,
    options?: { durationHintSeconds?: number },
  ) => Promise<void> | void;
  onError?: (message: string) => void;
  disabled?: boolean;
  /** Override the studio video format (used outside the studio, e.g. whiteboard page). */
  orientation?: VideoOrientation;
  /** Show the script teleprompter + Follow My Voice (default true). */
  teleprompter?: boolean;
};

type Phase = "idle" | "preview" | "recording" | "review";
type FacingMode = "user" | "environment";
type WebcamQuality = "standard" | "high" | "max";

const WEBCAM_QUALITY: Record<
  WebcamQuality,
  {
    id: WebcamQuality;
    label: string;
    hint: string;
    landscape: { width: number; height: number };
    portrait: { width: number; height: number };
    videoBitsPerSecond: number;
  }
> = {
  standard: {
    id: "standard",
    label: "Standard",
    hint: "720p · smaller file",
    landscape: { width: 1280, height: 720 },
    portrait: { width: 960, height: 1280 },
    videoBitsPerSecond: 2_500_000,
  },
  high: {
    id: "high",
    label: "High",
    hint: "1080p · sharper",
    landscape: { width: 1920, height: 1080 },
    portrait: { width: 1080, height: 1440 },
    videoBitsPerSecond: 6_000_000,
  },
  max: {
    id: "max",
    label: "Highest",
    hint: "Best your camera allows (recommended)",
    landscape: { width: 1920, height: 1080 },
    portrait: { width: 1440, height: 1920 },
    videoBitsPerSecond: 10_000_000,
  },
};

const WEBCAM_QUALITY_OPTIONS = Object.values(WEBCAM_QUALITY);

function pickRecorderMimeType(): string {
  const candidates = [
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
    "video/mp4;codecs=h264,aac",
    "video/mp4",
  ];
  if (typeof MediaRecorder === "undefined") return "";
  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported(type)) return type;
  }
  return "";
}

function extensionForMime(mime: string): string {
  if (mime.includes("mp4")) return "mp4";
  return "webm";
}

function sizeConstraints(
  wantLandscape: boolean,
  quality: WebcamQuality,
): MediaTrackConstraints {
  const preset = WEBCAM_QUALITY[quality];
  const dim = wantLandscape ? preset.landscape : preset.portrait;
  return {
    width: { ideal: dim.width },
    height: { ideal: dim.height },
    // Landscape 16:9 · Portrait 4:3 (3:4 width:height)
    aspectRatio: { ideal: wantLandscape ? 16 / 9 : 3 / 4 },
    frameRate: { ideal: 30 },
  };
}

function trackResolutionLabel(stream: MediaStream | null): string | null {
  const track = stream?.getVideoTracks()[0];
  if (!track) return null;
  const settings = track.getSettings();
  const w = settings.width ?? 0;
  const h = settings.height ?? 0;
  if (!w || !h) return null;
  return `${w}×${h}`;
}

/**
 * Open camera preferring selfie (`user`) or rear (`environment`).
 * Request facingMode first (exact → ideal), then apply size — combining
 * strict resolution with facingMode often makes phones pick the main camera.
 */
async function waitForVideoTrackLive(stream: MediaStream): Promise<void> {
  const track = stream.getVideoTracks()[0];
  if (!track) return;
  track.enabled = true;
  if (!track.muted && track.readyState === "live") return;
  await new Promise<void>((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      track.removeEventListener("unmute", done);
      track.removeEventListener("started", done as EventListener);
      resolve();
    };
    track.addEventListener("unmute", done);
    // Some engines fire "started"; ignore if unsupported.
    try {
      track.addEventListener("started", done as EventListener);
    } catch {
      /* ignore */
    }
    window.setTimeout(done, 800);
  });
}

async function openCameraStream(
  facing: FacingMode,
  wantLandscape: boolean,
  quality: WebcamQuality,
): Promise<MediaStream> {
  const size = sizeConstraints(wantLandscape, quality);

  const tryGet = (video: boolean | MediaTrackConstraints) =>
    navigator.mediaDevices.getUserMedia({ audio: true, video });

  // Prefer ideal (not exact) facing + size first. Exact facingMode often fails
  // on desktop webcams and can leave a black preview until Flip reopens.
  const attempts: Array<boolean | MediaTrackConstraints> = [
    { facingMode: { ideal: facing }, ...size },
    { facingMode: { exact: facing }, ...size },
    { facingMode: { ideal: facing } },
    // Last resort: any camera, then nudge size (desktop USB cams).
    true,
    size,
  ];

  let lastError: unknown;
  for (const video of attempts) {
    try {
      const stream = await tryGet(video);
      const track = stream.getVideoTracks()[0];
      const needsSizeNudge =
        video === true ||
        (typeof video === "object" &&
          video !== null &&
          !("width" in video));
      if (track && needsSizeNudge) {
        await track.applyConstraints(size).catch(() => undefined);
      }
      await waitForVideoTrackLive(stream);
      return stream;
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error("Could not open the camera.");
}

function NoScriptCard() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
      <p className="text-lg font-bold">Say your thank-you message</p>
      <p className="text-sm text-white/80">
        Look at the camera lens, smile, and talk naturally. Keep it short and
        friendly.
      </p>
    </div>
  );
}

export function WebcamRecorder({
  onCaptured,
  onError,
  disabled,
  orientation,
  teleprompter = true,
}: WebcamRecorderProps) {
  const studio = useStudioOptional();
  const videoOrientation: VideoOrientation =
    orientation ?? studio?.videoOrientation ?? "landscape";
  const wantLandscape = videoOrientation === "landscape";
  const isMobile = useIsMobile();
  const isLandscape = useIsLandscape();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const recordingStartedAtRef = useRef<number | null>(null);
  const recordedDurationRef = useRef(0);
  const pausedAccumMsRef = useRef(0);
  const pauseStartedAtRef = useRef<number | null>(null);

  const [phase, setPhase] = useState<Phase>("idle");
  const [seconds, setSeconds] = useState(0);
  const [reviewUrl, setReviewUrl] = useState<string | null>(null);
  const [reviewBlob, setReviewBlob] = useState<Blob | null>(null);
  const [mimeType, setMimeType] = useState("video/webm");
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<FacingMode>("user");
  const [recordingPaused, setRecordingPaused] = useState(false);
  const [switchingCamera, setSwitchingCamera] = useState(false);
  const [portalReady, setPortalReady] = useState(false);
  const [quality, setQuality] = useState<WebcamQuality>("max");
  const [captureSizeLabel, setCaptureSizeLabel] = useState<string | null>(null);

  useEffect(() => {
    setPortalReady(true);
  }, []);

  const stopTracks = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const startElapsedTimer = useCallback(() => {
    clearTimer();
    timerRef.current = window.setInterval(() => {
      if (!recordingStartedAtRef.current) return;
      const pauseExtra =
        pausedAccumMsRef.current +
        (pauseStartedAtRef.current
          ? performance.now() - pauseStartedAtRef.current
          : 0);
      const elapsed = Math.max(
        0,
        (performance.now() - recordingStartedAtRef.current - pauseExtra) / 1000,
      );
      setSeconds(Math.floor(elapsed));
    }, 250);
  }, [clearTimer]);

  const resetReview = useCallback(() => {
    if (reviewUrl) URL.revokeObjectURL(reviewUrl);
    setReviewUrl(null);
    setReviewBlob(null);
  }, [reviewUrl]);

  const attachLivePreview = useCallback(async (stream: MediaStream) => {
    const bind = async (el: HTMLVideoElement) => {
      el.setAttribute("playsinline", "true");
      el.setAttribute("webkit-playsinline", "true");
      el.muted = true;
      el.defaultMuted = true;
      el.playsInline = true;
      el.autoplay = true;
      if (el.srcObject !== stream) {
        el.srcObject = stream;
      }
      stream.getVideoTracks().forEach((t) => {
        t.enabled = true;
      });
      const tryPlay = () => el.play().catch(() => undefined);
      await tryPlay();
      if (el.readyState < 2) {
        await new Promise<void>((resolve) => {
          const done = () => {
            el.removeEventListener("loadedmetadata", done);
            el.removeEventListener("canplay", done);
            resolve();
          };
          el.addEventListener("loadedmetadata", done);
          el.addEventListener("canplay", done);
          window.setTimeout(done, 1200);
        });
        await tryPlay();
      }
    };

    // Video may not be mounted yet (phase just flipped to preview) — retry briefly.
    for (let i = 0; i < 12; i += 1) {
      const el = videoRef.current;
      if (el) {
        await bind(el);
        if (el.videoWidth > 0 || el.readyState >= 2) return;
      }
      await new Promise((r) => window.setTimeout(r, 50));
    }
    const el = videoRef.current;
    if (el) await bind(el);
  }, []);

  /** Attach as soon as the visible <video> mounts (fixes blank preview until Flip). */
  const setVideoNode = useCallback(
    (el: HTMLVideoElement | null) => {
      videoRef.current = el;
      const stream = streamRef.current;
      if (!el || !stream) return;
      void attachLivePreview(stream);
    },
    [attachLivePreview],
  );

  const closeCamera = useCallback(() => {
    clearTimer();
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      try {
        recorderRef.current.stop();
      } catch {
        /* ignore */
      }
    }
    recorderRef.current = null;
    stopTracks();
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setPhase("idle");
    setSeconds(0);
    setRecordingPaused(false);
    pausedAccumMsRef.current = 0;
    pauseStartedAtRef.current = null;
    recordingStartedAtRef.current = null;
  }, [clearTimer, stopTracks]);

  useEffect(() => {
    return () => {
      clearTimer();
      stopTracks();
      if (reviewUrl) URL.revokeObjectURL(reviewUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the live preview attached whenever we are in preview or recording.
  // Re-run when mobile/desktop layout swaps so the remounted <video> gets the stream.
  useEffect(() => {
    if (phase !== "preview" && phase !== "recording") return;
    const stream = streamRef.current;
    if (!stream) return;
    void attachLivePreview(stream);
  }, [phase, attachLivePreview, isMobile]);

  const live = phase === "preview" || phase === "recording";

  // When Video Format or quality changes during live preview, retarget size only.
  // Do not re-apply facingMode here — that blacks out many desktop webcams until Flip.
  useEffect(() => {
    if (phase !== "preview") return;
    const stream = streamRef.current;
    const track = stream?.getVideoTracks()[0];
    if (!track) return;
    void track
      .applyConstraints(sizeConstraints(wantLandscape, quality))
      .then(() => {
        setCaptureSizeLabel(trackResolutionLabel(streamRef.current));
        void attachLivePreview(stream);
      })
      .catch(() => undefined);
  }, [wantLandscape, phase, quality, attachLivePreview]);

  const mobileStudio = isMobile === true;
  const viewport = useVisualViewport(live && mobileStudio);
  /** Phone orientation does not match the chosen video format. */
  const mobileOrientationMismatch =
    mobileStudio &&
    isLandscape !== null &&
    wantLandscape !== isLandscape;

  // Mobile fullscreen selfie studio — lock page scroll while active.
  useEffect(() => {
    if (!live || !mobileStudio) return;
    const prevOverflow = document.body.style.overflow;
    const prevPosition = document.body.style.position;
    const prevTop = document.body.style.top;
    const prevWidth = document.body.style.width;
    const scrollY = window.scrollY;
    document.body.style.overflow = "hidden";
    document.body.style.position = "fixed";
    document.body.style.top = `-${scrollY}px`;
    document.body.style.width = "100%";
    return () => {
      document.body.style.overflow = prevOverflow;
      document.body.style.position = prevPosition;
      document.body.style.top = prevTop;
      document.body.style.width = prevWidth;
      window.scrollTo(0, scrollY);
    };
  }, [live, mobileStudio]);

  const reportError = (message: string) => {
    setLocalError(message);
    onError?.(message);
  };

  const startCamera = async (facing: FacingMode = facingMode) => {
    setLocalError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
        reportError(
          "This browser cannot use the camera here. Please upload a video file instead, or try Chrome or Edge.",
        );
      return;
    }

    const mime = pickRecorderMimeType();
    if (!mime && typeof MediaRecorder === "undefined") {
      reportError(
        "Recording is not supported in this browser. Please upload a video file from a folder instead.",
      );
      return;
    }
    setMimeType(mime || "video/webm");

    try {
      // Release any format-picker live preview so this recorder can own the camera.
      claimStudioCamera();
      stopTracks();
      // Give Windows/macOS a beat to free the previous camera device.
      await new Promise((r) => window.setTimeout(r, 120));
      const stream = await openCameraStream(facing, wantLandscape, quality);
      streamRef.current = stream;
      setFacingMode(facing);
      setCaptureSizeLabel(trackResolutionLabel(stream));
      resetReview();
      setPhase("preview");
      setSeconds(0);
      setRecordingPaused(false);
      // Attach after paint; callback ref also binds when <video> mounts.
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          void attachLivePreview(stream);
        });
      });
    } catch (e) {
      const name = e instanceof DOMException ? e.name : "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        reportError(
          "Camera or microphone permission was blocked. Allow access in Chrome or Edge, then try again — or upload a video file instead.",
        );
      } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
        reportError(
          "No camera or microphone was found. Plug one in, open this site in a normal browser tab, or upload a video file from a folder.",
        );
      } else if (name === "NotReadableError" || name === "TrackStartError") {
        reportError(
          "Camera or microphone is busy in another app. Close that app and try again, or upload a video file instead.",
        );
      } else if (name === "OverconstrainedError") {
        reportError(
          "Could not open the selfie camera on this device. Try Switch Camera, or upload a video file instead.",
        );
      } else {
        reportError(
          "Could not start the camera here. Open the site in Chrome, Edge, or Safari, or upload a video file instead.",
        );
      }
    }
  };

  const switchCamera = async () => {
    if (phase === "recording") {
      reportError("Stop or pause recording before switching cameras.");
      return;
    }
    const next: FacingMode = facingMode === "user" ? "environment" : "user";
    setSwitchingCamera(true);
    setLocalError(null);
    try {
      await startCamera(next);
    } finally {
      setSwitchingCamera(false);
    }
  };

  const startRecording = () => {
    setLocalError(null);
    const stream = streamRef.current;
    if (!stream) {
      reportError("Camera is not ready yet. Tap Start Camera again.");
      return;
    }

    // Keep showing the live camera while MediaRecorder captures the same stream.
    void attachLivePreview(stream);

    chunksRef.current = [];
    const preset = WEBCAM_QUALITY[quality];
    const recorderOptions: MediaRecorderOptions = {
      videoBitsPerSecond: preset.videoBitsPerSecond,
      audioBitsPerSecond: 128_000,
    };
    if (mimeType) recorderOptions.mimeType = mimeType;
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, recorderOptions);
    } catch {
      try {
        recorder = mimeType
          ? new MediaRecorder(stream, { mimeType })
          : new MediaRecorder(stream);
      } catch {
        reportError(
          "Could not start recording in this browser. Please upload a video file instead.",
        );
        return;
      }
    }

    recorderRef.current = recorder;
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunksRef.current.push(event.data);
    };
    recorder.onerror = () => {
      reportError("Recording failed. Please try again or upload a file.");
      setPhase("preview");
      setRecordingPaused(false);
      clearTimer();
    };
    recorder.onstop = () => {
      clearTimer();
      const pauseExtra =
        pausedAccumMsRef.current +
        (pauseStartedAtRef.current
          ? performance.now() - pauseStartedAtRef.current
          : 0);
      const elapsedMs = recordingStartedAtRef.current
        ? performance.now() - recordingStartedAtRef.current - pauseExtra
        : seconds * 1000;
      recordedDurationRef.current = Math.max(1, elapsedMs / 1000);
      recordingStartedAtRef.current = null;
      pauseStartedAtRef.current = null;
      pausedAccumMsRef.current = 0;
      setRecordingPaused(false);
      const blob = new Blob(chunksRef.current, {
        type: recorder.mimeType || mimeType || "video/webm",
      });
      chunksRef.current = [];
      if (blob.size < 1000) {
        reportError("Recording was empty. Please try recording again.");
        setPhase("preview");
        void attachLivePreview(stream);
        return;
      }
      const url = URL.createObjectURL(blob);
      if (reviewUrl) URL.revokeObjectURL(reviewUrl);
      setReviewUrl(url);
      setReviewBlob(blob);
      setPhase("review");
      stopTracks();
      if (videoRef.current) videoRef.current.srcObject = null;
    };

    recorder.start(250);
    setPhase("recording");
    setSeconds(0);
    setRecordingPaused(false);
    recordedDurationRef.current = 0;
    pausedAccumMsRef.current = 0;
    pauseStartedAtRef.current = null;
    recordingStartedAtRef.current = performance.now();
    startElapsedTimer();
  };

  const pauseRecording = () => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state !== "recording") return;
    try {
      recorder.pause();
      pauseStartedAtRef.current = performance.now();
      clearTimer();
      setRecordingPaused(true);
    } catch {
      reportError("Pause is not supported in this browser. Use Stop instead.");
    }
  };

  const resumeRecording = () => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state !== "paused") return;
    try {
      if (pauseStartedAtRef.current !== null) {
        pausedAccumMsRef.current +=
          performance.now() - pauseStartedAtRef.current;
        pauseStartedAtRef.current = null;
      }
      recorder.resume();
      setRecordingPaused(false);
      startElapsedTimer();
    } catch {
      reportError("Could not resume recording. Tap Stop, then record again.");
    }
  };

  const stopRecording = () => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      try {
        if (recorder.state === "paused") {
          // Some browsers need resume before stop to flush data.
          recorder.resume();
        }
      } catch {
        /* ignore */
      }
      recorder.stop();
    }
  };

  const retake = async () => {
    resetReview();
    setSeconds(0);
    await startCamera(facingMode);
  };

  const useRecording = async () => {
    if (!reviewBlob) return;
    setBusy(true);
    setLocalError(null);
    try {
      const ext = extensionForMime(reviewBlob.type || mimeType);
      const file = new File(
        [reviewBlob],
        `webcam-intro-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.${ext}`,
        { type: reviewBlob.type || mimeType || "video/webm" },
      );
      // MediaRecorder WebM often under-reports duration — pass measured length.
      await onCaptured(file, {
        durationHintSeconds: Math.max(
          1,
          recordedDurationRef.current,
          seconds,
        ),
      });
      resetReview();
      setPhase("idle");
      setSeconds(0);
    } catch (e) {
      reportError(
        e instanceof Error ? e.message : "Could not use that recording.",
      );
    } finally {
      setBusy(false);
    }
  };

  const mirrorPreview = facingMode === "user";

  const cameraChrome = (
    <>
      {phase === "recording" ? (
        <div className="absolute left-3 top-3 z-30 flex items-center gap-2 rounded-[var(--radius-sm)] bg-[var(--primary)] px-3 py-1.5 text-sm font-bold uppercase tracking-wide text-white">
          <span
            className={clsx(
              "h-2.5 w-2.5 rounded-full bg-white",
              !recordingPaused && "animate-pulse",
            )}
          />
          {recordingPaused ? "Paused" : "Rec"} · {formatClock(seconds)}
        </div>
      ) : (
        <div className="absolute left-3 top-3 z-30 rounded-full bg-black/70 px-3 py-1.5 text-sm font-bold text-white">
          {facingMode === "user" ? "Selfie" : "Rear"} ·{" "}
          {orientationLabel(videoOrientation)}
        </div>
      )}

      {/* Always-visible camera controls on the preview (esp. mobile). */}
      <div className="absolute right-3 top-3 z-40 flex flex-col gap-2">
        <button
          type="button"
          disabled={switchingCamera || phase === "recording"}
          onClick={() => void switchCamera()}
          className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full border-2 border-white/80 bg-black/75 px-3 py-2 text-sm font-bold text-white shadow-lg disabled:opacity-40"
          aria-label={
            facingMode === "user"
              ? "Switch to rear camera"
              : "Switch to selfie camera"
          }
        >
          <SwitchCamera className="h-5 w-5" />
          <span className="hidden sm:inline">
            {switchingCamera ? "…" : "Flip"}
          </span>
        </button>
      </div>

      {mobileOrientationMismatch ? (
        <div className="absolute inset-x-2 bottom-2 z-30 rounded-md border border-[var(--yellow)]/70 bg-black/80 px-2 py-1.5 text-center text-[11px] font-semibold leading-snug text-white">
          {wantLandscape ? (
            <>
              Turn your phone{" "}
              <strong className="text-[var(--yellow)]">sideways</strong>{" "}
              (landscape) — matches your Video Format.
            </>
          ) : (
            <>
              Hold your phone{" "}
              <strong className="text-[var(--yellow)]">upright</strong>{" "}
              (portrait) — matches your Video Format.
            </>
          )}
        </div>
      ) : null}
    </>
  );

  return (
    <div id="record-with-camera" className="section-card bg-white p-4 md:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Camera className="h-6 w-6 text-[var(--primary)]" aria-hidden />
            <h3 className="text-lg font-semibold tracking-tight text-[var(--ink)]">
              Record With Camera
            </h3>
          </div>
        </div>
        <HelpTip title="Record With Camera" size="lg">
          {teleprompter ? (
            <>
              <p>
                <strong>Best way to record:</strong> use your computer webcam
                or phone camera right here with the on-screen teleprompter. The
                script stays near the lens so you can look natural while you
                read.
              </p>
              <p>
                <strong>Look toward the camera:</strong> on a computer or
                laptop, scroll so the script is near the{" "}
                <strong>top of your screen</strong>, close to the webcam. Your
                eyes follow the words left to right up there — so you look at
                the camera, not down at the middle of the monitor.
              </p>
            </>
          ) : (
            <p>
              <strong>Best way to record:</strong> use your computer webcam or
              phone camera right here. Look at the camera lens (not the
              screen) so it feels like you are talking to your customer.
            </p>
          )}
          <p>
            <strong>Video quality:</strong> pick Standard, High, or Highest
            before you record. Highest is recommended. Teammate photos are
            still pictures, so they often look sharper than moving video — good
            lighting and Highest quality help close the gap. On a phone, the
            rear camera is usually sharper than selfie.
          </p>
          <p>
            Starts on the <strong>selfie (front) camera</strong>. Tap{" "}
            <strong>Flip</strong> to switch to the rear camera.
          </p>
          {teleprompter ? (
            <>
              <p>
                <strong>Follow My Voice</strong> listens as you speak and
                scrolls the script for you. Then Start Recording for the real
                take. While recording you can Pause or Stop.
              </p>
              <p>
                Script text is only for you while you talk — it is not saved
                into the video file.
              </p>
            </>
          ) : (
            <p>
              When you are ready, press Start Recording. While recording you
              can Pause or Stop.
            </p>
          )}
        </HelpTip>
      </div>

      <div className="how-banner mt-4">
        <strong>Record here</strong> with your camera{teleprompter ? " and teleprompter" : ""} — works
        with a <strong>computer webcam</strong> or your <strong>phone
        camera</strong>. Selfie opens first; use <strong>Flip</strong> to
        switch. Prefer the phone&apos;s built-in Camera app instead?{" "}
        {teleprompter ? (
          <>
            See <strong>Recording Tips → Phone Camera</strong>, then upload the
            file.
          </>
        ) : (
          <>Record there, then use the upload button below.</>
        )}
      </div>

      {teleprompter ? (
      <div className="how-banner mt-3">
        <strong>Recording tip — look at the camera:</strong> On a computer or
        laptop, scroll this page so the teleprompter words sit near the{" "}
        <strong>top of your monitor</strong>, right under your webcam. Your eyes
        read left to right up there, so you look toward the center of the lens —
        not down at the middle of the screen. That makes the video feel more
        natural.
      </div>
      ) : null}

      <PanelSteps
        className="mt-4"
        steps={[
          <>
            Match <strong>{orientationLabel(videoOrientation)}</strong>. On a
            computer, {teleprompter ? "scroll so the script is near the top of the screen (close to the webcam). " : "look at the webcam. "}On a phone, hold it upright (portrait) or sideways
            (landscape). Frame waist to top of head.
          </>,
          <>
            Tap <strong>Start Camera</strong> and allow camera + microphone.
            Selfie opens first — use <strong>Flip</strong> for the rear camera
            if you need it.
          </>,
          <>
            {teleprompter ? (
              <>
                <strong>Follow My Voice</strong>, then{" "}
              </>
            ) : null}
            <strong>Start Recording</strong>. Use Pause or Stop anytime.
          </>,
        ]}
      />

      {phase === "idle" || phase === "preview" ? (
        <div className="mt-4 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-[13px] font-bold uppercase tracking-[0.08em] text-[var(--ink)]">
              Video quality
            </p>
            <HelpTip title="Video quality">
              <p>
                This sets how sharp your webcam or phone recording is.{" "}
                <strong>Highest</strong> is recommended for most people.
              </p>
              <p>
                Your camera may not support every size — we use the closest it
                allows. Teammate headshots are still photos, so they can look
                clearer than video even on Highest.
              </p>
            </HelpTip>
            {captureSizeLabel && phase === "preview" ? (
              <span className="rounded-md border border-[var(--ink)] bg-white px-2 py-0.5 text-[12px] font-bold text-[var(--ink)]">
                Camera: {captureSizeLabel}
              </span>
            ) : null}
          </div>
          <div
            className="flex flex-wrap gap-2"
            role="group"
            aria-label="Webcam video quality"
          >
            {WEBCAM_QUALITY_OPTIONS.map((option) => {
              const selected = quality === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => setQuality(option.id)}
                  aria-pressed={selected}
                  className={clsx(
                    "min-w-[7.5rem] rounded-[var(--radius-md)] border-2 px-3 py-2 text-left transition",
                    selected
                      ? "border-[var(--ink)] bg-[var(--yellow)]"
                      : "border-[var(--border-strong)] bg-white hover:border-[var(--ink)]",
                  )}
                >
                  <span className="block text-[14px] font-bold text-[var(--ink)]">
                    {option.label}
                    {selected ? " ✓" : ""}
                  </span>
                  <span className="mt-0.5 block text-[12px] font-medium text-[var(--muted)]">
                    {option.hint}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {phase === "idle" ? (
        <div className="mt-4 flex flex-wrap gap-3">
          <button
            type="button"
            disabled={disabled}
            onClick={() => void startCamera("user")}
            className="btn-primary"
          >
            <Camera className="h-5 w-5" />
            Click Here to Start Camera
          </button>
        </div>
      ) : null}

      {live ? (
        <div className="mt-4 space-y-4">
          {/* Desktop-only coaching (mobile uses the fullscreen studio). */}
          {!teleprompter ? null : !mobileStudio ? (
            phase === "preview" ? (
              <div className="how-banner space-y-2">
                <p>
                  <strong>Tip:</strong> Scroll so the script words sit near the{" "}
                  <strong>top of your screen</strong>, close to your webcam.
                  Reading left to right up there keeps your eyes toward the
                  camera.
                </p>
                <p>
                  <strong>How Follow My Voice works here:</strong> click it and
                  allow the mic. Read the script out loud — the words scroll as
                  you talk. Do these in order:
                </p>
                <PanelSteps
                  steps={[
                    <>
                      On the teleprompter, click{" "}
                      <strong>Follow My Voice</strong> (circled{" "}
                      <strong>1</strong>). Allow the mic, then start reading out
                      loud at a normal pace.
                    </>,
                    <>
                      When you are ready for the real take, click{" "}
                      <strong>Start Recording</strong> below (circled{" "}
                      <strong>2</strong>). Keep reading the same way. The script
                      text is not saved into the video.
                    </>,
                  ]}
                />
              </div>
            ) : (
              <div className="how-banner">
                <strong>
                  {recordingPaused ? "Recording paused." : "You are recording."}
                </strong>{" "}
                Keep reading out loud with Follow My Voice so the script stays
                with you. Use <strong>Pause</strong> or{" "}
                <strong>Stop Recording</strong> when you need to. Script text is
                not saved into the video.
              </div>
            )
          ) : (
            <p className="text-[14px] font-medium text-[var(--muted)]">
              Camera is open fullscreen. Flip if needed, Follow My Voice, then
              Start / Pause / Stop at the bottom.
            </p>
          )}

          {/* Spacer so the page does not collapse while the portaled studio is open. */}
          {mobileStudio ? <div className="h-[70vh]" aria-hidden /> : null}

          {/*
            Mobile studio is portaled to document.body and sized to the visual
            viewport. Otherwise iOS Safari traps position:fixed inside
            overflow-x-hidden ancestors and only a black middle band shows.
          */}
          {mobileStudio && portalReady
            ? createPortal(
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-label="Camera recorder"
                  className="fixed z-[9999] grid grid-rows-[minmax(12rem,38%)_minmax(0,1fr)_auto] bg-black text-white"
                  style={{
                    top: viewport.top,
                    left: viewport.left,
                    width: viewport.width,
                    height: viewport.height,
                  }}
                >
                  <div className="min-h-0 overflow-hidden border-b border-white/20 bg-black">
                    {teleprompter ? (
                      <WebcamTeleprompterOverlay
                        active={live}
                        recording={phase === "recording"}
                        forceMobile
                      />
                    ) : (
                      <NoScriptCard />
                    )}
                  </div>

                  <div className="relative min-h-[40%] bg-black">
                    <video
                      ref={setVideoNode}
                      muted
                      playsInline
                      autoPlay
                      className={clsx(
                        "absolute inset-0 h-full w-full object-cover bg-black",
                        mirrorPreview && "scale-x-[-1]",
                      )}
                    />
                    {cameraChrome}
                    {mobileOrientationMismatch ? null : (
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/50 to-transparent px-3 pb-3 pt-8 text-center text-[12px] font-semibold text-white/90">
                        {facingMode === "user" ? "Selfie camera" : "Rear camera"}{" "}
                        · {orientationLabel(videoOrientation)}
                      </div>
                    )}
                  </div>

                  <div className="shrink-0 space-y-2 border-t border-white/30 bg-black px-3 py-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
                    {phase === "preview" ? (
                      <div className="flex flex-col gap-2">
                        <div className="grid grid-cols-[4.5rem_1fr_4.5rem] items-center gap-2">
                          <button
                            type="button"
                            disabled={switchingCamera}
                            onClick={() => void switchCamera()}
                            className="inline-flex min-h-12 flex-col items-center justify-center rounded-xl border-2 border-white/60 bg-white/15 px-1 text-[11px] font-bold text-white"
                          >
                            <SwitchCamera className="h-5 w-5" />
                            Flip
                          </button>
                          <button
                            type="button"
                            onClick={startRecording}
                            className="btn-primary min-h-12 w-full"
                          >
                            <Circle className="h-5 w-5 fill-current" />
                            Start Recording
                          </button>
                          <button
                            type="button"
                            onClick={closeCamera}
                            className="inline-flex min-h-12 flex-col items-center justify-center rounded-xl border-2 border-white/60 bg-white/15 px-1 text-[11px] font-bold text-white"
                            aria-label="Close camera"
                          >
                            <X className="h-5 w-5" />
                            Close
                          </button>
                        </div>
                        <p className="text-center text-[12px] font-semibold text-white/85">
                          Selfie by default · Flip for rear camera
                        </p>
                      </div>
                    ) : (
                      <div className="flex flex-col gap-2">
                        <div className="grid grid-cols-2 gap-2">
                          {recordingPaused ? (
                            <button
                              type="button"
                              onClick={resumeRecording}
                              className="btn-yellow min-h-12 w-full"
                            >
                              <Play className="h-5 w-5 fill-current" />
                              Resume
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={pauseRecording}
                              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-[var(--radius-md)] border-2 border-white/60 bg-white/15 px-4 text-[15px] font-semibold text-white"
                            >
                              <Pause className="h-5 w-5" />
                              Pause
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={stopRecording}
                            className="btn-primary min-h-12 w-full"
                          >
                            <Square className="h-5 w-5 fill-current" />
                            Stop
                          </button>
                        </div>
                        <p className="text-center text-[14px] font-bold text-white">
                          {recordingPaused ? "Paused" : "Recording"}…{" "}
                          {formatClock(seconds)}
                        </p>
                      </div>
                    )}
                  </div>
                </div>,
                document.body,
              )
            : null}

          {!mobileStudio ? (
            <div className="space-y-3">
              <div className="relative overflow-hidden section-card bg-black">
                <div
                  className={clsx(
                    "relative overflow-hidden bg-black",
                    frameAspectClass(videoOrientation, "webcam"),
                  )}
                >
                  <video
                    ref={setVideoNode}
                    muted
                    playsInline
                    autoPlay
                    className={clsx(
                      "h-full w-full object-cover",
                      mirrorPreview && "scale-x-[-1]",
                    )}
                  />
                  {teleprompter ? (
                    <WebcamTeleprompterOverlay
                      active={live}
                      recording={phase === "recording"}
                    />
                  ) : null}
                  {cameraChrome}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {phase === "preview" ? (
                  <>
                    <span className="inline-flex items-center gap-2">
                      <StepCircle n={2} label="Step 2" />
                      <button
                        type="button"
                        onClick={startRecording}
                        className="btn-primary"
                      >
                        <Circle className="h-5 w-5 fill-current" />
                        Step 2 — Click Here to Start Recording
                      </button>
                    </span>
                    <button
                      type="button"
                      disabled={switchingCamera}
                      onClick={() => void switchCamera()}
                      className="btn-secondary"
                    >
                      <SwitchCamera className="h-5 w-5" />
                      {switchingCamera
                        ? "Switching…"
                        : facingMode === "user"
                          ? "Flip to Rear Camera"
                          : "Flip to Selfie Camera"}
                    </button>
                    <button
                      type="button"
                      onClick={closeCamera}
                      className="btn-secondary"
                    >
                      Click Here to Cancel Camera
                    </button>
                  </>
                ) : (
                  <>
                    {recordingPaused ? (
                      <button
                        type="button"
                        onClick={resumeRecording}
                        className="btn-yellow"
                      >
                        <Play className="h-5 w-5 fill-current" />
                        Resume Recording
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={pauseRecording}
                        className="btn-secondary"
                      >
                        <Pause className="h-5 w-5" />
                        Pause Recording
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={stopRecording}
                      className="btn-primary"
                    >
                      <Square className="h-5 w-5 fill-current" />
                      Click Here to Stop Recording
                    </button>
                    <span className="rounded-xl border-2 border-[var(--ink)] bg-[var(--primary)] px-3 py-2 text-lg font-bold text-white">
                      {recordingPaused ? "Paused" : "Recording"}…{" "}
                      {formatClock(seconds)}
                    </span>
                  </>
                )}
              </div>
              <p className="text-base text-[var(--muted)]">
                About 60 seconds is preferred; 2+ minutes is fine. Trim on the
                timeline after you save.
              </p>
            </div>
          ) : null}
        </div>
      ) : null}

      {phase === "review" && reviewUrl ? (
        <div className="mt-4 space-y-4">
          <div className="how-banner">
            <strong>Next:</strong> Watch your take. If it looks good, click{" "}
            <strong>Use This Recording</strong>. Want another try? Click{" "}
            <strong>Record Again</strong>.
          </div>
          <div>
            <p className="text-lg font-bold text-[var(--ink)]">
              Review Your Recording ({formatClock(seconds)})
            </p>
          </div>
          <div className="overflow-hidden section-card bg-black">
            <video
              src={reviewUrl}
              controls
              playsInline
              className={clsx(
                frameAspectClass(videoOrientation, "review"),
                "object-contain",
              )}
            />
          </div>
          <div className="flex flex-wrap items-center gap-3 rounded-[var(--radius-md)] border-2 border-[var(--ink)] bg-[var(--yellow)]/40 p-3 md:p-4">
            <button
              type="button"
              disabled={busy}
              onClick={() => void useRecording()}
              className="btn-primary min-w-[14rem]"
            >
              <Check className="h-5 w-5" />
              {busy ? "Saving…" : "Click Here to Use This Recording"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void retake()}
              className="btn-secondary"
            >
              <Trash2 className="h-5 w-5" />
              Click Here to Record Again
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                resetReview();
                closeCamera();
              }}
              className="btn-secondary"
            >
              Click Here to Cancel
            </button>
          </div>
        </div>
      ) : null}

      {localError ? (
        <p className="mt-4 rounded-xl border-2 border-[var(--primary)] bg-red-50 px-4 py-3 text-lg font-medium text-[var(--primary-dark)]">
          {localError}
        </p>
      ) : null}
    </div>
  );
}
