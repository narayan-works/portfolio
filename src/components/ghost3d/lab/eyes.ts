/**
 * Face for the cloth lab: eyes + mouth that ride on the simulated cloth.
 * Placement: a face anchor is found by casting from the hero camera through (posX, posY) (hero-screen,
 * logo image units). Features are laid out in that point's tangent plane and each feature gets a 9x9
 * grid of samples projected onto the cloth and bound by (triangle, barycentric). Every frame the grid
 * follows the cloth, and feature vertices are bilinearly mapped through it, so they bend with folds.
 */
import * as THREE from 'three';
import trace from '../ghost-trace.json';

export const S = 4; // scene units per logo image unit (same as /avatar)
const STROKE = 0.0218;
export type EyeShape = 'ring' | 'pill' | 'oval' | 'dot';
export type Expression = 'happy' | 'sad' | 'dead' | 'neutral';
export type EyeParams = {
  shape: EyeShape; size: number; ratio: number; spacing: number; posX: number; posY: number; tilt: number;
  lineWeight: number; color: string; catchlight: boolean; blinkRate: number; gaze: boolean;
  expression: Expression; mouth: boolean; mouthSize: number; mouthY: number;
  /** a filled pupil inside ring eyes, as a fraction of the ring's inner size (0 = none) */
  pupil?: number;
  /** where the pupil sits inside the ring, -1..1 of the room it has (x right, y up) */
  pupilX?: number; pupilY?: number;
  /** 0 = ring eyes .. 1 = smiling arcs (^ ^). In between the ring's lower half lifts up into the upper half. */
  joy?: number;
  /** how arched the closed eye is at joy = 1: 1 = smiling arc (^), 0 = flat line (a minus sign, asleep) */
  joyArch?: number;
  /** at joy = 1 and joyArch = 0: 1 = each flat eye reaches across to the middle, so the two join into one continuous line */
  joyBridge?: number;
  /** 0 = the closing path (ring bottom lifts into the arc); 1 = the opening path (the arc's two ends curl down and meet at the bottom, so the ring closes from its edges) */
  joyPath?: number;
  /** 0 = ring eyes .. 1 = vertical pills (filled, narrow, tall). Morphs smoothly; used only while joy is 0. */
  pill?: number;
  /** how tall the pills are as a share of normal (1 = full height). Only applies while the eyes are pills. */
  pillH?: number;
  /** thickness of the closed-eye line (1 = normal; applies as joy goes to 1) */
  joyThick?: number;
  /** 0 = ring eyes .. 1 = dizzy spirals: the ring's outline keeps going round and winds inward (so it grows out of the ring, and unwinds back into it) */
  spiral?: number;
  /** turns the spiral round (radians); the two eyes wind in opposite directions */
  spiralRot?: number;
};
type V2 = [number, number];
type Poly = { outer: V2[]; holes: V2[][] };
type Feat = { grid: 'L' | 'R' | 'M'; polys: Poly[]; cx: number; cy: number; color: 'eye' | 'white'; isEye: boolean; lift: number };

const T = trace as any;
const ellipse = (a: number, b: number, n = 56, ox = 0, oy = 0): V2[] => Array.from({ length: n }, (_, i) => [ox + a * Math.cos((i / n) * Math.PI * 2), oy + b * Math.sin((i / n) * Math.PI * 2)]);
/** inner edge of a ring: the ellipse's own outline moved inward by exactly lw along its normal, so the stroke is even all round */
const insetEllipse = (a: number, b: number, lw: number, n = 56): V2[] =>
  Array.from({ length: n }, (_, i) => {
    const t = (i / n) * Math.PI * 2, c = Math.cos(t), sn = Math.sin(t);
    const nx = c / a, ny = sn / b, l = Math.hypot(nx, ny) || 1;
    return [a * c - (nx / l) * lw, b * sn - (ny / l) * lw] as V2;
  });
const stadium = (w: number, h: number): V2[] => {
  const r = Math.min(w, h) / 2, out: V2[] = [];
  const vert = h >= w, half = (Math.max(w, h) - 2 * r) / 2;
  for (let i = 0; i <= 20; i++) {
    const a = (i / 20) * Math.PI;
    out.push(vert ? [r * Math.cos(a), half + r * Math.sin(a)] : [half + r * Math.sin(a), -r * Math.cos(a)]);
  }
  for (let i = 0; i <= 20; i++) {
    const a = (i / 20) * Math.PI;
    out.push(vert ? [-r * Math.cos(a), -half - r * Math.sin(a)] : [-half - r * Math.sin(a), r * Math.cos(a)]);
  }
  return out;
};
const centered = (pts: number[][], c: number[]): V2[] => pts.map((p) => [p[0] - c[0], p[1] - c[1]]);
function strokeLine(pts: V2[], hw: number): V2[] {
  const L: V2[] = [], R: V2[] = [];
  pts.forEach((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const tx = b[0] - a[0], ty = b[1] - a[1], l = Math.hypot(tx, ty) || 1;
    L.push([p[0] - (ty / l) * hw, p[1] + (tx / l) * hw]);
    R.push([p[0] + (ty / l) * hw, p[1] - (tx / l) * hw]);
  });
  const cap = (p: V2, d: number) => Array.from({ length: 9 }, (_, k) => [p[0] + Math.cos(d + (k / 8) * Math.PI) * hw, p[1] + Math.sin(d + (k / 8) * Math.PI) * hw] as V2);
  const e = pts[pts.length - 1], s = pts[0];
  return [...L, ...cap(e, Math.atan2(L[L.length - 1][1] - e[1], L[L.length - 1][0] - e[0]) - Math.PI), ...R.reverse(), ...cap(s, Math.atan2(R[R.length - 1][1] - s[1], R[R.length - 1][0] - s[0]) - Math.PI)];
}
const rot = (p: V2, a: number): V2 => [p[0] * Math.cos(a) - p[1] * Math.sin(a), p[0] * Math.sin(a) + p[1] * Math.cos(a)];
const scalePoly = (q: Poly, sx: number, sy: number, a = 0): Poly => {
  const f = (p: V2) => rot([p[0] * sx, p[1] * sy], a);
  return { outer: q.outer.map(f), holes: q.holes.map((h) => h.map(f)) };
};

