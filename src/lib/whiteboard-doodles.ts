/**
 * Hand-drawn dry-erase style doodles. Each is designed in a 100×100 box
 * (centre 50,50, y down) and drawn with slightly wobbly marker strokes.
 */

export type DoodleKind = "tree" | "snowman" | "santa" | "cane";

export type Doodle = {
  id: string;
  kind: DoodleKind;
  /** Centre on the board, 0..1 across (u) and down (v). */
  u: number;
  v: number;
  /** Height as a fraction of the board height. */
  size: number;
  /** Degrees, clockwise. */
  rotation: number;
};

export const DOODLE_LABELS: Record<DoodleKind, string> = {
  tree: "Christmas tree",
  snowman: "Snowman",
  santa: "Santa Claus",
  cane: "Candy cane",
};

export const DOODLE_KINDS: DoodleKind[] = ["tree", "snowman", "santa", "cane"];

const COLORS = {
  green: "#1f8a3b",
  brown: "#7a4a1d",
  red: "#c4161c",
  yellow: "#e8a900",
  blue: "#2a56c6",
  black: "#222222",
  orange: "#e8650a",
  pink: "#d9606a",
};

type Rand = () => number;
type Pt = [number, number];

function hashSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): Rand {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class Pen {
  constructor(
    private ctx: CanvasRenderingContext2D,
    private rand: Rand,
  ) {
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
  }

  get context() {
    return this.ctx;
  }

  color(c: string, width = 2.6) {
    this.ctx.strokeStyle = c;
    this.ctx.fillStyle = c;
    this.ctx.lineWidth = width;
  }

  private wob(amount = 0.9) {
    return (this.rand() - 0.5) * amount * 2;
  }

  /** Wobbly straight segments through the points. */
  line(pts: Pt[], closed = false) {
    const ctx = this.ctx;
    const all = closed ? [...pts, pts[0]] : pts;
    ctx.beginPath();
    ctx.moveTo(all[0][0] + this.wob(0.5), all[0][1] + this.wob(0.5));
    for (let i = 1; i < all.length; i++) {
      const [x0, y0] = all[i - 1];
      const [x1, y1] = all[i];
      const len = Math.hypot(x1 - x0, y1 - y0);
      const steps = Math.max(1, Math.round(len / 9));
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const j = s === steps ? 0.5 : 0.9;
        ctx.lineTo(x0 + (x1 - x0) * t + this.wob(j), y0 + (y1 - y0) * t + this.wob(j));
      }
    }
    ctx.stroke();
  }

  /** A slightly overshooting, uneven circle or arc. */
  circle(cx: number, cy: number, r: number, from = 0, to = Math.PI * 2.1) {
    const ctx = this.ctx;
    const steps = Math.max(10, Math.round(((to - from) * r) / 4));
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const a = from + ((to - from) * i) / steps;
      const rr = r + this.wob(0.7);
      const x = cx + Math.cos(a) * rr;
      const y = cy + Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  dot(cx: number, cy: number, r: number) {
    this.ctx.beginPath();
    this.ctx.arc(cx + this.wob(0.3), cy + this.wob(0.3), r, 0, Math.PI * 2);
    this.ctx.fill();
  }

  /** Diagonal scribble fill inside a rectangle. */
  scribble(x0: number, y0: number, x1: number, y1: number, gap = 4) {
    for (let x = x0 - (y1 - y0); x < x1; x += gap) {
      const a: Pt = [Math.max(x0, x), y0 + Math.max(0, x0 - x)];
      const b: Pt = [Math.min(x1, x + (y1 - y0)), y1 - Math.max(0, x + (y1 - y0) - x1)];
      if (b[0] > a[0]) this.line([a, b]);
    }
  }
}

function drawTree(p: Pen) {
  p.color(COLORS.brown);
  p.line([[44, 86], [44, 97], [56, 97], [56, 86]]);
  p.color(COLORS.green);
  p.line(
    [
      [50, 12], [67, 36], [59, 36], [75, 60], [66, 60], [84, 86],
      [16, 86], [34, 60], [25, 60], [41, 36], [33, 36],
    ],
    true,
  );
  p.color(COLORS.red, 2.4);
  p.dot(44, 52, 3.2);
  p.dot(58, 68, 3.2);
  p.dot(36, 77, 3.2);
  p.color(COLORS.yellow, 2.4);
  p.dot(60, 47, 3);
  p.dot(48, 74, 3);
  p.dot(70, 80, 3);
  // Star on top.
  p.color(COLORS.yellow, 2.4);
  const star: Pt[] = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 === 0 ? 9 : 4;
    star.push([50 + Math.cos(a) * r, 6 + Math.sin(a) * r]);
  }
  p.line(star, true);
}

