/**
 * Renders "dry-erase marker" writing onto a whiteboard (or blank paper) in a
 * photo. The user marks the four corners of the writing surface; the text is
 * drawn flat, warped with a perspective transform to match the board's angle,
 * then multiplied onto the photo so board glare and shading show through.
 */

import { drawDoodle, type Doodle } from "@/lib/whiteboard-doodles";

export type Point = { x: number; y: number };

/** Corner order: top-left, top-right, bottom-right, bottom-left (normalized 0..1). */
export type Quad = [Point, Point, Point, Point];

export type WhiteboardOptions = {
  greeting: string;
  name: string;
  color: string;
  /** Text size multiplier, 1 = default. */
  sizeScale: number;
  fontFamily: string;
  doodles: Doodle[];
  /** Optional decorative frame drawn over the whole photo. */
  border: { img: HTMLImageElement; scale: number } | null;
};

export const DEFAULT_QUAD: Quad = [
  { x: 0.365, y: 0.535 },
  { x: 0.698, y: 0.475 },
  { x: 0.739, y: 0.823 },
  { x: 0.393, y: 0.89 },
];

function hashSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function dist(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Draws the greeting + name as flat marker handwriting on a W×H canvas. */
function drawFlatInk(
  W: number,
  H: number,
  opts: WhiteboardOptions,
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  const rand = mulberry32(hashSeed(`${opts.greeting}|${opts.name}`));
  const lines = [
    { text: opts.greeting.trim(), y: 0.34, weight: 1, tilt: -0.025 },
    { text: opts.name.trim(), y: 0.69, weight: 1.12, tilt: 0.02 },
  ].filter((l) => l.text.length > 0);
  if (lines.length === 1) lines[0].y = 0.5;

  const maxWidth = W * 0.84;

  for (const line of lines) {
    let px = H * 0.27 * line.weight * opts.sizeScale;
    ctx.font = `${px}px ${opts.fontFamily}`;
    const measured = ctx.measureText(line.text).width;
    if (measured > maxWidth) {
      px *= maxWidth / measured;
      ctx.font = `${px}px ${opts.fontFamily}`;
    }

    const chars = [...line.text];
    const widths = chars.map((c) => ctx.measureText(c).width);
    const total = widths.reduce((s, w) => s + w, 0);

    ctx.save();
    ctx.translate(W / 2, H * line.y);
    ctx.rotate(line.tilt + (rand() - 0.5) * 0.015);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.strokeStyle = opts.color;
    ctx.fillStyle = opts.color;

    let cursor = -total / 2;
    for (let i = 0; i < chars.length; i++) {
      const w = widths[i];
      if (chars[i] !== " ") {
        ctx.save();
        ctx.translate(
          cursor + w / 2,
          (rand() - 0.5) * px * 0.07,
        );
        ctx.rotate((rand() - 0.5) * 0.09);
        rand();
        ctx.lineWidth = px * (0.022 + rand() * 0.01);
        ctx.strokeText(chars[i], 0, 0);
        ctx.fillText(chars[i], 0, 0);
        ctx.restore();
      }
      cursor += w;
    }
    ctx.restore();
  }

  for (const doodle of opts.doodles) drawDoodle(ctx, doodle, W, H);

  // Marker ink is slightly soft where it meets the glossy surface.
  const soft = document.createElement("canvas");
  soft.width = W;
  soft.height = H;
  const sctx = soft.getContext("2d");
  if (sctx) {
    sctx.filter = `blur(${Math.max(0.4, W / 2400)}px)`;
    sctx.drawImage(canvas, 0, 0);
    return soft;
  }
  return canvas;
}

/** Heckbert unit-square → quad projective mapping (3×3 coefficients). */
function homography(q: [Point, Point, Point, Point]) {
  const [p0, p1, p2, p3] = q;
  const dx1 = p1.x - p2.x;
  const dx2 = p3.x - p2.x;
  const dx3 = p0.x - p1.x + p2.x - p3.x;
  const dy1 = p1.y - p2.y;
  const dy2 = p3.y - p2.y;
  const dy3 = p0.y - p1.y + p2.y - p3.y;
  let g = 0;
  let h = 0;
  if (Math.abs(dx3) > 1e-9 || Math.abs(dy3) > 1e-9) {
    const den = dx1 * dy2 - dx2 * dy1;
    g = (dx3 * dy2 - dx2 * dy3) / den;
    h = (dx1 * dy3 - dx3 * dy1) / den;
  }
  return {
    a: p1.x - p0.x + g * p1.x,
    b: p3.x - p0.x + h * p3.x,
    c: p0.x,
    d: p1.y - p0.y + g * p1.y,
    e: p3.y - p0.y + h * p3.y,
    f: p0.y,
    g,
    h,
  };
}

function makeProjection(q: [Point, Point, Point, Point]) {
  const { a, b, c, d, e, f, g, h } = homography(q);
  return (u: number, v: number): Point => {
    const w = g * u + h * v + 1;
    return { x: (a * u + b * v + c) / w, y: (d * u + e * v + f) / w };
  };
}

/** Board position (0..1) → photo position, in the same units as the quad. */
export function boardToPhoto(quad: Quad, u: number, v: number): Point {
  return makeProjection(quad)(u, v);
}

/** Photo position → board position (0..1). Works in normalized photo units. */
export function photoToBoard(quad: Quad, x: number, y: number): Point {
  const { a, b, c, d, e, f, g, h } = homography(quad);
  // Invert [[a,b,c],[d,e,f],[g,h,1]] with the adjugate.
  const A = e - f * h;
  const B = c * h - b;
  const C = b * f - c * e;
  const D = f * g - d;
  const E = a - c * g;
  const F = c * d - a * f;
  const G = d * h - e * g;
  const H = b * g - a * h;
  const I = a * e - b * d;
  const u = A * x + B * y + C;
  const v = D * x + E * y + F;
  const w = G * x + H * y + I;
  return { x: u / w, y: v / w };
}

/** Width ÷ height of the flat board (so doodle size maps to the photo correctly). */
export function boardAspect(quad: Quad, imgW: number, imgH: number): number {
  const px = quad.map((p) => ({ x: p.x * imgW, y: p.y * imgH }));
  const w = (dist(px[0], px[1]) + dist(px[3], px[2])) / 2;
  const h = (dist(px[0], px[3]) + dist(px[1], px[2])) / 2;
  return w / Math.max(h, 1);
}

function drawTriangle(
  ctx: CanvasRenderingContext2D,
  src: HTMLCanvasElement,
  s: [Point, Point, Point],
  d: [Point, Point, Point],
) {
  const det =
    (s[1].x - s[0].x) * (s[2].y - s[0].y) -
    (s[2].x - s[0].x) * (s[1].y - s[0].y);
  if (Math.abs(det) < 1e-9) return;
  const a =
    ((d[1].x - d[0].x) * (s[2].y - s[0].y) -
      (d[2].x - d[0].x) * (s[1].y - s[0].y)) /
    det;
  const c =
    ((d[2].x - d[0].x) * (s[1].x - s[0].x) -
      (d[1].x - d[0].x) * (s[2].x - s[0].x)) /
    det;
  const b =
    ((d[1].y - d[0].y) * (s[2].y - s[0].y) -
      (d[2].y - d[0].y) * (s[1].y - s[0].y)) /
    det;
  const dd =
    ((d[2].y - d[0].y) * (s[1].x - s[0].x) -
      (d[1].y - d[0].y) * (s[2].x - s[0].x)) /
    det;
  const e = d[0].x - a * s[0].x - c * s[0].y;
  const f = d[0].y - b * s[0].x - dd * s[0].y;

  // Grow the clip slightly so neighbouring triangles overlap (no hairline seams).
  const cx = (d[0].x + d[1].x + d[2].x) / 3;
  const cy = (d[0].y + d[1].y + d[2].y) / 3;
  const grow = d.map((p) => {
    const dx = p.x - cx;
    const dy = p.y - cy;
    const len = Math.hypot(dx, dy) || 1;
    return { x: p.x + (dx / len) * 0.8, y: p.y + (dy / len) * 0.8 };
  });

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(grow[0].x, grow[0].y);
  ctx.lineTo(grow[1].x, grow[1].y);
  ctx.lineTo(grow[2].x, grow[2].y);
  ctx.closePath();
  ctx.clip();
  ctx.setTransform(a, b, c, dd, e, f);
  ctx.drawImage(src, 0, 0);
  ctx.restore();
}

function warpInto(
  ctx: CanvasRenderingContext2D,
  src: HTMLCanvasElement,
  quadPx: Quad,
) {
  const project = makeProjection(quadPx);
  const N = 28;
  const pts: Point[][] = [];
  for (let j = 0; j <= N; j++) {
    const row: Point[] = [];
    for (let i = 0; i <= N; i++) row.push(project(i / N, j / N));
    pts.push(row);
  }
  const cw = src.width / N;
  const ch = src.height / N;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const s00 = { x: i * cw, y: j * ch };
      const s10 = { x: (i + 1) * cw, y: j * ch };
      const s01 = { x: i * cw, y: (j + 1) * ch };
      const s11 = { x: (i + 1) * cw, y: (j + 1) * ch };
      drawTriangle(ctx, src, [s00, s10, s01], [pts[j][i], pts[j][i + 1], pts[j + 1][i]]);
      drawTriangle(
        ctx,
        src,
        [s10, s11, s01],
        [pts[j][i + 1], pts[j + 1][i + 1], pts[j + 1][i]],
      );
    }
  }
}

