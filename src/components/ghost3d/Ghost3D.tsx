import { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import trace from './ghost-trace.json';

/**
 * Volumetric cloth ghost.
 *
 * - One parametric surface (dome head -> slightly flaring cylindrical body -> rolled, scalloped hem lip -> inner liner),
 *   so the hem has real thickness and you can look up inside it.
 * - Cloth motion is a vertex-shader displacement (billows, pleats, ripples travelling down, hem flutter, sway).
 * - Toon-ish soft shading (white / cool lavender shadows), blue #190af8 contour via an inverted hull.
 * - Face (eyes + mouth, traced from the logo PNGs) is painted into a canvas texture and projected onto the front of the
 *   rest-pose cloth, so it follows the folds and curves around the dome.
 */

export type Expression = 'happy' | 'sad' | 'dead';

const BLUE = trace.blue; // #190af8, sampled from the logo PNG
const FOV = 28;
const FACE_RANGE = 2.5; // face texture covers x,y in [-1.25, 1.25] of the rest pose (head radius = 1)
const LOGO_TO_MODEL = 1 / 0.237; // logo half-width (in image units) -> head radius 1

// ---------------------------------------------------------------- geometry
const SEG_U = 176;
const N_DOME = 26;
const N_BODY = 64;
const N_LIP = 16;
const N_LINER = 14;
const N_ROWS = N_DOME + N_BODY + N_LIP + N_LINER;
const BODY_LEN = 1.7; // dome centre -> hem
const FLARE = 0.2;
const SCALLOPS = 6; // lobes around the full circumference (3 visible from the front)
const LOBE_DROP = 0.36;
const PLEAT = 0.11;
const LIP_R = 0.055; // radius of the rolled hem
const LINER_LEN = 0.5;

const sstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** rest-pose surface. u: angle (0 = facing +z / the viewer), k: continuous row index. returns [x,y,z,section] */
function surface(u: number, k: number): [number, number, number, number] {
  const c = Math.cos(SCALLOPS * u); // lobe centred on the front
  const lobe = 0.5 + 0.5 * c; // 1 on lobes, 0 in valleys
  let rho: number, y: number, sec = 1;
  const wallRho = (t: number) => (1 + FLARE * Math.pow(t, 1.6)) * (1 + PLEAT * c * sstep(0.15, 1, t));
  const yEnd = -BODY_LEN - LOBE_DROP * Math.pow(lobe, 1.15) + LIP_R; // where the outer wall meets the lip
  const wallY = (t: number) => -t * (BODY_LEN - LIP_R) - (LOBE_DROP * Math.pow(lobe, 1.15)) * t * t * t;
  if (k <= N_DOME) {
    const phi = (k / N_DOME) * (Math.PI / 2);
    rho = Math.sin(phi);
    y = Math.cos(phi);
  } else if (k <= N_DOME + N_BODY) {
    const t = (k - N_DOME) / N_BODY;
    rho = wallRho(t);
    y = wallY(t);
  } else if (k <= N_DOME + N_BODY + N_LIP) {
    sec = 0;
    const a = -((k - N_DOME - N_BODY) / N_LIP) * Math.PI;
    const rb = wallRho(1);
    rho = rb - LIP_R + LIP_R * Math.cos(a);
    y = yEnd + LIP_R * Math.sin(a);
  } else {
    sec = 0;
    const t = (k - N_DOME - N_BODY - N_LIP) / N_LINER;
    rho = wallRho(1) - 2 * LIP_R - 0.03 * t;
    y = yEnd + t * LINER_LEN;
  }
  const lean = -0.07 * Math.pow(Math.min(1, Math.max(0, -y / 2)), 2);
  return [rho * Math.sin(u) + lean, y, rho * Math.cos(u), sec];
}

function buildGeometry() {
  const nu = SEG_U + 1, nv = N_ROWS + 1;
  const pos = new Float32Array(nu * nv * 3), nor = new Float32Array(nu * nv * 3);
  const tu = new Float32Array(nu * nv * 3), tv = new Float32Array(nu * nv * 3), sec = new Float32Array(nu * nv);
  const h = 1e-3, hk = 1e-2;
  const sub = (a: number[], b: number[]) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const norm = (a: number[]) => {
    const l = Math.hypot(a[0], a[1], a[2]);
    return l < 1e-6 ? [0, 0, 0] : [a[0] / l, a[1] / l, a[2] / l];
  };
  const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  // orientation: make cross(tu, tv) point outward on the outer wall
  let flip = 1;
  {
    const u = 0.4, k = N_DOME + 10;
    const du = sub(surface(u + h, k), surface(u - h, k)), dv = sub(surface(u, k + hk), surface(u, k - hk));
    const n = cross(du, dv), p = surface(u, k);
    flip = n[0] * p[0] + n[2] * p[2] < 0 ? -1 : 1;
  }
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const u = (i / SEG_U) * Math.PI * 2, k = j;
      const idx = j * nu + i;
      const p = surface(u, k);
      const kk0 = Math.max(0, k - hk), kk1 = Math.min(N_ROWS, k + hk);
      const du = norm(sub(surface(u + h, k), surface(u - h, k)));
      const dvr = norm(sub(surface(u, kk1), surface(u, kk0)));
      const dv = [dvr[0] * flip, dvr[1] * flip, dvr[2] * flip];
      let n = norm(cross(du, dv));
      if (n[0] === 0 && n[1] === 0 && n[2] === 0) n = [0, 1, 0]; // dome apex
      pos.set([p[0], p[1], p[2]], idx * 3);
      nor.set(n, idx * 3);
      tu.set(du, idx * 3);
      tv.set(dv, idx * 3);
      sec[idx] = p[3];
    }
  }
  const index: number[] = [];
  for (let j = 0; j < nv - 1; j++)
    for (let i = 0; i < nu - 1; i++) {
      const a = j * nu + i, b = a + 1, c = a + nu, d = c + 1;
      index.push(a, c, b, b, c, d);
    }
  // make sure the winding agrees with the outward normal
  {
    const a = (N_DOME + 10) * nu + 5, c = a + nu, b = a + 1;
    const pa = pos.slice(a * 3, a * 3 + 3), pb = pos.slice(b * 3, b * 3 + 3), pc = pos.slice(c * 3, c * 3 + 3);
    const wn = cross(sub(Array.from(pc), Array.from(pa)), sub(Array.from(pb), Array.from(pa)));
    const n = Array.from(nor.slice(a * 3, a * 3 + 3));
    if (wn[0] * n[0] + wn[1] * n[1] + wn[2] * n[2] < 0) for (let t = 0; t < index.length; t += 3) [index[t + 1], index[t + 2]] = [index[t + 2], index[t + 1]];
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('aTu', new THREE.BufferAttribute(tu, 3));
  g.setAttribute('aTv', new THREE.BufferAttribute(tv, 3));
  g.setAttribute('aSec', new THREE.BufferAttribute(sec, 1));
  g.setIndex(index);
  return g;
}