function drawSnowman(p: Pen) {
  p.color(COLORS.blue);
  p.circle(50, 77, 21);
  p.circle(50, 46, 16);
  p.circle(50, 21, 11);
  // Arms
  p.color(COLORS.brown);
  p.line([[35, 42], [14, 30]]);
  p.line([[14, 30], [9, 23]]);
  p.line([[14, 30], [8, 33]]);
  p.line([[65, 42], [86, 30]]);
  p.line([[86, 30], [91, 23]]);
  p.line([[86, 30], [92, 33]]);
  // Hat
  p.color(COLORS.black);
  p.line([[36, 13], [64, 13]]);
  p.line([[41, 13], [41, 1], [59, 1], [59, 13]]);
  p.dot(46, 19, 1.6);
  p.dot(54, 19, 1.6);
  p.dot(50, 44, 2.2);
  p.dot(50, 52, 2.2);
  p.dot(50, 74, 2.2);
  p.dot(50, 83, 2.2);
  // Carrot nose
  p.color(COLORS.orange, 2.4);
  p.line([[50, 22], [61, 24], [50, 26]], true);
  // Scarf
  p.color(COLORS.red);
  p.line([[38, 32], [62, 32]]);
  p.line([[56, 33], [58, 45]]);
}

function drawSanta(p: Pen) {
  // Beard: scalloped outline hanging from the cheeks.
  p.color(COLORS.black);
  const beard: Pt[] = [[28, 46], [26, 62]];
  for (let i = 1; i <= 26; i++) {
    const t = i / 26;
    const base = 62 + 34 * (1 - Math.pow(Math.abs(2 * t - 1), 2.4));
    beard.push([26 + 48 * t, base - 3.4 * Math.abs(Math.sin(t * Math.PI * 5))]);
  }
  beard.push([72, 46]);
  p.line(beard);
  // Moustache
  p.line([[50, 64], [43, 69], [35, 65]]);
  p.line([[50, 64], [57, 69], [65, 65]]);
  // Eyes
  p.dot(42, 53, 2.2);
  p.dot(58, 53, 2.2);
  // Nose + cheeks
  p.color(COLORS.pink, 2.4);
  p.dot(50, 59, 3.6);
  p.dot(36, 59, 2.6);
  p.dot(64, 59, 2.6);
  // Hat
  p.color(COLORS.red);
  p.line([[26, 40], [29, 24], [44, 10], [58, 6], [70, 12], [74, 24], [74, 40]]);
  p.line([[24, 40], [76, 40], [76, 47], [24, 47]], true);
  // Pom-pom
  p.color(COLORS.black, 2.2);
  p.circle(73, 11, 6);
}

function drawCane(p: Pen) {
  const cx = 38;
  const cy = 32;
  const r = 16;
  const spineX = cx + r;
  // Sample the path: spine going up, then hook arc over the top.
  const path: Pt[] = [];
  for (let y = 96; y >= cy; y -= 3) path.push([spineX, y]);
  for (let a = 0; a <= Math.PI * 1.05; a += 0.12) {
    path.push([cx + Math.cos(a) * r, cy - Math.sin(a) * r]);
  }
  const trace = (width: number, color: string) => {
    const ctx = p.context;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    path.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.stroke();
  };
  trace(13, COLORS.red);
  trace(8.4, "#ffffff");
  p.color(COLORS.red, 3.4);
  for (let i = 4; i < path.length - 2; i += 3) {
    const [x0, y0] = path[i - 1];
    const [x1, y1] = path[i + 1];
    const tx = x1 - x0;
    const ty = y1 - y0;
    const len = Math.hypot(tx, ty) || 1;
    const nx = -ty / len;
    const ny = tx / len;
    const [x, y] = path[i];
    p.line([
      [x - nx * 5.6 - (tx / len) * 2.4, y - ny * 5.6 - (ty / len) * 2.4],
      [x + nx * 5.6 + (tx / len) * 2.4, y + ny * 5.6 + (ty / len) * 2.4],
    ]);
  }
  // Bow
  p.color(COLORS.green, 2.4);
  p.line([[spineX, 80], [spineX - 10, 74], [spineX - 10, 86], [spineX, 80], [spineX + 10, 74], [spineX + 10, 86]], false);
}

/** Draws one doodle onto the flat board canvas (W×H px). */
export function drawDoodle(
  ctx: CanvasRenderingContext2D,
  doodle: Doodle,
  W: number,
  H: number,
) {
  const px = doodle.size * H;
  const k = px / 100;
  ctx.save();
  ctx.translate(doodle.u * W, doodle.v * H);
  ctx.rotate((doodle.rotation * Math.PI) / 180);
  ctx.scale(k, k);
  ctx.translate(-50, -50);
  const pen = new Pen(ctx, mulberry32(hashSeed(doodle.id + doodle.kind)));
  if (doodle.kind === "tree") drawTree(pen);
  else if (doodle.kind === "snowman") drawSnowman(pen);
  else if (doodle.kind === "santa") drawSanta(pen);
  else drawCane(pen);
  ctx.restore();
}
