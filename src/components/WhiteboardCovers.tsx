"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Permanent_Marker } from "next/font/google";
import { Camera, Clapperboard, ImagePlus, Music2, Pause, Play } from "lucide-react";
import { createQuietAudio, type QuietAudio } from "@/lib/quiet-audio";
import { VIDEO_TEMPLATE } from "@/lib/template";
import { convertToH264Mp4 } from "@/lib/convert-video";
import { exportIntroductionVideo } from "@/lib/export-video";
import { defaultCompositionProps } from "@/remotion/IntroductionVideo";
import {
  DOODLE_KINDS,
  DOODLE_LABELS,
  type Doodle,
  type DoodleKind,
} from "@/lib/whiteboard-doodles";
import {
  DEFAULT_QUAD,
  boardAspect,
  boardToPhoto,
  photoToBoard,
  renderWhiteboardCover,
  type Quad,
  type WhiteboardOptions,
} from "@/lib/whiteboard-render";
import { WhiteboardGuide } from "@/components/WhiteboardGuide";
import { WebcamRecorder } from "@/components/WebcamRecorder";

const marker = Permanent_Marker({ subsets: ["latin"], weight: "400" });

const INK_COLORS = [
  { label: "Blue", value: "#1d3fbf" },
  { label: "Black", value: "#1a1a1a" },
  { label: "Red", value: "#c4161c" },
  { label: "Green", value: "#17803d" },
];

type ThankYouVideo = {
  url: string;
  fileName: string;
  durationSeconds: number;
  width: number;
  height: number;
};

function probeVideo(
  url: string,
  durationHint?: number,
): Promise<{ duration: number; width: number; height: number } | null> {
  return new Promise((resolve) => {
    const el = document.createElement("video");
    el.preload = "metadata";
    el.muted = true;
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      // Webcam recordings (MediaRecorder .webm) report an infinite duration.
      const duration = Number.isFinite(el.duration) ? el.duration : durationHint;
      const ok =
        el.videoWidth > 0 &&
        el.videoHeight > 0 &&
        typeof duration === "number" &&
        Number.isFinite(duration);
      resolve(
        ok
          ? { duration, width: el.videoWidth, height: el.videoHeight }
          : null,
      );
    };
    const timer = window.setTimeout(finish, 10000);
    el.onloadedmetadata = finish;
    el.onerror = finish;
    el.src = url;
  });
}

/** Background song for this page only (not offered on the studio's Step 2). */
const CHRISTMAS_SONG = {
  label: "Christmas Chill",
  description: "Warm holiday bed for thank-you videos",
  src: "/music/christmas-chill.mp3",
};
const MUSIC_SAMPLE_SECONDS = 30;

const PREVIEW_MAX = 1400;
const THUMB_MAX = 2400;

function safeFileName(name: string) {
  return name.replace(/[\\/:*?"<>|]+/g, "").trim() || "customer";
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: string,
  quality?: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Could not create image."))),
      type,
      quality,
    );
  });
}

type DirHandle = {
  name: string;
  getFileHandle(
    name: string,
    opts: { create: boolean },
  ): Promise<{
    createWritable(): Promise<{
      write(data: Blob): Promise<void>;
      close(): Promise<void>;
    }>;
  }>;
};

type MadeFile = { name: string; blob: Blob };

function canPickFolder(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof (window as unknown as { showDirectoryPicker?: unknown })
      .showDirectoryPicker === "function"
  );
}

async function writeToFolder(dir: DirHandle, name: string, blob: Blob) {
  const handle = await dir.getFileHandle(name, { create: true });
  const w = await handle.createWritable();
  await w.write(blob);
  await w.close();
}

/** Download several files one after another (no ZIP). */
async function downloadEach(files: MadeFile[]) {
  for (const f of files) {
    downloadBlob(f.blob, f.name);
    await new Promise((r) => window.setTimeout(r, 500));
  }
}

function FolderPicker({
  dir,
  onPick,
  onClear,
}: {
  dir: DirHandle | null;
  onPick: () => void;
  onClear: () => void;
}) {
  if (!canPickFolder()) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <button
        type="button"
        onClick={onPick}
        className="rounded-[var(--radius-md)] border border-[var(--ink)] bg-white px-3 py-1.5 font-semibold"
      >
        {dir ? "Change save folder" : "Save straight into a folder (optional)"}
      </button>
      {dir ? (
        <>
          <span>
            Saving into <strong>{dir.name}</strong>
          </span>
          <button type="button" onClick={onClear} className="underline">
            Stop using folder
          </button>
        </>
      ) : (
        <span className="text-[var(--muted)]">
          Pick a folder once and every file lands there. No ZIP, no unzipping.
        </span>
      )}
    </div>
  );
}

function FileList({ files }: { files: MadeFile[] }) {
  if (files.length === 0) return null;
  return (
    <div className="space-y-2 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-white p-3">
      <ul className="space-y-1.5">
        {files.map((f) => (
          <li key={f.name} className="flex items-center justify-between gap-3 text-sm">
            <span className="truncate font-semibold">{f.name}</span>
            <button
              type="button"
              onClick={() => downloadBlob(f.blob, f.name)}
              className="shrink-0 rounded-[var(--radius-md)] border border-[var(--ink)] bg-[var(--yellow)] px-2.5 py-1 text-xs font-semibold"
            >
              Download
            </button>
          </li>
        ))}
      </ul>
      {files.length > 1 ? (
        <button
          type="button"
          onClick={() => void downloadEach(files)}
          className="w-full rounded-[var(--radius-md)] border border-[var(--ink)] bg-white px-3 py-2 text-sm font-semibold"
        >
          Download all {files.length} (separate files)
        </button>
      ) : null}
      {files.length > 1 ? (
        <p className="text-xs text-[var(--muted)]">
          If your browser asks to allow multiple downloads, choose Allow.
        </p>
      ) : null}
    </div>
  );
}

