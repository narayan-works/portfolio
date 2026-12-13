/**
 * Small XPBD cloth solver (typed arrays, main thread).
 * Sheet = grid of particles (masked to square / circle / rounded square), distance constraints for
 * stretch (grid edges), shear (diagonals) and bend (2-apart), sphere + floor collision with friction,
 * per-triangle aerodynamic drag / wind, cursor push.
 * Units: scene units (the /avatar hero frame is 4 units tall).
 */
import { Collider } from './collider';
export type SheetShape = 'square' | 'circle' | 'rounded';
export type SimParams = {
  // sphere
  radius: number; offX: number; offZ: number; friction: number;
  // sheet
  size: number; shape: SheetShape; corner: number; res: number; dropHeight: number; rotY: number; tilt: number;
  // fabric
  stretch: number; shear: number; bend: number; mass: number; damping: number; collision: number; // collision margin beyond the sphere
  full: number; // silhouette cage: how far folds may stand off the body (scene units)
  width: number; // sheet x-scale (re-drop): <1 = narrow side to side, so less slack hangs at the sides
  body: number; // 0 = plain sphere, 1 = logo-width bell body under the sheet
  sheet: number; // visual sheet thickness (scene units)
  pin: boolean; pinStrength: number; // soft crown pin: holds the sheet centre on the sphere top
  // forces
  gravity: number; windDir: number; windStrength: number; gust: number; push: boolean; pushRadius: number; pushStrength: number;
  // solver
  substeps: number; iterations: number;
};

export class ClothSim {
  n = 0; // vertices per side
  count = 0;
  pos = new Float32Array(0);
  prev = new Float32Array(0);
  vel = new Float32Array(0);
  acc = new Float32Array(0);
  w = new Float32Array(0); // inverse mass (0 = inactive)
  active = new Uint8Array(0);
  ca = new Int32Array(0); cb = new Int32Array(0); rest = new Float32Array(0); kind = new Uint8Array(0);
  tris = new Uint32Array(0);
  center: [number, number, number] = [0, 0, 0];
  time = 0;
  ray: { o: [number, number, number]; d: [number, number, number] } | null = null;
  col = new Collider();
  crown = -1; // sheet-centre particle
  pinDir: [number, number, number] = [0, 1, 0]; // direction from sphere centre to the crown's rest spot

  constructor(public sphere: [number, number, number], p: SimParams, public floorY = -2.6) {
    this.build(p);
  }

