// Minimal local typing of the parts of ffmpeg.wasm we use. (Importing the
// package's own types pulls in a conflicting "webworker" lib.)
type FFmpeg = {
  load(config: {
    classWorkerURL: string;
    coreURL: string;
    wasmURL: string;
  }): Promise<boolean>;
  on(event: "progress", cb: (e: { progress: number; time: number }) => void): void;
  off(event: "progress", cb: (e: { progress: number; time: number }) => void): void;
  writeFile(path: string, data: Uint8Array): Promise<boolean>;
  readFile(path: string): Promise<Uint8Array | string>;
  deleteFile(path: string): Promise<boolean>;
  exec(args: string[]): Promise<number>;
};

/**
 * Converts any video the browser can't decode (typically iPhone HEVC .MOV)
 * into a standard H.264 MP4, entirely in the browser using ffmpeg.wasm.
 * The ffmpeg files are served from /ffmpeg (copied by scripts/copy-ffmpeg.mjs).
 */

let ffmpegPromise: Promise<FFmpeg> | null = null;

async function getFFmpeg(): Promise<FFmpeg> {
  if (!ffmpegPromise) {
    ffmpegPromise = (async () => {
      const moduleUrl = `${window.location.origin}/ffmpeg/ffmpeg/index.js`;
      const mod = (await import(
        /* webpackIgnore: true */ /* turbopackIgnore: true */ moduleUrl
      )) as { FFmpeg: new () => FFmpeg };
      const ffmpeg = new mod.FFmpeg();
      const origin = window.location.origin;
      await ffmpeg.load({
        classWorkerURL: `${origin}/ffmpeg/ffmpeg/worker.js`,
        coreURL: `${origin}/ffmpeg/core/ffmpeg-core.js`,
        wasmURL: `${origin}/ffmpeg/core/ffmpeg-core.wasm`,
      });
      return ffmpeg;
    })().catch((e) => {
      ffmpegPromise = null;
      throw e;
    });
  }
  return ffmpegPromise;
}

export type ConvertProgress = { fraction: number; message: string };

export async function convertToH264Mp4(
  file: File,
  onProgress: (p: ConvertProgress) => void,
): Promise<File> {
  onProgress({ fraction: 0, message: "Loading the video converter…" });
  const ffmpeg = await getFFmpeg();

  const handler = ({ progress }: { progress: number }) => {
    const f = Math.min(0.99, Math.max(0, progress));
    onProgress({
      fraction: f,
      message: `Converting your video… ${Math.round(f * 100)}%`,
    });
  };
  ffmpeg.on("progress", handler);

  const inName = "input-video";
  const outName = "output.mp4";
  try {
    onProgress({ fraction: 0, message: "Converting your video… 0%" });
    await ffmpeg.writeFile(inName, new Uint8Array(await file.arrayBuffer()));
    const code = await ffmpeg.exec([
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
      "-c:a",
      "aac",
      "-b:a",
      "128k",
      "-movflags",
      "+faststart",
      outName,
    ]);
    if (code !== 0) throw new Error("The converter could not read that video.");
    const data = (await ffmpeg.readFile(outName)) as Uint8Array;
    const copy = new Uint8Array(data.byteLength);
    copy.set(data);
    const base = file.name.replace(/\.[^.]+$/, "") || "video";
    return new File([copy], `${base}.mp4`, { type: "video/mp4" });
  } finally {
    ffmpeg.off("progress", handler);
    try {
      await ffmpeg.deleteFile(inName);
    } catch {}
    try {
      await ffmpeg.deleteFile(outName);
    } catch {}
  }
}
