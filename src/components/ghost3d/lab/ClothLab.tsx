/**
 * /avatar/cloth-lab — the ghost editor. The drape is procedural (see drapeShape.ts): the sheet is laid on a
 * body read from the logo silhouette, so a handful of sliders is enough to land on the logo in 3D.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import trace from '../ghost-trace.json';
import drape from '../drape.json';
import { ScreenOutline, OUTLINE_MODES, OUTLINE_STYLES, type OutlineMode, type OutlineStyle } from '../Ghost3D';
import { ClothSim, type SimParams } from './clothSim';
import { ClothShell } from './shell';
import { FaceRig, EYE_DEFAULTS, S, type EyeParams } from './eyes';
import { ProceduralDrape, HEAD, PIVOT_Y, type DrapeParams } from './drapeShape';

const PITCH = drape.pitch; // hero camera pitch, same as /avatar
const headCentre = (d: DrapeParams): [number, number, number] => { // where the head sphere's centre is now: slid sideways, lifted, and tipped forward about the hem
  const dy = HEAD.c[1] - PIVOT_Y * S, a = d.headPitch ?? 0;
  return [HEAD.c[0] + (d.headX ?? 0) * S, PIVOT_Y * S + dy * Math.cos(a) + (d.lift ?? 0) * S, dy * Math.sin(a)];
};
const SPHERE_C: [number, number, number] = [drape.cx0 * S, drape.yc * S, 0];
/** only used to build the sheet grid (topology); positions come from ProceduralDrape */
const GRID: SimParams = {
  radius: 0.75, offX: 0, offZ: 0, friction: 0, size: 6, shape: 'circle', corner: 0.5, res: 110, dropHeight: 0, rotY: 0, tilt: 0,
  stretch: 1, shear: 1, bend: 0.5, mass: 1, damping: 1, collision: 0.02, sheet: 0.03, body: 1, full: 0.1, width: 1,
  pin: false, pinStrength: 0, gravity: 0, windDir: 0, windStrength: 0, gust: 0, push: false, pushRadius: 0.3, pushStrength: 0,
  substeps: 1, iterations: 1,
};
/** the signed-off ghost: values frozen from the lab (ghost-drape-2026-12-10T23-11-25.json) */
export const DRAPE_DEFAULTS: DrapeParams = { width: 1, scallop: 1.4, flare: 0.88, lobes: 5, depthVar: 0.5, pitchVar: 0.35, seed: 3, length: 0, folds: 0, foldCount: 7, sway: 0.64, lean: 0, thickness: 0.006 };
export type Look = { bg: 'green' | 'dark' | 'transparent'; outline: OutlineMode; ocolor: OutlineStyle; overlay: boolean };
const LOOK_DEFAULTS: Look = { bg: 'green', outline: 'light', ocolor: 'blue', overlay: true };
const GREEN = '#38bb39';
const mono = "'Geist Mono', ui-monospace, SFMono-Regular, Menlo, monospace";

type Ctl =
  | { k: string; label: string; t: 'range'; min: number; max: number; step: number }
  | { k: string; label: string; t: 'select'; opts: string[] }
  | { k: string; label: string; t: 'bool' }
  | { k: string; label: string; t: 'color' };