// logo reference numbers
export const LOGO_EYE_MID: V2 = [(T.happy.eyes[0].center[0] + T.happy.eyes[1].center[0]) / 2, (T.happy.eyes[0].center[1] + T.happy.eyes[1].center[1]) / 2];
const EYE_H = 0.138, EYE_W = 0.108; // logo ring bbox (left eye, includes stroke)
const MOUTH_OFF: V2 = [T.happy.mouth.center[0] - LOGO_EYE_MID[0], T.happy.mouth.center[1] - LOGO_EYE_MID[1]];

export const EYE_DEFAULTS: EyeParams = {
  shape: 'ring', size: 1.26, ratio: +(EYE_W / EYE_H).toFixed(2), spacing: 0.02, posX: 0.082, posY: 0.122, tilt: 0,
  lineWeight: 0.75, color: T.blue, catchlight: false, blinkRate: 12, gaze: true, expression: 'happy', mouth: false, mouthSize: 1, mouthY: 0,
};

/**
 * A ring eye part-way to a smiling arc. The ring's centre line is a closed loop; as `j` goes 0 -> 1 every point slides to the
 * matching point of a hill-shaped arc (the loop's lower half rises onto its upper half), so the ring squashes thin and bends into ^.
 * Drawn as many short stroke pieces (each a simple quad) so it never has to triangulate a self-overlapping outline.
 */
function joyRing(w: number, h: number, lw: number, j: number, arch = 1, bridge = 0, thick = 1): Poly[] {
  const N = 40, a0 = w / 2 - lw / 2, b0 = h / 2 - lw / 2, aa = w * 0.44, bh = h * 0.26 * arch; // bh = how tall the arch is (same as the original smile arc)
  const hw = (lw / 2 + (Math.max(lw * 0.75, 0.006) - lw / 2) * j) * (1 + (thick - 1) * j); // stroke half-width, ends at the smile arc's (times `thick`)
  const P: V2[] = Array.from({ length: N + 1 }, (_, i) => {
    const th = (i / N) * Math.PI * 2, c = Math.cos(th);
    const rx = a0 * c, ry = b0 * Math.sin(th);                       // the ring
    // `bridge` stretches one end of the line sideways (+ right, - left) so two eyes can join in the middle
    const ax = aa * c + (bridge > 0 ? bridge * j * (c + 1) / 2 : bridge * j * (1 - c) / 2), ay = bh * (Math.cos((c * Math.PI) / 2) - 0.5); // the arc (same x, so both halves land on one curve)
    // the ring squashes thin while the whole thing bends up into the arch, so its underside stays curved like the top
    return [rx + (ax - rx) * j, ry * Math.pow(1 - j, 1.6) + ay * j] as V2;
  });
  if (j >= 0.985 && arch < 0.15) {
    // a flat line (asleep): a capsule. A stroke outline made of collinear points can't be triangulated, so build it directly.
    const cap = (sx: number, from: number) => Array.from({ length: 11 }, (_, k) => { const a = from + (k / 10) * Math.PI; return [sx + Math.cos(a) * hw, Math.sin(a) * hw] as V2; });
    return [{ outer: [...cap(aa + Math.max(0, bridge), -Math.PI / 2), ...cap(-aa + Math.min(0, bridge), Math.PI / 2)], holes: [] }];
  }
  // fully happy: the smile arc itself, one clean stroke with round ends
  if (j >= 0.985) {
    const arc: V2[] = Array.from({ length: 17 }, (_, k) => { const u = (k / 16) * 2 - 1; return [aa * u, bh * (Math.cos((u * Math.PI) / 2) - 0.5)] as V2; });
    return [{ outer: strokeLine(arc, hw), holes: [] }];
  }
  const out: Poly[] = [];
  for (let i = 0; i < N; i++) {
    const p = P[i], q = P[i + 1], dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy);
    if (l < 1e-6) continue;
    const tx = dx / l, ty = dy / l, nx = -ty, ny = tx, ext = hw * 0.6, r = hw;
    out.push({ outer: [
      [p[0] - tx * ext + nx * r, p[1] - ty * ext + ny * r], [q[0] + tx * ext + nx * r, q[1] + ty * ext + ny * r],
      [q[0] + tx * ext - nx * r, q[1] + ty * ext - ny * r], [p[0] - tx * ext - nx * r, p[1] - ty * ext - ny * r],
    ], holes: [] });
  }
  // round the two ends of the arc (the loop turns round there), as the original arcs had; at j = 0 they hide inside the ring's stroke
  for (const i of [0, N / 2]) out.push({ outer: ellipse(hw, hw, 20, P[i][0], P[i][1]), holes: [] });
  return out;
}

/** a ring eye part-way to a filled vertical pill: the outline narrows into a capsule while the hole shrinks away */
const PILL_W = 0.3; // a pill is this fraction of the ring's width
function pillRing(w: number, h: number, lw: number, p: number): Poly {
  const N = 56, a = w / 2, b = h / 2, rc = a * PILL_W, k = p * p * (3 - 2 * p);
  const outer: V2[] = Array.from({ length: N }, (_, i) => {
    const th = (i / N) * Math.PI * 2, c = Math.cos(th), sn = Math.sin(th);
    const cap: V2 = [rc * c, (sn >= 0 ? 1 : -1) * (b - rc) + rc * sn];
    return [a * c + (cap[0] - a * c) * k, b * sn + (cap[1] - b * sn) * k] as V2;
  });
  const hs = Math.max(0, 1 - k * 1.25);
  const holes = hs > 0.05 ? [insetEllipse(a, b, lw).map((q) => [q[0] * hs, q[1] * hs] as V2).reverse()] : [];
  return { outer, holes };
}

