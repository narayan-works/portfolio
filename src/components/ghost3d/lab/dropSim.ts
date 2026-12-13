/**
 * First-principles cloth: a grid of particles, XPBD distance constraints (stretch / shear / bend),
 * gravity, a sphere, an optional floor, and a "hand" that can grab the cloth. Nothing else.
 * Compatible with ClothShell (pos, tris, count, active).
 */
export type DropShape = 'circle' | 'square' | 'rounded';
export type DropParams = {
  // sphere
  radius: number; sphereY: number;
  // sheet (build-time: shape/res/corner; live: size, hemWeight, offsets)
  size: number; shape: DropShape; corner: number; res: number; hemWeight: number;
  x: number; z: number; height: number; // where the sheet is (re)dropped / live offset of the whole sheet
  thickness: number;
  // fabric
  stretch: number; shear: number; bend: number; friction: number; damping: number; mass: number; margin: number;
  // world
  gravity: number; selfCollide: boolean; floor: boolean; floorY: number; substeps: number; wind: number;
};

export class DropSim {
  n = 0; count = 0;
  pos = new Float32Array(0); prev = new Float32Array(0); vel = new Float32Array(0);
  w = new Float32Array(0); active = new Uint8Array(0); hem = new Uint8Array(0);
  ca = new Int32Array(0); cb = new Int32Array(0); rest = new Float32Array(0); kind = new Uint8Array(0);
  tris = new Uint32Array(0);
  uv = new Float32Array(0); // rest position in the sheet plane, scene units (size-1 sheet scaled by sizeNow)
  sizeNow = 1; // rest scale currently applied to constraints (live size changes rescale rest lengths)
  anchorOff = [0, 0, 0]; // sheet offset currently applied (x, y, z)
  /** hand: particles pinned relative to a moving target while grabbing */
  grab: { ids: number[]; off: number[]; target: [number, number, number]; desired: [number, number, number] } | null = null;
  head = new Int32Array(0); nxt = new Int32Array(0);
  time = 0;
  sphere: [number, number, number] = [0, 0, 0];

