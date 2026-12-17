"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Permanent_Marker } from "next/font/google";
import { Clapperboard, Download, ImagePlus, Music2, Pause, Play } from "lucide-react";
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
import { createZip } from "@/lib/zip";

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
      const ok =
        el.videoWidth > 0 && el.videoHeight > 0 && Number.isFinite(el.duration);
      resolve(
        ok
          ? { duration: el.duration, width: el.videoWidth, height: el.videoHeight }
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
const EXPORT_MAX = 3000;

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

export function WhiteboardCovers() {
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [quad, setQuad] = useState<Quad>(DEFAULT_QUAD);
  const [namesText, setNamesText] = useState("Jim\nJohn\nBob");
  const [selected, setSelected] = useState(0);
  const [greeting, setGreeting] = useState("Merry Christmas");
  const [color, setColor] = useState(INK_COLORS.find((c) => c.label === "Green")!.value);
  const [sizeScale, setSizeScale] = useState(1);
  const [format, setFormat] = useState<"png" | "jpg">("png");
  const [showCorners, setShowCorners] = useState(true);
  const [fontReady, setFontReady] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [video, setVideo] = useState<ThankYouVideo | null>(null);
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
          options(activeName),
          PREVIEW_MAX,
        );
        canvas.width = out.width;
        canvas.height = out.height;
        canvas.getContext("2d")?.drawImage(out, 0, 0);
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

  const mime = format === "png" ? "image/png" : "image/jpeg";

  async function downloadOne() {
    if (!image || !activeName) return;
    setBusy("Preparing image…");
    try {
      const out = renderWhiteboardCover(image, quad, options(activeName), EXPORT_MAX);
      const blob = await canvasToBlob(out, mime, 0.92);
      downloadBlob(blob, `${safeFileName(activeName)}.${format}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Download failed.");
    } finally {
      setBusy(null);
    }
  }

  async function downloadAll() {
    if (!image || names.length === 0) return;
    try {
      const entries = [];
      const used = new Set<string>();
      for (let i = 0; i < names.length; i++) {
        setBusy(`Creating ${i + 1} of ${names.length}…`);
        await new Promise((r) => window.setTimeout(r, 20));
        const out = renderWhiteboardCover(image, quad, options(names[i]), EXPORT_MAX);
        const blob = await canvasToBlob(out, mime, 0.92);
        let base = safeFileName(names[i]);
        while (used.has(base.toLowerCase())) base += "-2";
        used.add(base.toLowerCase());
        entries.push({
          name: `${base}.${format}`,
          data: new Uint8Array(await blob.arrayBuffer()),
        });
      }
      downloadBlob(createZip(entries), "thank-you-covers.zip");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Download failed.");
    } finally {
      setBusy(null);
    }
  }

  async function onVideoFile(file: File | undefined) {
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
    let info = await probeVideo(url);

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
        info = await probeVideo(url);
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
    const entries: { name: string; data: Uint8Array }[] = [];
    const used = new Set<string>();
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
              trimStartSeconds: 0,
              durationInSeconds: video.durationSeconds,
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
          entries.push({
            name: `${base}.mp4`,
            data: new Uint8Array(await blob.arrayBuffer()),
          });
        } finally {
          URL.revokeObjectURL(coverUrl);
        }
      }
      if (entries.length > 0) {
        setVideoProgress("Packaging ZIP…");
        downloadBlob(createZip(entries), "thank-you-videos.zip");
        setVideoProgress(
          cancelVideos.current
            ? `Stopped — downloaded ${entries.length} finished video(s).`
            : `Done — ${entries.length} videos downloaded.`,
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
      <div className="space-y-2 rounded-[var(--radius-md)] border border-[var(--ink)] bg-[var(--panel-soft)] p-4">
        <p className="font-display text-lg">Step 1: Your thank-you video</p>
        <p className="text-sm text-[var(--muted)]">
          Start here. Upload the video you&apos;ll reuse for every person. iPhone
          videos are converted automatically in the background (this can take a
          minute or two), so you can keep working on the photo below while it
          runs. Keep this page open.
        </p>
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

        <div className="flex items-center gap-3 text-sm font-semibold">
          File type
          <select
            value={format}
            onChange={(e) => setFormat(e.target.value as "png" | "jpg")}
            className="rounded-[var(--radius-sm)] border border-[var(--border-strong)] px-2 py-1 font-normal"
          >
            <option value="png">PNG</option>
            <option value="jpg">JPG (smaller)</option>
          </select>
        </div>

        <div className="space-y-2">
          <button
            type="button"
            disabled={!image || !activeName || busy !== null}
            onClick={() => void downloadOne()}
            className="inline-flex w-full items-center justify-center gap-2 rounded-[var(--radius-md)] border border-[var(--ink)] bg-[var(--primary)] px-3 py-2.5 font-semibold text-white disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            Cover image only: {activeName ? `“${activeName}”` : "download"}
          </button>
          <button
            type="button"
            disabled={!image || names.length === 0 || busy !== null}
            onClick={() => void downloadAll()}
            className="inline-flex w-full items-center justify-center gap-2 rounded-[var(--radius-md)] border border-[var(--ink)] bg-white px-3 py-2.5 font-semibold disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            All {names.length || ""} cover images (ZIP)
          </button>
          {busy ? <p className="text-sm text-[var(--muted)]">{busy}</p> : null}
        </div>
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
                  e.currentTarget.volume = voiceVolume;
                  if (e.currentTarget.currentTime < 0.5) stopMix();
                  startMix();
                }}
                onPause={pauseMix}
                onEnded={stopMix}
              />
            ) : (
              <div className="flex h-48 items-center justify-center rounded-[var(--radius-md)] border-2 border-dashed border-[var(--border-strong)] bg-white px-4 text-center text-sm text-[var(--muted)]">
                {convertMessage
                  ? "Your video is still converting (see Step 1). Playback appears here when it finishes."
                  : "Upload your video in Step 1 and it will play here."}
              </div>
            )}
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
            disabled={!image || !video || names.length === 0 || makingVideos || busy !== null || convertMessage !== null}
            onClick={() => void makeAllVideos()}
            className="inline-flex w-full items-center justify-center gap-2 rounded-[var(--radius-md)] border border-[var(--ink)] bg-[var(--primary)] px-3 py-2.5 font-semibold text-white disabled:opacity-50"
          >
            <Clapperboard className="h-4 w-4" />
            Make {names.length || ""} videos (ZIP)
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
      </section>
    </div>
  );
}