/**
 * The way back from the smile arc to the ring, as a squish: the arch flattens out into a thin squashed eye (a line with round ends),
 * then that squashed eye opens up, taller and taller, into the ring. j = 1 is the arc, j = 0 the ring.
 * (It never draws the arc "closing round" into a circle.)
 */
/**
 * A pill (the curious bars) opening straight into the smile arc, without passing through the round ring: the bar is a very thin loop with a thick stroke (so it is a filled capsule); the loop
 * bends into the arch while the stroke thins to the arc's, exactly as joyRing does for the ring. At j = 0 it is the pill, at j = 1 it is the smile arc.
 */
function pillJoy(w: number, h: number, lw: number, j: number, arch = 1, bridge = 0, thick = 1): Poly[] {
  if (j >= 0.985) return joyRing(w, h, lw, j, arch, bridge, thick);
  const N = 40, rc = (w / 2) * PILL_W, b0 = Math.max(0, h / 2 - rc), aa = w * 0.44, bh = h * 0.26 * arch;
  const hwArc = Math.max(lw * 0.75, 0.006), hw = (rc + (hwArc - rc) * j) * (1 + (thick - 1) * j);
  const P: V2[] = Array.from({ length: N + 1 }, (_, i) => {
    const th = (i / N) * Math.PI * 2, c = Math.cos(th);
    const ax = aa * c + (bridge > 0 ? bridge * j * (c + 1) / 2 : bridge * j * (1 - c) / 2), ay = bh * (Math.cos((c * Math.PI) / 2) - 0.5);
    return [ax * j, b0 * Math.sin(th) * Math.pow(1 - j, 1.6) + ay * j] as V2; // (the pill's loop has no width of its own: x starts at 0)
  });
  const out: Poly[] = [];
  for (let i = 0; i < N; i++) {
    const p = P[i], q = P[i + 1], dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy);
    if (l < 1e-6) continue;
    const tx = dx / l, ty = dy / l, nx = -ty, ny = tx, ext = hw * 0.6, r = hw;
    out.push({ outer: [
      [p[0] - tx * ext + nx * r, p[1] - ty * ext + ny * r], [q[0] + tx * ext + nx * r, q[1] + ty * ext + ny * r],
      [q[0] + tx * ext - nx * r, q[1] + ty * ext - ny * r], [p[0] - tx * ext - nx * r, p[1] - ty * ext - ny * r],
    ], holes: [] });
  }
  for (const i of [0, N / 4, N / 2, (3 * N) / 4]) out.push({ outer: ellipse(hw, hw, 20, P[i][0], P[i][1]), holes: [] }); // round ends: the pill's top and bottom, then the arc's two ends
  return out;
}
function joySquish(w: number, h: number, lw: number, j: number, arch = 1): Poly[] {
  const sm = (x: number) => { const k = Math.max(0, Math.min(1, x)); return k * k * (3 - 2 * k); };
  const SPLIT = 0.45;                                   // the arc has become a flat squashed eye by here
  const N = 40, a0 = w / 2 - lw / 2, b0 = h / 2 - lw / 2, aa = w * 0.44, bh = h * 0.26 * arch;
  const A = sm((j - SPLIT) / (1 - SPLIT));              // how arched (1 = the smile arc)
  const O = 1 - sm(j / SPLIT);                          // how open (0 = flat squashed eye, 1 = the ring)
  const ex = a0 + (aa - a0) * A, oy = b0 * O;
  const hw = lw / 2 + (Math.max(lw * 0.75, 0.006) - lw / 2) * j;
  const P: V2[] = Array.from({ length: N + 1 }, (_, i) => {
    const th = (i / N) * Math.PI * 2, c = Math.cos(th);
    return [ex * c, oy * Math.sin(th) + A * bh * (Math.cos((c * Math.PI) / 2) - 0.5)] as V2;
  });
  const out: Poly[] = [];
  for (let i = 0; i < N; i++) {
    const p = P[i], q = P[i + 1], dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy);
    if (l < 1e-6) continue;
    const tx = dx / l, ty = dy / l, nx = -ty, ny = tx, ext = hw * 0.6;
    out.push({ outer: [
      [p[0] - tx * ext + nx * hw, p[1] - ty * ext + ny * hw], [q[0] + tx * ext + nx * hw, q[1] + ty * ext + ny * hw],
      [q[0] + tx * ext - nx * hw, q[1] + ty * ext - ny * hw], [p[0] - tx * ext - nx * hw, p[1] - ty * ext - ny * hw],
    ], holes: [] });
  }
  for (const i of [0, N / 2]) out.push({ outer: ellipse(hw, hw, 20, P[i][0], P[i][1]), holes: [] }); // round ends
  return out;
}

/**
 * The way back from the smile arc to the ring: the arc's top half becomes the ring's top half, and its two ends curl down round the
 * bottom like arms, meeting in the middle at the end. So the ring closes up from its edges, not from the middle.
 * At j = 1 it is the arc, at j = 0 the ring. The arms meet at the bottom by j = 0.12, so the last stretch is a closed ring settling into shape.
 */