  build(p: DropParams) {
    const res = Math.max(8, Math.round(p.res)), n = res + 1;
    this.n = n; this.count = n * n; const N = this.count;
    this.pos = new Float32Array(N * 3); this.prev = new Float32Array(N * 3); this.vel = new Float32Array(N * 3);
    this.w = new Float32Array(N); this.active = new Uint8Array(N); this.hem = new Uint8Array(N);
    this.uv = new Float32Array(N * 2);
    this.time = 0; this.grab = null;
    const half = p.size / 2, L = p.size;
    const rr = p.shape === 'circle' ? half : p.shape === 'rounded' ? Math.max(1e-3, p.corner * half) : 0;
    const inside = (u: number, v: number) => {
      if (p.shape === 'square') return true;
      const qx = Math.max(Math.abs(u) - (half - rr), 0), qy = Math.max(Math.abs(v) - (half - rr), 0);
      return qx * qx + qy * qy <= rr * rr * 1.0001;
    };
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const k = i * n + j, u = -half + (L * j) / res, v = -half + (L * i) / res;
      this.uv[k * 2] = u; this.uv[k * 2 + 1] = v; this.active[k] = inside(u, v) ? 1 : 0;
    }
    const act = (i: number, j: number) => i >= 0 && j >= 0 && i < n && j < n && this.active[i * n + j] === 1;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      if (!act(i, j)) continue;
      if (+act(i + 1, j) + +act(i - 1, j) + +act(i, j + 1) + +act(i, j - 1) < 2) this.active[i * n + j] = 0;
    }
    // hem = outermost ring; snap it onto the exact outline so the edge is smooth (not stair-stepped)
    const snap = (u: number, v: number): [number, number] => {
      if (p.shape === 'square') return [u, v];
      const cx = Math.sign(u) * Math.min(Math.abs(u), half - rr), cy = Math.sign(v) * Math.min(Math.abs(v), half - rr);
      const dx = u - cx, dy = v - cy, d = Math.hypot(dx, dy);
      if (d < 1e-6) return Math.abs(u) > Math.abs(v) ? [Math.sign(u) * half, v] : [u, Math.sign(v) * half];
      return [cx + (dx / d) * rr, cy + (dy / d) * rr];
    };
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const k = i * n + j;
      if (!this.active[k]) continue;
      if (!act(i + 1, j) || !act(i - 1, j) || !act(i, j + 1) || !act(i, j - 1)) {
        this.hem[k] = 1;
        [this.uv[k * 2], this.uv[k * 2 + 1]] = snap(this.uv[k * 2], this.uv[k * 2 + 1]);
      }
    }
    this.sphere = [0, p.sphereY, 0];
    const top = p.sphereY + p.radius + p.margin + p.height;
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2e-4; // breaks symmetry
    for (let k = 0; k < N; k++) {
      this.pos[k * 3] = this.uv[k * 2] + p.x + rnd();
      this.pos[k * 3 + 1] = top + rnd();
      this.pos[k * 3 + 2] = this.uv[k * 2 + 1] + p.z + rnd();
    }
    this.prev.set(this.pos);
    this.anchorOff = [p.x, p.height, p.z];
    this.sizeNow = p.size;
    // constraints (stretch 0, shear 1, bend 2)
    const A: number[] = [], B: number[] = [], K: number[] = [];
    const add = (i: number, j: number, i2: number, j2: number, kd: number) => { if (act(i, j) && act(i2, j2)) { A.push(i * n + j); B.push(i2 * n + j2); K.push(kd); } };
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      add(i, j, i, j + 1, 0); add(i, j, i + 1, j, 0);
      add(i, j, i + 1, j + 1, 1); add(i, j + 1, i + 1, j, 1);
      add(i, j, i, j + 2, 2); add(i, j, i + 2, j, 2);
    }
    const order = K.map((k, i) => [k, i]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    this.ca = new Int32Array(order.map((i) => A[i])); this.cb = new Int32Array(order.map((i) => B[i]));
    this.kind = new Uint8Array(order.map((i) => K[i]));
    this.rest = new Float32Array(this.ca.length);
    for (let c = 0; c < this.ca.length; c++) {
      const a = this.ca[c], b = this.cb[c];
      this.rest[c] = Math.hypot(this.uv[a * 2] - this.uv[b * 2], this.uv[a * 2 + 1] - this.uv[b * 2 + 1]);
    }
    const T: number[] = [];
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < n - 1; j++) {
      const a = i * n + j, b = a + 1, c = a + n, d = c + 1;
      const fa = act(i, j), fb = act(i, j + 1), fc = act(i + 1, j), fd = act(i + 1, j + 1);
      const flip = (i + j) % 2 === 0;
      if (fa && fb && fc && fd) { if (flip) T.push(a, c, b, b, c, d); else T.push(a, c, d, a, d, b); }
      else if (+fa + +fb + +fc + +fd === 3) {
        if (!fa) T.push(b, c, d); else if (!fb) T.push(a, c, d); else if (!fc) T.push(a, d, b); else T.push(a, c, b);
      }
    }
    this.tris = new Uint32Array(T);
    this.setMass(p);
  }

  setMass(p: DropParams) {
    for (let k = 0; k < this.count; k++) this.w[k] = this.active[k] ? 1 / Math.max(0.01, p.mass * (this.hem[k] ? p.hemWeight : 1)) : 0;
  }

  /** live: scale the sheet (rest lengths) and slide it by (dx,dy,dz) */
  applyLive(p: DropParams) {
    if (Math.abs(p.size - this.sizeNow) > 1e-6) {
      const f = p.size / this.sizeNow;
      for (let c = 0; c < this.rest.length; c++) this.rest[c] *= f;
      this.sizeNow = p.size;
    }
    const dx = p.x - this.anchorOff[0], dy = p.height - this.anchorOff[1], dz = p.z - this.anchorOff[2];
    if (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) > 1e-7) {
      for (let k = 0; k < this.count; k++) {
        this.pos[k * 3] += dx; this.prev[k * 3] += dx;
        this.pos[k * 3 + 1] += dy; this.prev[k * 3 + 1] += dy;
        this.pos[k * 3 + 2] += dz; this.prev[k * 3 + 2] += dz;
      }
      this.anchorOff = [p.x, p.height, p.z];
    }
    this.sphere = [0, p.sphereY, 0];
    this.setMass(p);
  }

  /** pick up the cloth around particle k (patch of the given radius, in sheet units) */
  startGrab(k: number, patch: number, target: [number, number, number]) {
    const ids: number[] = [], off: number[] = [];
    const ux = this.uv[k * 2], uy = this.uv[k * 2 + 1];
    for (let q = 0; q < this.count; q++) {
      if (!this.active[q]) continue;
      if (Math.hypot(this.uv[q * 2] - ux, this.uv[q * 2 + 1] - uy) <= patch) {
        ids.push(q);
        off.push(this.pos[q * 3] - this.pos[k * 3], this.pos[q * 3 + 1] - this.pos[k * 3 + 1], this.pos[q * 3 + 2] - this.pos[k * 3 + 2]);
      }
    }
    this.grab = { ids, off, target, desired: [...target] as [number, number, number] };
  }

  /** particles of different parts of the sheet may not get closer than `d` (stops layers passing through each other) */
  selfCollide(d: number, grabbed: Uint8Array) {
    const N = this.count, pos = this.pos, n = this.n, w = this.w;
    const T = 1 << 14;
    if (this.head.length !== T) this.head = new Int32Array(T);
    if (this.nxt.length !== N) this.nxt = new Int32Array(N);
    const head = this.head, nxt = this.nxt;
    head.fill(-1);
    const inv = 1 / d;
    const hash = (x: number, y: number, z: number) => ((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) & (T - 1);
    for (let k = 0; k < N; k++) {
      if (!this.active[k]) continue;
      const h = hash(Math.floor(pos[k * 3] * inv), Math.floor(pos[k * 3 + 1] * inv), Math.floor(pos[k * 3 + 2] * inv));
      nxt[k] = head[h]; head[h] = k;
    }
    const d2 = d * d;
    for (let k = 0; k < N; k++) {
      if (!this.active[k]) continue;
      const i = k * 3, cx = Math.floor(pos[i] * inv), cy = Math.floor(pos[i + 1] * inv), cz = Math.floor(pos[i + 2] * inv);
      const rk = Math.floor(k / n), ck = k % n;
      for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) for (let oz = -1; oz <= 1; oz++) {
        for (let j = head[hash(cx + ox, cy + oy, cz + oz)]; j >= 0; j = nxt[j]) {
          if (j <= k) continue;
          // sheet neighbours are held apart by the constraints already
          if (Math.abs(Math.floor(j / n) - rk) <= 2 && Math.abs((j % n) - ck) <= 2) continue;
          const q = j * 3;
          const dx = pos[i] - pos[q], dy = pos[i + 1] - pos[q + 1], dz = pos[i + 2] - pos[q + 2];
          const dd = dx * dx + dy * dy + dz * dz;
          if (dd >= d2 || dd < 1e-12) continue;
          const dist = Math.sqrt(dd), push = (d - dist) / dist * 0.5;
          const wa = grabbed[k] ? 0 : w[k], wb = grabbed[j] ? 0 : w[j], ws = wa + wb;
          if (ws === 0) continue;
          const fa = wa / ws * 2, fb = wb / ws * 2;
          pos[i] += dx * push * fa; pos[i + 1] += dy * push * fa; pos[i + 2] += dz * push * fa;
          pos[q] -= dx * push * fb; pos[q + 1] -= dy * push * fb; pos[q + 2] -= dz * push * fb;
        }
      }
    }
  }

  step(dt: number, p: DropParams) {
    const N = this.count, pos = this.pos, prev = this.prev, vel = this.vel, w = this.w;
    const subs = Math.max(1, Math.round(p.substeps)), h = dt / subs;
    this.time += dt;
    const compl = (k: number, soft: number) => Math.pow(10, -8 + (1 - Math.min(1, Math.max(0, k))) * soft);
    const al = [compl(p.stretch, 4) / (h * h), compl(p.shear, 7) / (h * h), compl(p.bend, 5) / (h * h)];
    const damp = Math.exp(-p.damping * h);
    const [sx, sy, sz] = this.sphere;
    const R = p.radius + p.margin;
    const fr = Math.min(1, Math.max(0, p.friction));
    const ca = this.ca, cb = this.cb, rest = this.rest, kind = this.kind, M = ca.length;
    const g = this.grab;
    const grabbed = new Uint8Array(N);
    if (g) g.ids.forEach((i) => (grabbed[i] = 1));
    for (let s = 0; s < subs; s++) {
      for (let k = 0; k < N; k++) {
        if (w[k] === 0) continue;
        const i = k * 3;
        vel[i + 1] -= p.gravity * h;
        if (p.wind) vel[i] += p.wind * h * (0.6 + 0.4 * Math.sin(this.time * 1.7 + pos[i + 2] * 2));
        vel[i] *= damp; vel[i + 1] *= damp; vel[i + 2] *= damp;
        prev[i] = pos[i]; prev[i + 1] = pos[i + 1]; prev[i + 2] = pos[i + 2];
        pos[i] += vel[i] * h; pos[i + 1] += vel[i + 1] * h; pos[i + 2] += vel[i + 2] * h;
      }
      if (g) {
        // the hand moves toward where you point at a limited speed, so a fast drag can't tear the sheet
        const dx = g.desired[0] - g.target[0], dy = g.desired[1] - g.target[1], dz = g.desired[2] - g.target[2];
        const dl = Math.hypot(dx, dy, dz), mx = 5 * h;
        if (dl > 1e-9) { const f = Math.min(1, mx / dl); g.target[0] += dx * f; g.target[1] += dy * f; g.target[2] += dz * f; }
      }
      if (g) {
        // the hand: pinned patch follows the target (kinematic)
        g.ids.forEach((q, n) => {
          const i = q * 3;
          pos[i] = g.target[0] + g.off[n * 3]; pos[i + 1] = g.target[1] + g.off[n * 3 + 1]; pos[i + 2] = g.target[2] + g.off[n * 3 + 2];
        });
      }
      for (let it = 0; it < 2; it++) for (let c = 0; c < M; c++) {
        const a = ca[c], b = cb[c], i = a * 3, j = b * 3;
        const wa = grabbed[a] ? 0 : w[a], wb = grabbed[b] ? 0 : w[b];
        if (wa + wb === 0) continue;
        const dx = pos[i] - pos[j], dy = pos[i + 1] - pos[j + 1], dz = pos[i + 2] - pos[j + 2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d < 1e-9) continue;
        const lam = -(d - rest[c]) / (wa + wb + al[kind[c]]);
        const gx = (dx / d) * lam, gy = (dy / d) * lam, gz = (dz / d) * lam;
        pos[i] += gx * wa; pos[i + 1] += gy * wa; pos[i + 2] += gz * wa;
        pos[j] -= gx * wb; pos[j + 1] -= gy * wb; pos[j + 2] -= gz * wb;
      }
      if (p.selfCollide) this.selfCollide(Math.max(this.sizeNow / (this.n - 1) * 0.9, p.thickness * 1.5), grabbed);
      for (let k = 0; k < N; k++) {
        if (w[k] === 0 || grabbed[k]) continue;
        const i = k * 3;
        let dx = pos[i] - sx, dy = pos[i + 1] - sy, dz = pos[i + 2] - sz;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < R * R) {
          const d = Math.sqrt(d2) || 1e-6;
          dx /= d; dy /= d; dz /= d;
          pos[i] = sx + dx * R; pos[i + 1] = sy + dy * R; pos[i + 2] = sz + dz * R;
          const mx = pos[i] - prev[i], my = pos[i + 1] - prev[i + 1], mz = pos[i + 2] - prev[i + 2];
          const mn = mx * dx + my * dy + mz * dz;
          pos[i] -= (mx - mn * dx) * fr; pos[i + 1] -= (my - mn * dy) * fr; pos[i + 2] -= (mz - mn * dz) * fr;
        }
        if (p.floor && pos[i + 1] < p.floorY) {
          pos[i + 1] = p.floorY;
          pos[i] -= (pos[i] - prev[i]) * 0.8; pos[i + 2] -= (pos[i + 2] - prev[i + 2]) * 0.8;
        }
      }
      const inv = 1 / h;
      for (let k = 0; k < N; k++) {
        if (w[k] === 0) continue;
        const i = k * 3;
        vel[i] = (pos[i] - prev[i]) * inv; vel[i + 1] = (pos[i + 1] - prev[i + 1]) * inv; vel[i + 2] = (pos[i + 2] - prev[i + 2]) * inv;
        const sp = Math.hypot(vel[i], vel[i + 1], vel[i + 2]);
        if (sp > 12) { const f = 12 / sp; vel[i] *= f; vel[i + 1] *= f; vel[i + 2] *= f; }
      }
    }
  }
}
