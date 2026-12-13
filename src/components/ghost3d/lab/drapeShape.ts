/**
 * Procedural bedsheet drape: instead of simulating, place every particle of the sheet grid directly on a
 * surface of revolution whose left/right radius at each height is read from the traced logo silhouette,
 * and whose hem height follows the logo's three-bump hem. Pleats (inward only, so the silhouette stays
 * clean) and a slow hem sway are layered on top. Deterministic: same sliders = same ghost.
 *
 * Sheet grid -> body: polar coords (rho, theta) of the grid point; theta = angle around the body,
 * rho = how far down the body it hangs (0 = crown, 1 = hem).
 */
import trace from '../ghost-trace.json';
import drape from '../drape.json';
import type { ClothSim } from './clothSim';

const PITCH = (drape.pitch * Math.PI) / 180; // hero camera looks down by this much
export const S = 4; // scene units per logo image unit
type V2 = [number, number];
export type DrapeParams = {
  width: number;     // body width multiplier (1 = logo)
  scallop: number;   // hem bump depth multiplier (0 = flat hem, 1 = logo)
  folds: number;     // 0..1 inward pleats
  foldCount: number; // pleats around the body
  sway: number;      // 0..1 hem flow
  flare: number;     // 0 = perfectly round body, 1 = the logo's sideways sweep
  lobes: number;     // hem lobes around the body
  depthVar: number;  // 0 = every lobe the same depth, 1 = clearly different depths
  pitchVar: number;  // 0 = evenly spaced lobes, 1 = clearly uneven spacing
  seed: number;      // which variation
  length: number;    // hem height offset, logo image units (+ = longer)
  lean: number;      // sheet slides sideways over the head (-1..1), tilts the whole drape
  thickness: number; // sheet thickness (scene units)
  lift?: number;     // head pushed up (image units, default 0): the crown rises and the sheet below follows
  liftHem?: number;  // how far the hem has risen (default 0); it lags the head, so the cloth between stretches then bunches
  headTurn?: number;  // the head sphere turned about the VERTICAL axis through its centre (radians, + = to the viewer's right): the face rides round the sphere sideways; default 0
  headSpin?: number;  // the head sphere turned about its OWN centre (radians, + = nodding forward): the face rides round the sphere and slides down it; default 0
  headPitch?: number; // the head tipped forward (+, towards the viewer) or back (-), in radians, about a point down at the hem; default 0
  hemPitch?: number;  // how far the cloth has tipped; between the head and the hem it blends from headPitch to hemPitch (the hem lags the head)
  headX?: number;    // the head moved sideways (image units, default 0); the body follows it, less and less towards the hem
  hemX?: number;     // how far the hem has moved sideways (default 0); it lags the head, so the cloth trails behind
  wind?: number;     // 0..1 (default 0): the hem lifts and flares outward, rippling, as if caught by wind (e.g. while spinning)
};

