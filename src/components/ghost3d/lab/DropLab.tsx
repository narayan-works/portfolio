/**
 * /avatar/drop-lab — a sheet of cloth dropped on a sphere, simulated from first principles.
 * Drag the cloth with the mouse to move it; sliders change the sphere, the sheet and its edge live.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { DropSim, type DropParams, type DropShape } from './dropSim';
import { ClothShell } from './shell';

const DEFAULTS: DropParams = {
  radius: 1, sphereY: 0,
  size: 5, shape: 'circle', corner: 0.5, res: 56, hemWeight: 1,
  x: 0, z: 0, height: 0.6, thickness: 0.02,
  stretch: 1, shear: 0.9, bend: 0.3, friction: 0.5, damping: 1, mass: 1, margin: 0.02,
  gravity: 9.8, selfCollide: true, floor: true, floorY: -1.6, substeps: 10, wind: 0,
};
const REBUILD: (keyof DropParams)[] = ['shape', 'corner', 'res'];
const mono = "'Geist Mono', ui-monospace, SFMono-Regular, Menlo, monospace";

type Ctl =
  | { k: keyof DropParams; label: string; t: 'range'; min: number; max: number; step: number }
  | { k: keyof DropParams; label: string; t: 'select'; opts: string[] }
  | { k: keyof DropParams; label: string; t: 'bool' };
const GROUPS: [string, Ctl[]][] = [
  ['Sphere', [
    { k: 'radius', label: 'radius', t: 'range', min: 0.3, max: 2.5, step: 0.01 },
    { k: 'sphereY', label: 'height', t: 'range', min: -1, max: 1, step: 0.01 },
  ]],
  ['Cloth position (live)', [
    { k: 'x', label: 'x', t: 'range', min: -3, max: 3, step: 0.01 },
    { k: 'z', label: 'z', t: 'range', min: -3, max: 3, step: 0.01 },
    { k: 'height', label: 'height above sphere', t: 'range', min: -1, max: 4, step: 0.01 },
  ]],
  ['Cloth & its edge', [
    { k: 'size', label: 'size', t: 'range', min: 1.5, max: 9, step: 0.05 },
    { k: 'shape', label: 'shape', t: 'select', opts: ['circle', 'square', 'rounded'] },
    { k: 'corner', label: 'corner roundness', t: 'range', min: 0.05, max: 1, step: 0.01 },
    { k: 'hemWeight', label: 'hem weight', t: 'range', min: 1, max: 10, step: 0.1 },
    { k: 'res', label: 'resolution', t: 'range', min: 16, max: 100, step: 1 },
    { k: 'thickness', label: 'thickness', t: 'range', min: 0, max: 0.12, step: 0.002 },
  ]],
  ['Fabric', [
    { k: 'bend', label: 'bend (silky → crisp)', t: 'range', min: 0, max: 1, step: 0.01 },
    { k: 'shear', label: 'shear', t: 'range', min: 0, max: 1, step: 0.01 },
    { k: 'stretch', label: 'stretch', t: 'range', min: 0, max: 1, step: 0.01 },
    { k: 'friction', label: 'friction on sphere', t: 'range', min: 0, max: 1, step: 0.01 },
    { k: 'damping', label: 'air damping', t: 'range', min: 0, max: 6, step: 0.05 },
    { k: 'mass', label: 'mass', t: 'range', min: 0.1, max: 5, step: 0.05 },
  ]],
  ['World', [
    { k: 'gravity', label: 'gravity', t: 'range', min: 0, max: 25, step: 0.1 },
    { k: 'wind', label: 'wind', t: 'range', min: 0, max: 6, step: 0.05 },
    { k: 'selfCollide', label: 'self-collision', t: 'bool' },
    { k: 'floor', label: 'floor', t: 'bool' },
    { k: 'floorY', label: 'floor height', t: 'range', min: -4, max: 0, step: 0.01 },
    { k: 'substeps', label: 'substeps', t: 'range', min: 2, max: 30, step: 1 },
  ]],
];

const VERT = /* glsl */ `
varying vec3 vN;
void main() { vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FRAG = /* glsl */ `
varying vec3 vN;
void main() {
  vec3 N = normalize(vN); if (!gl_FrontFacing) N = -N;
  float nd = dot(N, normalize(vec3(-0.4, 0.8, 0.5))) * 0.5 + 0.5;
  vec3 col = mix(vec3(0.70, 0.74, 0.97), vec3(1.0), smoothstep(0.1, 0.9, nd));
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

type Live = { p: DropParams; paused: boolean; redrop: number; showSphere: boolean };

function Scene({ live, ctrlRef, stats }: { live: React.MutableRefObject<Live>; ctrlRef: React.MutableRefObject<any>; stats: React.MutableRefObject<{ ms: number; hand: boolean }> }) {
  const sim = useMemo(() => new DropSim(), []);
  const shell = useMemo(() => new ClothShell(), []);
  const [geo, setGeo] = useState<THREE.BufferGeometry | null>(null);
  const meshRef = useRef<THREE.Mesh>(null);
  const { camera, gl, raycaster } = useThree();
  const mat = useMemo(() => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide }), []);
  const seen = useRef(-1);
  const drag = useRef<{ plane: THREE.Plane; delta: THREE.Vector3 } | null>(null);

  const drop = () => {
    const p = live.current.p;
    sim.build(p);
    shell.build(sim, sim.sphere);
    shell.update(sim, sim.sphere, p.thickness);
    setGeo((old) => { old?.dispose(); return shell.geo; });
  };

  // hand: pick a particle under the cursor and drag it in the camera plane
  const onDown = (e: any) => {
    if (e.faceIndex == null) return;
    e.stopPropagation();
    const t = Math.floor(e.faceIndex / 2) * 3;
    let best = -1, bd = 1e9;
    for (let c = 0; c < 3; c++) {
      const q = sim.tris[t + c], d = Math.hypot(sim.pos[q * 3] - e.point.x, sim.pos[q * 3 + 1] - e.point.y, sim.pos[q * 3 + 2] - e.point.z);
      if (d < bd) { bd = d; best = q; }
    }
    if (best < 0) return;
    const dir = camera.getWorldDirection(new THREE.Vector3());
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(dir, e.point);
    const k = best * 3;
    drag.current = { plane, delta: new THREE.Vector3(sim.pos[k] - e.point.x, sim.pos[k + 1] - e.point.y, sim.pos[k + 2] - e.point.z) };
    sim.startGrab(best, Math.max(0.12, live.current.p.size * 0.03), [sim.pos[k], sim.pos[k + 1], sim.pos[k + 2]]);
    if (ctrlRef.current) ctrlRef.current.enabled = false;
    stats.current.hand = true;
  };
  useEffect(() => {
    const el = gl.domElement;
    const move = (ev: PointerEvent) => {
      if (!drag.current || !sim.grab) return;
      const r = el.getBoundingClientRect();
      raycaster.setFromCamera(new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1), camera);
      const hit = new THREE.Vector3();
      if (raycaster.ray.intersectPlane(drag.current.plane, hit)) {
        hit.add(drag.current.delta);
        sim.grab.desired = [hit.x, hit.y, hit.z];
      }
    };
    const up = () => {
      if (!drag.current) return;
      drag.current = null; sim.grab = null; stats.current.hand = false;
      if (ctrlRef.current) ctrlRef.current.enabled = true;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
  }, [camera, gl, raycaster, sim]);

  useFrame((_, raw) => {
    const L = live.current;
    if (seen.current !== L.redrop) { seen.current = L.redrop; drop(); return; }
    if (!geo) return;
    sim.applyLive(L.p);
    if (!L.paused) {
      const t0 = performance.now();
      sim.step(Math.min(raw, 1 / 30), L.p);
      stats.current.ms = stats.current.ms * 0.9 + (performance.now() - t0) * 0.1;
    }
    shell.update(sim, sim.sphere, L.p.thickness);
    if (geo.attributes.position) { geo.computeBoundingSphere(); geo.computeBoundingBox(); }
  });

  const p = live.current.p;
  return (
    <>
      <ambientLight intensity={0.8} />
      <directionalLight position={[-3, 5, 4]} intensity={1.2} />
      {geo && <mesh ref={meshRef} geometry={geo} material={mat} onPointerDown={onDown} frustumCulled={false} />}
      <mesh position={[0, p.sphereY, 0]} scale={p.radius} visible={live.current.showSphere}>
        <sphereGeometry args={[1, 48, 32]} />
        <meshStandardMaterial color="#8f88ff" roughness={0.6} />
      </mesh>
      {p.floor && (
        <gridHelper args={[16, 32, '#3a3a3a', '#222']} position={[0, p.floorY, 0]} />
      )}
    </>
  );
}