// ---------------------------------------------------------------- shaders
const VERT = /* glsl */ `
uniform float uTime;
uniform float uOutline;
attribute vec3 aTu;
attribute vec3 aTv;
attribute float aSec;
varying vec3 vN;
varying vec3 vRest;
varying float vSec;
varying vec3 vV;

vec3 disp(vec3 p) {
  float th = atan(p.z, p.x);
  vec3 rad = normalize(vec3(p.x, 0.0001, p.z));
  float d = clamp((0.1 - p.y) / 1.9, 0.0, 1.0);   // 0 on the head, 1 at the hem
  float wd = d * d * (3.0 - 2.0 * d);
  float wh = d * d * d;
  float t = uTime;
  float r = 0.075 * wd * sin(3.0 * th + p.y * 1.6 - t * 0.8)          // broad billows
          + 0.045 * wd * sin(8.0 * th - p.y * 3.0 + t * 1.1)          // drape pleats
          + 0.022 * wd * sin(p.y * 5.0 + t * 2.0 + th * 2.0)          // ripples travelling down
          + 0.055 * wh * sin(6.0 * th + t * 2.4 + p.y * 2.0);         // hem flutter
  vec3 q = p + rad * r;
  q.y += 0.05 * wh * sin(6.0 * th - t * 2.0 + 1.3);
  q.x += sin(t * 0.9) * 0.10 * wd;                                    // slow sway
  q.z += cos(t * 0.7) * 0.05 * wd;
  return q;
}

void main() {
  vec3 p = position;
  vec3 P = disp(p);
  float e = 0.012;
  vec3 Pu = disp(p + aTu * e) - P;
  vec3 Pv = disp(p + aTv * e) - P;
  vec3 nd = cross(Pu, Pv);
  vec3 n = length(nd) > 1e-8 ? normalize(nd) : normalize(normal);
  vN = normalize(normalMatrix * n);
  vRest = position;
  vSec = aSec;
  vec4 mv = modelViewMatrix * vec4(P + n * uOutline, 1.0);
  vV = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}
`;

