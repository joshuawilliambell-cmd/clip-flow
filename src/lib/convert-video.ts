// Minimal local typing of the parts of ffmpeg.wasm we use. (Importing the
// package's own types pulls in a conflicting "webworker" lib.)
type FFmpeg = {
  load(config: {
    classWorkerURL: string;
    coreURL: string;
    wasmURL: string;
    workerURL?: string;
  }): Promise<boolean>;
  on(event: "progress", cb: (e: { progress: number; time: number }) => void): void;
  off(event: "progress", cb: (e: { progress: number; time: number }) => void): void;
  on(event: "log", cb: (e: { type: string; message: string }) => void): void;
  off(event: "log", cb: (e: { type: string; message: string }) => void): void;
  writeFile(path: string, data: Uint8Array): Promise<boolean>;
  readFile(path: string): Promise<Uint8Array | string>;
  deleteFile(path: string): Promise<boolean>;
  exec(args: string[]): Promise<number>;
  terminate(): void;
};

/**
 * Converts any video the browser can't decode (typically iPhone HEVC .MOV)
 * into a standard H.264 MP4, entirely in the browser using ffmpeg.wasm.
 * The ffmpeg files are served from /ffmpeg (copied by scripts/copy-ffmpeg.mjs).
 *
 * Two converters: "fast" (multi-threaded, needs cross-origin isolation) and
 * "compatible" (single-threaded). If the fast one makes no progress for a
 * while, we stop it and rerun with the compatible one.
 */

export type ConvertMode = "fast" | "compatible";

const LOAD_TIMEOUT_MS = 45_000;
/** Fast mode must report progress within this long or we fall back. */
const STALL_TIMEOUT_MS = 30_000;

const instances: Partial<Record<ConvertMode, Promise<FFmpeg>>> = {};

async function getFFmpeg(mode: ConvertMode): Promise<FFmpeg> {
  const existing = instances[mode];
  if (existing) return existing;
  const created = (async () => {
    const origin = window.location.origin;
    const moduleUrl = `${origin}/ffmpeg/ffmpeg/index.js`;
    const mod = (await import(
      /* webpackIgnore: true */ /* turbopackIgnore: true */ moduleUrl
    )) as { FFmpeg: new () => FFmpeg };
    const ffmpeg = new mod.FFmpeg();
    await ffmpeg.load(
      mode === "fast"
        ? {
            classWorkerURL: `${origin}/ffmpeg/ffmpeg/worker.js`,
            coreURL: `${origin}/ffmpeg/core-mt/ffmpeg-core.js`,
            wasmURL: `${origin}/ffmpeg/core-mt/ffmpeg-core.wasm`,
            workerURL: `${origin}/ffmpeg/core-mt/ffmpeg-core.worker.js`,
          }
        : {
            classWorkerURL: `${origin}/ffmpeg/ffmpeg/worker.js`,
            coreURL: `${origin}/ffmpeg/core/ffmpeg-core.js`,
            wasmURL: `${origin}/ffmpeg/core/ffmpeg-core.wasm`,
          },
    );
    return ffmpeg;
  })();
  instances[mode] = created;
  created.catch(() => {
    delete instances[mode];
  });
  return created;
}

function discard(mode: ConvertMode) {
  const p = instances[mode];
  delete instances[mode];
  void p?.then((f) => f.terminate()).catch(() => undefined);
}

export type ConvertProgress = {
  fraction: number;
  message: string;
  /** Live technical detail (input format, frames done, speed). */
  detail?: string;
};

export type ConvertResult = {
  file: File;
  seconds: number;
  mode: ConvertMode;
  /** True when the fast converter stalled and the compatible one finished. */
  fellBack: boolean;
};

class StallError extends Error {}