export function WhiteboardCovers() {
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [quad, setQuad] = useState<Quad>(DEFAULT_QUAD);
  const [namesText, setNamesText] = useState("");
  const [selected, setSelected] = useState(0);
  const [greeting, setGreeting] = useState("Merry Christmas");
  const [color, setColor] = useState(INK_COLORS.find((c) => c.label === "Green")!.value);
  const [sizeScale, setSizeScale] = useState(1);
  const [showCorners, setShowCorners] = useState(true);
  const [fontReady, setFontReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [video, setVideo] = useState<ThankYouVideo | null>(null);
  const [recordOrientation, setRecordOrientation] = useState<
    "landscape" | "portrait"
  >("landscape");
  const [videoProgress, setVideoProgress] = useState<string | null>(null);
  const [videoPercent, setVideoPercent] = useState(0);
  const [borderOn, setBorderOn] = useState(false);
  const [borderScale, setBorderScale] = useState(0.7);
  const [borderImg, setBorderImg] = useState<HTMLImageElement | null>(null);
  const [doodles, setDoodles] = useState<Doodle[]>([]);
  const [selectedDoodle, setSelectedDoodle] = useState<string | null>(null);
  const dragDoodle = useRef<string | null>(null);
  const [convertMessage, setConvertMessage] = useState<string | null>(null);
  const [convertPercent, setConvertPercent] = useState(0);
  const [convertNote, setConvertNote] = useState<string | null>(null);
  const [convertDetail, setConvertDetail] = useState<string | null>(null);
  const [musicOn, setMusicOn] = useState(false);
  const [musicVolume, setMusicVolume] = useState<number>(
    VIDEO_TEMPLATE.defaultMusicVolume,
  );
  const [sampling, setSampling] = useState(false);
  const [voiceVolume, setVoiceVolume] = useState(1);
  const playerRef = useRef<HTMLVideoElement>(null);
  /** Seconds cut from the start / end of the video (simple trim). */
  const [saveDir, setSaveDir] = useState<DirHandle | null>(null);
  const [madeVideos, setMadeVideos] = useState<MadeFile[]>([]);
  const [madeThumbs, setMadeThumbs] = useState<MadeFile[]>([]);
  const [thumbBusy, setThumbBusy] = useState(false);
  const [thumbStatus, setThumbStatus] = useState<string | null>(null);
  const [previewCover, setPreviewCover] = useState<string | null>(null);
  /** Player is paused at the (trimmed) start: show the cover like the real video does. */
  const [atStart, setAtStart] = useState(true);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(0);
  const mixRef = useRef<QuietAudio | null>(null);
  const sampleRef = useRef<QuietAudio | null>(null);
  const sampleTimer = useRef<number | null>(null);
  const cancelVideos = useRef(false);
  const videoFileRef = useRef<HTMLInputElement>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const dragIndex = useRef<number | null>(null);

  const names = useMemo(
    () =>
      namesText
        .split(/[\r\n,]+/)
        .map((n) => n.trim())
        .filter(Boolean),
    [namesText],
  );
  const activeName = names[Math.min(selected, Math.max(0, names.length - 1))] ?? "";

  useEffect(() => {
    const img = new Image();
    img.onload = () => setBorderImg(img);
    img.src = "/borders/christmas-border.webp";
  }, []);

  useEffect(() => {
    let cancelled = false;
    void document.fonts
      .load(`64px ${marker.style.fontFamily}`, "Merry Christmas")
      .then(() => {
        if (!cancelled) setFontReady(true);
      })
      .catch(() => {
        if (!cancelled) setFontReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const options = useCallback(
    (name: string): WhiteboardOptions => ({
      greeting,
      name,
      color,
      sizeScale,
      fontFamily: marker.style.fontFamily,
      doodles,
      border: borderOn && borderImg ? { img: borderImg, scale: borderScale } : null,
    }),
    [greeting, color, sizeScale, doodles, borderOn, borderImg, borderScale],
  );

  // Live preview.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !image || !fontReady) return;
    const timer = window.setTimeout(() => {
      try {
        const out = renderWhiteboardCover(
          image,
          quad,
          options(activeName || "Name"),
          PREVIEW_MAX,
        );
        canvas.width = out.width;
        canvas.height = out.height;
        canvas.getContext("2d")?.drawImage(out, 0, 0);
        setPreviewCover(out.toDataURL("image/jpeg", 0.8));
        setError(null);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not draw preview.");
      }
    }, 60);
    return () => window.clearTimeout(timer);
  }, [image, quad, activeName, options, fontReady]);

  function onFile(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Please choose a photo (JPG or PNG).");
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      setImage(img);
      setQuad(DEFAULT_QUAD);
      setError(null);
    };
    img.onerror = () => setError("Could not open that photo.");
    img.src = url;
  }

  function pointFromEvent(e: React.PointerEvent) {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return null;
    return {
      x: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
    };
  }

  function onHandleMove(e: React.PointerEvent) {
    const i = dragIndex.current;
    if (i === null) return;
    const p = pointFromEvent(e);
    if (!p) return;
    setQuad((q) => q.map((c, idx) => (idx === i ? p : c)) as Quad);
  }

  async function onVideoFile(file: File | undefined, durationHint?: number) {
    if (!file) return;
    const looksLikeVideo =
      file.type.startsWith("video/") ||
      /\.(mov|mp4|m4v|webm|avi|mkv)$/i.test(file.name);
    if (!looksLikeVideo) {
      setError("Please choose a video file (MP4 or MOV).");
      return;
    }
    setError(null);
    setConvertNote(null);
    let finalFile: File = file;
    let url = URL.createObjectURL(file);
    let info = await probeVideo(url, durationHint);

    if (!info) {
      // Typically an iPhone HEVC video Chrome can't decode: convert it here.
      URL.revokeObjectURL(url);
      setConvertPercent(0);
      setConvertMessage("Loading the video converter…");
      try {
        const result = await convertToH264Mp4(file, (p) => {
          setConvertMessage(p.message);
          setConvertPercent(p.fraction);
          setConvertDetail(p.detail ?? null);
        });
        finalFile = result.file;
        setConvertNote(
          `converted in ${Math.round(result.seconds)} s (${
            result.mode === "fast" ? "fast mode" : "compatibility mode"
          })`,
        );
        url = URL.createObjectURL(finalFile);
        info = await probeVideo(url, durationHint);
      } catch (e) {
        console.error(e);
        setConvertMessage(null);
        setConvertDetail(null);
        setError(
          e instanceof Error
            ? `Could not convert that video: ${e.message}`
            : "Could not convert that video.",
        );
        return;
      }
      setConvertMessage(null);
      setConvertDetail(null);
      if (!info) {
        URL.revokeObjectURL(url);
        setError("Could not open that video, even after converting it.");
        return;
      }
    }

    const finalInfo = info;
    setTrimStart(0);
    setTrimEnd(0);
    setVideo((prev) => {
      if (prev) URL.revokeObjectURL(prev.url);
      return {
        url,
        fileName: finalFile.name,
        durationSeconds: finalInfo.duration,
        width: finalInfo.width,
        height: finalInfo.height,
      };
    });
  }

  const MIN_KEEP = 2;
  const keepSeconds = video
    ? Math.max(0, video.durationSeconds - trimStart - trimEnd)
    : 0;

  function nudgeTrim(edge: "start" | "end", delta: number) {
    if (!video) return;
    const player = playerRef.current;
    if (edge === "start") {
      const next = Math.min(
        Math.max(0, trimStart + delta),
        Math.max(0, video.durationSeconds - trimEnd - MIN_KEEP),
      );
      setTrimStart(next);
      if (player) player.currentTime = next;
    } else {
      const next = Math.min(
        Math.max(0, trimEnd + delta),
        Math.max(0, video.durationSeconds - trimStart - MIN_KEEP),
      );
      setTrimEnd(next);
      if (player) {
        // Jump to just before the new end so the cut can be checked.
        player.currentTime = Math.max(
          trimStart,
          video.durationSeconds - next - 2,
        );
      }
    }
  }

  function stopSample() {
    if (sampleTimer.current !== null) {
      window.clearTimeout(sampleTimer.current);
      sampleTimer.current = null;
    }
    sampleRef.current?.dispose();
    sampleRef.current = null;
    setSampling(false);
  }

  /** Background music that follows the preview player's play/pause. */
  function startMix() {
    if (!musicOn) return;
    stopSample();
    if (!mixRef.current) {
      mixRef.current = createQuietAudio(CHRISTMAS_SONG.src, musicVolume, {
        loop: true,
      });
    }
    void mixRef.current.play().catch(() => undefined);
  }

  function pauseMix() {
    mixRef.current?.pause();
  }

  function stopMix() {
    mixRef.current?.dispose();
    mixRef.current = null;
  }

  async function pickFolder() {
    try {
      const dir = await (
        window as unknown as {
          showDirectoryPicker: (o: { mode: "readwrite" }) => Promise<DirHandle>;
        }
      ).showDirectoryPicker({ mode: "readwrite" });
      setSaveDir(dir);
    } catch {
      /* user cancelled the folder picker */
    }
  }

  async function downloadThumbnails(only: "current" | "all") {
    if (!image) return;
    const list = only === "current" ? [activeName] : names;
    if (list.length === 0 || list.some((n) => !n)) return;
    setThumbBusy(true);
    setThumbStatus(null);
    try {
      await document.fonts.ready;
      const made: MadeFile[] = [];
      const used = new Set<string>();
      setMadeThumbs([]);
      for (let i = 0; i < list.length; i++) {
        setThumbStatus(`Creating ${i + 1} of ${list.length}…`);
        await new Promise((r) => window.setTimeout(r, 20));
        const out = renderWhiteboardCover(image, quad, options(list[i]), THUMB_MAX);
        const blob = await canvasToBlob(out, "image/jpeg", 0.92);
        let base = safeFileName(list[i]);
        while (used.has(base.toLowerCase())) base += "-2";
        used.add(base.toLowerCase());
        made.push({ name: `${base}.jpg`, blob });
        if (saveDir) await writeToFolder(saveDir, `${base}.jpg`, blob);
      }
      if (saveDir) {
        setThumbStatus(`Done. ${made.length} JPEG(s) saved into “${saveDir.name}”.`);
      } else if (made.length === 1) {
        downloadBlob(made[0].blob, made[0].name);
        setThumbStatus("Done. Your JPEG was downloaded.");
      } else {
        setThumbStatus(`Done. Download each JPEG below.`);
      }
      setMadeThumbs(made);
    } catch (e) {
      setThumbStatus(null);
      setError(e instanceof Error ? e.message : "Could not create thumbnails.");
    } finally {
      setThumbBusy(false);
    }
  }

  /** Throw away the current video so the camera recorder shows again. */
  function recordAgain() {
    playerRef.current?.pause();
    stopMix();
    setError(null);
    setConvertNote(null);
    setTrimStart(0);
    setTrimEnd(0);
    setVideo((prev) => {
      if (prev) URL.revokeObjectURL(prev.url);
      return null;
    });
    window.setTimeout(
      () =>
        document
          .getElementById("record-with-camera")
          ?.scrollIntoView({ behavior: "smooth", block: "center" }),
      50,
    );
  }

  function toggleSample() {
    if (sampling) {
      stopSample();
      return;
    }
    stopMix();
    playerRef.current?.pause();
    // Web Audio gain (HTMLAudio volume is ignored on iPhone), as on Step 2.
    const audio = createQuietAudio(CHRISTMAS_SONG.src, musicVolume, {
      loop: false,
      onEnded: stopSample,
    });
    sampleRef.current = audio;
    setSampling(true);
    void audio.play().catch(stopSample);
    sampleTimer.current = window.setTimeout(stopSample, MUSIC_SAMPLE_SECONDS * 1000);
  }

  useEffect(() => {
    sampleRef.current?.setVolume(musicVolume);
    mixRef.current?.setVolume(musicVolume);
  }, [musicVolume]);

  useEffect(() => {
    if (playerRef.current) playerRef.current.volume = voiceVolume;
  }, [voiceVolume, video]);

  // Music turned on/off while the preview is playing.
  useEffect(() => {
    const player = playerRef.current;
    if (!musicOn) {
      mixRef.current?.dispose();
      mixRef.current = null;
    } else if (player && !player.paused && !player.ended) {
      startMix();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- react to the toggle only
  }, [musicOn]);

  useEffect(() => () => {
    if (sampleTimer.current !== null) window.clearTimeout(sampleTimer.current);
    sampleRef.current?.dispose();
    mixRef.current?.dispose();
  }, []);

  async function makeAllVideos() {
    if (!image || !video || names.length === 0) return;
    cancelVideos.current = false;
    setError(null);
    const made: MadeFile[] = [];
    const used = new Set<string>();
    setMadeVideos([]);
    try {
      for (let i = 0; i < names.length; i++) {
        if (cancelVideos.current) break;
        const label = `Video ${i + 1} of ${names.length} (${names[i]})`;
        setVideoProgress(label);
        setVideoPercent(i / names.length);
        const cover = renderWhiteboardCover(image, quad, options(names[i]), 1920);
        const coverBlob = await canvasToBlob(cover, "image/jpeg", 0.92);
        const coverUrl = URL.createObjectURL(coverBlob);
        try {
          const orientation = video.height > video.width ? "portrait" : "landscape";
          const blob = await exportIntroductionVideo(
            {
              ...defaultCompositionProps,
              videoSrc: video.url,
              trimStartSeconds: trimStart,
              durationInSeconds: Math.max(
                MIN_KEEP,
                video.durationSeconds - trimStart - trimEnd,
              ),
              photos: [],
              orientation,
              videoWidth: video.width,
              videoHeight: video.height,
              introThumbnailSrc: coverUrl,
              introThumbnailEnabled: true,
              // Just the first frame: it acts as the thumbnail, not an intro.
              introThumbnailSeconds: 0.01,
              introPlayButton: true,
              videoVolume: voiceVolume,
              musicEnabled: musicOn,
              musicSrc: musicOn ? CHRISTMAS_SONG.src : null,
              musicVolume,
            },
            (p) => {
              setVideoProgress(`${label} — ${Math.round(p.progress * 100)}%`);
              setVideoPercent((i + p.progress) / names.length);
            },
          );
          let base = safeFileName(names[i]);
          while (used.has(base.toLowerCase())) base += "-2";
          used.add(base.toLowerCase());
          made.push({ name: `${base}.mp4`, blob });
          if (saveDir) await writeToFolder(saveDir, `${base}.mp4`, blob);
        } finally {
          URL.revokeObjectURL(coverUrl);
        }
      }
      if (made.length > 0) {
        setMadeVideos(made);
        const where = saveDir
          ? `saved into “${saveDir.name}”`
          : made.length === 1
            ? "ready to download below"
            : "ready — download each one below";
        setVideoProgress(
          cancelVideos.current
            ? `Stopped — ${made.length} finished video(s) ${where}.`
            : `Done — ${made.length} video(s) ${where}.`,
        );
        setVideoPercent(1);
      } else {
        setVideoProgress(null);
      }
    } catch (e) {
      console.error(e);
      setVideoProgress(null);
      setError(
        e instanceof Error
          ? e.message
          : "Video export failed. Try Chrome or Edge, or a shorter video.",
      );
    }
  }

  const makingVideos = videoProgress !== null && videoPercent < 1;
  function addDoodle(kind: DoodleKind) {
    const id = `${kind}-${Date.now().toString(36)}`;
    setDoodles((prev) => [
      ...prev,
      {
        id,
        kind,
        u: [0.12, 0.88, 0.12, 0.88][prev.length % 4],
        v: [0.8, 0.8, 0.2, 0.2][prev.length % 4],
        size: 0.3,
        rotation: 0,
      },
    ]);
    setSelectedDoodle(id);
  }

  function updateDoodle(id: string, patch: Partial<Doodle>) {
    setDoodles((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  }

  function removeDoodle(id: string) {
    setDoodles((prev) => prev.filter((d) => d.id !== id));
    setSelectedDoodle((cur) => (cur === id ? null : cur));
  }

  function onDoodleMove(e: React.PointerEvent) {
    const id = dragDoodle.current;
    if (!id) return;
    const p = pointFromEvent(e);
    if (!p) return;
    const b = photoToBoard(quad, p.x, p.y);
    if (!Number.isFinite(b.x) || !Number.isFinite(b.y)) return;
    updateDoodle(id, {
      u: Math.min(1, Math.max(0, b.x)),
      v: Math.min(1, Math.max(0, b.y)),
    });
  }

  const aspect = image
    ? boardAspect(quad, image.naturalWidth, image.naturalHeight)
    : 1;
  const activeDoodle = doodles.find((d) => d.id === selectedDoodle) ?? null;

  function doodleOutline(d: Doodle): string {
    const rad = (d.rotation * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const half = d.size / 2;
    return [
      [-half, -half],
      [half, -half],
      [half, half],
      [-half, half],
    ]
      .map(([dx, dy]) => {
        const rx = dx * cos - dy * sin;
        const ry = dx * sin + dy * cos;
        const pt = boardToPhoto(quad, d.u + rx / aspect, d.v + ry);
        return `${pt.x},${pt.y}`;
      })
      .join(" ");
  }

  const polygon = quad.map((p) => `${p.x},${p.y}`).join(" ");

  return (
    <div className="space-y-6">
      <WhiteboardGuide />
      <div className="space-y-2 rounded-[var(--radius-md)] border border-[var(--ink)] bg-[var(--panel-soft)] p-4">
        <p className="font-display text-lg">Step 1: Your thank-you video</p>
        <p className="text-sm text-[var(--muted)]">
          Start here. Record your video with your camera, or upload one you
          already have. This one video is reused for every person. iPhone videos
          are converted automatically in the background (this can take a minute
          or two), so you can keep working on the photo below while it runs.
          Keep this page open.
        </p>
        {!video ? (
          <div className="space-y-3 pt-1">
            <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
              Video shape:
              {(["landscape", "portrait"] as const).map((o) => (
                <button
                  key={o}
                  type="button"
                  onClick={() => setRecordOrientation(o)}
                  className={`rounded-[var(--radius-md)] border border-[var(--ink)] px-3 py-1.5 ${
                    recordOrientation === o ? "bg-[var(--yellow)]" : "bg-white"
                  }`}
                >
                  {o === "landscape" ? "Landscape 16:9" : "Portrait 4:3"}
                </button>
              ))}
            </div>
            <WebcamRecorder
              teleprompter={false}
              orientation={recordOrientation}
              disabled={convertMessage !== null}
              onError={setError}
              onCaptured={async (file, options) => {
                setError(null);
                await onVideoFile(file, options?.durationHintSeconds);
              }}
            />
            <div className="flex items-center gap-3 px-1">
              <div className="h-0.5 flex-1 bg-[var(--ink)]" />
              <p className="text-lg font-bold">or</p>
              <div className="h-0.5 flex-1 bg-[var(--ink)]" />
            </div>
          </div>
        ) : null}
        <p className="text-sm text-[var(--muted)]">
          Tip: to skip conversion entirely, set your iPhone to Settings → Camera
          → Formats → <strong>Most Compatible</strong> before recording.
          Shorter and 1080p clips also convert faster than 4K.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => videoFileRef.current?.click()}
            disabled={convertMessage !== null}
            className="inline-flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--ink)] bg-[var(--yellow)] px-3 py-2 text-sm font-semibold disabled:opacity-60"
          >
            <Clapperboard className="h-4 w-4" />
            {video ? "Change video" : "Upload video"}
          </button>
          {video ? (
            <button
              type="button"
              onClick={recordAgain}
              disabled={convertMessage !== null}
              className="inline-flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--ink)] bg-white px-3 py-2 text-sm font-semibold disabled:opacity-60"
            >
              <Camera className="h-4 w-4" />
              Re-record with camera
            </button>
          ) : null}
          <input
            ref={videoFileRef}
            type="file"
            accept="video/*"
            className="hidden"
            onChange={(e) => {
              void onVideoFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          {video ? (
            <p className="text-sm text-[var(--muted)]">
              ✓ {video.fileName} · {Math.round(video.durationSeconds)}s ·{" "}
              {video.width}×{video.height}
              {convertNote ? ` · ${convertNote}` : ""}
            </p>
          ) : null}
        </div>
        {convertMessage ? (
          <div className="space-y-1">
            <div className="h-2 w-full overflow-hidden rounded-full bg-white">
              <div
                className="h-full bg-[var(--yellow)] transition-all"
                style={{ width: `${Math.round(convertPercent * 100)}%` }}
              />
            </div>
            <p className="text-sm text-[var(--muted)]">{convertMessage}</p>
            {convertDetail ? (
              <p className="text-xs text-[var(--muted)]">{convertDetail}</p>
            ) : null}
          </div>
        ) : null}
        {error ? (
          <p className="rounded-[var(--radius-sm)] bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        ) : null}
      </div>

      <p className="font-display text-lg">Step 2: Your whiteboard photo and names</p>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="space-y-3">
        {image ? (
          <>
            <div
              ref={stageRef}
              className="relative w-full select-none overflow-hidden rounded-[var(--radius-md)] border border-[var(--ink)] bg-black"
              style={{ aspectRatio: `${image.naturalWidth} / ${image.naturalHeight}` }}
            >
              <canvas ref={canvasRef} className="block h-full w-full" />
              {showCorners ? (
                <>
                  <svg
                    className="pointer-events-none absolute inset-0 h-full w-full"
                    viewBox="0 0 1 1"
                    preserveAspectRatio="none"
                  >
                    {activeDoodle ? (
                      <polygon
                        points={doodleOutline(activeDoodle)}
                        fill="none"
                        stroke="#ffffff"
                        strokeWidth={2}
                        strokeDasharray="4 3"
                        vectorEffect="non-scaling-stroke"
                      />
                    ) : null}
                    <polygon
                      points={polygon}
                      fill="none"
                      stroke="#ffd100"
                      strokeWidth={2}
                      strokeDasharray="6 4"
                      vectorEffect="non-scaling-stroke"
                    />
                  </svg>
                  {doodles.map((d) => {
                    const c = boardToPhoto(quad, d.u, d.v);
                    return (
                      <button
                        key={d.id}
                        type="button"
                        aria-label={`Move ${DOODLE_LABELS[d.kind]}`}
                        className={`absolute flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 cursor-move touch-none items-center justify-center rounded-full border-2 text-xs font-bold text-white shadow ${
                          d.id === selectedDoodle
                            ? "border-white bg-[var(--primary)]"
                            : "border-white bg-black/60"
                        }`}
                        style={{ left: `${c.x * 100}%`, top: `${c.y * 100}%` }}
                        onPointerDown={(e) => {
                          dragDoodle.current = d.id;
                          setSelectedDoodle(d.id);
                          e.currentTarget.setPointerCapture(e.pointerId);
                        }}
                        onPointerMove={onDoodleMove}
                        onPointerUp={() => {
                          dragDoodle.current = null;
                        }}
                      >
                        ✥
                      </button>
                    );
                  })}
                  {quad.map((p, i) => (
                    <button
                      key={i}
                      type="button"
                      aria-label={`Board corner ${i + 1}`}
                      className="absolute h-6 w-6 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none rounded-full border-2 border-[var(--ink)] bg-[var(--yellow)] shadow active:cursor-grabbing"
                      style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
                      onPointerDown={(e) => {
                        dragIndex.current = i;
                        e.currentTarget.setPointerCapture(e.pointerId);
                      }}
                      onPointerMove={onHandleMove}
                      onPointerUp={() => {
                        dragIndex.current = null;
                      }}
                    />
                  ))}
                </>
              ) : null}
            </div>
            <p className="text-sm text-[var(--muted)]">
              Drag the four yellow dots onto the corners of the white writing
              area. Keep them inside the frame and away from your fingers.
            </p>
          </>
        ) : (
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="flex h-80 w-full flex-col items-center justify-center gap-3 rounded-[var(--radius-md)] border-2 border-dashed border-[var(--ink)] bg-[var(--panel-soft)] text-center"
          >
            <ImagePlus className="h-10 w-10" />
            <span className="font-display text-xl">
              Upload a photo of you holding a blank whiteboard or paper
            </span>
            <span className="text-sm text-[var(--muted)]">JPG or PNG</span>
          </button>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            onFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>

      <div className="space-y-5">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--ink)] bg-[var(--yellow)] px-3 py-2 text-sm font-semibold"
          >
            <ImagePlus className="h-4 w-4" />
            {image ? "Change photo" : "Upload photo"}
          </button>
          <label className="inline-flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={showCorners}
              onChange={(e) => setShowCorners(e.target.checked)}
            />
            Show corner dots and drawing handles
          </label>
        </div>

        <label className="block text-sm font-semibold">
          Greeting
          <input
            value={greeting}
            onChange={(e) => setGreeting(e.target.value)}
            className="mt-1 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] px-3 py-2 font-normal"
          />
        </label>

        <label className="block text-sm font-semibold">
          First names (one per line or separated by commas)
          <textarea
            value={namesText}
            onChange={(e) => setNamesText(e.target.value)}
            rows={6}
            placeholder={"Type each first name here, for example:\nJim\nJohn\nBob"}
            className="mt-1 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] px-3 py-2 font-normal"
          />
        </label>

        {names.length > 1 ? (
          <div className="flex flex-wrap gap-1.5">
            {names.map((n, i) => (
              <button
                key={`${n}-${i}`}
                type="button"
                onClick={() => setSelected(i)}
                className={`rounded-full border px-3 py-1 text-sm ${
                  i === selected
                    ? "border-[var(--ink)] bg-[var(--ink)] text-white"
                    : "border-[var(--border)] bg-white"
                }`}
              >
                {n}
              </button>
            ))}
          </div>
        ) : null}

        <div className="space-y-2 rounded-[var(--radius-md)] border border-[var(--ink)] bg-[var(--panel-soft)] p-3">
          <div className="space-y-2 border-b border-[var(--border)] pb-3">
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input
                type="checkbox"
                checked={borderOn}
                onChange={(e) => setBorderOn(e.target.checked)}
              />
              Add a Christmas border to the photo
            </label>
            {borderOn ? (
              <label className="block text-xs font-semibold">
                Border size
                <input
                  type="range"
                  min={0.4}
                  max={1.2}
                  step={0.05}
                  value={borderScale}
                  onChange={(e) => setBorderScale(Number(e.target.value))}
                  className="mt-1 w-full"
                />
              </label>
            ) : null}
          </div>
          <p className="text-sm font-semibold">Add a drawing to the board</p>
          <div className="grid grid-cols-2 gap-2">
            {DOODLE_KINDS.map((kind) => (
              <button
                key={kind}
                type="button"
                disabled={!image}
                onClick={() => addDoodle(kind)}
                className="rounded-[var(--radius-md)] border border-[var(--ink)] bg-white px-2 py-2 text-sm font-semibold disabled:opacity-50"
              >
                + {DOODLE_LABELS[kind]}
              </button>
            ))}
          </div>
          {doodles.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {doodles.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setSelectedDoodle(d.id)}
                  className={`rounded-full border px-2.5 py-0.5 text-xs ${
                    d.id === selectedDoodle
                      ? "border-[var(--ink)] bg-[var(--ink)] text-white"
                      : "border-[var(--border)] bg-white"
                  }`}
                >
                  {DOODLE_LABELS[d.kind]}
                </button>
              ))}
            </div>
          ) : (
            <p className="text-xs text-[var(--muted)]">
              Drawings show on every name&apos;s cover. Drag the round handle
              on the photo to move one.
            </p>
          )}
          {activeDoodle ? (
            <div className="space-y-2">
              <label className="block text-xs font-semibold">
                Size
                <input
                  type="range"
                  min={0.12}
                  max={0.9}
                  step={0.02}
                  value={activeDoodle.size}
                  onChange={(e) =>
                    updateDoodle(activeDoodle.id, { size: Number(e.target.value) })
                  }
                  className="mt-1 w-full"
                />
              </label>
              <label className="block text-xs font-semibold">
                Tilt
                <input
                  type="range"
                  min={-45}
                  max={45}
                  step={1}
                  value={activeDoodle.rotation}
                  onChange={(e) =>
                    updateDoodle(activeDoodle.id, { rotation: Number(e.target.value) })
                  }
                  className="mt-1 w-full"
                />
              </label>
              <button
                type="button"
                onClick={() => removeDoodle(activeDoodle.id)}
                className="w-full rounded-[var(--radius-md)] border border-[var(--ink)] bg-white px-3 py-1.5 text-sm font-semibold"
              >
                Remove this drawing
              </button>
            </div>
          ) : null}
        </div>

        <div>
          <p className="text-sm font-semibold">Marker color</p>
          <div className="mt-1 flex gap-2">
            {INK_COLORS.map((c) => (
              <button
                key={c.value}
                type="button"
                aria-label={c.label}
                title={c.label}
                onClick={() => setColor(c.value)}
                className={`h-8 w-8 rounded-full border-2 ${
                  color === c.value ? "border-[var(--ink)] ring-2 ring-[var(--yellow)]" : "border-white"
                }`}
                style={{ background: c.value }}
              />
            ))}
          </div>
        </div>

        <label className="block text-sm font-semibold">
          Writing size
          <input
            type="range"
            min={0.6}
            max={1.3}
            step={0.05}
            value={sizeScale}
            onChange={(e) => setSizeScale(Number(e.target.value))}
            className="mt-1 w-full"
          />
        </label>

        <p className="rounded-[var(--radius-sm)] bg-white/70 p-3 text-sm text-[var(--muted)]">
          When your artwork looks right, you&apos;re done here. Each name&apos;s
          cover is applied automatically as the first frame of that
          person&apos;s video in Step 4.
        </p>
      </div>
      </div>

      <section className="space-y-3 rounded-[var(--radius-md)] border border-[var(--ink)] bg-[var(--panel-soft)] p-4">
        <p className="font-display text-lg">
          Step 3: Play your video and set the sound mix
        </p>
        <p className="text-sm text-[var(--muted)]">
          Press play and listen while you speak. Adjust the music until it stays
          softly behind your voice. What you hear here is what goes into every
          video.
        </p>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div>
            {video ? (
              <div className="relative">
              <video
                ref={playerRef}
                src={video.url}
                controls
                playsInline
                className="w-full rounded-[var(--radius-md)] bg-black"
                style={{
                  aspectRatio: `${video.width} / ${video.height}`,
                  maxHeight: "28rem",
                }}
                onPlay={(e) => {
                  const el = e.currentTarget;
                  setAtStart(false);
                  const endAt = video.durationSeconds - trimEnd;
                  if (el.currentTime < trimStart || el.currentTime >= endAt - 0.1) {
                    el.currentTime = trimStart;
                  }
                  el.volume = voiceVolume;
                  if (el.currentTime - trimStart < 0.5) stopMix();
                  startMix();
                }}
                onTimeUpdate={(e) => {
                  const el = e.currentTarget;
                  if (el.currentTime >= video.durationSeconds - trimEnd - 0.05) {
                    el.pause();
                    el.currentTime = trimStart;
                    stopMix();
                  }
                }}
                onPause={(e) => {
                  pauseMix();
                  setAtStart(e.currentTarget.currentTime <= trimStart + 0.05);
                }}
                onSeeked={(e) =>
                  setAtStart(
                    e.currentTarget.paused &&
                      e.currentTarget.currentTime <= trimStart + 0.05,
                  )
                }
                onEnded={stopMix}
              />
              {atStart && previewCover ? (
                <div className="pointer-events-none absolute inset-x-0 top-0 bottom-12 flex items-center justify-center overflow-hidden rounded-t-[var(--radius-md)] bg-black">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={previewCover}
                    alt="Cover shown at the start of every video"
                    className="max-h-full max-w-full object-contain"
                  />
                  <span className="absolute left-2 top-2 rounded bg-black/70 px-2 py-1 text-xs font-semibold text-white">
                    Cover (first frame of each video)
                  </span>
                </div>
              ) : null}
              </div>
            ) : (
              <div className="flex h-48 items-center justify-center rounded-[var(--radius-md)] border-2 border-dashed border-[var(--border-strong)] bg-white px-4 text-center text-sm text-[var(--muted)]">
                {convertMessage
                  ? "Your video is still converting (see Step 1). Playback appears here when it finishes."
                  : "Upload your video in Step 1 and it will play here."}
              </div>
            )}
            {video ? (
              <div className="mt-3 space-y-2">
                <p className="text-sm font-semibold">Trim your video</p>
                <div className="flex flex-wrap gap-2">
                  {[
                    { label: "Cut Start +1s", title: "Remove 1 second from the beginning", edge: "start" as const, d: 1, off: video.durationSeconds - trimStart - trimEnd <= MIN_KEEP },
                    { label: "Undo Start −1s", title: "Put 1 second back at the beginning", edge: "start" as const, d: -1, off: trimStart <= 0 },
                    { label: "Cut End +1s", title: "Remove 1 second from the end", edge: "end" as const, d: 1, off: video.durationSeconds - trimStart - trimEnd <= MIN_KEEP },
                    { label: "Undo End −1s", title: "Put 1 second back at the end", edge: "end" as const, d: -1, off: trimEnd <= 0 },
                  ].map((b) => (
                    <button
                      key={b.label}
                      type="button"
                      title={b.title}
                      disabled={b.off}
                      onClick={() => nudgeTrim(b.edge, b.d)}
                      className="rounded-[var(--radius-md)] border border-[var(--ink)] bg-white px-2.5 py-1.5 text-xs font-semibold disabled:opacity-40"
                    >
                      {b.label}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-[var(--muted)]">
                  Keeping {keepSeconds.toFixed(1)} s of{" "}
                  {video.durationSeconds.toFixed(1)} s
                  {trimStart > 0 ? ` · cut ${trimStart.toFixed(0)} s from start` : ""}
                  {trimEnd > 0 ? ` · cut ${trimEnd.toFixed(0)} s from end` : ""}
                  . Play it to check; the videos are made with this trim.
                </p>
              </div>
            ) : null}
          </div>
          <div className="space-y-3">
            <label className="block text-sm font-semibold">
              Your Voice Volume: {Math.round(voiceVolume * 100)}%
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={voiceVolume}
                onChange={(e) => setVoiceVolume(Number(e.target.value))}
                className="mt-1 w-full"
                aria-label="Your voice volume"
              />
            </label>
          <div className="space-y-2 rounded-[var(--radius-md)] border border-[var(--border)] bg-white p-2.5">
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input
                type="checkbox"
                checked={musicOn}
                onChange={(e) => {
                  setMusicOn(e.target.checked);
                  if (!e.target.checked) stopSample();
                }}
              />
              <Music2 className="h-4 w-4 text-[var(--primary)]" />
              Add background music
            </label>
            {musicOn ? (
              <>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-bold">{CHRISTMAS_SONG.label} ✓</p>
                    <p className="text-xs text-[var(--muted)]">
                      {CHRISTMAS_SONG.description}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={toggleSample}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border-2 border-[var(--ink)] bg-white px-2.5 py-1.5 text-xs font-bold hover:bg-[var(--panel-soft)]"
                    aria-label={sampling ? "Stop sample" : "Play 30 second sample"}
                  >
                    {sampling ? (
                      <Pause className="h-3.5 w-3.5" />
                    ) : (
                      <Play className="h-3.5 w-3.5 fill-current" />
                    )}
                    {sampling ? "Stop" : "Click Here · 30s"}
                  </button>
                </div>
                <label className="block text-xs font-semibold">
                  Music Volume: {Math.round(musicVolume * 100)}%
                  <input
                    type="range"
                    min={0}
                    max={VIDEO_TEMPLATE.maxMusicVolume}
                    step={0.01}
                    value={Math.min(musicVolume, VIDEO_TEMPLATE.maxMusicVolume)}
                    onChange={(e) =>
                      setMusicVolume(
                        Math.min(VIDEO_TEMPLATE.maxMusicVolume, Number(e.target.value)),
                      )
                    }
                    className="mt-1 w-full"
                    aria-label="Music volume"
                  />
                </label>
                <p className="text-xs text-[var(--muted)]">
                  Starts at {Math.round(VIDEO_TEMPLATE.defaultMusicVolume * 100)}%
                  and tops out at {Math.round(VIDEO_TEMPLATE.maxMusicVolume * 100)}%
                  so your voice stays louder. It fades in and out and repeats
                  if your video is longer than the song.
                </p>
              </>
            ) : null}
          </div>
          </div>
        </div>
      </section>

      <section className="space-y-3 rounded-[var(--radius-md)] border border-[var(--ink)] bg-[var(--panel-soft)] p-4">
        <p className="font-display text-lg">Step 4: Make the videos</p>
        <FolderPicker
          dir={saveDir}
          onPick={() => void pickFolder()}
          onClear={() => setSaveDir(null)}
        />
        {convertMessage ? (
          <p className="text-sm text-[var(--muted)]">
            Waiting for your video to finish converting (see Step 1).
          </p>
        ) : !video ? (
          <p className="text-sm text-[var(--muted)]">
            Upload your thank-you video in Step 1 to enable this.
          </p>
        ) : !image ? (
          <p className="text-sm text-[var(--muted)]">
            Upload your whiteboard photo in Step 2 to enable this.
          </p>
        ) : null}
          <button
            type="button"
            disabled={!image || !video || names.length === 0 || makingVideos || convertMessage !== null}
            onClick={() => void makeAllVideos()}
            className="inline-flex w-full items-center justify-center gap-2 rounded-[var(--radius-md)] border border-[var(--ink)] bg-[var(--primary)] px-3 py-2.5 font-semibold text-white disabled:opacity-50"
          >
            <Clapperboard className="h-4 w-4" />
            Make {names.length || ""} videos
          </button>
          {makingVideos ? (
            <button
              type="button"
              onClick={() => {
                cancelVideos.current = true;
              }}
              className="w-full rounded-[var(--radius-md)] border border-[var(--ink)] bg-white px-3 py-2 text-sm font-semibold"
            >
              Stop after this video
            </button>
          ) : null}
          {videoProgress ? (
            <div className="space-y-1">
              <div className="h-2 w-full overflow-hidden rounded-full bg-white">
                <div
                  className="h-full bg-[var(--primary)] transition-all"
                  style={{ width: `${Math.round(videoPercent * 100)}%` }}
                />
              </div>
              <p className="text-sm text-[var(--muted)]">{videoProgress}</p>
            </div>
          ) : null}
          {!saveDir ? <FileList files={madeVideos} /> : null}
      </section>

      <section className="space-y-3 rounded-[var(--radius-md)] border border-[var(--ink)] bg-white p-4">
        <p className="font-display text-lg">Thumbnails only (JPEG)</p>
        <p className="text-sm text-[var(--muted)]">
          Just need the personalized whiteboard pictures and no videos? Use the
          photo, names and drawings from Step 2 and download the finished
          thumbnails as JPEG files. You don&apos;t need a video for this.
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!image || !activeName || thumbBusy}
            onClick={() => void downloadThumbnails("current")}
            className="inline-flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--ink)] bg-white px-3 py-2 text-sm font-semibold disabled:opacity-50"
          >
            <ImagePlus className="h-4 w-4" />
            {activeName ? `Download “${activeName}” (JPEG)` : "Download one (JPEG)"}
          </button>
          <button
            type="button"
            disabled={!image || names.length === 0 || thumbBusy}
            onClick={() => void downloadThumbnails("all")}
            className="inline-flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--ink)] bg-[var(--yellow)] px-3 py-2 text-sm font-semibold disabled:opacity-50"
          >
            <ImagePlus className="h-4 w-4" />
            {names.length > 1
              ? `Make all ${names.length} thumbnails (JPEG)`
              : "Download thumbnail (JPEG)"}
          </button>
        </div>
        {!image ? (
          <p className="text-sm text-[var(--muted)]">
            Upload your whiteboard photo in Step 2 first.
          </p>
        ) : names.length === 0 ? (
          <p className="text-sm text-[var(--muted)]">
            Type at least one first name in Step 2.
          </p>
        ) : null}
        <FolderPicker
          dir={saveDir}
          onPick={() => void pickFolder()}
          onClear={() => setSaveDir(null)}
        />
        {thumbStatus ? (
          <p className="text-sm text-[var(--muted)]">{thumbStatus}</p>
        ) : null}
        {!saveDir && madeThumbs.length > 1 ? <FileList files={madeThumbs} /> : null}
      </section>
    </div>
  );
}