/**
 * Draws a decorative frame (transparent middle) over the whole photo.
 * The frame is turned to match portrait/landscape, then 9-sliced so the
 * corner ornaments keep their proportions on any photo shape.
 */
function drawBorder(
  ctx: CanvasRenderingContext2D,
  border: { img: HTMLImageElement; scale: number },
  W: number,
  H: number,
) {
  const img = border.img;
  let src: CanvasImageSource = img;
  let sw = img.naturalWidth;
  let sh = img.naturalHeight;
  const photoPortrait = H > W;
  const borderPortrait = sh > sw;
  if (photoPortrait !== borderPortrait) {
    const turned = document.createElement("canvas");
    turned.width = sh;
    turned.height = sw;
    const tctx = turned.getContext("2d");
    if (tctx) {
      tctx.translate(sh, 0);
      tctx.rotate(Math.PI / 2);
      tctx.drawImage(img, 0, 0);
      src = turned;
      [sw, sh] = [sh, sw];
    }
  }

  const cutX = sw * 0.2;
  const cutY = sh * 0.2;
  // Uniform scale so the frame fits the photo; slider makes it thicker/thinner.
  let k = Math.min(W / sw, H / sh) * border.scale;
  k = Math.min(k, W / (2 * cutX), H / (2 * cutY));
  const dx = cutX * k;
  const dy = cutY * k;

  const sx = [0, cutX, sw - cutX, sw];
  const sy = [0, cutY, sh - cutY, sh];
  const tx = [0, dx, W - dx, W];
  const ty = [0, dy, H - dy, H];
  for (let j = 0; j < 3; j++) {
    for (let i = 0; i < 3; i++) {
      if (i === 1 && j === 1) continue; // transparent middle
      ctx.drawImage(
        src,
        sx[i], sy[j], sx[i + 1] - sx[i], sy[j + 1] - sy[j],
        tx[i], ty[j], tx[i + 1] - tx[i], ty[j + 1] - ty[j],
      );
    }
  }
}

