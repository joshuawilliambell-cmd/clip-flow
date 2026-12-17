// Copies the in-browser ffmpeg files into public/ffmpeg so they are served
// from our own site (used to convert iPhone HEVC videos to H.264 MP4).
// Runs automatically before `dev` and `build`; output is gitignored.
import { cpSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const nm = join(root, "node_modules", "@ffmpeg");
const out = join(root, "public", "ffmpeg");

const jobs = [
  [join(nm, "ffmpeg", "dist", "esm"), join(out, "ffmpeg")],
  [join(nm, "util", "dist", "esm"), join(out, "util")],
  [join(nm, "core", "dist", "esm"), join(out, "core")],
  [join(nm, "core-mt", "dist", "esm"), join(out, "core-mt")],
];

for (const [from, to] of jobs) {
  if (!existsSync(from)) {
    console.warn(`[copy-ffmpeg] missing ${from} - run npm install`);
    process.exit(0);
  }
  mkdirSync(to, { recursive: true });
  cpSync(from, to, {
    recursive: true,
    // Skip type files: they would be picked up by the TypeScript project.
    filter: (src) => !/\.d\.(m?ts)$/.test(src),
  });
}
console.log("[copy-ffmpeg] copied ffmpeg files to public/ffmpeg");
