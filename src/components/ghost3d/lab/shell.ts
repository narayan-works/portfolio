/**
 * Visual thickness for the simulated sheet: a closed shell = outer surface, inner surface (offset
 * along smoothed vertex normals) and a rounded rim strip along the boundary/hem.
 * The simulated surface is the middle of the shell (outer +h/2, inner -h/2 along the normal).
 * Normals point away from the sphere.
 */
import * as THREE from 'three';
/** anything with a particle grid: ClothSim, DropSim */
type ClothSim = { count: number; pos: Float32Array; tris: Uint32Array; active: Uint8Array };

const RIM_STEPS = 6; // rings of the rounded rim profile (0 = outer edge .. RIM_STEPS = inner edge)

export class ClothShell {
  geo = new THREE.BufferGeometry();
  N = 0;
  boundary: number[] = []; // sim vertex ids on the boundary, in loop order
  rimB = new Float32Array(0); // outward in-surface direction per boundary vertex
  normals = new Float32Array(0);

  /** topology only; positions are filled by update() */
  build(sim: ClothSim, sphere: [number, number, number]) {
    const N = sim.count;
    this.N = N;
    const tris = sim.tris;
    // boundary edges = edges used by exactly one triangle; keep orientation of that triangle
    const cnt = new Map<number, number>();
    const key = (a: number, b: number) => (a < b ? a * (N + 1) + b : b * (N + 1) + a);
    for (let t = 0; t < tris.length; t += 3)
      for (let e = 0; e < 3; e++) {
        const k = key(tris[t + e], tris[t + ((e + 1) % 3)]);
        cnt.set(k, (cnt.get(k) || 0) + 1);
      }
    const next = new Map<number, number>();
    for (let t = 0; t < tris.length; t += 3)
      for (let e = 0; e < 3; e++) {
        const a = tris[t + e], b = tris[t + ((e + 1) % 3)];
        if (cnt.get(key(a, b)) === 1) next.set(a, b);
      }
    this.boundary = [];
    if (next.size) {
      let start = next.keys().next().value as number, v = start;
      for (let guard = 0; guard <= next.size; guard++) {
        this.boundary.push(v);
        v = next.get(v)!;
        if (v === start || v === undefined) break;
      }
    }
    const B = this.boundary.length, P = RIM_STEPS + 1;
    const V = 2 * N + B * P;
    this.geo.dispose();
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(V * 3), 3));
    this.geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(V * 3), 3));
    const idx: number[] = [];
    for (let t = 0; t < tris.length; t += 3) {
      const a = tris[t], b = tris[t + 1], c = tris[t + 2];
      idx.push(a, b, c); // outer
      idx.push(N + a, N + c, N + b); // inner (flipped)
    }
    // rim winding: orient so it faces outward (away from the sheet's interior)
    const pos = sim.pos;
    let cx = 0, cy = 0, cz = 0, m = 0;
    for (let k = 0; k < N; k++) if (sim.active[k]) { cx += pos[k * 3]; cy += pos[k * 3 + 1]; cz += pos[k * 3 + 2]; m++; }
    cx /= m || 1; cy /= m || 1; cz /= m || 1;
    let outward = 0;
    for (let i = 0; i < B; i++) {
      const a = this.boundary[i] * 3, b = this.boundary[(i + 1) % B] * 3;
      outward += ((pos[a] + pos[b]) / 2 - cx) * (pos[b] - pos[a]) + 0; // placeholder, real test below
    }
    // use cross(edge, normal) sign vs radial direction
    this.computeNormals(sim, sphere);
    outward = 0;
    for (let i = 0; i < B; i++) {
      const ka = this.boundary[i], kb = this.boundary[(i + 1) % B];
      const a = ka * 3, b = kb * 3;
      const ex = pos[b] - pos[a], ey = pos[b + 1] - pos[a + 1], ez = pos[b + 2] - pos[a + 2];
      const nx = this.normals[a], ny = this.normals[a + 1], nz = this.normals[a + 2];
      // side = cross(e, n): perpendicular to the edge in the surface
      const sx = ey * nz - ez * ny, sy = ez * nx - ex * nz, sz = ex * ny - ey * nx;
      outward += sx * ((pos[a] + pos[b]) / 2 - cx) + sy * ((pos[a + 1] + pos[b + 1]) / 2 - cy) + sz * ((pos[a + 2] + pos[b + 2]) / 2 - cz);
    }
    const flip = outward < 0;
    const rim = (i: number, s: number) => 2 * N + i * P + s;
    for (let i = 0; i < B; i++) {
      const i1 = (i + 1) % B;
      for (let s = 0; s < RIM_STEPS; s++) {
        const a = rim(i, s), b = rim(i1, s), c = rim(i, s + 1), d = rim(i1, s + 1);
        if (flip) idx.push(a, c, b, b, c, d);
        else idx.push(a, b, c, b, d, c);
      }
    }
    this.geo.setIndex(idx);
    this.rimB = new Float32Array(B * 3);
  }

  /** smoothed, sphere-outward vertex normals of the simulated surface */
  computeNormals(sim: ClothSim, sphere: [number, number, number]) {
    const N = sim.count, pos = sim.pos, tris = sim.tris;
    if (this.normals.length !== N * 3) this.normals = new Float32Array(N * 3);
    const n = this.normals;
    n.fill(0);
    for (let t = 0; t < tris.length; t += 3) {
      const a = tris[t] * 3, b = tris[t + 1] * 3, c = tris[t + 2] * 3;
      const e1x = pos[b] - pos[a], e1y = pos[b + 1] - pos[a + 1], e1z = pos[b + 2] - pos[a + 2];
      const e2x = pos[c] - pos[a], e2y = pos[c + 1] - pos[a + 1], e2z = pos[c + 2] - pos[a + 2];
      const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
      for (const q of [a, b, c]) { n[q] += nx; n[q + 1] += ny; n[q + 2] += nz; }
    }
    for (let k = 0; k < N; k++) {
      const i = k * 3;
      let l = Math.hypot(n[i], n[i + 1], n[i + 2]);
      if (l < 1e-12) { n[i] = pos[i] - sphere[0]; n[i + 1] = pos[i + 1] - sphere[1]; n[i + 2] = pos[i + 2] - sphere[2]; l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; }
      let nx = n[i] / l, ny = n[i + 1] / l, nz = n[i + 2] / l;
      if (nx * (pos[i] - sphere[0]) + ny * (pos[i + 1] - sphere[1]) + nz * (pos[i + 2] - sphere[2]) < 0) { nx = -nx; ny = -ny; nz = -nz; }
      n[i] = nx; n[i + 1] = ny; n[i + 2] = nz;
    }
  }

  update(sim: ClothSim, sphere: [number, number, number], thickness: number) {
    this.computeNormals(sim, sphere);
    const N = this.N, pos = sim.pos, n = this.normals, B = this.boundary.length, P = RIM_STEPS + 1;
    const h = Math.max(0, thickness) / 2;
    const gp = this.geo.attributes.position.array as Float32Array;
    const gn = this.geo.attributes.normal.array as Float32Array;
    for (let k = 0; k < N; k++) {
      const i = k * 3, o = (N + k) * 3;
      gp[i] = pos[i] + n[i] * h; gp[i + 1] = pos[i + 1] + n[i + 1] * h; gp[i + 2] = pos[i + 2] + n[i + 2] * h;
      gp[o] = pos[i] - n[i] * h; gp[o + 1] = pos[i + 1] - n[i + 1] * h; gp[o + 2] = pos[i + 2] - n[i + 2] * h;
      gn[i] = n[i]; gn[i + 1] = n[i + 1]; gn[i + 2] = n[i + 2];
      gn[o] = -n[i]; gn[o + 1] = -n[i + 1]; gn[o + 2] = -n[i + 2];
    }
    // rim: outward in-surface direction at each boundary vertex (smoothed along the loop)
    const rb = this.rimB;
    for (let i = 0; i < B; i++) {
      const kp = this.boundary[(i - 1 + B) % B] * 3, kn = this.boundary[(i + 1) % B] * 3, k = this.boundary[i] * 3;
      let tx = pos[kn] - pos[kp], ty = pos[kn + 1] - pos[kp + 1], tz = pos[kn + 2] - pos[kp + 2];
      const nx = n[k], ny = n[k + 1], nz = n[k + 2];
      // side perpendicular to tangent in the surface
      let bx = ty * nz - tz * ny, by = tz * nx - tx * nz, bz = tx * ny - ty * nx;
      const l = Math.hypot(bx, by, bz) || 1;
      rb[i * 3] = bx / l; rb[i * 3 + 1] = by / l; rb[i * 3 + 2] = bz / l;
    }
    // pick outward sign once: compare with direction from sheet centroid
    let cx = 0, cy = 0, cz = 0;
    for (let i = 0; i < B; i++) { const k = this.boundary[i] * 3; cx += pos[k]; cy += pos[k + 1]; cz += pos[k + 2]; }
    cx /= B || 1; cy /= B || 1; cz /= B || 1;
    let sgn = 0;
    for (let i = 0; i < B; i++) { const k = this.boundary[i] * 3; sgn += rb[i * 3] * (pos[k] - cx) + rb[i * 3 + 1] * (pos[k + 1] - cy) + rb[i * 3 + 2] * (pos[k + 2] - cz); }
    const sg = sgn < 0 ? -1 : 1;
    for (let i = 0; i < B; i++) {
      const k = this.boundary[i] * 3;
      const bx = rb[i * 3] * sg, by = rb[i * 3 + 1] * sg, bz = rb[i * 3 + 2] * sg;
      const nx = n[k], ny = n[k + 1], nz = n[k + 2];
      for (let s = 0; s < P; s++) {
        const th = (s / RIM_STEPS) * Math.PI; // 0 outer .. pi inner
        const cth = Math.cos(th), sth = Math.sin(th);
        const o = (2 * N + i * P + s) * 3;
        gp[o] = pos[k] + h * (cth * nx + sth * bx);
        gp[o + 1] = pos[k + 1] + h * (cth * ny + sth * by);
        gp[o + 2] = pos[k + 2] + h * (cth * nz + sth * bz);
        gn[o] = cth * nx + sth * bx; gn[o + 1] = cth * ny + sth * by; gn[o + 2] = cth * nz + sth * bz;
      }
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.normal.needsUpdate = true;
  }
}
