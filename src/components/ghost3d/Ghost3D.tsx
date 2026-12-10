import { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import trace from './ghost-trace.json';

/**
 * 3D version of the ghost logo.
 *
 * Every shape here is traced directly from public/logos/*.png (see ghost-trace.json):
 *  - outer silhouette (blue outline outer edge)
 *  - inner silhouette (white body = outer minus the stroke)
 *  - eyes / mouth polygons for happy, sad, dead
 * Coordinates are in "image-width" units (1.0 == the 435px PNG width), y up.
 * Materials are unlit (MeshBasicMaterial) so the straight-on view is flat white / #190af8 like the logo.
 */

export type Expression = 'happy' | 'sad' | 'dead';

const BLUE = trace.blue; // sampled from the PNG: rgb(25,10,248)
const SIDE_BLUE = '#1208b8'; // slightly darker blue, only visible on the extruded sides when orbiting
const DEPTH = 0.09; // body thickness
const EPS = 0.004; // white pad sits proud of the blue slab
const FEATURE_DEPTH = 0.008;
const FOV = 10; // narrow FOV = near-orthographic, so straight-on matches the 2D logo
export const CAMERA_Z = 0.5 / Math.tan((FOV / 2) * (Math.PI / 180)) + DEPTH / 2 + EPS;

type Poly = number[][];
type Feature = { center: number[]; outer: Poly; holes: Poly[] };

const v2 = (pts: Poly, ox = 0, oy = 0) => pts.map((p) => new THREE.Vector2(p[0] - ox, p[1] - oy));

function shapeOf(outer: Poly, holes: Poly[] = [], ox = 0, oy = 0) {
  const s = new THREE.Shape(v2(outer, ox, oy));
  holes.forEach((h) => s.holes.push(new THREE.Path(v2(h, ox, oy))));
  return s;
}

function extrude(shape: THREE.Shape, depth: number, z0: number) {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 1 });
  g.translate(0, 0, z0);
  return g;
}

export type Motion = { enabled: boolean; follow: boolean };