function spans(poly: V2[], y: number): [number, number] | null {
  let lo = Infinity, hi = -Infinity;
  for (let k = 0; k < poly.length; k++) {
    const p = poly[k], q = poly[(k + 1) % poly.length];
    if ((p[1] - y) * (q[1] - y) <= 0 && p[1] !== q[1]) {
      const x = p[0] + ((y - p[1]) / (q[1] - p[1])) * (q[0] - p[0]);
      lo = Math.min(lo, x); hi = Math.max(hi, x);
    }
  }
  return lo === Infinity ? null : [lo, hi];
}
/** lowest y of the polygon at x (hem envelope) */
function lowest(poly: V2[], x: number): number {
  let m = Infinity;
  for (let k = 0; k < poly.length; k++) {
    const p = poly[k], q = poly[(k + 1) % poly.length];
    if ((p[0] - x) * (q[0] - x) <= 0 && p[0] !== q[0]) m = Math.min(m, p[1] + ((x - p[0]) / (q[0] - p[0])) * (q[1] - p[1]));
  }
  return m;
}
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** resample a closed polygon evenly, then low-pass it: removes the facets of the hand trace without moving the shape */
function smoothPoly(poly: V2[], n = 480, passes = 24): V2[] {
  const seg: number[] = [0];
  for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; seg.push(seg[i] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
  const per = seg[poly.length];
  let out: V2[] = [];
  for (let k = 0, j = 0; k < n; k++) {
    const d = (k / n) * per;
    while (seg[j + 1] < d) j++;
    const a = poly[j], b = poly[(j + 1) % poly.length], t = (d - seg[j]) / Math.max(1e-9, seg[j + 1] - seg[j]);
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  for (let p = 0; p < passes; p++) out = out.map((q, i) => { const a = out[(i - 1 + n) % n], b = out[(i + 1) % n]; return [(a[0] + 2 * q[0] + b[0]) / 4, (a[1] + 2 * q[1] + b[1]) / 4] as V2; });
  return out;
}
const OUT = smoothPoly((trace as any).outer as V2[]);
const INN = smoothPoly((trace as any).inner as V2[]);
const ROWS = 200;

/** profile tables, built once (logo image units) */
const prof = (() => {
  const ys = OUT.map((p) => p[1]);
  const yTopRaw = Math.max(...ys), yBotAll = Math.min(...ys);
  const mid = (a: [number, number] | null, b: [number, number] | null): [number, number] | null => (a && b ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] : a || b);
  // inset = average half stroke (outer minus inner), so the sheet sits where the white fill is
  let dsum = 0, dn = 0;
  for (let i = 0; i <= 40; i++) { const y = -0.15 + (0.3 * i) / 40, o = spans(OUT, y), n2 = spans(INN, y); if (o && n2) { dsum += (o[1] - o[0] - (n2[1] - n2[0])) / 4; dn++; } }
  const inset = dn ? dsum / dn : 0.01;
  const row = (y: number): [number, number] | null => {
    const o = spans(OUT, y);
    if (!o) return null;
    const cx = (o[0] + o[1]) / 2, hw = Math.max(0, (o[1] - o[0]) / 2 - inset);
    return [cx - hw, cx + hw];
  };
  // full-width zone ends where the body starts to pinch into the hem bumps
  let maxW = 0;
  for (let i = 0; i <= 60; i++) { const r = row(yTopRaw - 1e-3 - ((yTopRaw - yBotAll) * i) / 60); if (r) maxW = Math.max(maxW, r[1] - r[0]); }
  let yTop = yTopRaw;
  for (let i = 0; i <= 400; i++) { const y = yTopRaw - ((yTopRaw - yBotAll) * i) / 400; const r = row(y); if (r && r[1] - r[0] > maxW * 0.05) { yTop = y; break; } }
  let yFull = yBotAll;
  for (let i = 0; i <= 200; i++) {
    const y = yBotAll + ((yTop - yBotAll) * i) / 200;
    const r = row(y);
    if (r && r[1] - r[0] > maxW * 0.97) { yFull = y; break; }
  }
  const yc = row(0.1) ? 0.1 : 0;
  const rc = row(yc)!;
  const ax = (rc[0] + rc[1]) / 2;
  // profile rows run all the way to the hem; below yFull the width simply holds, then everything is blurred
  // so the join has no crease (a crease there shows up as a ridge across the body)
  const L = new Float32Array(ROWS), R = new Float32Array(ROWS);
  for (let i = 0; i < ROWS; i++) {
    const y = yTop - ((yTop - yBotAll) * i) / (ROWS - 1);
    const r = row(Math.max(Math.min(y, yTop - 1e-4), yFull)) ?? [ax, ax];
    L[i] = Math.max(0, ax - r[0]); R[i] = Math.max(0, r[1] - ax);
  }
  const iHead = Math.round(((yTop - 0.1) / (yTop - yBotAll)) * (ROWS - 1));
  for (let i = Math.max(1, iHead); i < ROWS; i++) { L[i] = Math.max(L[i], L[i - 1]); R[i] = Math.max(R[i], R[i - 1]); }
  for (let pass = 0; pass < 60; pass++) for (const A of [L, R]) { const c = Float32Array.from(A); for (let i = 1; i < ROWS - 1; i++) A[i] = (c[i - 1] + 2 * c[i] + c[i + 1]) / 4; A[ROWS - 1] = A[ROWS - 2]; }
  // hem envelope across x, relative to the flat hem level (yFull-ish bottom of the bumps)
  const NX = 64, xl = -maxW, xr = maxW;
  const hem = new Float32Array(NX);
  for (let i = 0; i < NX; i++) {
    const x = xl + ((xr - xl) * i) / (NX - 1);
    const lo = lowest(OUT, x) + inset * 0.35;
    hem[i] = Number.isFinite(lo) ? lo : yFull;
  }
  for (let pass = 0; pass < 3; pass++) { const c = Float32Array.from(hem); for (let i = 1; i < NX - 1; i++) hem[i] = (c[i - 1] + 2 * c[i] + c[i + 1]) / 4; }
  let hemMax = -Infinity;
  hem.forEach((h) => (hemMax = Math.max(hemMax, h)));
  return { yTop, yFull, ax, L, R, hem, xl, xr, hemMax, yBotAll };
})();

/** radius from the axis at height y (image units) toward side c in -1..1 (cos of the angle) */
function radiusAt(y: number, c: number, flare = 1) {
  const t = Math.min(ROWS - 1.0001, Math.max(0, ((prof.yTop - y) / (prof.yTop - prof.yBotAll)) * (ROWS - 1)));
  const i = Math.floor(t), f = t - i, w = (c + 1) / 2;
  const ramp = smooth(0.35, 1, (prof.yTop - y) / (prof.yTop - prof.yFull)); // 0 at the head, 1 at the hem
  const fl = 1 + (flare - 1) * ramp, fr = 1 + (flare - 1) * ramp * 0.25;
  const a = prof.L[i] * fl * (1 - w) + prof.R[i] * fr * w, b = prof.L[i + 1] * fl * (1 - w) + prof.R[i + 1] * fr * w;
  // front/back (c≈0) is not measured by the silhouette: use the average, which keeps the cross-section round
  return a + (b - a) * f;
}
function hemAt(x: number) {
  const t = Math.min(prof.hem.length - 1.0001, Math.max(0, ((x - prof.xl) / (prof.xr - prof.xl)) * (prof.hem.length - 1)));
  const i = Math.floor(t), f = t - i;
  return prof.hem[i] * (1 - f) + prof.hem[i + 1] * f;
}

/** centre of the head sphere inside the sheet (scene units) and its radius */
/** the point (image units, height) the head tips forward about: down at the hem */
export const PIVOT_Y = drape.yc - drape.R * 1.5;
export const HEAD = { c: [prof.ax * S, drape.yc * S, 0] as [number, number, number], r: drape.R * S };

export class ProceduralDrape {
  th = new Float32Array(0); rho = new Float32Array(0);
  /** polar coords from the sim's square grid (active circular sheet) */
  bind(sim: ClothSim) {
    const n = sim.n, half = (n - 1) / 2;
    this.th = new Float32Array(sim.count); this.rho = new Float32Array(sim.count);
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const k = i * n + j, x = (j - half) / half, z = (i - half) / half;
        this.th[k] = Math.atan2(z, x); this.rho[k] = Math.min(1, Math.hypot(x, z));
        if (!sim.active[k]) continue;
        const act = (a: number, b: number) => a >= 0 && b >= 0 && a < n && b < n && sim.active[a * n + b] === 1;
        // the sheet's outermost ring is the hem: put it exactly at rho = 1 so the hem is one clean curve
        if (!act(i + 1, j) || !act(i - 1, j) || !act(i, j + 1) || !act(i, j - 1)) this.rho[k] = 1;
      }
  }

  private cacheKey = '';
  private cache: { n: number; wave: (th: number) => number; wmax: number } | null = null;
  /** lobe wave (depends only on lobes/variation/seed), cached */
  private lobeCtx(p: DrapeParams) {
    const key = `${p.lobes}|${p.depthVar}|${p.pitchVar}|${p.seed}`;
    if (this.cache && key === this.cacheKey) return this.cache;
    const n = Math.max(3, Math.round(p.lobes));
    // irregular but similar: the main lobe wave plus a spacing warp and a slow depth modulation, seeded phases,
    // normalised so the deepest lobe always reaches the same depth.
    let sd = Math.floor(p.seed) * 9301 + 49297;
    const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
    const ph1 = rnd() * 6.283, ph2 = rnd() * 6.283, ph3 = rnd() * 6.283, m = 2 + Math.floor(rnd() * 2);
    const wave = (th: number) => {
      const u = th - Math.PI / 2;
      const warp = ((p.pitchVar * 0.55) / n) * Math.min(1, n / m) * Math.sin(m * u + ph1);
      const amp = 1 + p.depthVar * (0.45 * Math.cos(2 * u + ph2) + 0.3 * Math.cos(3 * u + ph3));
      return Math.cos(n * (u + warp)) * amp;
    };
    let wmax = 1e-6;
    for (let i = 0; i < 180; i++) wmax = Math.max(wmax, Math.abs(wave((i / 180) * 6.2832)));
    this.cacheKey = key; this.cache = { n, wave, wmax };
    return this.cache;
  }

  /** the sheet's surface point at angle th (0 = +x, pi/2 = front +z) and depth s (0 crown .. 1 hem), scene units */
  point(p: DrapeParams, t: number, th: number, s: number, out: number[] | Float32Array, o = 0) {
    const { n, wave, wmax } = this.lobeCtx(p);
    const c = Math.cos(th), sn = Math.sin(th);
    const lob = wave(th) / wmax; // about +1 at a lobe tip, -1 between lobes
    const yEnd = prof.yBotAll + 0.02 + 0.07 * p.scallop * (0.5 - 0.5 * lob) - p.length;
    const hemW = smooth(0.7, 1, s);
    const y = prof.yTop + (yEnd - prof.yTop) * s + p.sway * 0.014 * hemW * Math.sin(n * th - t * 1.6) + (p.wind ?? 0) * hemW * hemW * (0.06 + 0.012 * Math.sin(n * th - t * 5.0 + 0.8)); // ... and lifts a little
    // body: the logo's profile, symmetric around the axis, plus its sideways sweep as one smooth bulge (flare)
    const cap = Math.min(1, s / 0.03);
    const rAvg = radiusAt(Math.min(y, prof.yTop - 1e-4), 0, 1), rSide = radiusAt(Math.min(y, prof.yTop - 1e-4), c, 1);
    let r = (rAvg + (rSide - rAvg) * p.flare) * p.width * Math.sqrt(1 - (1 - cap) * (1 - cap));
    { const f = smooth(0.35, 1, s); r += 0.014 * f * f * f; } // the edge falls away from the body a touch
    r += p.folds * 0.03 * smooth(0.45, 1, s) * lob * r;
    r += p.sway * 0.008 * hemW * Math.sin(n * th - t * 1.6 + 1.2);
    const wind = p.wind ?? 0, wf = smooth(0.45, 1, s);
    if (wind > 0) r += wind * wf * wf * (0.075 + 0.02 * Math.sin(n * th - t * 5.0)); // the hem blows outward, with a quick ripple
    // poke: the whole body rides up with the head; only the hem (the last stretch) trails and swings out a little as it catches up. The fabric itself is not stretched.
    const lw = smooth(0.7, 1, s), lh = p.lift ?? 0, lm = p.liftHem ?? 0;
    r += 0.9 * (lh - lm) * lw * lw;
    const rS = r * S;
    const hxw = smooth(0, 1, s); // the sway fades gently all the way down, so the body stays one stiff shape (no jelly shear)
    out[o] = prof.ax * S + c * rS + p.lean * 0.4 * smooth(0, 1, s) + ((p.headX ?? 0) * (1 - hxw) + (p.hemX ?? 0) * hxw) * S; // head leads sideways, the cloth follows and the hem trails
    const yy = y + lh * (1 - lw) + lm * lw, zz = sn * r;
    const ang = (p.headPitch ?? 0) * (1 - hxw) + (p.hemPitch ?? 0) * hxw, ca = Math.cos(ang), sa = Math.sin(ang); // the sphere tips forward about the hem, the cloth follows
    out[o + 1] = (PIVOT_Y + (yy - PIVOT_Y) * ca - zz * sa) * S;
    out[o + 2] = (zz * ca + (yy - PIVOT_Y) * sa) * S;
  }

  /** depth remap used by the sheet grid: denser rings at the crown and hem */
  static depth(rho: number) { return rho - (0.45 * Math.sin(2 * Math.PI * rho)) / (2 * Math.PI); }

  update(sim: ClothSim, p: DrapeParams, t: number, ax0: number) {
    const pos = sim.pos, N = sim.count, tmp = [0, 0, 0];
    for (let k = 0; k < N; k++) {
      if (!sim.active[k]) continue;
      this.point(p, t, this.th[k], ProceduralDrape.depth(this.rho[k]), tmp);
      pos[k * 3] = ax0 + tmp[0]; pos[k * 3 + 1] = tmp[1]; pos[k * 3 + 2] = tmp[2];
    }
  }

  /**
   * Where a ray from the head centre (cx, cy, cz) along (dx,dy,dz) meets the sheet, plus the outward normal.
   * The sheet is wrapped around a vertical axis, so the ray's azimuth is the sheet angle; depth s is found by
   * bisection on the elevation (elevation falls steadily from the crown to the hem).
   */
  hit(p: DrapeParams, t: number, head: [number, number, number], dx: number, dy: number, dz: number, pos: number[], nor: number[]) {
    const th = Math.atan2(dz, dx), el = Math.atan2(dy, Math.hypot(dx, dz));
    let lo = 0, hi = 1;
    const q = [0, 0, 0];
    for (let i = 0; i < 14; i++) {
      const mid = (lo + hi) / 2;
      this.point(p, t, th, mid, q);
      const e = Math.atan2(q[1] - head[1], Math.hypot(q[0] - head[0], q[2] - head[2]));
      if (e > el) lo = mid; else hi = mid;
    }
    const s = (lo + hi) / 2;
    this.point(p, t, th, s, pos);
    const a = [0, 0, 0], b = [0, 0, 0], e1 = 0.01;
    this.point(p, t, th + e1, s, a);
    this.point(p, t, th, Math.min(1, s + e1), b);
    const ux = a[0] - pos[0], uy = a[1] - pos[1], uz = a[2] - pos[2], vx = b[0] - pos[0], vy = b[1] - pos[1], vz = b[2] - pos[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    if (nx * (pos[0] - head[0]) + ny * (pos[1] - head[1]) + nz * (pos[2] - head[2]) < 0) { nx = -nx; ny = -ny; nz = -nz; }
    nor[0] = nx; nor[1] = ny; nor[2] = nz;
  }
}