const DRAPE_GROUP: Ctl[] = [
  { k: 'width', label: 'body width', t: 'range', min: 0.8, max: 1.2, step: 0.005 },
  { k: 'flare', label: 'left sweep', t: 'range', min: 0, max: 1.5, step: 0.01 },
  { k: 'length', label: 'length', t: 'range', min: -0.08, max: 0.1, step: 0.002 },
  { k: 'lean', label: 'lean', t: 'range', min: -1, max: 1, step: 0.01 },
  { k: 'lobes', label: 'number of ends (wave pitch)', t: 'range', min: 2, max: 14, step: 1 },
  { k: 'depthVar', label: 'depth variation', t: 'range', min: 0, max: 1, step: 0.01 },
  { k: 'pitchVar', label: 'spacing variation', t: 'range', min: 0, max: 1, step: 0.01 },
  { k: 'scallop', label: 'lobe depth', t: 'range', min: 0, max: 2, step: 0.01 },
  { k: 'folds', label: 'cloth flow', t: 'range', min: 0, max: 1, step: 0.01 },
  { k: 'sway', label: 'hem flow', t: 'range', min: 0, max: 1, step: 0.01 },
  { k: 'thickness', label: 'sheet thickness', t: 'range', min: 0, max: 0.12, step: 0.002 },
];
const EYE_GROUP: Ctl[] = [
  { k: 'expression', label: 'expression', t: 'select', opts: ['happy', 'sad', 'dead', 'neutral'] },
  { k: 'size', label: 'eye size', t: 'range', min: 0.3, max: 2, step: 0.01 },
  { k: 'spacing', label: 'gap between eyes', t: 'range', min: 0, max: 0.2, step: 0.002 },
  { k: 'posX', label: 'face x', t: 'range', min: -0.2, max: 0.25, step: 0.002 },
  { k: 'posY', label: 'face y', t: 'range', min: -0.15, max: 0.25, step: 0.002 },
  { k: 'lineWeight', label: 'eye line weight', t: 'range', min: 0.3, max: 3, step: 0.05 },
  { k: 'gaze', label: 'eyes follow cursor', t: 'bool' },
  { k: 'mouth', label: 'mouth', t: 'bool' },
  { k: 'mouthSize', label: 'mouth size', t: 'range', min: 0.3, max: 2, step: 0.01 },
];