function Ghost({ expression, motion, pointer }: { expression: Expression; motion: boolean; pointer: React.MutableRefObject<{ x: number; y: number }> }) {
  const swayRef = useRef<THREE.Group>(null);
  const faceRef = useRef<THREE.Group>(null);
  const eyeRefs = useRef<Record<string, THREE.Mesh | null>>({});
  const tRef = useRef(0);
  const smooth = useRef({ x: 0, y: 0 });
  const blink = useRef({ next: 2.5, start: -1 });

  const { bodyGeo, padGeo, bodyBase, padBase } = useMemo(() => {
    const bodyGeo = extrude(shapeOf(trace.outer), DEPTH, -DEPTH / 2);
    const padGeo = extrude(shapeOf(trace.inner), DEPTH + EPS * 2, -DEPTH / 2 - EPS);
    return {
      bodyGeo,
      padGeo,
      bodyBase: (bodyGeo.attributes.position.array as Float32Array).slice(),
      padBase: (padGeo.attributes.position.array as Float32Array).slice(),
    };
  }, []);

  const features = useMemo(() => {
    const out: Record<Expression, { eyes: { f: Feature; geo: THREE.ExtrudeGeometry }[]; mouth: { f: Feature; geo: THREE.ExtrudeGeometry } }> = {} as any;
    (['happy', 'sad', 'dead'] as Expression[]).forEach((k) => {
      const d = (trace as any)[k] as { eyes: Feature[]; mouth: Feature };
      const mk = (f: Feature) => ({
        f,
        geo: extrude(shapeOf(f.outer, f.holes, f.center[0], f.center[1]), FEATURE_DEPTH, 0),
      });
      out[k] = { eyes: d.eyes.map(mk), mouth: mk(d.mouth) };
    });
    return out;
  }, []);

  const mats = useMemo(
    () => ({
      white: new THREE.MeshBasicMaterial({ color: '#ffffff' }),
      blue: new THREE.MeshBasicMaterial({ color: BLUE }),
      side: new THREE.MeshBasicMaterial({ color: SIDE_BLUE }),
    }),
    []
  );

  useEffect(() => {
    return () => {
      bodyGeo.dispose();
      padGeo.dispose();
      Object.values(features).forEach((e) => {
        e.eyes.forEach((x) => x.geo.dispose());
        e.mouth.geo.dispose();
      });
      Object.values(mats).forEach((m) => m.dispose());
    };
  }, []);

  useFrame((_, dt) => {
    const d = Math.min(dt, 0.05);
    if (motion) tRef.current += d;
    const t = tRef.current;

    // cursor follow (smoothed)
    const tx = motion ? pointer.current.x : 0;
    const ty = motion ? pointer.current.y : 0;
    const k = 1 - Math.pow(0.0015, d);
    smooth.current.x += (tx - smooth.current.x) * k;
    smooth.current.y += (ty - smooth.current.y) * k;
    const { x: px, y: py } = smooth.current;

    const sway = swayRef.current;
    if (sway) {
      const m = motion ? 1 : 0;
      sway.position.y = Math.sin(t * 1.4) * 0.006 * m;
      sway.rotation.z = Math.sin(t * 0.9) * 0.018 * m;
      sway.rotation.y = px * 0.16;
      sway.rotation.x = -py * 0.1;
    }
    const face = faceRef.current;
    if (face) face.position.set(px * 0.008, py * 0.006, 0);

    // blink (ring eyes only)
    let bs = 1;
    if (motion && expression !== 'dead') {
      const b = blink.current;
      if (b.start < 0 && t > b.next) b.start = t;
      if (b.start >= 0) {
        const p = (t - b.start) / 0.16;
        if (p >= 1) {
          b.start = -1;
          b.next = t + 2.5 + Math.random() * 3.5;
        } else bs = 1 - Math.sin(p * Math.PI) * 0.9;
      }
    }
    features[expression].eyes.forEach((e, i) => {
      const m = eyeRefs.current[`${expression}-${i}`];
      if (!m) return;
      m.position.set(e.f.center[0] + px * 0.004, e.f.center[1] + py * 0.003, DEPTH / 2 + EPS + 0.001);
      m.scale.y = bs;
    });

    // hem wiggle: displaces only the lower wavy part of the silhouette, tiny amplitude
    const wiggle = (geo: THREE.BufferGeometry, base: Float32Array) => {
      const pos = geo.attributes.position as THREE.BufferAttribute;
      const a = pos.array as Float32Array;
      const amp = motion ? 0.0055 : 0;
      for (let i = 0; i < a.length; i += 3) {
        const x = base[i], y = base[i + 1];
        const w = Math.min(1, Math.max(0, (-0.12 - y) / 0.18));
        a[i] = x + Math.sin(t * 2.2 + x * 16) * amp * w * w;
        a[i + 1] = y + Math.sin(t * 1.7 + x * 11 + 1) * amp * 0.4 * w * w;
      }
      pos.needsUpdate = true;
    };
    wiggle(bodyGeo, bodyBase);
    wiggle(padGeo, padBase);
  });

  const zFace = DEPTH / 2 + EPS + 0.001;
  return (
    <group ref={swayRef}>
      <mesh geometry={bodyGeo} material={[mats.blue, mats.side]} frustumCulled={false} />
      <mesh geometry={padGeo} material={mats.white} frustumCulled={false} />
      <group ref={faceRef}>
        {(['happy', 'sad', 'dead'] as Expression[]).map((k) => (
          <group key={k} visible={expression === k}>
            {features[k].eyes.map((e, i) => (
              <mesh
                key={i}
                ref={(m) => {
                  eyeRefs.current[`${k}-${i}`] = m;
                }}
                geometry={e.geo}
                material={mats.blue}
                position={[e.f.center[0], e.f.center[1], zFace]}
              />
            ))}
            <mesh geometry={features[k].mouth.geo} material={mats.blue} position={[features[k].mouth.f.center[0], features[k].mouth.f.center[1], zFace]} />
          </group>
        ))}
      </group>
    </group>
  );
}

function CameraRig({ resetKey }: { resetKey: number }) {
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    camera.position.set(0, 0, CAMERA_Z);
    camera.up.set(0, 1, 0);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
  }, [resetKey]);
  return <OrbitControls key={resetKey} enableDamping dampingFactor={0.08} minDistance={1.5} maxDistance={12} />;
}

export default function Ghost3D({ expression, motion, resetKey, pointer }: { expression: Expression; motion: boolean; resetKey: number; pointer: React.MutableRefObject<{ x: number; y: number }> }) {
  return (
    <Canvas
      flat
      dpr={[1, 2]}
      gl={{ alpha: true, antialias: true }}
      camera={{ fov: FOV, near: 0.5, far: 40, position: [0, 0, CAMERA_Z] }}
      style={{ width: '100%', height: '100%', display: 'block' }}
    >
      <Ghost expression={expression} motion={motion} pointer={pointer} />
      <CameraRig resetKey={resetKey} />
    </Canvas>
  );
}