async function runOnce(
  mode: ConvertMode,
  file: File,
  onProgress: (p: ConvertProgress) => void,
  startedAt: number,
): Promise<File> {
  onProgress({ fraction: 0, message: "Loading the video converter…" });
  const ffmpeg = await Promise.race([
    getFFmpeg(mode),
    new Promise<never>((_, reject) =>
      window.setTimeout(
        () => reject(new StallError("converter did not load")),
        LOAD_TIMEOUT_MS,
      ),
    ),
  ]);

  let lastProgressAt = Date.now();
  let gotProgress = false;
  const handler = ({ progress }: { progress: number }) => {
    gotProgress = true;
    lastProgressAt = Date.now();
    const f = Math.min(0.99, Math.max(0, progress));
    const elapsed = (Date.now() - startedAt) / 1000;
    let eta = "";
    if (f > 0.05 && elapsed > 5) {
      const left = Math.max(1, Math.round((elapsed / f) * (1 - f)));
      eta =
        left >= 90
          ? ` · about ${Math.round(left / 60)} min left`
          : ` · about ${left} sec left`;
    }
    lastFraction = f;
    lastMessage = `Converting your video… ${Math.round(f * 100)}%${eta}`;
    render();
  };
  ffmpeg.on("progress", handler);

  // Live detail so the user (and we) can tell "slow" from "stuck".
  let inputInfo = "";
  let framesInfo = "";
  const modeLabel = mode === "fast" ? "fast mode" : "compatibility mode";
  const render = () => {
    const secs = Math.round((Date.now() - startedAt) / 1000);
    onProgress({
      fraction: lastFraction,
      message: lastMessage,
      detail: [inputInfo, framesInfo, `${modeLabel}`, `${secs} s elapsed`]
        .filter(Boolean)
        .join(" · "),
    });
  };
  let lastFraction = 0;
  let lastMessage = "Converting your video… 0%";
  const logHandler = ({ message }: { message: string }) => {
    if (/Stream #0:\d.*Video:/.test(message) && !inputInfo) {
      const codec = message.match(/Video: (\w+)/)?.[1];
      const size = message.match(/\b(\d{3,5}x\d{3,5})\b/)?.[1];
      const fps = message.match(/([\d.]+) fps/)?.[1];
      inputInfo = [codec, size, fps ? `${fps} fps` : ""].filter(Boolean).join(" ");
    }
    const stats = message.match(/frame=\s*(\d+)\s+fps=\s*([\d.]+)/);
    if (stats) framesInfo = `${stats[1]} frames done, ${stats[2]} fps`;
  };
  ffmpeg.on("log", logHandler);
  const heartbeat = window.setInterval(render, 1000);

  const inName = "input-video";
  const outName = "output.mp4";
  let watchdog: number | undefined;
  try {
    onProgress({ fraction: 0, message: "Preparing your video… 0%" });
    await ffmpeg.writeFile(inName, new Uint8Array(await file.arrayBuffer()));
    onProgress({ fraction: 0, message: "Converting your video… 0%" });
    lastProgressAt = Date.now();

    const stalled =
      mode === "fast"
        ? new Promise<never>((_, reject) => {
            watchdog = window.setInterval(() => {
              if (Date.now() - lastProgressAt > STALL_TIMEOUT_MS) {
                reject(
                  new StallError(
                    gotProgress ? "conversion stalled" : "conversion never started",
                  ),
                );
              }
            }, 2000);
          })
        : null;

    const exec = ffmpeg.exec([
      // Skipping the in-loop filter on non-reference frames speeds up decoding
      // of big HEVC clips with no visible difference.
      "-skip_loop_filter",
      "noref",
      "-i",
      inName,
      "-vf",
      "scale=-2:'min(1080,ih)',fps=30",
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-crf",
      "23",
      "-pix_fmt",
      "yuv420p",
      // iPhone audio is already AAC: copy it (re-encoding AAC hangs in the wasm build).
      "-c:a",
      "copy",
      "-movflags",
      "+faststart",
      outName,
    ]);
    const code = await (stalled ? Promise.race([exec, stalled]) : exec);
    if (code !== 0) throw new Error("The converter could not read that video.");

    const data = (await ffmpeg.readFile(outName)) as Uint8Array;
    const copy = new Uint8Array(data.byteLength);
    copy.set(data);
    const base = file.name.replace(/\.[^.]+$/, "") || "video";
    return new File([copy], `${base}.mp4`, { type: "video/mp4" });
  } finally {
    if (watchdog !== undefined) window.clearInterval(watchdog);
    window.clearInterval(heartbeat);
    ffmpeg.off("progress", handler);
    ffmpeg.off("log", logHandler);
    try {
      await ffmpeg.deleteFile(inName);
    } catch {}
    try {
      await ffmpeg.deleteFile(outName);
    } catch {}
  }
}

export async function convertToH264Mp4(
  file: File,
  onProgress: (p: ConvertProgress) => void,
): Promise<ConvertResult> {
  const startedAt = Date.now();
  const canUseFast =
    typeof window !== "undefined" &&
    window.crossOriginIsolated &&
    typeof SharedArrayBuffer !== "undefined" &&
    !new URLSearchParams(window.location.search).has("singlethread");

  if (canUseFast) {
    try {
      const out = await runOnce("fast", file, onProgress, startedAt);
      return {
        file: out,
        seconds: (Date.now() - startedAt) / 1000,
        mode: "fast",
        fellBack: false,
      };
    } catch (e) {
      if (!(e instanceof StallError)) throw e;
      // The fast converter hung: stop it and use the compatible one.
      discard("fast");
      onProgress({
        fraction: 0,
        message:
          "The fast converter didn't start on this computer. Switching to compatibility mode (slower)…",
      });
    }
  }

  const retryStart = Date.now();
  const out = await runOnce("compatible", file, onProgress, retryStart);
  return {
    file: out,
    seconds: (Date.now() - startedAt) / 1000,
    mode: "compatible",
    fellBack: canUseFast,
  };
}