function joyRingEdge(w: number, h: number, lw: number, j: number, arch = 1): Poly[] {
  const M = 28, a0 = w / 2 - lw / 2, b0 = h / 2 - lw / 2, aa = w * 0.44, bh = h * 0.26 * arch;
  const hw = lw / 2 + (Math.max(lw * 0.75, 0.006) - lw / 2) * j;
  const top: V2[] = Array.from({ length: M + 1 }, (_, i) => {
    const th = Math.PI - (i / M) * Math.PI, c = Math.cos(th);       // left end -> right end over the top
    const rx = a0 * c, ry = b0 * Math.sin(th), ax = aa * c, ay = bh * (Math.cos((c * Math.PI) / 2) - 0.5);
    return [rx + (ax - rx) * j, ry + (ay - ry) * j] as V2;
  });
  const g = Math.min(1, (1 - j) / 0.88), offX = (aa - a0) * j, offY = (-bh / 2) * j; // how far the arms have come round (they have met, so the ring is closed, by j = 0.12), and where the ends sit
  const arm = (side: 1 | -1): V2[] => {
    const K = Math.max(1, Math.round(16 * g)), out: V2[] = [];
    for (let k = 0; k <= K; k++) { const ph = (k / K) * g * (Math.PI / 2); out.push([side * (a0 * Math.cos(ph) + offX), -b0 * Math.sin(ph) + offY * (1 - ph / (Math.PI / 2) * 0)] as V2); }
    return out;
  };
  const pieces: V2[][] = [top, arm(1), arm(-1)];
  const out: Poly[] = [];
  for (const line of pieces) {
    for (let i = 0; i < line.length - 1; i++) {
      const p = line[i], q = line[i + 1], dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy);
      if (l < 1e-7) continue;
      const tx = dx / l, ty = dy / l, nx = -ty, ny = tx, ext = hw * 0.6;
      out.push({ outer: [
        [p[0] - tx * ext + nx * hw, p[1] - ty * ext + ny * hw], [q[0] + tx * ext + nx * hw, q[1] + ty * ext + ny * hw],
        [q[0] + tx * ext - nx * hw, q[1] + ty * ext - ny * hw], [p[0] - tx * ext - nx * hw, p[1] - ty * ext - ny * hw],
      ], holes: [] });
    }
    for (const q of [line[0], line[line.length - 1]]) out.push({ outer: ellipse(hw, hw, 18, q[0], q[1]), holes: [] }); // round ends
  }
  return out;
}


/**
 * A dizzy spiral eye: one full ring's worth of outline, then it winds inward for `sp` (0..1) of its turns. At sp = 0 it is exactly the ring.
 * Built from short stroke pieces with round joins (each a simple quad), like the smile arcs, so overlap is never a problem. `dir` mirrors it, `rot` turns it.
 */
function spiralRing(w: number, h: number, lw: number, sp: number, rot: number, dir: number): Poly[] {
  const a0 = w / 2 - lw / 2, b0 = h / 2 - lw / 2, hw = lw * 0.5, R0 = 0.12; // innermost radius, as a fraction of the ring
  const turns = Math.max(1, Math.min(2.2, ((1 - R0) * Math.min(a0, b0)) / (2.5 * hw)));   // as many turns as fit with a clear gap
  const total = Math.PI * 2 * turns;
  const N = Math.max(12, Math.ceil(total / 0.1)), P: V2[] = [], W: number[] = []; // W = the stroke's half-width at each point
  // no outer ring of its own: the spiral starts at the ring's edge and winds in. At sp = 0 it winds in by nothing (so it is just the ring, traced round); at sp = 1 it is the full spiral.
  for (let i = 0; i <= N; i++) {
    const ph = (i / N) * total, f = 1 - (ph / total) * (1 - R0) * sp, a = dir * (ph + rot);
    P.push([a0 * f * Math.cos(a), b0 * f * Math.sin(a)]);
    W.push(hw * (1 - 0.55 * (ph / total) * sp)); // the line gets thinner as it winds in (at sp = 0 it is the ring's own width)
  }
  const out: Poly[] = [];
  for (let i = 0; i < N; i++) {
    const p = P[i], q = P[i + 1], dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy);
    if (l < 1e-7) continue;
    const tx = dx / l, ty = dy / l, nx = -ty, ny = tx, ext = W[i] * 0.6, wp = W[i], wq = W[i + 1];
    out.push({ outer: [
      [p[0] - tx * ext + nx * wp, p[1] - ty * ext + ny * wp], [q[0] + tx * ext + nx * wq, q[1] + ty * ext + ny * wq],
      [q[0] + tx * ext - nx * wq, q[1] + ty * ext - ny * wq], [p[0] - tx * ext - nx * wp, p[1] - ty * ext - ny * wp],
    ], holes: [] });
  }
  for (const k of [0, N]) out.push({ outer: ellipse(W[k], W[k], 20, P[k][0], P[k][1]), holes: [] }); // round ends, both ends of the stroke
  return out;
}