export function renderWhiteboardCover(
  img: HTMLImageElement,
  quad: Quad,
  opts: WhiteboardOptions,
  maxDim: number,
): HTMLCanvasElement {
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const W = Math.max(1, Math.round(img.naturalWidth * scale));
  const H = Math.max(1, Math.round(img.naturalHeight * scale));

  const out = document.createElement("canvas");
  out.width = W;
  out.height = H;
  const ctx = out.getContext("2d");
  if (!ctx) return out;
  ctx.drawImage(img, 0, 0, W, H);

  const quadPx = quad.map((p) => ({ x: p.x * W, y: p.y * H })) as Quad;
  const flatW = (dist(quadPx[0], quadPx[1]) + dist(quadPx[3], quadPx[2])) / 2;
  const flatH = (dist(quadPx[0], quadPx[3]) + dist(quadPx[1], quadPx[2])) / 2;
  const k = Math.min(2, 1600 / Math.max(flatW, flatH, 1));
  const ink = drawFlatInk(
    Math.max(32, Math.round(flatW * k)),
    Math.max(32, Math.round(flatH * k)),
    opts,
  );

  const overlay = document.createElement("canvas");
  overlay.width = W;
  overlay.height = H;
  const octx = overlay.getContext("2d");
  if (!octx) return out;
  warpInto(octx, ink, quadPx);

  // Multiply: ink darkens the white board but keeps its glare and shading.
  ctx.save();
  ctx.globalCompositeOperation = "multiply";
  ctx.globalAlpha = 0.95;
  ctx.drawImage(overlay, 0, 0);
  ctx.restore();

  if (opts.border) drawBorder(ctx, opts.border, W, H);
  return out;
}
