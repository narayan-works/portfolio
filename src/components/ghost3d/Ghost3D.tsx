import { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import trace from './ghost-trace.json';
import drape from './drape.json';

/**
 * Bedsheet ghost: an (invisible) sphere with a thin cloth sheet dropped over it.
 *
 * The drape is solved offline (drape.json, see header of that fit in the report): the crown is a sphere fitted to the
 * logo's head arc, the hanging skirt's width per height is solved so that from the HERO camera (orthographic, looking
 * down 10°) the projected silhouette equals the logo outline, and the hem height per angle is solved so its front edge
 * traces the logo's three hem bumps. Soft vertical folds hang from below the head and line up with the hem bumps; they
 * vanish exactly at the hero-view silhouette points so the outline stays true.
 *
 * Face features are the traced logo shapes (and a few generated ones) defined in hero-screen space and projected onto
 * the cloth, so in the hero view they land exactly where they are in the logo.
 *
 * Units: drape.json is in logo-image units (1 = image width); the scene is that × S.
 */

export const STATE_LIST = ['idle', 'thinking', 'waiting', 'asleep', 'done', 'blocked', 'crashed'] as const;
export type AgentState = (typeof STATE_LIST)[number];
export const BLUE = trace.blue; // #190af8

const D = drape as {
  S: number; pitch: number; R: number; yc: number; cx0: number; ytop: number; yfreeze: number; ylow: number; fold: number;
  M: number; NR: number; yhem: number[]; g: number[]; rows: number[][];
};
const S = D.S;
const PITCH = (D.pitch * Math.PI) / 180;
const CP = Math.cos(PITCH), SP = Math.sin(PITCH);
export const STROKE = 0.0218;
const FOLD_GAIN = 2.2; // fold depth multiplier (folds fade to 0 at the hero silhouette) // logo stroke width (image units), measured from the PNG
export const VIEW_WORLD = S; // the hero view spans exactly the logo frame (1 image unit = S world)

// ---------------------------------------------------------------- drape surface (image units)
const R0 = D.rows[0][0], RDY = D.rows[1][0] - D.rows[0][0];
function section(y: number): [number, number, number] {
  if (y >= D.yc) {
    const w = Math.sqrt(Math.max(D.R * D.R - (y - D.yc) ** 2, 0));
    return [D.cx0, w, w];
  }
  const f = Math.min(D.rows.length - 1.0001, Math.max(0, (y - R0) / RDY));
  const i = Math.floor(f), t = f - i;
  const a = D.rows[i], b = D.rows[i + 1];
  return [a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t];
}
function fold(j: number, y: number) {
  const t = Math.min(1, Math.max(0, (D.yc - 0.03 - y) / (D.yc - 0.03 - D.ylow)));
  const s = Math.sin((j / D.M) * Math.PI * 2);
  return FOLD_GAIN * D.fold * Math.pow(t, 1.4) * D.g[j] * s * s;
}
/** hero-screen point (image units) -> point on the front of the cloth + normal, in scene units */
function surfaceAt(X: number, Y: number, out: Float32Array, o: number, lift: number) {
  let y = Y / CP, c = 0, s = 1, cx = 0, w = 1, d = 1;
  for (let it = 0; it < 14; it++) {
    [cx, w, d] = section(y);
    c = Math.min(1, Math.max(-1, (X - cx) / Math.max(w, 1e-4)));
    s = Math.sqrt(1 - c * c);
    y += (Y - (y * CP - d * s * SP)) / CP;
  }
  const jf = ((Math.atan2(s, c) / (Math.PI * 2)) * D.M + D.M) % D.M;
  const j0 = Math.floor(jf) % D.M, j1 = (j0 + 1) % D.M, tj = jf - Math.floor(jf);
  const f = fold(j0, y) * (1 - tj) + fold(j1, y) * tj;
  const x = cx + (w + f) * c, z = (d + f) * s;
  let nx: number, ny: number, nz: number;
  if (y >= D.yc) [nx, ny, nz] = [x - D.cx0, y - D.yc, z];
  else [nx, ny, nz] = [c / Math.max(w, 1e-4), 0, s / d];
  const l = Math.hypot(nx, ny, nz) || 1;
  out[o] = (x + (nx / l) * lift) * S;
  out[o + 1] = (y + (ny / l) * lift) * S;
  out[o + 2] = (z + (nz / l) * lift) * S;
}

function buildCloth() {
  const { M, NR } = D;
  const n = (NR + 1) * M;
  const pos = new Float32Array(n * 3), aV = new Float32Array(n), aTh = new Float32Array(n);
  for (let i = 0; i <= NR; i++)
    for (let j = 0; j < M; j++) {
      const th = (j / M) * Math.PI * 2, u = i / NR;
      const y = D.ytop + (D.yhem[j] - D.ytop) * u;
      const [cx, w, d] = section(y);
      const f = fold(j, y);
      const k = i * M + j;
      pos[k * 3] = (cx + (w + f) * Math.cos(th)) * S;
      pos[k * 3 + 1] = y * S;
      pos[k * 3 + 2] = (d + f) * Math.sin(th) * S;
      aV[k] = u;
      aTh[k] = th;
    }
  const idx: number[] = [];
  for (let i = 0; i < NR; i++)
    for (let j = 0; j < M; j++) {
      const a = i * M + j, b = i * M + ((j + 1) % M), c = a + M, e = b + M;
      idx.push(a, c, b, b, c, e);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aV', new THREE.BufferAttribute(aV, 1));
  g.setAttribute('aTh', new THREE.BufferAttribute(aTh, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  const nor = g.attributes.normal as THREE.BufferAttribute;
  // orientation: outward on the front
  const k = Math.floor(NR / 2) * M + Math.floor(M / 4);
  if (nor.getZ(k) < 0) {
    for (let i = 0; i < nor.count; i++) nor.setXYZ(i, -nor.getX(i), -nor.getY(i), -nor.getZ(i));
    for (let t = 0; t < idx.length; t += 3) [idx[t + 1], idx[t + 2]] = [idx[t + 2], idx[t + 1]];
    g.setIndex(idx);
  }
  for (let j = 0; j < M; j++) nor.setXYZ(j, 0, 1, 0); // crown apex
  return { cloth: g };
}

// ---------------------------------------------------------------- face features (hero-screen space, image units)
type Poly = number[][];
type Feat = { outer: Poly; holes?: Poly[]; center: number[] };
function strokePoly(pts: [number, number][], hw: number): Poly {
  const L: Poly = [], Rr: Poly = [];
  const nrm = (i: number) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const tx = b[0] - a[0], ty = b[1] - a[1], l = Math.hypot(tx, ty) || 1;
    return [-ty / l, tx / l];
  };
  pts.forEach((p, i) => {
    const [nx, ny] = nrm(i);
    L.push([p[0] + nx * hw, p[1] + ny * hw]);
    Rr.push([p[0] - nx * hw, p[1] - ny * hw]);
  });
  const cap = (p: [number, number], n: number[]) => {
    const a0 = Math.atan2(n[1], n[0]);
    return Array.from({ length: 7 }, (_, k) => [p[0] + Math.cos(a0 - (Math.PI * (k + 1)) / 8) * hw, p[1] + Math.sin(a0 - (Math.PI * (k + 1)) / 8) * hw]);
  };
  const nEnd = nrm(pts.length - 1), nStart = nrm(0);
  return [...L, ...cap(pts[pts.length - 1], nEnd), ...Rr.reverse(), ...cap(pts[0], [-nStart[0], -nStart[1]])];
}
const arc = (cx: number, cy: number, w: number, h: number) =>
  Array.from({ length: 13 }, (_, i) => {
    const t = i / 12;
    return [cx + (t - 0.5) * w, cy + h * Math.sin(t * Math.PI)] as [number, number];
  });

type FaceSet = { eyes: Feat[]; mouth: Feat | null; blink: boolean };
function faceSets(): Record<string, FaceSet> {
  const tr = trace as any;
  const eyeC = tr.happy.eyes.map((e: Feat) => e.center);
  const gen = (pts: [number, number][], c: number[]): Feat => ({ outer: strokePoly(pts, STROKE / 2), center: c });
  return {
    ring: { eyes: tr.happy.eyes, mouth: tr.happy.mouth, blink: true },
    ringQuiet: { eyes: tr.happy.eyes, mouth: null, blink: true },
    closed: { eyes: eyeC.map((c: number[]) => gen(arc(c[0], c[1] - 0.008, 0.044, -0.012), c)), mouth: null, blink: false },
    squint: { eyes: eyeC.map((c: number[]) => gen(arc(c[0], c[1] - 0.012, 0.046, 0.022), c)), mouth: tr.happy.mouth, blink: false },
    sad: { eyes: tr.sad.eyes, mouth: tr.sad.mouth, blink: true },
    dead: { eyes: tr.dead.eyes, mouth: tr.dead.mouth, blink: false },
  };
}

type Params = {
  bob: number; bobHz: number; breath: number; breathHz: number; sink: number; tilt: number; wobble: number;
  flutter: number; dots: number; slump: number; eyeScale: number; gazeFollow: number;
};
const BASE: Params = { bob: 0.04, bobHz: 0.45, breath: 0.01, breathHz: 0.25, sink: 0, tilt: 0, wobble: 0, flutter: 0.5, dots: 0, slump: 0, eyeScale: 1, gazeFollow: 1 };
export const STATES: Record<AgentState, { p: Params; face: string }> = {
  idle: { p: { ...BASE }, face: 'ring' },
  thinking: { p: { ...BASE, bob: 0.03, bobHz: 0.7, breath: 0.02, breathHz: 1.4, wobble: 0.035, flutter: 1, dots: 1, gazeFollow: 0 }, face: 'ringQuiet' },
  waiting: { p: { ...BASE, bob: 0.02, eyeScale: 1.12, gazeFollow: 0.3, flutter: 0.6 }, face: 'ring' },
  asleep: { p: { ...BASE, bob: 0.015, bobHz: 0.18, breath: 0.03, breathHz: 0.2, sink: -0.12, tilt: 0.05, flutter: 0.15, gazeFollow: 0 }, face: 'closed' },
  done: { p: { ...BASE, bob: 0.04, bobHz: 0.55, flutter: 0.7, gazeFollow: 0.5 }, face: 'squint' },
  blocked: { p: { ...BASE, bob: 0.012, bobHz: 0.3, sink: -0.06, tilt: -0.04, slump: 0.06, flutter: 0.15, gazeFollow: 0.15 }, face: 'sad' },
  crashed: { p: { ...BASE, bob: 0.006, sink: -0.04, tilt: 0.12, flutter: 0, gazeFollow: 0 }, face: 'dead' },
};

// ---------------------------------------------------------------- shaders
const DISP = /* glsl */ `
uniform float uTime;
uniform float uFlutter;
vec3 disp(vec3 p) {
  float w = smoothstep(${((D.yc - 0.08) * S).toFixed(3)}, ${(D.ylow * S).toFixed(3)}, p.y);   // 0 at the head, 1 at the hem
  float th = atan(p.z, p.x - ${(D.cx0 * S).toFixed(3)});
  float t = uTime;
  vec3 q = p;
  // body sway; lower cloth lags behind (trailing)
  float sway = uFlutter * w * w;
  q.x += sway * 0.04 * sin(t * 1.1 - w * 1.4 + p.y * 0.8);
  q.z += sway * 0.03 * sin(t * 0.8 + 1.7 - w * 1.2);
  // hem: a slow rolling wave around the edge (three soft lobes, like the logo) + a lighter ripple
  float fl = uFlutter * pow(w, 2.5);
  vec2 dir = normalize(vec2(p.x - ${(D.cx0 * S).toFixed(3)}, p.z) + 1e-5);
  float roll = sin(th * 3.0 - t * 1.5 - w * 0.9);
  float rip = sin(th * 6.0 + t * 2.1 + w * 1.5);
  q.xz += dir * fl * (0.06 * roll + 0.012 * rip);
  q.y += fl * (0.045 * sin(th * 3.0 - t * 1.5 + 1.1) - 0.018 - 0.01 * rip);   // lobes lift and trail, edge hangs a touch longer in motion
  return q;
}
`;
const CLOTH_VERT = /* glsl */ `
${DISP}
varying vec3 vN; varying vec3 vV; varying float vU; varying vec3 vT; varying vec2 vCS;
attribute float aV; attribute float aTh;
void main() {
  vec3 P = disp(position);
  vec4 mv = modelViewMatrix * vec4(P, 1.0);
  vN = normalize(normalMatrix * normal);
  vT = normalize(normalMatrix * vec3(-sin(aTh), 0.0, cos(aTh)));
  vCS = vec2(cos(aTh), sin(aTh));
  vV = -mv.xyz; vU = aV;
  gl_Position = projectionMatrix * mv;
}
`;
const CLOTH_FRAG = /* glsl */ `
uniform vec3 uLit; uniform vec3 uMid; uniform vec3 uShade; uniform vec3 uInner; uniform vec3 uSheen;
varying vec3 vN; varying vec3 vV; varying float vU; varying vec3 vT; varying vec2 vCS;
void main() {
  float vTh = atan(vCS.y, vCS.x);   // seam-free angle
  // soft hanging creases: shading-only (never touches the silhouette), growing toward the hem
  float a = smoothstep(0.18, 0.95, vU);
  float cr = 0.55 * sin(7.0 * vTh + 1.3 + vU * 1.5) + 0.3 * sin(12.0 * vTh + 0.4 - vU * 2.0) + 0.35 * sin(4.0 * vTh + 2.1);
  vec3 N = normalize(normalize(vN) + vT * cr * a * 0.32);
  vec3 V = normalize(vV);
  bool front = gl_FrontFacing;
  if (!front) N = -N;
  vec3 L = normalize(vec3(-0.45, 0.7, 0.6));
  float nd = dot(N, L) * 0.5 + 0.5;
  vec3 col = mix(uShade, uMid, smoothstep(0.12, 0.55, nd));
  col = mix(col, uLit, smoothstep(0.7, 0.97, nd));
  col = mix(col, uShade, a * 0.55 * smoothstep(0.1, 1.0, -cr));        // crease valleys
  col = mix(col, uLit, a * 0.5 * smoothstep(0.3, 1.0, cr));            // crease ridges catch light
  col = mix(col, uShade, smoothstep(0.55, 1.0, vU) * 0.25 * (1.0 - nd));   // a little gathered shade toward the hem
  float fr = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 3.0);
  col = mix(col, uSheen, fr * 0.45 * smoothstep(0.35, 0.8, nd));       // soft fabric sheen on lit edges
  if (!front) col = mix(uInner, col, 0.3) * (0.82 + 0.18 * (1.0 - vU));  // inside of the sheet
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;
const FACE_VERT = /* glsl */ `
${DISP}
void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(disp(position), 1.0); }
`;
const FLAT_FRAG = /* glsl */ `
uniform vec3 uBlue;
void main() { gl_FragColor = vec4(uBlue, 1.0);
  #include <colorspace_fragment>
}
`;

// ---------------------------------------------------------------- shared
let shared: ReturnType<typeof buildShared> | null = null;
function buildShared() {
  const { cloth } = buildCloth();
  const sets = faceSets();
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d')!;
  const gr = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(0,0,0,0.45)');
  gr.addColorStop(0.55, 'rgba(0,0,0,0.18)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = gr;
  x.fillRect(0, 0, 128, 128);
  return { cloth, sets, shadowTex: new THREE.CanvasTexture(c) };
}
const getShared = () => (shared ??= buildShared());

/** split triangles until every edge is shorter than maxLen (2D, image units) */
function subdivide(src: THREE.BufferGeometry, maxLen: number) {
  const p = src.attributes.position as THREE.BufferAttribute;
  const ix = src.index ? Array.from(src.index.array as ArrayLike<number>) : Array.from({ length: p.count }, (_, i) => i);
  let tris: number[][] = [];
  for (let t = 0; t < ix.length; t += 3) tris.push([0, 1, 2].map((k) => [p.getX(ix[t + k]), p.getY(ix[t + k])]).flat());
  const out: number[] = [];
  while (tris.length) {
    const [ax, ay, bx, by, cx, cy] = tris.pop()!;
    const e = [Math.hypot(bx - ax, by - ay), Math.hypot(cx - bx, cy - by), Math.hypot(ax - cx, ay - cy)];
    const m = Math.max(...e);
    if (m <= maxLen) { out.push(ax, ay, 0, bx, by, 0, cx, cy, 0); continue; }
    if (m === e[0]) { const mx = (ax + bx) / 2, my = (ay + by) / 2; tris.push([ax, ay, mx, my, cx, cy], [mx, my, bx, by, cx, cy]); }
    else if (m === e[1]) { const mx = (bx + cx) / 2, my = (by + cy) / 2; tris.push([ax, ay, bx, by, mx, my], [ax, ay, mx, my, cx, cy]); }
    else { const mx = (cx + ax) / 2, my = (cy + ay) / 2; tris.push([ax, ay, bx, by, mx, my], [mx, my, bx, by, cx, cy]); }
  }
  src.dispose();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(out), 3));
  return g;
}

/** frontal-projected feature: a flat triangulation in hero-screen space, re-projected onto the cloth when it moves */
class FeatureMesh {
  base: Float32Array; center: number[]; geo: THREE.BufferGeometry; mesh: THREE.Mesh; appear = 0;
  constructor(f: Feat, mat: THREE.Material) {
    const shape = new THREE.Shape(f.outer.map((p) => new THREE.Vector2(p[0], p[1])));
    (f.holes || []).forEach((h) => shape.holes.push(new THREE.Path(h.map((p) => new THREE.Vector2(p[0], p[1])))));
    const sg = subdivide(new THREE.ShapeGeometry(shape), 0.006);
    const p = sg.attributes.position as THREE.BufferAttribute;
    this.base = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) {
      this.base[i * 2] = p.getX(i);
      this.base[i * 2 + 1] = p.getY(i);
    }
    this.center = f.center;
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p.count * 3), 3));
    sg.dispose();
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.layers.enable(1); // part of the outline mask
    this.mesh.visible = false;
  }
  update(sx: number, sy: number, ox: number, oy: number) {
    const a = this.geo.attributes.position as THREE.BufferAttribute;
    const arr = a.array as Float32Array;
    const [cx, cy] = this.center;
    for (let i = 0; i < this.base.length / 2; i++) {
      const X = cx + (this.base[i * 2] - cx) * sx + ox;
      const Y = cy + (this.base[i * 2 + 1] - cy) * sy + oy;
      surfaceAt(X, Y, arr, i * 3, 0.004);
    }
    a.needsUpdate = true;
  }
}

const damp = (c: number, t: number, r: number, dt: number) => c + (t - c) * (1 - Math.exp(-r * dt));

type GhostProps = { debugTime?: number; state: AgentState; motion: boolean; outline: OutlineMode; outlineStyle: OutlineStyle; pointer: React.MutableRefObject<{ x: number; y: number }>; minOutlinePx: number };

function Ghost({ debugTime, state, motion, outline, outlineStyle, pointer, minOutlinePx }: GhostProps) {
  const sh = useMemo(getShared, []);
  const root = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const faceGroup = useRef<THREE.Group>(null);
  const dots = useRef<THREE.Group>(null);
  const shadow = useRef<THREE.Mesh>(null);
  const clothRef = useRef<THREE.Mesh>(null);

  const mats = useMemo(() => {
    const c = (h: string) => new THREE.Color(h);
    const uTime = { value: 0 }, uFlutter = { value: 0 };
    const cloth = new THREE.ShaderMaterial({
      vertexShader: CLOTH_VERT, fragmentShader: CLOTH_FRAG, side: THREE.DoubleSide,
      uniforms: { uTime, uFlutter, uLit: { value: c('#ffffff') }, uMid: { value: c('#eceefe') }, uShade: { value: c('#c6ccf7') }, uInner: { value: c('#9ea8ef') }, uSheen: { value: c('#ffffff') } },
    });
    // silhouette mask for the screen-space outline (same vertex motion as the cloth)
    const mask = new THREE.ShaderMaterial({ vertexShader: FACE_VERT, fragmentShader: 'void main(){ gl_FragColor = vec4(1.0); }', side: THREE.DoubleSide, uniforms: { uTime, uFlutter } });
    const dot = new THREE.MeshBasicMaterial({ color: BLUE });
    const face = new THREE.ShaderMaterial({ vertexShader: FACE_VERT, fragmentShader: FLAT_FRAG, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, uniforms: { uTime, uFlutter, uBlue: { value: c(BLUE) } } });
    return { uTime, uFlutter, cloth, mask, dot, face, shadow: new THREE.MeshBasicMaterial({ map: sh.shadowTex, transparent: true, depthWrite: false }) };
  }, []);

  const feats = useMemo(() => {
    const out: Record<string, { eyes: FeatureMesh[]; mouth: FeatureMesh | null; blink: boolean }> = {};
    Object.entries(sh.sets).forEach(([k, s]) => {
      out[k] = { eyes: s.eyes.map((e) => new FeatureMesh(e, mats.face)), mouth: s.mouth ? new FeatureMesh(s.mouth, mats.face) : null, blink: s.blink };
    });
    return out;
  }, []);
  useEffect(() => {
    const g = faceGroup.current;
    if (!g) return;
    Object.values(feats).forEach((f) => [...f.eyes, ...(f.mouth ? [f.mouth] : [])].forEach((m) => g.add(m.mesh)));
    return () => {
      Object.values(feats).forEach((f) => [...f.eyes, ...(f.mouth ? [f.mouth] : [])].forEach((m) => { g.remove(m.mesh); m.geo.dispose(); }));
    };
  }, [feats]);

  const live = useRef<Params>({ ...STATES[state].p });
  const ck = useRef({ t: 0, enter: 0, blinkNext: 1.8, blinkStart: -1, glanceNext: 3, glanceEnd: 0, gx: 0, gy: 0 });
  const gaze = useRef({ x: 0, y: 0, tx: 0, ty: 0 });
  const prev = useRef(state);
  useEffect(() => {
    if (prev.current !== state) {
      prev.current = state;
      ck.current.enter = ck.current.t;
    }
  }, [state]);

  const pivotY = D.ylow * S;

  useFrame((_, raw) => {
    const dt = Math.min(raw, 0.05);
    const c = ck.current;
    if (debugTime !== undefined) c.t = debugTime; // ?t= freezes the clock (screenshots)
    else if (motion) c.t += dt;
    const t = c.t, te = t - c.enter;
    const L = live.current, T = STATES[state].p;
    (Object.keys(T) as (keyof Params)[]).forEach((k) => (L[k] = motion && debugTime === undefined ? damp(L[k], T[k], 6, dt) : T[k]));
    mats.uTime.value = t;
    mats.uFlutter.value = motion ? L.flutter : 0;

    // events
    let hop = 0, sq = 0, jitter = 0;
    if (motion) {
      if (state === 'done' && te < 0.8) {
        const p = te / 0.5;
        hop = p < 1 ? Math.sin(p * Math.PI) * 0.22 : 0;
        sq = te < 0.07 ? (te / 0.07) * 0.06 : p < 1 ? -0.04 * Math.sin(p * Math.PI) : 0.05 * Math.exp(-(te - 0.5) * 12) * Math.cos((te - 0.5) * 30);
      }
      if (state === 'waiting') {
        const ph = (te % 1.9) / 0.4;
        if (ph < 1) hop = Math.sin(ph * Math.PI) * 0.06;
      }
      if (state === 'crashed') jitter = Math.exp(-te * 3.5) * Math.sin(te * 55) * 0.05;
      if (state === 'thinking') sq += Math.sin(t * Math.PI * 2 * 1.4) * 0.012;
      sq += Math.sin(t * Math.PI * 2 * L.breathHz) * L.breath;
    }
    sq += L.slump;

    // gaze: eyes slide in screen space, body turns a little after them
    let gx = pointer.current.x * 0.012 * L.gazeFollow, gy = pointer.current.y * 0.008 * L.gazeFollow;
    if (state === 'thinking') { gx = 0.01 * Math.sin(t * 1.8) + 0.004; gy = 0.01; }
    if (state === 'idle' && motion) {
      if (t > c.glanceNext) { c.gx = (Math.random() - 0.5) * 0.02; c.gy = (Math.random() - 0.3) * 0.01; c.glanceEnd = t + 0.8; c.glanceNext = t + 3 + Math.random() * 4; }
      if (t < c.glanceEnd) { gx = c.gx; gy = c.gy; }
    }
    if (!motion) { gx = 0; gy = 0; }
    const G = gaze.current;
    G.x = damp(G.x, gx, motion ? 16 : 1e3, motion ? dt : 1);
    G.y = damp(G.y, gy, motion ? 16 : 1e3, motion ? dt : 1);
    G.tx = damp(G.tx, G.x, 3, motion ? dt : 1);
    G.ty = damp(G.ty, G.y, 3, motion ? dt : 1);

    if (root.current) root.current.position.set(jitter, L.sink + Math.sin(t * Math.PI * 2 * L.bobHz) * L.bob * (motion ? 1 : 0) + hop, 0);
    if (body.current) {
      body.current.rotation.set(-G.ty * 4, G.tx * 9, L.tilt + Math.sin(t * 2.6) * L.wobble * (motion ? 1 : 0) + jitter * 1.2, 'YXZ');
      body.current.scale.set(1 + sq * 0.7, 1 - sq, 1 + sq * 0.7);
      body.current.position.y = pivotY * sq;
    }
    if (shadow.current) {
      const lift = Math.max(0, (root.current?.position.y ?? 0) - L.sink);
      const s = 2.3 * (1 - lift * 0.5);
      shadow.current.scale.set(s, s * 0.8, 1);
      (shadow.current.material as THREE.MeshBasicMaterial).opacity = 1 - lift;
    }

    // blink: ~4 frames down, short hold, ~3 up
    let blink = 1;
    if (motion && feats[STATES[state].face].blink) {
      if (c.blinkStart < 0 && t > c.blinkNext) c.blinkStart = t;
      if (c.blinkStart >= 0) {
        const b = t - c.blinkStart;
        if (b < 0.067) blink = 1 - b / 0.067;
        else if (b < 0.1) blink = 0.06;
        else if (b < 0.15) blink = (b - 0.1) / 0.05;
        else { c.blinkStart = -1; c.blinkNext = t + 2 + Math.random() * 3.5; if (Math.random() < 0.2) c.blinkNext = t + 0.3; }
        blink = Math.max(0.06, blink);
      }
    }

    // faces: active set pops in, others hide
    const active = STATES[state].face;
    Object.entries(feats).forEach(([k, f]) => {
      const on = k === active;
      [...f.eyes, ...(f.mouth ? [f.mouth] : [])].forEach((m, idx) => {
        const isEye = idx < f.eyes.length;
        m.appear = on ? (motion && debugTime === undefined ? damp(m.appear, 1, 18, dt) : 1) : 0;
        m.mesh.visible = m.appear > 0.02;
        if (!m.mesh.visible) return;
        const a = m.appear;
        const es = isEye ? L.eyeScale : 1;
        m.update(a * es, a * es * (isEye ? blink : 1), isEye ? G.x : G.x * 0.4, isEye ? G.y : G.y * 0.4);
      });
    });

    if (dots.current) {
      dots.current.visible = L.dots > 0.01;
      dots.current.rotation.y = t * 2.2;
      dots.current.children.forEach((d, i) => d.scale.setScalar(Math.max(1e-4, L.dots * (0.75 + 0.25 * Math.sin(t * 6 + i * 2.1)))));
    }
  });

  const minHem = Math.min(...D.yhem) * S;
  return (
    <>
      <ScreenOutline cloth={clothRef} maskMat={mats.mask} mode={outline} styleName={outlineStyle} minPx={minOutlinePx} />
      <group ref={root}>
        <group ref={body}>
          <mesh ref={clothRef} geometry={sh.cloth} material={mats.cloth} frustumCulled={false} onUpdate={(m) => m.layers.enable(1)} />
          <group ref={faceGroup} />
        </group>
        <group ref={dots} position={[D.cx0 * S, D.ytop * S + 0.32, 0]} rotation={[0.3, 0, 0.1]} visible={false}>
          {[0, 1, 2].map((i) => (
            <mesh key={i} position={[Math.cos((i / 3) * Math.PI * 2) * 0.38, 0, Math.sin((i / 3) * Math.PI * 2) * 0.38]} material={mats.dot}>
              <sphereGeometry args={[0.065, 14, 10]} />
            </mesh>
          ))}
        </group>
      </group>
      <mesh ref={shadow} position={[D.cx0 * S - 0.05, minHem - 0.12, 0]} rotation={[-Math.PI / 2, 0, 0]} material={mats.shadow} renderOrder={-1} onUpdate={(m) => m.layers.set(2)}>
        <planeGeometry args={[1, 1]} />
      </mesh>
    </>
  );
}

// ---------------------------------------------------------------- screen-space outline (jump flood)
export const OUTLINE_MODES = ['none', 'hairline', 'light', 'medium', 'logo'] as const;
export type OutlineMode = (typeof OUTLINE_MODES)[number];
export const OUTLINE_STYLES = ['blue', 'lavender', 'glow'] as const;
export type OutlineStyle = (typeof OUTLINE_STYLES)[number];
/** width as a fraction of canvas height: at 600px -> 1.5 / 3 / 5 / 13px (logo = the PNG's stroke) */
const OUTLINE_FRAC: Record<OutlineMode, number> = { none: 0, hairline: 0.0025, light: 0.005, medium: 0.0085, logo: STROKE };
const OUTLINE_COLOR: Record<OutlineStyle, string> = { blue: BLUE, lavender: '#8f88ff', glow: '#b8b2ff' };

/** the outline is measured on a mask rendered at SS x the screen resolution (and multisampled), so its outer edge isn't stair-stepped */
const SS = 2;
const QUAD_VERT = 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }';
const SEED_FRAG = /* glsl */ `
uniform sampler2D tMask; uniform vec2 uRes;
void main() {
  vec2 px = gl_FragCoord.xy;
  float m = texture2D(tMask, px / uRes).r;
  gl_FragColor = m > 0.5 ? vec4(px, 0.0, 1.0) : vec4(-9999.0, -9999.0, 0.0, 1.0);
}`;
const JFA_FRAG = /* glsl */ `
uniform sampler2D tPrev; uniform vec2 uRes; uniform float uStep;
void main() {
  vec2 px = gl_FragCoord.xy;
  vec2 best = vec2(-9999.0); float bd = 1e9;
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
    vec2 c = texture2D(tPrev, (px + vec2(float(i), float(j)) * uStep) / uRes).xy;
    float d = distance(px, c);
    if (d < bd) { bd = d; best = c; }
  }
  gl_FragColor = vec4(best, 0.0, 1.0);
}`;
const COMP_FRAG = /* glsl */ `
uniform sampler2D tJfa; uniform vec2 uRes; uniform float uW; uniform vec3 uColor; uniform float uGlow; uniform float uSS;
void main() {
  vec2 px = gl_FragCoord.xy * uSS;                                     // screen pixel -> flood-fill (supersampled) pixel
  float d = distance(px, texture2D(tJfa, px / uRes).xy);
  float solid = clamp(uW + 0.5 * uSS - d, 0.0, uSS) / uSS;           // even width, antialiased over one screen pixel
  float glow = pow(1.0 - smoothstep(0.0, uW * 2.4, d), 2.0) * 0.85;   // soft rim-light halo
  float a = mix(solid, glow, uGlow);
  gl_FragColor = vec4(uColor, 1.0);
  #include <colorspace_fragment>
  gl_FragColor.a = a;
}`;

export function ScreenOutline({ cloth, maskMat, mode, styleName, minPx }: { cloth: React.RefObject<THREE.Mesh | null>; maskMat: THREE.Material; mode: OutlineMode; styleName: OutlineStyle; minPx: number }) {
  const r = useMemo(() => {
    const opt = { depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter };
    const mask = new THREE.WebGLRenderTarget(1, 1, { ...opt, depthBuffer: true, samples: 4 });
    const a = new THREE.WebGLRenderTarget(1, 1, { ...opt, type: THREE.HalfFloatType });
    const b = new THREE.WebGLRenderTarget(1, 1, { ...opt, type: THREE.HalfFloatType });
    const res = { value: new THREE.Vector2(1, 1) };
    const mk = (frag: string, u: Record<string, THREE.IUniform>, extra: Partial<THREE.ShaderMaterialParameters> = {}) =>
      new THREE.ShaderMaterial({ vertexShader: QUAD_VERT, fragmentShader: frag, uniforms: { uRes: res, ...u }, depthTest: false, depthWrite: false, ...extra });
    const seed = mk(SEED_FRAG, { tMask: { value: mask.texture } });
    const jfa = mk(JFA_FRAG, { tPrev: { value: null }, uStep: { value: 1 } });
    const comp = mk(COMP_FRAG, { tJfa: { value: null }, uW: { value: 3 }, uColor: { value: new THREE.Color(BLUE) }, uGlow: { value: 0 }, uSS: { value: SS } }, { transparent: true });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), seed);
    quad.frustumCulled = false;
    const scene = new THREE.Scene();
    scene.add(quad);
    return { mask, a, b, res, seed, jfa, comp, quad, scene, cam: new THREE.OrthographicCamera(), buf: new THREE.Vector2(), clear: new THREE.Color() };
  }, []);
  useEffect(() => () => { [r.mask, r.a, r.b].forEach((t) => t.dispose()); [r.seed, r.jfa, r.comp].forEach((m) => m.dispose()); }, [r]);

  useFrame(({ gl, scene, camera, size }) => {
    const dpr = gl.getPixelRatio();
    const wCss = mode === 'none' ? 0 : Math.max(OUTLINE_FRAC[mode] * size.height, minPx);
    const W = wCss * dpr * SS; // in flood-fill pixels
    const keepLayers = camera.layers.mask, keepAuto = gl.autoClear;
    gl.getClearColor(r.clear);
    const keepAlpha = gl.getClearAlpha();
    let src = r.a;
    if (W > 0 && cloth.current) {
      gl.getDrawingBufferSize(r.buf);
      const w = r.buf.x * SS, h = r.buf.y * SS;
      if (r.mask.width !== w || r.mask.height !== h) [r.mask, r.a, r.b].forEach((t) => t.setSize(w, h));
      r.res.value.set(w, h);
      // 1. silhouette mask (cloth only)
      const swapped: [THREE.Mesh, THREE.Material | THREE.Material[]][] = [];
      scene.traverse((o) => {
        const me = o as THREE.Mesh;
        if (me.isMesh && me.layers.isEnabled(1)) { swapped.push([me, me.material]); me.material = maskMat; }
      });
      camera.layers.set(1);
      gl.setClearColor(0x000000, 0);
      gl.setRenderTarget(r.mask);
      gl.clear();
      gl.render(scene, camera);
      swapped.forEach(([me, mat]) => (me.material = mat));
      camera.layers.mask = keepLayers;
      // 2. jump flood -> nearest silhouette pixel for every pixel
      r.quad.material = r.seed;
      gl.setRenderTarget(r.a);
      gl.render(r.scene, r.cam);
      let dst = r.b;
      const reach = styleName === 'glow' ? W * 2.4 : W + 1;
      for (let step = 2 ** Math.ceil(Math.log2(Math.max(2, reach + 1))); step >= 1; step /= 2) {
        r.jfa.uniforms.tPrev.value = src.texture;
        r.jfa.uniforms.uStep.value = step;
        r.quad.material = r.jfa;
        gl.setRenderTarget(dst);
        gl.render(r.scene, r.cam);
        [src, dst] = [dst, src];
      }
    }
    // 3. screen: ground shadow, outline band (under the cloth), then the ghost
    gl.setRenderTarget(null);
    gl.setClearColor(r.clear, keepAlpha);
    gl.clear();
    gl.autoClear = false;
    camera.layers.set(2);
    gl.render(scene, camera);
    camera.layers.mask = keepLayers;
    if (W > 0 && cloth.current) {
      r.comp.uniforms.tJfa.value = src.texture;
      r.comp.uniforms.uW.value = W;
      r.comp.uniforms.uGlow.value = styleName === 'glow' ? 1 : 0;
      (r.comp.uniforms.uColor.value as THREE.Color).set(OUTLINE_COLOR[styleName]);
      r.quad.material = r.comp;
      gl.render(r.scene, r.cam);
    }
    gl.render(scene, camera);
    gl.autoClear = keepAuto;
  }, 1);
  return null;
}

// ---------------------------------------------------------------- camera
/** angle (deg) from the hero camera to the face's own front; front view = hero yaw + this */
export const FACE_YAW = (() => {
  const tr = trace as any;
  const e = tr.happy.eyes;
  const X = (e[0].center[0] + e[1].center[0]) / 2, Y = (e[0].center[1] + e[1].center[1]) / 2;
  const o = new Float32Array(3);
  surfaceAt(X, Y, o, 0, 0);
  return (Math.atan2(o[0] - D.cx0 * S, o[2]) * 180) / Math.PI;
})();

function heroPos(yawOffsetDeg = 0, pitchDeg = D.pitch) {
  const y = (yawOffsetDeg * Math.PI) / 180, p = (pitchDeg * Math.PI) / 180;
  return new THREE.Vector3(Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)).multiplyScalar(20);
}

function CameraRig({ resetKey, mini, yaw, pitch }: { resetKey: number; mini: boolean; yaw: number; pitch: number }) {
  const { camera, size } = useThree();
  useEffect(() => {
    camera.position.copy(heroPos(yaw, pitch));
    camera.up.set(0, 1, 0);
    camera.lookAt(0, 0, 0);
    camera.zoom = size.height / VIEW_WORLD;
    camera.updateProjectionMatrix();
  }, [resetKey, size.height, yaw, pitch]);
  if (mini) return null;
  return <OrbitControls key={resetKey} enableDamping dampingFactor={0.08} target={[0, 0, 0]} minZoom={size.height / 12} maxZoom={size.height / 1.2} />;
}

export default function Ghost3D({
  debugTime, state, motion, outline = 'light', outlineStyle = 'blue', resetKey, pointer, mini = false, yaw = 0, pitch = D.pitch, minOutlinePx = 1,
}: {
  debugTime?: number; state: AgentState; motion: boolean; outline?: OutlineMode; outlineStyle?: OutlineStyle; resetKey: number; pointer: React.MutableRefObject<{ x: number; y: number }>;
  mini?: boolean; yaw?: number; pitch?: number; minOutlinePx?: number;
}) {
  return (
    <Canvas orthographic flat dpr={mini ? 2 : [1, 2]} gl={{ alpha: true, antialias: true }} camera={{ position: heroPos(yaw, pitch).toArray(), near: 0.1, far: 60, zoom: 100 }} style={{ width: '100%', height: '100%', display: 'block' }}>
      <Ghost debugTime={debugTime} state={state} motion={motion} outline={outline} outlineStyle={outlineStyle} pointer={pointer} minOutlinePx={minOutlinePx} />
      <CameraRig resetKey={resetKey} mini={mini} yaw={yaw} pitch={pitch} />
    </Canvas>
  );
}