/** features in tangent-plane coords (image units), relative to the face anchor */
export function buildFeatures(e: EyeParams): Feat[] {
  const h = EYE_H * e.size, w = h * e.ratio, lw = Math.min(STROKE * e.lineWeight, Math.min(w, h) / 2 - 0.003, (Math.min(w, h) ** 2) / (2 * Math.max(w, h)) * 0.95);
  const out: Feat[] = [];
  const sadTilt = e.expression === 'sad' ? 0.22 : 0;
  ['L', 'R'].forEach((side, i) => {
    const sgn = side === 'L' ? -1 : 1;
    const ang = ((e.tilt * Math.PI) / 180) * -sgn + sadTilt * sgn;
    let polys: Poly[];
    const pl = e.expression === 'dead' || e.shape !== 'ring' ? 0 : Math.max(0, Math.min(1, e.pill ?? 0)); // pill amount for this eye
    if (e.expression === 'dead') {
      const de = T.dead.eyes[i];
      polys = [scalePoly({ outer: centered(de.outer, de.center), holes: (de.holes || []).map((q: number[][]) => centered(q, de.center)) }, e.size, e.size)];
    } else if (e.shape === 'ring') {
      const j = Math.max(0, Math.min(1, e.joy ?? 0));
      const sp = Math.max(0, Math.min(1, e.spiral ?? 0));
      if (sp > 0.005 && j <= 0.002 && pl <= 0.01) polys = spiralRing(w, h, lw, sp, e.spiralRot ?? 0, sgn).map((q) => scalePoly(q, 1, 1, ang));
      else if (pl > 0.01 && j <= 0.002) polys = [scalePoly(pillRing(w, h * (1 + ((e.pillH ?? 1) - 1) * pl), lw, pl), 1, 1, ang)];
      else if (j > 0.002 && pl > 0.5) polys = pillJoy(w, h * (1 + ((e.pillH ?? 1) - 1) * (1 - j)), lw, j, e.joyArch ?? 1, -sgn * Math.max(0, e.spacing / 2 + w / 2 - w * 0.44 + 0.004) * (e.joyBridge ?? 0), e.joyThick ?? 1).map((q) => scalePoly(q, 1, 1, ang)); // curious bars straight into the smile (and back)
      else if (j > 0.002 && j < 0.985 && (e.joyPath ?? 0) > 0.5 && (e.joyArch ?? 1) === 1 && !(e.joyBridge ?? 0)) polys = joySquish(w, h, lw, j, 1).map((q) => scalePoly(q, 1, 1, ang));
      else if (j > 0.002) polys = joyRing(w, h, lw, j, e.joyArch ?? 1, -sgn * Math.max(0, e.spacing / 2 + w / 2 - w * 0.44 + 0.004) * (e.joyBridge ?? 0), e.joyThick ?? 1).map((q) => scalePoly(q, 1, 1, ang));
      else polys = [scalePoly({ outer: ellipse(w / 2, h / 2), holes: [insetEllipse(w / 2, h / 2, lw).reverse()] }, 1, 1, ang)];
      if (e.pupil && pl < 0.01 && sp <= 0.005 && e.pupil * Math.max(0, 1 - 2 * j) > 0.01) {
        const pk = e.pupil * Math.max(0, 1 - 2 * j), // the pupil is gone by the time the eye is half-way to a smile
           pa = Math.max(0.002, (w / 2 - lw) * pk), pb = Math.max(0.002, (h / 2 - lw) * pk);
        const ox = (e.pupilX ?? 0) * Math.max(0, w / 2 - lw - pa), oy = (e.pupilY ?? 0) * Math.max(0, h / 2 - lw - pb);
        polys.push(scalePoly({ outer: ellipse(pa, pb, 32, ox, oy), holes: [] }, 1, 1, ang));
      }
    }
    else if (e.shape === 'oval') polys = [scalePoly({ outer: ellipse(w / 2, h / 2), holes: [] }, 1, 1, ang)];
    else if (e.shape === 'pill') polys = [scalePoly({ outer: stadium(w * 0.75, h), holes: [] }, 1, 1, ang)];
    else polys = [{ outer: ellipse(Math.min(w, h) * 0.3, Math.min(w, h) * 0.3), holes: [] }];
    // `spacing` is the clear gap between the two eyes (edge to edge), so resizing the eyes never changes it
    const sm = pl * pl * (3 - 2 * pl) * (1 - Math.max(0, Math.min(1, e.joy ?? 0))); // pills pull together
    const cx = sgn * ((e.spacing / 2 + w / 2) * (1 - sm) + w * PILL_W * sm); // pills: the gap between them is one pill's width
    out.push({ grid: side as 'L' | 'R', polys, cx, cy: 0, color: 'eye', isEye: true, lift: 0.006 });
    if (e.catchlight && e.expression !== 'dead' && e.shape !== 'ring') {
      const r = Math.min(w, h) * (e.shape === 'dot' ? 0.09 : 0.13);
      const off = rot([-Math.min(w, h) * 0.18, h * (e.shape === 'dot' ? 0.08 : 0.22)], ang);
      out.push({ grid: side as 'L' | 'R', polys: [{ outer: ellipse(r, r, 24, off[0], off[1]), holes: [] }], cx, cy: 0, color: 'white', isEye: true, lift: 0.007 });
    }
  });
  if (e.mouth) {
    let poly: Poly;
    if (e.expression === 'neutral') poly = { outer: strokeLine([[-0.035, 0], [0.035, 0]], STROKE / 2), holes: [] };
    else {
      const m = T[e.expression].mouth;
      poly = { outer: centered(m.outer, m.center), holes: (m.holes || []).map((q: number[][]) => centered(q, m.center)) };
    }
    out.push({ grid: 'M', polys: [scalePoly(poly, e.mouthSize, e.mouthSize)], cx: MOUTH_OFF[0], cy: MOUTH_OFF[1] + e.mouthY, color: 'eye', isEye: false, lift: 0.006 });
  }
  return out;
}

function subdivide(tris: number[], maxLen: number) {
  const out: number[] = [], st: number[][] = [];
  for (let i = 0; i < tris.length; i += 6) st.push(tris.slice(i, i + 6));
  while (st.length) {
    const [ax, ay, bx, by, cx, cy] = st.pop()!;
    const e = [Math.hypot(bx - ax, by - ay), Math.hypot(cx - bx, cy - by), Math.hypot(ax - cx, ay - cy)];
    const m = Math.max(...e);
    if (m <= maxLen) { out.push(ax, ay, bx, by, cx, cy); continue; }
    if (m === e[0]) { const mx = (ax + bx) / 2, my = (ay + by) / 2; st.push([ax, ay, mx, my, cx, cy], [mx, my, bx, by, cx, cy]); }
    else if (m === e[1]) { const mx = (bx + cx) / 2, my = (by + cy) / 2; st.push([ax, ay, bx, by, mx, my], [ax, ay, mx, my, cx, cy]); }
    else { const mx = (cx + ax) / 2, my = (cy + ay) / 2; st.push([ax, ay, bx, by, mx, my], [mx, my, bx, by, cx, cy]); }
  }
  return out;
}
function triangulate(p: Poly) {
  const shape = new THREE.Shape(p.outer.map((q) => new THREE.Vector2(q[0], q[1])));
  p.holes.forEach((hh) => shape.holes.push(new THREE.Path(hh.map((q) => new THREE.Vector2(q[0], q[1])))));
  const g = new THREE.ShapeGeometry(shape, 24);
  const pa = g.attributes.position, ix = g.index!.array;
  const flat: number[] = [];
  for (let i = 0; i < ix.length; i++) flat.push(pa.getX(ix[i]), pa.getY(ix[i]));
  g.dispose();
  return subdivide(flat, 0.007);
}

