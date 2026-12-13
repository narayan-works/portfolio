/**
 * Hidden collision body the cloth drapes over: a sphere for the head, and below the sphere's equator a
 * body whose left/right radius at each height is read from the traced logo silhouette. The sheet is what
 * you see; this body only decides where it can hang. `match` blends from plain sphere (0) to logo bell (1).
 */
import trace from '../ghost-trace.json';
import drape from '../drape.json';

export const S = 4; // scene units per logo image unit (same as /avatar)
const ROWS = 96;

type V2 = [number, number];
function halfWidths(poly: V2[], y: number): [number, number] | null {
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

export class Collider {
  yTop = 0; yBot = 0; yc = 0; ax = 0;
  rL = new Float32Array(ROWS); rR = new Float32Array(ROWS); // radius to the left / right of the axis per row (row 0 = yc, last = yBot)
  sphereR = drape.R * S;
  match = 1;
  constructor() {
    const poly = (trace as any).inner as V2[];
    this.yc = drape.yc * S;
    this.ax = drape.cx0 * S;
    const ys = poly.map((p) => p[1]);
    this.yBot = Math.min(...ys) * S;
    this.yTop = Math.max(...ys) * S;
    for (let i = 0; i < ROWS; i++) {
      const y = (this.yc + ((this.yBot - this.yc) * i) / (ROWS - 1)) / S;
      const hw = halfWidths(poly, Math.min(y, Math.max(...ys) - 1e-4)) ?? [0, 0];
      this.rL[i] = Math.max(0.02, this.ax - hw[0] * S);
      this.rR[i] = Math.max(0.02, hw[1] * S - this.ax);
    }
    // the hem rows bend inward (scallops): never let the body pinch below the sphere radius * 0.6
    const floor = this.sphereR * 0.55;
    for (let i = 0; i < ROWS; i++) { this.rL[i] = Math.max(floor, this.rL[i]); this.rR[i] = Math.max(floor, this.rR[i]); }
  }

  /** radius at height y toward direction sign s (-1 left .. +1 right), plus d(radius)/dy */
  radius(y: number, s: number): [number, number] {
    const t = Math.min(ROWS - 1.0001, Math.max(0, ((this.yc - y) / (this.yc - this.yBot)) * (ROWS - 1)));
    const i = Math.floor(t), f = t - i;
    const wr = (s + 1) / 2;
    const a = this.rL[i] * (1 - wr) + this.rR[i] * wr, b = this.rL[i + 1] * (1 - wr) + this.rR[i + 1] * wr;
    const bell = a + (b - a) * f;
    const dy = (this.yc - this.yBot) / (ROWS - 1);
    const r = this.sphereR + (bell - this.sphereR) * this.match;
    return [r, ((b - a) / dy) * -1 * this.match]; // dr/dy (y up = row index down)
  }
}