const FRAG_CLOTH = /* glsl */ `
uniform sampler2D uFace;
uniform vec3 uBlue;
uniform vec3 uLit;
uniform vec3 uShade;
uniform vec3 uDeep;
uniform vec3 uInner;
uniform vec2 uFaceOff;
varying vec3 vN;
varying vec3 vRest;
varying float vSec;
varying vec3 vV;

void main() {
  bool front = gl_FrontFacing;
  vec3 N = normalize(vN);
  if (!front) N = -N;
  vec3 L = normalize(vec3(-0.45, 0.62, 0.65));
  float nd = dot(N, L) * 0.5 + 0.5;
  nd = clamp((nd - 0.5) * 1.35 + 0.52, 0.0, 1.0);
  vec3 col = mix(uDeep, uShade, smoothstep(0.05, 0.38, nd));
  col = mix(col, uLit, smoothstep(0.38, 0.74, nd));
  // soft cool fresnel falloff so the roundness reads
  float fr = pow(1.0 - clamp(abs(dot(N, normalize(vV))), 0.0, 1.0), 2.2);
  col = mix(col, uShade * 0.96, fr * 0.85);
  if (!front) col = mix(uInner, col, 0.35);
  // face, projected onto the front of the rest-pose cloth
  if (front && vSec > 0.5 && vRest.z > 0.0) {
    vec2 tc = (vRest.xy - uFaceOff) / ${FACE_RANGE.toFixed(2)} + 0.5;
    float a = texture2D(uFace, tc).a * smoothstep(0.0, 0.22, vRest.z);
    col = mix(col, uBlue, a);
  }
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;

const FRAG_HULL = /* glsl */ `
uniform vec3 uBlue;
void main() {
  gl_FragColor = vec4(uBlue, 1.0);
  #include <colorspace_fragment>
}
`;

// ---------------------------------------------------------------- face texture
const FACE_PX = 1024;
type Poly = number[][];
type Feature = { center: number[]; outer: Poly; holes: Poly[] };

function drawFace(ctx: CanvasRenderingContext2D, expression: Expression, blink: number) {
  const N = FACE_PX;
  ctx.clearRect(0, 0, N, N);
  ctx.fillStyle = BLUE;
  const mx = (lx: number) => ((lx * LOGO_TO_MODEL + FACE_RANGE / 2) / FACE_RANGE) * N;
  const my = (ly: number) => ((FACE_RANGE / 2 - ((ly - 0.313) * LOGO_TO_MODEL + 1)) / FACE_RANGE) * N;
  const d = (trace as any)[expression] as { eyes: Feature[]; mouth: Feature };
  const paint = (f: Feature, sy: number) => {
    const cy = my(f.center[1]);
    ctx.beginPath();
    [f.outer, ...f.holes].forEach((poly) => {
      poly.forEach((p, i) => {
        const x = mx(p[0]), y = cy + (my(p[1]) - cy) * sy;
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      });
      ctx.closePath();
    });
    ctx.fill('evenodd');
  };
  d.eyes.forEach((e) => paint(e, expression === 'dead' ? 1 : blink));
  paint(d.mouth, 1);
}

// ---------------------------------------------------------------- ghost
const BASE_Y = 0.45; // centres the whole ghost (head top y=1 .. hem lobes y≈-2.0) in frame

function Ghost({ expression, motion, pointer }: { expression: Expression; motion: boolean; pointer: React.MutableRefObject<{ x: number; y: number }> }) {
  const groupRef = useRef<THREE.Group>(null);
  const shadowRef = useRef<THREE.Mesh>(null);
  const tRef = useRef(0);
  const smooth = useRef({ x: 0, y: 0 });
  const blink = useRef({ next: 2.5, start: -1, drawn: 1 });
  const gl = useThree((s) => s.gl);

  const geo = useMemo(() => buildGeometry(), []);
  const { faceCanvas, faceTex } = useMemo(() => {
    const faceCanvas = document.createElement('canvas');
    faceCanvas.width = faceCanvas.height = FACE_PX;
    const faceTex = new THREE.CanvasTexture(faceCanvas);
    faceTex.colorSpace = THREE.NoColorSpace;
    faceTex.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
    faceTex.generateMipmaps = true;
    faceTex.minFilter = THREE.LinearMipmapLinearFilter;
    return { faceCanvas, faceTex };
  }, [gl]);
  const uTime = useMemo(() => ({ value: 0 }), []);

  const { cloth, hull, shadowTex } = useMemo(() => {
    const color = (h: string) => new THREE.Color(h);
    const cloth = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG_CLOTH,
      side: THREE.DoubleSide,
      uniforms: {
        uTime,
        uOutline: { value: 0 },
        uFace: { value: faceTex },
        uBlue: { value: color(BLUE) },
        uLit: { value: color('#ffffff') },
        uShade: { value: color('#cdd4fa') },
        uDeep: { value: color('#9ba7ee') },
        uInner: { value: color('#8e9bea') },
        uFaceOff: { value: new THREE.Vector2(-0.16, 0.0) },
      },
    });
    const hull = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG_HULL,
      side: THREE.BackSide,
      uniforms: { uTime, uOutline: { value: 0.075 }, uBlue: { value: color(BLUE) } },
    });
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const x = c.getContext('2d')!;
    const grad = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(0,0,0,0.55)');
    grad.addColorStop(0.55, 'rgba(0,0,0,0.25)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = grad;
    x.fillRect(0, 0, 128, 128);
    return { cloth, hull, shadowTex: new THREE.CanvasTexture(c) };
  }, [faceTex]);

  const redraw = (blinkScale: number) => {
    const ctx = faceCanvas.getContext('2d')!;
    drawFace(ctx, expression, blinkScale);
    faceTex.needsUpdate = true;
    blink.current.drawn = blinkScale;
  };
  useEffect(() => {
    redraw(1);
  }, [expression]);

  useEffect(
    () => () => {
      geo.dispose();
      cloth.dispose();
      hull.dispose();
      faceTex.dispose();
      shadowTex.dispose();
    },
    []
  );

  useFrame((_, dt) => {
    const d = Math.min(dt, 0.05);
    if (motion) tRef.current += d;
    const t = tRef.current;
    uTime.value = t;

    const tx = motion ? pointer.current.x : 0, ty = motion ? pointer.current.y : 0;
    const k = 1 - Math.pow(0.002, d);
    smooth.current.x += (tx - smooth.current.x) * k;
    smooth.current.y += (ty - smooth.current.y) * k;
    const { x: px, y: py } = smooth.current;

    const g = groupRef.current;
    const bob = motion ? Math.sin(t * 1.3) : 0;
    if (g) {
      g.position.y = BASE_Y + bob * 0.09;
      g.rotation.y = px * 0.5 + (motion ? Math.sin(t * 0.6) * 0.05 : 0);
      g.rotation.x = -py * 0.14;
      g.rotation.z = motion ? Math.sin(t * 0.8) * 0.025 : 0;
    }
    const s = shadowRef.current;
    if (s) {
      const sc = 1 - bob * 0.08;
      s.scale.set(2.6 * sc, 2.6 * sc, 1);
    }

    // blink (ring eyes only), redraws the small face canvas for a few frames
    if (motion && expression !== 'dead') {
      const b = blink.current;
      let bs = 1;
      if (b.start < 0 && t > b.next) b.start = t;
      if (b.start >= 0) {
        const p = (t - b.start) / 0.17;
        if (p >= 1) {
          b.start = -1;
          b.next = t + 2.5 + Math.random() * 3.5;
        } else bs = 1 - Math.sin(p * Math.PI) * 0.92;
      }
      bs = Math.round(bs * 20) / 20;
      if (bs !== b.drawn) redraw(bs);
    } else if (blink.current.drawn !== 1) redraw(1);
  });

  return (
    <>
      <group ref={groupRef} position={[0, BASE_Y, 0]}>
        <mesh geometry={geo} material={cloth} frustumCulled={false} />
        <mesh geometry={geo} material={hull} frustumCulled={false} />
      </group>
      <mesh ref={shadowRef} position={[0, -2.15, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={-1}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial map={shadowTex} transparent depthWrite={false} />
      </mesh>
    </>
  );
}

// ---------------------------------------------------------------- camera
const DIST = 9.2;
function startPose() {
  const q = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
  const yaw = (q.has('yaw') ? Number(q.get('yaw')) : 26) * (Math.PI / 180);
  const pitch = (q.has('pitch') ? Number(q.get('pitch')) : 14) * (Math.PI / 180);
  return new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(DIST);
}

function CameraRig({ resetKey }: { resetKey: number }) {
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    camera.position.copy(startPose());
    camera.up.set(0, 1, 0);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
  }, [resetKey]);
  return <OrbitControls key={resetKey} enableDamping dampingFactor={0.08} minDistance={3} maxDistance={20} target={[0, 0, 0]} />;
}

export default function Ghost3D({ expression, motion, resetKey, pointer }: { expression: Expression; motion: boolean; resetKey: number; pointer: React.MutableRefObject<{ x: number; y: number }> }) {
  return (
    <Canvas flat dpr={[1, 2]} gl={{ alpha: true, antialias: true }} camera={{ fov: FOV, near: 0.5, far: 60, position: startPose().toArray() }} style={{ width: '100%', height: '100%', display: 'block' }}>
      <Ghost expression={expression} motion={motion} pointer={pointer} />
      <CameraRig resetKey={resetKey} />
    </Canvas>
  );
}