// ------------------------------------------------------------------ shading (matches /avatar)
const CLOTH_VERT = /* glsl */ `
varying vec3 vN; varying vec3 vV; varying float vY; varying float vIn;
void main() {
  vIn = dot(normal.xz, position.xz - vec2(0.05, 0.0)); // < 0 on the inside of the skirt
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal); vV = -mv.xyz; vY = position.y;
  gl_Position = projectionMatrix * mv;
}`;
const CLOTH_FRAG = /* glsl */ `
uniform vec3 uLit; uniform vec3 uMid; uniform vec3 uShade; uniform vec3 uInner; uniform vec3 uSheen;
varying vec3 vN; varying vec3 vV; varying float vY; varying float vIn;
void main() {
  vec3 N = normalize(vN); vec3 V = vec3(0.0, 0.0, 1.0);
  if (N.z < 0.0) N = -N;   // orthographic: face the camera on both sides, so the inside shades like the outside
  vec3 L = normalize(vec3(-0.45, 0.7, 0.6));
  float nd = dot(N, L) * 0.5 + 0.5;
  vec3 col = mix(uShade, uMid, smoothstep(0.05, 0.6, nd));            // wide, soft ramp = matte fabric
  col = mix(col, uLit, smoothstep(0.6, 1.0, nd));
  float low = smoothstep(-0.2, -1.3, vY);
  col = mix(col, uShade, low * 0.22 * (1.0 - nd));
  float fr = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 3.0);
  col = mix(col, uSheen, fr * 0.12 * smoothstep(0.35, 0.8, nd));   // faint matte sheen
  if (vIn < 0.0) col = mix(uShade, uInner, 0.4) * mix(1.0, 0.92, smoothstep(0.0, 0.6, 1.0 - nd)); // inside of the skirt: one shade, so it reads as the inside of the same sheet
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

// ------------------------------------------------------------------ scene
export type Live = { d: DrapeParams; eyes: EyeParams; paused: boolean; rebind: number; /** where the eyes look (-1..1, y up); overrides the canvas pointer. Lets a page drive the gaze. */ look?: { x: number; y: number } };

export function ClothScene({ live, look, exporter, shadow = true }: { live: React.MutableRefObject<Live>; look: Look; exporter: React.MutableRefObject<(() => object) | null>; /** the soft ground shadow under the ghost */ shadow?: boolean }) {
  const clothRef = useRef<THREE.Mesh>(null);
  const shell = useMemo(() => new ClothShell(), []);
  const sim = useMemo(() => new ClothSim(SPHERE_C, GRID, -9), []);
  const proc = useMemo(() => new ProceduralDrape(), []);
  const face = useMemo(() => new FaceRig(), []);
  const [geo, setGeo] = useState<THREE.BufferGeometry | null>(null);
  const mats = useMemo(() => {
    const c = (h: string) => new THREE.Color(h);
    return {
      cloth: new THREE.ShaderMaterial({ vertexShader: CLOTH_VERT, fragmentShader: CLOTH_FRAG, side: THREE.DoubleSide, uniforms: { uLit: { value: c('#ffffff') }, uMid: { value: c('#f8f8fa') }, uShade: { value: c('#e1e2ea') }, uInner: { value: c('#c8cad6') }, uSheen: { value: c('#ffffff') } } }),
      mask: new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide }),
    };
  }, []);
  const shadowTex = useMemo(() => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 128;
    const x = cv.getContext('2d')!;
    const gr = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(0,0,0,0.45)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.18)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(cv);
  }, []);
  const st = useRef({ eyesKey: '', drapeKey: '', rebind: -1, t: 0, blinkNext: 2, blinkStart: -1, gx: 0, gy: 0, seen: -1, bindT: -9, camLag: undefined as number | undefined });

  useEffect(() => {
    proc.bind(sim);
    proc.update(sim, live.current.d, 0, 0);
    shell.build(sim, SPHERE_C);
    shell.update(sim, SPHERE_C, live.current.d.thickness);
    setGeo(shell.geo);
  }, []);

  exporter.current = () => {
    const map = new Int32Array(sim.count).fill(-1);
    const verts: number[] = [];
    for (let k = 0, m = 0; k < sim.count; k++) if (sim.active[k]) { map[k] = m++; verts.push(+sim.pos[k * 3].toFixed(5), +sim.pos[k * 3 + 1].toFixed(5), +sim.pos[k * 3 + 2].toFixed(5)); }
    const b = face.exportBinding();
    Object.values(b.grids).forEach((gg: any) => (gg.tri = gg.tri.map((i: number) => (i >= 0 ? map[i] : -1))));
    return {
      kind: 'ghost-drape', version: 2, createdAt: new Date().toISOString(),
      units: 'scene units; hero view = orthographic, pitch ' + PITCH + ', frame height ' + S,
      params: { drape: live.current.d, eyes: live.current.eyes },
      mesh: { vertexCount: verts.length / 3, positions: verts, indices: Array.from(sim.tris, (i) => map[i]) },
      face: b,
    };
  };

  useFrame((state, raw) => {
    const L = live.current, s = st.current, mesh = clothRef.current;
    if (!geo || !mesh) return;
    if (!L.paused) s.t += raw;
    proc.update(sim, L.d, s.t, 0);
    shell.update(sim, SPHERE_C, L.d.thickness);
    const key = JSON.stringify(L.eyes);
    if (key !== s.eyesKey) { s.eyesKey = key; face.setParams(L.eyes); face.layout(L.eyes); }
    let blink = 1;
    const tt = state.clock.elapsedTime;
    if (L.eyes.blinkRate > 0 && L.eyes.expression !== 'dead' && (L.eyes.joy ?? 0) < 0.5) {
      if (s.blinkStart < 0 && tt > s.blinkNext) s.blinkStart = tt;
      if (s.blinkStart >= 0) {
        const b = tt - s.blinkStart;
        blink = b < 0.067 ? 1 - b / 0.067 : b < 0.1 ? 0.06 : b < 0.15 ? (b - 0.1) / 0.05 : 1;
        if (b >= 0.15) { s.blinkStart = -1; s.blinkNext = tt + (60 / L.eyes.blinkRate) * (0.6 + Math.random() * 0.8); }
        blink = Math.max(0.06, blink);
      }
    }
    // The face is the front of a head (a sphere) inside the sheet, projected out through the cloth like a glow.
    // The head has a little inertia: when the ghost is spun it trails the cloth, and it turns toward the cursor.
    const dt = Math.min(raw, 1 / 20);
    const alpha = Math.atan2(state.camera.position.x, state.camera.position.z); // how far the view has been spun round the ghost
    if (s.camLag === undefined) s.camLag = alpha;
    let da = alpha - s.camLag; da = Math.atan2(Math.sin(da), Math.cos(da));
    s.camLag += da * (1 - Math.exp(-dt / 0.22));
    let spinLag = alpha - s.camLag; spinLag = Math.atan2(Math.sin(spinLag), Math.cos(spinLag));
    const gp = L.look ?? state.pointer;
    const tgtAz = L.eyes.gaze ? -gp.x * 0.55 : 0, tgtEl = L.eyes.gaze ? gp.y * 0.25 : 0;
    s.gx += (tgtAz - s.gx) * (1 - Math.exp(-dt / 0.14)); s.gy += (tgtEl - s.gy) * (1 - Math.exp(-dt / 0.14));
    const R = HEAD.r;
    const az0 = Math.PI / 2 - Math.asin(Math.max(-0.95, Math.min(0.95, (L.eyes.posX * S) / R)));
    const el0 = Math.asin(Math.max(-0.95, Math.min(0.95, (L.eyes.posY * S - HEAD.c[1]) / R)));
    const az = az0 + s.gx - Math.max(-1.1, Math.min(1.1, spinLag * 1.1));
    const el = el0 + s.gy;
    // ALL eye movement is the head sphere turning under the eyes: the eyes are laid on the cloth once, exactly as they sit at rest (same shape, never stretched), and every
    // move after that (looking round, looking up / down, eyeLift, the nod's headSpin) is that whole eye being turned rigidly about the head's centre and wrapped onto
    // the sphere's surface. So they never slide over the cloth and never stick out.
    const hc = headCentre(L.d);
    const elB = Math.asin(Math.max(-0.95, Math.min(0.95, (EYE_DEFAULTS.posY * S - HEAD.c[1]) / R))); // where the eyes sit when nothing moves them
    const pitch = (L.d.headSpin ?? 0) - (el - elB), yaw = az - az0 + (L.d.headTurn ?? 0);                                  // how far the sphere has turned: nodding down (+), and round
    const cp = Math.cos(pitch), sp = Math.sin(pitch), cy = Math.cos(yaw), sy = Math.sin(yaw);
    const fxA = Math.cos(az0) * Math.cos(elB), fzA = Math.sin(az0) * Math.cos(elB), axl = Math.hypot(fzA, fxA) || 1, ax = fzA / axl, az3 = -fxA / axl; // the pitch axle: horizontal, square to the face
    const turned = Math.abs(pitch) + Math.abs(yaw), wrapW = Math.min(1, turned * 25);
    const turn = (v: number[], about: number[] | null) => { // pitch about the axle, then yaw about the vertical, both through the head's centre
      const ox = about ? about[0] : 0, oy = about ? about[1] : 0, oz = about ? about[2] : 0;
      let x = v[0] - ox, y = v[1] - oy, z = v[2] - oz;
      const d = ax * x + az3 * z, cx = -az3 * y, cyy = az3 * x - ax * z, cz = ax * y;
      const x1 = x * cp + cx * sp + ax * d * (1 - cp), y1 = y * cp + cyy * sp, z1 = z * cp + cz * sp + az3 * d * (1 - cp);
      v[0] = ox + x1 * cy - z1 * sy; v[1] = oy + y1; v[2] = oz + x1 * sy + z1 * cy;
    };
    face.eyeMat.depthTest = face.whiteMat.depthTest = turned < 0.002; // while the eyes are being turned they are drawn solid, never faded by the cloth under them
    const rest = { sum: 0, n: 0 };
    face.project((dx, dy, dz, p, n) => {
      proc.hit(L.d, s.t, hc, dx, dy, dz, p, n);
      rest.sum += Math.hypot(p[0] - hc[0], p[1] - hc[1], p[2] - hc[2]); rest.n++;
      if (turned < 0.0005) return;
      turn(p, hc); turn(n, null);
      const er = (L as any).eyeR; // wrap onto the sphere
      if (er) { const d = Math.hypot(p[0] - hc[0], p[1] - hc[1], p[2] - hc[2]) || 1, k = 1 + (er / d - 1) * wrapW; p[0] = hc[0] + (p[0] - hc[0]) * k; p[1] = hc[1] + (p[1] - hc[1]) * k; p[2] = hc[2] + (p[2] - hc[2]) * k; }
    }, R, az0, elB, blink, 0, 0, L.d.thickness / 2);
    if (turned < 0.0005 && rest.n) (L as any).eyeR = rest.sum / rest.n; // the sphere's size, from the eyes' own distances while nothing turns them
  });

  return (
    <>
      <ScreenOutline cloth={clothRef} maskMat={mats.mask} mode={look.outline} styleName={look.ocolor} minPx={look.outline === 'none' ? 0 : 1} />
      {geo && <mesh ref={clothRef} geometry={geo} material={mats.cloth} frustumCulled={false} onUpdate={(m) => m.layers.enable(1)} />}
      <primitive object={face.group} />
      {shadow && <mesh position={[SPHERE_C[0] - 0.05, drape.ylow * S - 0.12, 0]} rotation={[-Math.PI / 2, 0, 0]} onUpdate={(m) => m.layers.set(2)} scale={[2.3, 1.84, 1]}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial map={shadowTex} transparent depthWrite={false} />
      </mesh>}
    </>
  );
}

export function heroPos(pitchDeg: number, yawDeg = 0) {
  const p = (pitchDeg * Math.PI) / 180, y = (yawDeg * Math.PI) / 180;
  return new THREE.Vector3(Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)).multiplyScalar(20);
}
const VIEWS: Record<string, [number, number]> = { '3/4': [35, 16], front: [0, PITCH], side: [90, 8], back: [180, 8], below: [30, -35] };
export function CameraRig({ resetKey, view, lockPitch = false }: { resetKey: number; view: string; lockPitch?: boolean }) {
  const { camera, size } = useThree();
  const ctl = useRef<any>(null);
  // lock pitch: pin the orbit's up/down angle where it is now, so dragging only spins the ghost around
  useEffect(() => {
    const o = ctl.current;
    if (!o) return;
    if (lockPitch) { const a = o.getPolarAngle(); o.minPolarAngle = a; o.maxPolarAngle = a; }
    else { o.minPolarAngle = 0; o.maxPolarAngle = Math.PI; }
  }, [lockPitch, resetKey, view]);
  useEffect(() => {
    const [yaw, pit] = VIEWS[view] || VIEWS.front;
    camera.position.copy(heroPos(pit, yaw));
    camera.up.set(0, 1, 0);
    camera.lookAt(0, 0, 0);
    camera.zoom = size.height / S;
    camera.updateProjectionMatrix();
  }, [resetKey, view, size.height]);
  return <OrbitControls ref={ctl} key={resetKey + view} enableDamping dampingFactor={0.08} target={[0, 0, 0]} minZoom={size.height / 12} maxZoom={size.height / 1.2} />;
}

function LogoOverlay() {
  const pts = (poly: number[][]) => poly.map((p) => `${p[0]},${-p[1]}`).join(' ');
  return (
    <svg viewBox="-0.5 -0.5 1 1" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}>
      <polygon points={pts(trace.outer)} fill="none" stroke="#ff2bd6" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      <polygon points={pts(trace.inner)} fill="none" stroke="#ffb020" strokeWidth={1} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

// ------------------------------------------------------------------ panel bits
const row: React.CSSProperties = { display: 'grid', gridTemplateColumns: '118px 1fr 46px', alignItems: 'center', gap: 6, font: `400 11px ${mono}`, color: '#b9bbb3', padding: '2px 0' };
function Control({ c, v, set }: { c: Ctl; v: any; set: (v: any) => void }) {
  if (c.t === 'range')
    return (
      <label style={row}>
        <span>{c.label}</span>
        <input type="range" min={c.min} max={c.max} step={c.step} value={v} onChange={(e) => set(Number(e.target.value))} style={{ width: '100%', accentColor: '#364CE4' }} />
        <input value={v} onChange={(e) => { const n = Number(e.target.value); if (!Number.isNaN(n)) set(n); }} style={{ width: 44, font: `400 10px ${mono}`, background: '#141414', color: '#e8eae2', border: '1px solid #2a2a2a', borderRadius: 4, padding: '2px 3px' }} />
      </label>
    );
  if (c.t === 'select')
    return (
      <label style={row}>
        <span>{c.label}</span>
        <select value={v} onChange={(e) => set(e.target.value)} style={{ gridColumn: 'span 2', font: `400 11px ${mono}`, background: '#141414', color: '#e8eae2', border: '1px solid #2a2a2a', borderRadius: 4, padding: 3 }}>
          {c.opts.map((o) => <option key={o}>{o}</option>)}
        </select>
      </label>
    );
  if (c.t === 'color')
    return (
      <label style={row}>
        <span>{c.label}</span>
        <input type="color" value={v} onChange={(e) => set(e.target.value)} style={{ width: '100%', height: 20, background: 'none', border: 'none' }} />
        <span style={{ fontSize: 10 }}>{v}</span>
      </label>
    );
  return (
    <label style={{ ...row, cursor: 'pointer' }}>
      <span>{c.label}</span>
      <input type="checkbox" checked={!!v} onChange={(e) => set(e.target.checked)} style={{ justifySelf: 'start', accentColor: '#364CE4' }} />
      <span />
    </label>
  );
}
function Btn({ active, onClick, children, title }: { active?: boolean; onClick: () => void; children: React.ReactNode; title?: string }) {
  return (
    <button title={title} onClick={onClick} style={{ font: `500 11px ${mono}`, padding: '5px 8px', borderRadius: 6, border: `1px solid ${active ? '#364CE4' : '#2a2a2a'}`, background: active ? '#364CE4' : '#141414', color: '#e8eae2', cursor: 'pointer' }}>
      {children}
    </button>
  );
}
function Group({ title, children, open = true }: { title: string; children: React.ReactNode; open?: boolean }) {
  return (
    <details open={open} style={{ borderTop: '1px solid #1f1f1f', padding: '6px 0' }}>
      <summary style={{ font: `500 11px ${mono}`, color: '#e8eae2', cursor: 'pointer', letterSpacing: 0.4, textTransform: 'uppercase' }}>{title}</summary>
      <div style={{ paddingTop: 4 }}>{children}</div>
    </details>
  );
}

// ------------------------------------------------------------------ URL helpers
function fromUrl<T extends object>(defs: T, prefix: string, q: URLSearchParams): T {
  const out: any = { ...defs };
  Object.keys(defs).forEach((k) => {
    const v = q.get(prefix + k);
    if (v == null) return;
    const d = (defs as any)[k];
    out[k] = typeof d === 'number' ? Number(v) : typeof d === 'boolean' ? v === '1' || v === 'true' : v;
  });
  return out;
}
// ------------------------------------------------------------------ page
export default function ClothLab() {
  const q = useMemo(() => new URLSearchParams(typeof window !== 'undefined' ? window.location.search : ''), []);
  const [d, setD] = useState<DrapeParams>(() => fromUrl(DRAPE_DEFAULTS, 'd.', q));
  const [eyes, setEyes] = useState<EyeParams>(() => fromUrl(EYE_DEFAULTS, 'e.', q));
  const [look, setLook] = useState<Look>(() => ({
    ...LOOK_DEFAULTS,
    bg: (['green', 'dark', 'transparent'].includes(q.get('bg') || '') ? q.get('bg') : 'green') as Look['bg'],
    outline: ((OUTLINE_MODES as readonly string[]).includes(q.get('outline') || '') ? q.get('outline') : 'light') as OutlineMode,
    ocolor: ((OUTLINE_STYLES as readonly string[]).includes(q.get('ocolor') || '') ? q.get('ocolor') : 'blue') as OutlineStyle,
    overlay: q.get('overlay') !== '0',
  }));
  const [paused, setPaused] = useState(q.get('paused') === '1');
  const [lockPitch, setLockPitch] = useState(q.get('lockpitch') === '1');
  const [resetKey, setResetKey] = useState(0);
  const [view, setView] = useState('3/4');
  const [toast, setToast] = useState('');
  const live = useRef<Live>({ d, eyes, paused, rebind: 0 });
  const exporter = useRef<(() => object) | null>(null);
  const [stage, setStage] = useState(Number(q.get('px')) || 640);
  useEffect(() => { live.current.d = d; }, [d]);
  useEffect(() => { live.current.eyes = eyes; }, [eyes]);
  useEffect(() => { live.current.paused = paused; }, [paused]);
  useEffect(() => {
    const fit = () => Number(q.get('px')) || setStage(Math.round(Math.max(320, Math.min(window.innerHeight - 90, window.innerWidth - 380, 900))));
    fit();
    window.addEventListener('resize', fit);
    const key = (e: KeyboardEvent) => { if ((e.target as HTMLElement)?.tagName === 'INPUT') return; if (e.key === ' ') { e.preventDefault(); setPaused((p) => !p); } };
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('resize', fit); window.removeEventListener('keydown', key); };
  }, []);
  const flash = (m: string) => { setToast(m); window.setTimeout(() => setToast(''), 2600); };
  const freeze = async () => {
    if (!exporter.current) return;
    const txt = JSON.stringify(exporter.current());
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([txt], { type: 'application/json' }));
    a.download = `ghost-drape-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    flash(`froze ${(txt.length / 1024).toFixed(0)} KB · downloaded`);
  };
  const circle = look.bg === 'green';
  const bgCss = look.bg === 'green' ? GREEN : look.bg === 'transparent' ? 'repeating-conic-gradient(#1a1a1a 0% 25%, #121212 0% 50%) 50% / 24px 24px' : '#0a0a0a';
  const sd = <K extends keyof DrapeParams>(k: K) => (v: DrapeParams[K]) => setD((s) => ({ ...s, [k]: v }));
  const se = <K extends keyof EyeParams>(k: K) => (v: EyeParams[K]) => setEyes((s) => ({ ...s, [k]: v }));
  const sl = <K extends keyof Look>(k: K, v: Look[K]) => setLook((s) => ({ ...s, [k]: v }));

  return (
    <div style={{ minHeight: '100vh', background: '#0a0a0a', color: '#e8eae2', display: 'flex', gap: 16, padding: 16, boxSizing: 'border-box', font: `400 12px ${mono}` }}>
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, minWidth: 0 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', justifyContent: 'center' }}>
          <Btn active={!paused} onClick={() => setPaused((p) => !p)} title="space">{paused ? '▶ play' : '❚❚ pause'}</Btn>
          {Object.keys(VIEWS).map((v) => <Btn key={v} active={view === v} onClick={() => { setView(v); setResetKey((k) => k + 1); }}>{v}</Btn>)}
          <Btn onClick={() => setD((s) => ({ ...s, seed: Math.floor(Math.random() * 999) }))}>re-roll lobes</Btn>
          <Btn onClick={freeze}>❄ freeze drape</Btn>
          <Btn onClick={() => { setD(DRAPE_DEFAULTS); setEyes(EYE_DEFAULTS); setLook(LOOK_DEFAULTS); }}>reset</Btn>
        </div>
        <div style={{ position: 'relative', width: stage, height: stage, borderRadius: circle ? '50%' : 0, background: bgCss }}>
          <Canvas orthographic flat dpr={[1, 2]} gl={{ alpha: true, antialias: true }} camera={{ position: heroPos(16, 35).toArray(), near: 0.1, far: 60, zoom: 100 }} style={{ width: '100%', height: '100%', display: 'block' }}>
            <ClothScene live={live} look={look} exporter={exporter} />
            <CameraRig resetKey={resetKey} view={view} lockPitch={lockPitch} />
          </Canvas>
          {look.overlay && <LogoOverlay />}
        </div>
        {toast && <span style={{ font: `500 11px ${mono}`, color: '#42BD49' }}>{toast}</span>}
        <span style={{ font: `400 10px ${mono}`, color: '#55574f', textAlign: 'center', maxWidth: stage }}>drag = orbit · scroll = zoom · space = pause · magenta/amber = logo outline overlay</span>
      </div>
      <div style={{ width: 320, flexShrink: 0, maxHeight: 'calc(100vh - 32px)', overflowY: 'auto', background: '#0f0f0f', border: '1px solid #1f1f1f', borderRadius: 10, padding: '8px 12px' }}>
        <Group title="Ghost">{DRAPE_GROUP.map((c) => <Control key={c.k} c={c} v={(d as any)[c.k]} set={sd(c.k as keyof DrapeParams)} />)}</Group>
        <Group title="Face">{EYE_GROUP.map((c) => <Control key={c.k} c={c} v={(eyes as any)[c.k]} set={se(c.k as keyof EyeParams)} />)}</Group>
        <Group title="View">
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, padding: '4px 0' }}>
            {(['green', 'dark', 'transparent'] as Look['bg'][]).map((b) => <Btn key={b} active={look.bg === b} onClick={() => sl('bg', b)}>{b}</Btn>)}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, padding: '4px 0' }}>
            {OUTLINE_MODES.map((m) => <Btn key={m} active={look.outline === m} onClick={() => sl('outline', m)}>{m}</Btn>)}
          </div>
          <Control c={{ k: 'lockPitch', label: 'lock pitch (drag only spins)', t: 'bool' }} v={lockPitch} set={setLockPitch} />
          <Control c={{ k: 'overlay', label: 'logo overlay', t: 'bool' }} v={look.overlay} set={(v) => sl('overlay', v)} />
        </Group>
      </div>
    </div>
  );
}