const row: React.CSSProperties = { display: 'grid', gridTemplateColumns: '120px 1fr 46px', alignItems: 'center', gap: 6, font: `400 11px ${mono}`, color: '#b9bbb3', padding: '2px 0' };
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
  return (
    <label style={{ ...row, cursor: 'pointer' }}>
      <span>{c.label}</span>
      <input type="checkbox" checked={!!v} onChange={(e) => set(e.target.checked)} style={{ justifySelf: 'start', accentColor: '#364CE4' }} />
      <span />
    </label>
  );
}
function Btn({ active, onClick, children }: { active?: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button onClick={onClick} style={{ font: `500 11px ${mono}`, padding: '5px 8px', borderRadius: 6, border: `1px solid ${active ? '#364CE4' : '#2a2a2a'}`, background: active ? '#364CE4' : '#141414', color: '#e8eae2', cursor: 'pointer' }}>{children}</button>;
}

export default function DropLab() {
  const q = useMemo(() => new URLSearchParams(typeof window !== 'undefined' ? window.location.search : ''), []);
  const [p, setP] = useState<DropParams>(() => {
    const out: any = { ...DEFAULTS };
    Object.keys(DEFAULTS).forEach((k) => { const v = q.get(k); if (v == null) return; const d = (DEFAULTS as any)[k]; out[k] = typeof d === 'number' ? Number(v) : typeof d === 'boolean' ? v === '1' : v; });
    return out;
  });
  const [paused, setPaused] = useState(false);
  const [showSphere, setShowSphere] = useState(true);
  const live = useRef<Live>({ p, paused, redrop: 0, showSphere });
  const ctrlRef = useRef<any>(null);
  const stats = useRef({ ms: 0, hand: false });
  const statsEl = useRef<HTMLSpanElement>(null);
  const built = useRef(p);
  live.current.p = p; live.current.paused = paused; live.current.showSphere = showSphere;
  // shape / corner / resolution change the sheet's topology: re-drop automatically
  useEffect(() => {
    if (REBUILD.some((k) => built.current[k] !== p[k])) { built.current = p; live.current.redrop += 1; }
  }, [p.shape, p.corner, p.res]);
  useEffect(() => {
    const id = window.setInterval(() => { if (statsEl.current) statsEl.current.textContent = `sim ${stats.current.ms.toFixed(1)} ms${stats.current.hand ? ' · holding cloth' : ''}`; }, 250);
    const key = (e: KeyboardEvent) => { if ((e.target as HTMLElement)?.tagName === 'INPUT') return; if (e.key === ' ') { e.preventDefault(); setPaused((x) => !x); } if (e.key === 'r') live.current.redrop += 1; };
    window.addEventListener('keydown', key);
    return () => { window.clearInterval(id); window.removeEventListener('keydown', key); };
  }, []);
  const set = (k: keyof DropParams) => (v: any) => setP((s) => ({ ...s, [k]: v }));

  return (
    <div style={{ height: '100vh', background: '#0a0a0a', color: '#e8eae2', display: 'flex', gap: 12, padding: 12, boxSizing: 'border-box', font: `400 12px ${mono}` }}>
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          <Btn onClick={() => (live.current.redrop += 1)}>drop again (r)</Btn>
          <Btn active={!paused} onClick={() => setPaused((x) => !x)}>{paused ? '▶ play' : '❚❚ pause'} (space)</Btn>
          <Btn active={showSphere} onClick={() => setShowSphere((x) => !x)}>sphere</Btn>
          <Btn onClick={() => { setP(DEFAULTS); built.current = DEFAULTS; live.current.redrop += 1; }}>reset</Btn>
          <span ref={statsEl} style={{ color: '#7d7f78', marginLeft: 8 }} />
        </div>
        <div style={{ flex: 1, borderRadius: 10, overflow: 'hidden', background: '#111', minHeight: 0 }}>
          <Canvas dpr={[1, 2]} camera={{ position: [0, 1.6, 6], fov: 40 }} gl={{ antialias: true }}>
            <Scene live={live} ctrlRef={ctrlRef} stats={stats} />
            <OrbitControls ref={ctrlRef} enableDamping dampingFactor={0.08} target={[0, 0, 0]} />
          </Canvas>
        </div>
        <span style={{ color: '#55574f', fontSize: 10 }}>drag the cloth = pick it up and move it · drag empty space = orbit · scroll = zoom</span>
      </div>
      <div style={{ width: 330, flexShrink: 0, overflowY: 'auto', background: '#0f0f0f', border: '1px solid #1f1f1f', borderRadius: 10, padding: '8px 12px' }}>
        {GROUPS.map(([title, ctls]) => (
          <details key={title} open style={{ borderTop: '1px solid #1f1f1f', padding: '6px 0' }}>
            <summary style={{ font: `500 11px ${mono}`, color: '#e8eae2', cursor: 'pointer', textTransform: 'uppercase', letterSpacing: 0.4 }}>{title}</summary>
            <div style={{ paddingTop: 4 }}>{ctls.map((c) => <Control key={c.k} c={c} v={(p as any)[c.k]} set={set(c.k)} />)}</div>
          </details>
        ))}
      </div>
    </div>
  );
}