const G = 15;
/** flat colour, nudged toward the camera in view space so it wins against the cloth it sits on
 *  (but is still hidden by cloth that is genuinely in front) */
function decalMat(color: string, bias: number) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { uColor: { value: new THREE.Color(color) } },
    vertexShader: `void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); mv.z += ${bias.toFixed(3)}; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uColor; void main(){ gl_FragColor = vec4(uColor, 1.0);
#include <colorspace_fragment>
}`,
  });
}
/** the same colour, faint, drawn only where the cloth is in front of it: the face seen through the sheet from behind */
function ghostMat(color: string, alpha: number) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide, transparent: true, depthWrite: false, depthFunc: THREE.GreaterDepth,
    uniforms: { uColor: { value: new THREE.Color(color) }, uAlpha: { value: alpha } },
    vertexShader: 'void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 uColor; uniform float uAlpha; void main(){ gl_FragColor = vec4(uColor, uAlpha);
#include <colorspace_fragment>
}`,
  });
}
type Bind = { tri: Int32Array; bary: Float32Array; x0: number; y0: number; ext: number; ok: boolean };

export class FaceRig {
  group = new THREE.Group();
  feats: { f: Feat; base: Float32Array; mesh: THREE.Mesh; geo: THREE.BufferGeometry; ghost: THREE.Mesh | null }[] = [];
  ghostEye = ghostMat(T.blue, 0.3);
  binds: Record<string, Bind> = {};
  frame = { n: new THREE.Vector3(0, 0, 1), up: new THREE.Vector3(0, 1, 0), right: new THREE.Vector3(1, 0, 0), p: new THREE.Vector3() };
  bound = false;
  eyeMat = decalMat(T.blue, 0.12);
  whiteMat = decalMat('#ffffff', 0.14);
  gp = new Float32Array(G * G * 3 * 3); // per grid (L,R,M): G*G points
  gn = new Float32Array(G * G * 3 * 3);
  rc = new THREE.Raycaster();

  setParams(e: EyeParams) {
    this.feats.forEach((x) => { this.group.remove(x.mesh); if (x.ghost) this.group.remove(x.ghost); x.geo.dispose(); });
    (this.eyeMat.uniforms.uColor.value as THREE.Color).set(e.color);
    (this.ghostEye.uniforms.uColor.value as THREE.Color).set(e.color);
    this.feats = buildFeatures(e).map((f) => {
      const tri: number[] = [];
      f.polys.forEach((p) => tri.push(...triangulate(p)));
      const base = new Float32Array(tri);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((tri.length / 2) * 3), 3));
      const mesh = new THREE.Mesh(geo, f.color === 'white' ? this.whiteMat : this.eyeMat);
      mesh.frustumCulled = false;
      mesh.renderOrder = f.color === 'white' ? 11 : 10; // after the cloth
      mesh.visible = false;
      this.group.add(mesh);
      let ghost: THREE.Mesh | null = null;
      if (f.color === 'eye' && f.isEye) {
        ghost = new THREE.Mesh(geo, this.ghostEye); // shares the geometry: always the same shape as the front face
        ghost.frustumCulled = false; ghost.renderOrder = 12; ghost.visible = false;
        this.group.add(ghost);
      }
      return { f, base, mesh, geo, ghost };
    });
  }

  /** find the face anchor from the hero camera and bind sample grids to cloth triangles */
  bind(mesh: THREE.Mesh, e: EyeParams, pitchDeg: number) {
    const geo = mesh.geometry as THREE.BufferGeometry;
    geo.computeBoundingSphere();
    geo.computeBoundingBox();
    const pr = (pitchDeg * Math.PI) / 180;
    const back = new THREE.Vector3(0, Math.sin(pr), Math.cos(pr)); // towards hero camera
    const heroUp = new THREE.Vector3(0, Math.cos(pr), -Math.sin(pr));
    const hit = (o: THREE.Vector3, d: THREE.Vector3) => {
      this.rc.set(o, d);
      this.rc.near = 0; this.rc.far = 40;
      return this.rc.intersectObject(mesh, false)[0];
    };
    const fromHero = (X: number, Y: number) => hit(new THREE.Vector3(X * S, 0, 0).addScaledVector(heroUp, Y * S).addScaledVector(back, 12), back.clone().negate());
    const h0 = fromHero(e.posX, e.posY);
    if (!h0) { this.bound = false; return false; }
    // averaged normal around the anchor
    const n = new THREE.Vector3();
    const pa = geo.attributes.position as THREE.BufferAttribute;
    const triN = (a: number, b: number, c: number, out: THREE.Vector3) => {
      const A = new THREE.Vector3().fromBufferAttribute(pa, a), B = new THREE.Vector3().fromBufferAttribute(pa, b), C = new THREE.Vector3().fromBufferAttribute(pa, c);
      return out.copy(B.sub(A)).cross(C.sub(A)).normalize();
    };
    const tmp = new THREE.Vector3();
    for (const [dx, dy] of [[0, 0], [0.04, 0], [-0.04, 0], [0, 0.04], [0, -0.04]]) {
      const hh = fromHero(e.posX + dx, e.posY + dy);
      if (!hh || !hh.face) continue;
      triN(hh.face.a, hh.face.b, hh.face.c, tmp);
      if (tmp.dot(back) < 0) tmp.negate();
      n.add(tmp);
    }
    n.normalize();
    const up = heroUp.clone().addScaledVector(n, -heroUp.dot(n)).normalize();
    const right = up.clone().cross(n).normalize();
    Object.assign(this.frame, { n, up, right, p: h0.point.clone() });
    // sample grids
    const feats = buildFeatures(e);
    const boxes: Record<string, number[]> = {};
    feats.forEach((f) => {
      const b = (boxes[f.grid] ??= [1e9, 1e9, -1e9, -1e9]);
      f.polys.forEach((p) => p.outer.forEach(([x, y]) => {
        b[0] = Math.min(b[0], x + f.cx); b[1] = Math.min(b[1], y + f.cy); b[2] = Math.max(b[2], x + f.cx); b[3] = Math.max(b[3], y + f.cy);
      }));
    });
    const tri = new THREE.Triangle(), bc = new THREE.Vector3();
    (['L', 'R', 'M'] as const).forEach((gk) => {
      const b = boxes[gk];
      if (!b) { delete this.binds[gk]; return; }
      const ext = Math.max(b[2] - b[0], b[3] - b[1]) / 2 + 0.025;
      const x0 = (b[0] + b[2]) / 2, y0 = (b[1] + b[3]) / 2;
      const B: Bind = { tri: new Int32Array(G * G * 3).fill(-1), bary: new Float32Array(G * G * 3), x0, y0, ext, ok: true };
      for (let i = 0; i < G; i++)
        for (let j = 0; j < G; j++) {
          const x = x0 - ext + (2 * ext * j) / (G - 1), y = y0 - ext + (2 * ext * i) / (G - 1);
          const q = this.frame.p.clone().addScaledVector(right, x * S).addScaledVector(up, y * S);
          const hh = hit(q.clone().addScaledVector(n, 0.6), n.clone().negate()) || hit(q.clone().addScaledVector(n, -0.6), n);
          if (!hh || !hh.face) continue;
          const k = i * G + j;
          const { a, b: bb, c } = hh.face;
          tri.set(new THREE.Vector3().fromBufferAttribute(pa, a), new THREE.Vector3().fromBufferAttribute(pa, bb), new THREE.Vector3().fromBufferAttribute(pa, c));
          tri.getBarycoord(hh.point, bc);
          B.tri.set([a, bb, c], k * 3);
          B.bary.set([bc.x, bc.y, bc.z], k * 3);
        }
      // fill misses from the nearest bound neighbour
      for (let pass = 0; pass < G; pass++)
        for (let k = 0; k < G * G; k++) {
          if (B.tri[k * 3] >= 0) continue;
          const i = Math.floor(k / G), j = k % G;
          for (const [di, dj] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
            const i2 = i + di, j2 = j + dj;
            if (i2 < 0 || j2 < 0 || i2 >= G || j2 >= G) continue;
            const k2 = i2 * G + j2;
            if (B.tri[k2 * 3] < 0) continue;
            B.tri.set(B.tri.subarray(k2 * 3, k2 * 3 + 3), k * 3);
            B.bary.set(B.bary.subarray(k2 * 3, k2 * 3 + 3), k * 3);
            break;
          }
        }
      B.ok = B.tri[0] >= 0;
      this.binds[gk] = B;
    });
    this.bound = true;
    return true;
  }

  /** move features with the cloth; blink in 0..1 (1 = open), gaze offset in image units */
  update(pos: Float32Array, nor: Float32Array, blink: number, gx: number, gy: number, outer = 0) {
    if (!this.bound) { this.feats.forEach((x) => (x.mesh.visible = false)); return; }
    const n0 = this.frame.n;
    const gk = ['L', 'R', 'M'];
    gk.forEach((g, gi) => {
      const B = this.binds[g];
      if (!B || !B.ok) return;
      for (let k = 0; k < G * G; k++) {
        const a = B.tri[k * 3] * 3, b = B.tri[k * 3 + 1] * 3, c = B.tri[k * 3 + 2] * 3;
        const u = B.bary[k * 3], v = B.bary[k * 3 + 1], w = B.bary[k * 3 + 2];
        const o = (gi * G * G + k) * 3;
        this.gp[o] = pos[a] * u + pos[b] * v + pos[c] * w;
        this.gp[o + 1] = pos[a + 1] * u + pos[b + 1] * v + pos[c + 1] * w;
        this.gp[o + 2] = pos[a + 2] * u + pos[b + 2] * v + pos[c + 2] * w;
        // smooth (vertex) normals, so the face bends with the cloth instead of following facets
        let nx = nor[a] * u + nor[b] * v + nor[c] * w, ny = nor[a + 1] * u + nor[b + 1] * v + nor[c + 1] * w, nz = nor[a + 2] * u + nor[b + 2] * v + nor[c + 2] * w;
        const l = Math.hypot(nx, ny, nz) || 1;
        nx /= l; ny /= l; nz /= l;
        if (nx * n0.x + ny * n0.y + nz * n0.z < 0) { nx = -nx; ny = -ny; nz = -nz; }
        this.gn[o] = nx; this.gn[o + 1] = ny; this.gn[o + 2] = nz;
      }
    });
    this.place(blink, gx, gy, outer);
  }

  /** put every feature vertex through the sample grids (filled by update() or project()) */
  place(blink: number, gx: number, gy: number, outer: number) {
    const gk = ['L', 'R', 'M'];
    for (const x of this.feats) {
      const B = this.binds[x.f.grid];
      if (!B || !B.ok) { x.mesh.visible = false; if (x.ghost) x.ghost.visible = false; continue; }
      x.mesh.visible = true;
      if (x.ghost) x.ghost.visible = true;
      const gi = gk.indexOf(x.f.grid);
      const arr = (x.geo.attributes.position as THREE.BufferAttribute).array as Float32Array;
      const sy = x.f.isEye ? blink : 1;
      const ox = x.f.isEye ? gx : gx * 0.4, oy = x.f.isEye ? gy : gy * 0.4;
      for (let i = 0; i < x.base.length / 2; i++) {
        const lx = x.f.cx + x.base[i * 2] + ox, ly = x.f.cy + x.base[i * 2 + 1] * sy + oy;
        let fu = ((lx - (B.x0 - B.ext)) / (2 * B.ext)) * (G - 1), fv = ((ly - (B.y0 - B.ext)) / (2 * B.ext)) * (G - 1);
        fu = Math.min(G - 1.0001, Math.max(0, fu)); fv = Math.min(G - 1.0001, Math.max(0, fv));
        const j0 = Math.floor(fu), i0 = Math.floor(fv), tu = fu - j0, tv = fv - i0;
        const k00 = (gi * G * G + i0 * G + j0) * 3, k01 = k00 + 3, k10 = k00 + G * 3, k11 = k10 + 3;
        for (let c = 0; c < 3; c++) {
          const p = (this.gp[k00 + c] * (1 - tu) + this.gp[k01 + c] * tu) * (1 - tv) + (this.gp[k10 + c] * (1 - tu) + this.gp[k11 + c] * tu) * tv;
          const nn = (this.gn[k00 + c] * (1 - tu) + this.gn[k01 + c] * tu) * (1 - tv) + (this.gn[k10 + c] * (1 - tu) + this.gn[k11 + c] * tu) * tv;
          arr[i * 3 + c] = p + nn * (x.f.lift * S + outer);
        }
      }
      x.geo.attributes.position.needsUpdate = true;
    }
  }

  /** feature layout only (no cloth needed): the grid extents each feature group is sampled over */
  layout(e: EyeParams) {
    const feats = buildFeatures(e);
    const boxes: Record<string, number[]> = {};
    feats.forEach((f) => {
      const b = (boxes[f.grid] ??= [1e9, 1e9, -1e9, -1e9]);
      f.polys.forEach((p) => p.outer.forEach(([x, y]) => {
        b[0] = Math.min(b[0], x + f.cx); b[1] = Math.min(b[1], y + f.cy); b[2] = Math.max(b[2], x + f.cx); b[3] = Math.max(b[3], y + f.cy);
      }));
    });
    (['L', 'R', 'M'] as const).forEach((gk) => {
      const b = boxes[gk];
      if (!b) { delete this.binds[gk]; return; }
      this.binds[gk] = { tri: new Int32Array(0), bary: new Float32Array(0), x0: (b[0] + b[2]) / 2, y0: (b[1] + b[3]) / 2, ext: Math.max(b[2] - b[0], b[3] - b[1]) / 2 + 0.025, ok: true };
    });
    this.bound = true;
  }

  /**
   * Face as the front of a head inside the sheet: every grid sample is a direction from the head centre
   * (facing az/el, offset in the tangent plane), pushed outward until it meets the cloth.
   * az: 0 = +x, pi/2 = front (+z); el: up.
   */
  project(hitFn: (dx: number, dy: number, dz: number, pos: number[], nor: number[]) => void, headR: number, az: number, el: number, blink: number, gx: number, gy: number, outer = 0) {
    if (!this.bound) { this.feats.forEach((x) => { x.mesh.visible = false; if (x.ghost) x.ghost.visible = false; }); return; }
    const fx = Math.cos(az) * Math.cos(el), fy = Math.sin(el), fz = Math.sin(az) * Math.cos(el);
    // right = up x f, up' = f x right
    let rx = fz, ry = 0, rz = -fx;
    const rl = Math.hypot(rx, ry, rz) || 1; rx /= rl; ry /= rl; rz /= rl;
    const ux = fy * rz - fz * ry, uy = fz * rx - fx * rz, uz = fx * ry - fy * rx;
    const pos = [0, 0, 0], nor = [0, 0, 0];
    (['L', 'R', 'M'] as const).forEach((g, gi) => {
      const B = this.binds[g];
      if (!B) return;
      for (let i = 0; i < G; i++) for (let j = 0; j < G; j++) {
        const x = (B.x0 - B.ext + (2 * B.ext * j) / (G - 1)) * S, y = (B.y0 - B.ext + (2 * B.ext * i) / (G - 1)) * S;
        hitFn(fx * headR + rx * x + ux * y, fy * headR + ry * x + uy * y, fz * headR + rz * x + uz * y, pos, nor);
        const o = (gi * G * G + i * G + j) * 3;
        this.gp[o] = pos[0]; this.gp[o + 1] = pos[1]; this.gp[o + 2] = pos[2];
        this.gn[o] = nor[0]; this.gn[o + 1] = nor[1]; this.gn[o + 2] = nor[2];
      }
    });
    this.place(blink, gx, gy, outer);
  }

  /** compact binding for export */
  exportBinding() {
    return {
      frame: { p: this.frame.p.toArray(), n: this.frame.n.toArray(), up: this.frame.up.toArray(), right: this.frame.right.toArray() },
      grids: Object.fromEntries(Object.entries(this.binds).map(([k, b]) => [k, { G, x0: b.x0, y0: b.y0, ext: b.ext, tri: Array.from(b.tri), bary: Array.from(b.bary, (v) => +v.toFixed(5)) }])),
      features: this.feats.map((x) => ({ grid: x.f.grid, color: x.f.color, cx: x.f.cx, cy: x.f.cy, lift: x.f.lift, tris2d: Array.from(x.base, (v) => +v.toFixed(5)) })),
    };
  }
}