  build(p: SimParams) {
    const res = Math.max(8, Math.round(p.res));
    const n = res + 1;
    this.n = n;
    this.count = n * n;
    const N = this.count;
    this.pos = new Float32Array(N * 3);
    this.prev = new Float32Array(N * 3);
    this.vel = new Float32Array(N * 3);
    this.acc = new Float32Array(N * 3);
    this.w = new Float32Array(N);
    this.active = new Uint8Array(N);
    this.time = 0;
    const L = p.size * p.radius; // side (square) / diameter (circle)
    const half = L / 2;
    const rr = p.shape === 'circle' ? half : p.shape === 'rounded' ? Math.max(1e-3, p.corner * half) : 0;
    const inside = (u: number, v: number) => {
      if (p.shape === 'square') return true;
      const qx = Math.max(Math.abs(u) - (half - rr), 0), qy = Math.max(Math.abs(v) - (half - rr), 0);
      return qx * qx + qy * qy <= rr * rr * 1.0001;
    };
    // snap boundary particles onto the true outline so the hem is smooth, not stair-stepped
    const snap = (u: number, v: number): [number, number] => {
      if (p.shape === 'square') return [u, v];
      const cx = Math.sign(u) * Math.min(Math.abs(u), half - rr), cy = Math.sign(v) * Math.min(Math.abs(v), half - rr);
      const dx = u - cx, dy = v - cy, d = Math.hypot(dx, dy);
      if (d < 1e-6) {
        // straight edge: push to the edge along the dominant axis
        return Math.abs(u) > Math.abs(v) ? [Math.sign(u) * half, v] : [u, Math.sign(v) * half];
      }
      return [cx + (dx / d) * rr, cy + (dy / d) * rr];
    };
    const uv = new Float32Array(N * 2);
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const k = i * n + j;
        const u = -half + (L * j) / res, v = -half + (L * i) / res;
        uv[k * 2] = u; uv[k * 2 + 1] = v;
        this.active[k] = inside(u, v) ? 1 : 0;
      }
    const act = (i: number, j: number) => i >= 0 && j >= 0 && i < n && j < n && this.active[i * n + j] === 1;
    // drop particles with < 2 active grid neighbours (slivers)
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        if (!act(i, j)) continue;
        const c = +act(i + 1, j) + +act(i - 1, j) + +act(i, j + 1) + +act(i, j - 1);
        if (c < 2) this.active[i * n + j] = 0;
      }
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const k = i * n + j;
        if (!this.active[k] || p.shape === 'square') continue;
        const boundary = !act(i + 1, j) || !act(i - 1, j) || !act(i, j + 1) || !act(i, j - 1);
        if (boundary) [uv[k * 2], uv[k * 2 + 1]] = snap(uv[k * 2], uv[k * 2 + 1]);
      }
    const [sx, sy, sz] = this.sphere;
    const c = [sx + p.offX * p.radius, sy + p.radius + p.collision + p.dropHeight, sz + p.offZ * p.radius];
    this.center = c as [number, number, number];
    const mid = Math.floor(res / 2);
    this.crown = mid * n + mid;
    if (!this.active[this.crown]) { let best = -1, bd = 1e9; for (let k = 0; k < N; k++) if (this.active[k]) { const d = Math.hypot(uv[k * 2], uv[k * 2 + 1]); if (d < bd) { bd = d; best = k; } } this.crown = best; }
    // the crown's rest spot: on the sphere (plus margins), above where the sheet centre starts
    this.setPin(p);
    const ry = (p.rotY * Math.PI) / 180, tl = (p.tilt * Math.PI) / 180;
    const cy = Math.cos(ry), syy = Math.sin(ry), ct = Math.cos(tl), st = Math.sin(tl);
    let seed = 12345;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 1e-4;
    for (let k = 0; k < N; k++) {
      const u = uv[k * 2] * p.width, v = uv[k * 2 + 1];
      // tilt about x, then yaw about y
      const x0 = u, y0 = -v * st, z0 = v * ct;
      const x = x0 * cy + z0 * syy, z = -x0 * syy + z0 * cy;
      this.pos[k * 3] = c[0] + x + rnd();
      this.pos[k * 3 + 1] = c[1] + y0 + rnd();
      this.pos[k * 3 + 2] = c[2] + z + rnd();
      this.w[k] = this.active[k] ? 1 / Math.max(0.01, p.mass) : 0;
    }
    this.prev.set(this.pos);
    // constraints
    const A: number[] = [], B: number[] = [], K: number[] = [];
    const add = (i: number, j: number, i2: number, j2: number, kind: number) => {
      if (act(i, j) && act(i2, j2)) { A.push(i * n + j); B.push(i2 * n + j2); K.push(kind); }
    };
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        add(i, j, i, j + 1, 0); add(i, j, i + 1, j, 0);
        add(i, j, i + 1, j + 1, 1); add(i, j + 1, i + 1, j, 1);
        add(i, j, i, j + 2, 2); add(i, j, i + 2, j, 2);
      }
    // order: stretch, shear, bend
    const order = K.map((k, i) => [k, i]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    this.ca = new Int32Array(order.map((i) => A[i]));
    this.cb = new Int32Array(order.map((i) => B[i]));
    this.kind = new Uint8Array(order.map((i) => K[i]));
    this.rest = new Float32Array(this.ca.length);
    for (let c2 = 0; c2 < this.ca.length; c2++) {
      const a = this.ca[c2] * 3, b = this.cb[c2] * 3;
      this.rest[c2] = Math.hypot(this.pos[a] - this.pos[b], this.pos[a + 1] - this.pos[b + 1], this.pos[a + 2] - this.pos[b + 2]);
    }
    const T: number[] = [];
    for (let i = 0; i < n - 1; i++)
      for (let j = 0; j < n - 1; j++) {
        const a = i * n + j, b = a + 1, c3 = a + n, d = c3 + 1;
        const fa = act(i, j), fb = act(i, j + 1), fc = act(i + 1, j), fd = act(i + 1, j + 1);
        const flip = (i + j) % 2 === 0; // alternate diagonals: no directional bias in the folds
        if (fa && fb && fc && fd) {
          if (flip) T.push(a, c3, b, b, c3, d);
          else T.push(a, c3, d, a, d, b);
        } else if (+fa + +fb + +fc + +fd === 3) {
          if (!fa) T.push(b, c3, d);
          else if (!fb) T.push(a, c3, d);
          else if (!fc) T.push(a, d, b);
          else T.push(a, c3, b);
        }
      }
    this.tris = new Uint32Array(T);
  }

  /** compliance from a 0..1 stiffness slider */
  static compliance(k: number, soft: number) {
    return Math.pow(10, -8 + (1 - Math.min(1, Math.max(0, k))) * soft);
  }

  wind(p: SimParams, x: number, z: number, t: number): [number, number, number] {
    const a = (p.windDir * Math.PI) / 180;
    const g = 1 + p.gust * (0.6 * Math.sin(t * 1.3 + x * 1.7 + z * 0.4) + 0.4 * Math.sin(t * 3.1 - z * 2.3 + x * 0.9) + 0.3 * Math.sin(t * 0.47));
    const s = p.windStrength * g;
    return [Math.cos(a) * s, 0.15 * p.gust * p.windStrength * Math.sin(t * 2.2 + x * 3.0), Math.sin(a) * s];
  }

  step(dt: number, p: SimParams) {
    const N = this.count, pos = this.pos, prev = this.prev, vel = this.vel, acc = this.acc, w = this.w;
    const subs = Math.max(1, Math.round(p.substeps)), its = Math.max(1, Math.round(p.iterations));
    const h = dt / subs;
    this.time += dt;
    // external acceleration (gravity + aerodynamic drag against the wind), once per frame
    acc.fill(0);
    for (let k = 0; k < N; k++) acc[k * 3 + 1] = -p.gravity;
    const aero = 0.9;
    const tris = this.tris;
    for (let t = 0; t < tris.length; t += 3) {
      const a = tris[t] * 3, b = tris[t + 1] * 3, c = tris[t + 2] * 3;
      const e1x = pos[b] - pos[a], e1y = pos[b + 1] - pos[a + 1], e1z = pos[b + 2] - pos[a + 2];
      const e2x = pos[c] - pos[a], e2y = pos[c + 1] - pos[a + 1], e2z = pos[c + 2] - pos[a + 2];
      let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
      const l2 = Math.hypot(nx, ny, nz);
      if (l2 < 1e-12) continue;
      const area = l2 / 2;
      nx /= l2; ny /= l2; nz /= l2;
      const cx = (pos[a] + pos[b] + pos[c]) / 3, cz = (pos[a + 2] + pos[b + 2] + pos[c + 2]) / 3;
      const [wx, wy, wz] = this.wind(p, cx, cz, this.time);
      const vx = (vel[a] + vel[b] + vel[c]) / 3, vy = (vel[a + 1] + vel[b + 1] + vel[c + 1]) / 3, vz = (vel[a + 2] + vel[b + 2] + vel[c + 2]) / 3;
      const rel = (wx - vx) * nx + (wy - vy) * ny + (wz - vz) * nz;
      const f = aero * area * rel;
      for (const q of [a, b, c]) {
        const im = w[q / 3] / 3;
        acc[q] += f * nx * im * 30; acc[q + 1] += f * ny * im * 30; acc[q + 2] += f * nz * im * 30;
      }
    }
    const cs = [ClothSim.compliance(p.stretch, 4), ClothSim.compliance(p.shear, 7), ClothSim.compliance(p.bend, 9)];
    const al = cs.map((c) => c / (h * h));
    const damp = Math.exp(-p.damping * h);
    const [sx, sy, sz] = this.sphere;
    const col = this.col, marg = p.collision;
    col.sphereR = p.radius; col.match = p.body;
    const fr = Math.min(1, Math.max(0, p.friction));
    const ca = this.ca, cb = this.cb, rest = this.rest, kind = this.kind, M = ca.length;
    const ray = p.push ? this.ray : null;
    for (let s = 0; s < subs; s++) {
      for (let k = 0; k < N; k++) {
        if (w[k] === 0) continue;
        const i = k * 3;
        vel[i] = (vel[i] + acc[i] * h) * damp;
        vel[i + 1] = (vel[i + 1] + acc[i + 1] * h) * damp;
        vel[i + 2] = (vel[i + 2] + acc[i + 2] * h) * damp;
        prev[i] = pos[i]; prev[i + 1] = pos[i + 1]; prev[i + 2] = pos[i + 2];
        pos[i] += vel[i] * h; pos[i + 1] += vel[i + 1] * h; pos[i + 2] += vel[i + 2] * h;
      }
      for (let it = 0; it < its; it++) {
        for (let c = 0; c < M; c++) {
          const a = ca[c] * 3, b = cb[c] * 3;
          const wa = w[ca[c]], wb = w[cb[c]];
          const dx = pos[a] - pos[b], dy = pos[a + 1] - pos[b + 1], dz = pos[a + 2] - pos[b + 2];
          const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (d < 1e-9) continue;
          const C = d - rest[c];
          const lam = -C / (wa + wb + al[kind[c]]);
          const gx = (dx / d) * lam, gy = (dy / d) * lam, gz = (dz / d) * lam;
          pos[a] += gx * wa; pos[a + 1] += gy * wa; pos[a + 2] += gz * wa;
          pos[b] -= gx * wb; pos[b + 1] -= gy * wb; pos[b + 2] -= gz * wb;
        }
      }
      // collisions + friction + cursor
      for (let k = 0; k < N; k++) {
        if (w[k] === 0) continue;
        const i = k * 3;
        // collider: sphere above the equator, logo-width body below it
        const px = pos[i] - col.ax, py = pos[i + 1], pz = pos[i + 2];
        const rho = Math.hypot(px, pz) || 1e-6;
        const sgn = px / rho;
        let nx = 0, ny = 0, nz = 0, hit = false;
        if (py >= col.yc) {
          const R = col.radius(col.yc, sgn)[0] + marg;
          const dy = py - col.yc, d = Math.hypot(rho, dy);
          if (d < R) { const k = R / (d || 1e-6); pos[i] = col.ax + px * k; pos[i + 1] = col.yc + dy * k; pos[i + 2] = pz * k; nx = px / (d || 1e-6); ny = dy / (d || 1e-6); nz = pz / (d || 1e-6); hit = true; }
        } else {
          const [r0, drdy] = col.radius(py, sgn), R = r0 + marg, f = rho - R;
          if (f < 0) {
            const L2 = 1 + drdy * drdy, mv = -f / L2;
            pos[i] += (px / rho) * mv; pos[i + 2] += (pz / rho) * mv; pos[i + 1] += -drdy * mv;
            const L = Math.sqrt(L2); nx = px / rho / L; nz = pz / rho / L; ny = -drdy / L; hit = true;
          }
        }
        if (!hit) {
          // outer cage: pleats may not splay past the logo silhouette
          if (py >= col.yc) {
            const dy = py - col.yc, d = Math.hypot(rho, dy), Rc = col.radius(col.yc, sgn)[0] + marg + p.full;
            if (d > Rc) { const k = Rc / d; pos[i] = col.ax + px * k; pos[i + 1] = col.yc + dy * k; pos[i + 2] = pz * k; }
          } else {
            const Rc = col.radius(Math.max(py, col.yBot), sgn)[0] + marg + p.full;
            if (rho > Rc) { const k = Rc / rho; pos[i] = col.ax + px * k; pos[i + 2] = pz * k; prev[i] = pos[i]; prev[i + 2] = pos[i + 2]; }
          }
        }
        if (hit) {
          // friction: remove part of the tangential motion this substep
          const mx = pos[i] - prev[i], my = pos[i + 1] - prev[i + 1], mz = pos[i + 2] - prev[i + 2];
          const mn = mx * nx + my * ny + mz * nz;
          pos[i] -= (mx - mn * nx) * fr; pos[i + 1] -= (my - mn * ny) * fr; pos[i + 2] -= (mz - mn * nz) * fr;
        }
        if (pos[i + 1] < this.floorY) {
          pos[i + 1] = this.floorY;
          pos[i] -= (pos[i] - prev[i]) * 0.8; pos[i + 2] -= (pos[i + 2] - prev[i + 2]) * 0.8;
        }
        if (ray) {
          const ox = pos[i] - ray.o[0], oy = pos[i + 1] - ray.o[1], oz = pos[i + 2] - ray.o[2];
          const t = ox * ray.d[0] + oy * ray.d[1] + oz * ray.d[2];
          const px = ox - t * ray.d[0], py = oy - t * ray.d[1], pz = oz - t * ray.d[2];
          const pd = Math.hypot(px, py, pz);
          if (pd < p.pushRadius && pd > 1e-5) {
            const f = (1 - pd / p.pushRadius) * p.pushStrength * h;
            pos[i] += (px / pd) * f; pos[i + 1] += (py / pd) * f; pos[i + 2] += (pz / pd) * f;
          }
        }
      }
      this.crownSafety(p, h);
      const inv = 1 / h;
      const vmax = 6; // clamp: live slider changes can never fling the sheet
      for (let k = 0; k < N; k++) {
        if (w[k] === 0) continue;
        const i = k * 3;
        const vx = (pos[i] - prev[i]) * inv, vy = (pos[i + 1] - prev[i + 1]) * inv, vz = (pos[i + 2] - prev[i + 2]) * inv;
        const sp = Math.hypot(vx, vy, vz);
        if (sp > vmax) { const f = vmax / sp; pos[i] = prev[i] + vx * f * h; pos[i + 1] = prev[i + 1] + vy * f * h; pos[i + 2] = prev[i + 2] + vz * f * h; }
        vel[i] = (pos[i] - prev[i]) * inv; vel[i + 1] = (pos[i + 1] - prev[i + 1]) * inv; vel[i + 2] = (pos[i + 2] - prev[i + 2]) * inv;
      }
    }
  }

  /** rest spot of the crown: on the sphere, shifted by the cloth offset (so offset = lean, not a fight) */
  setPin(p: SimParams) {
    const Rs = p.radius + Math.max(p.collision, p.sheet / 2);
    const dx = p.offX * p.radius * 0.5, dz = p.offZ * p.radius * 0.5; // half the offset: leans, but stays on top
    const l = Math.hypot(dx, dz);
    const [ex, ez] = l < Rs * 0.8 ? [dx, dz] : [(dx / l) * Rs * 0.8, (dz / l) * Rs * 0.8];
    const ey = Math.sqrt(Math.max(Rs * Rs - ex * ex - ez * ez, 0));
    this.pinDir = [ex / Rs, ey / Rs, ez / Rs];
  }

  /** soft crown pin + safety: pull the sheet centre toward its rest spot on the sphere top */
  crownSafety(p: SimParams, h: number) {
    const k = this.crown;
    if (k < 0 || !this.w[k]) return;
    const pos = this.pos, i = k * 3;
    const [sx, sy, sz] = this.sphere;
    const Rs = p.radius + Math.max(p.collision, p.sheet / 2);
    const tx = sx + this.pinDir[0] * Rs, ty = sy + this.pinDir[1] * Rs, tz = sz + this.pinDir[2] * Rs;
    let dx = pos[i] - sx, dy = pos[i + 1] - sy, dz = pos[i + 2] - sz;
    const d = Math.hypot(dx, dy, dz) || 1e-6;
    // left the sphere (fell past its side / lifted off): ease the crown back, always
    const ang = Math.acos(Math.min(1, Math.max(-1, dy / d)));
    if (ang > 0.75 || d > Rs * 1.35) {
      const f = 0.06;
      pos[i] += (tx - pos[i]) * f; pos[i + 1] += (ty - pos[i + 1]) * f; pos[i + 2] += (tz - pos[i + 2]) * f;
      return;
    }
    if (!p.pin) return;
    const a = 1 - Math.exp(-p.pinStrength * h);
    pos[i] += (tx - pos[i]) * a; pos[i + 1] += (ty - pos[i + 1]) * a; pos[i + 2] += (tz - pos[i + 2]) * a;
  }

  /** mean speed of active particles (for "settled" detection) */
  energy() {
    let s = 0, c = 0;
    for (let k = 0; k < this.count; k++) {
      if (!this.w[k]) continue;
      const i = k * 3;
      s += Math.hypot(this.vel[i], this.vel[i + 1], this.vel[i + 2]);
      c++;
    }
    return c ? s / c : 0;
  }
}
