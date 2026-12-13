import { useFrame, useThree } from '@react-three/fiber';
import { Canvas } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { ClothScene, heroPos, type Live, type Look } from '../lab/ClothLab';
import { HEAD, PIVOT_Y } from '../lab/drapeShape';
import { EYE_DEFAULTS } from '../lab/eyes';

/** a camera fixed at a yaw / pitch (degrees) round the ghost */
function FixedCam({ yaw, pitch }: { yaw: number; pitch: number }) {
  useFrame(({ camera }) => { camera.position.copy(heroPos(pitch, yaw)); camera.up.set(0, 1, 0); camera.lookAt(0, 0, 0); });
  return null;
}

/** x-ray: every mesh drawn as see-through wireframe, plus a translucent head sphere and the pivot the head tips about */
export function XRay({ live }: { live: React.MutableRefObject<Live> }) {
  const sphere = useRef<THREE.Group>(null), pivot = useRef<THREE.Mesh>(null);
  const S = 4, { scene: sc0, invalidate } = useThree();
  useEffect(() => () => {                                            // switched off: put every material back as it was
    sc0.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; (Array.isArray(m.material) ? m.material : [m.material]).forEach((mt: any) => { const r = mt?.userData?.xr0; if (r) { Object.assign(mt, r); delete mt.userData.xr0; delete mt.userData.xr; mt.needsUpdate = true; } }); });
    invalidate();
  }, [sc0, invalidate]);
  useFrame(({ scene }) => {
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || m.userData.keep || m === pivot.current) return;
      (Array.isArray(m.material) ? m.material : [m.material]).forEach((mt: any) => { if (mt && !mt.userData.xr) { mt.userData.xr0 = { wireframe: mt.wireframe, transparent: mt.transparent, opacity: mt.opacity, depthWrite: mt.depthWrite }; mt.wireframe = true; mt.transparent = true; mt.opacity = 0.55; mt.depthWrite = false; mt.userData.xr = 1; } });
    });
    const d = live.current.d, a = d.headPitch ?? 0, dy = HEAD.c[1] - PIVOT_Y * S;
    sphere.current?.position.set(HEAD.c[0] + (d.headX ?? 0) * S, PIVOT_Y * S + dy * Math.cos(a) + (d.lift ?? 0) * S, dy * Math.sin(a));
    if (sphere.current) {
      // the sphere the eyes turn on: the size they sit at when the head is still, turned about the face's own side-to-side axis
      const er = (live.current as any).eyeR, sc = er ? er / HEAD.r : 1;
      sphere.current.scale.setScalar(sc);
      const az = Math.PI / 2 - Math.asin(Math.max(-0.95, Math.min(0.95, (live.current.eyes.posX * S) / HEAD.r))), ax = Math.sin(az), az3 = -Math.cos(az); // the axle, horizontal, square to the face
      sphere.current.quaternion.setFromAxisAngle(new THREE.Vector3(ax, 0, az3).normalize(), d.headSpin ?? 0);
    }
    pivot.current?.position.set(HEAD.c[0], PIVOT_Y * S, 0);
  });
  return (
    <>
      <group ref={sphere}>
        <mesh userData={{ keep: 1 }}><sphereGeometry args={[HEAD.r, 28, 18]} /><meshBasicMaterial color="#364CE4" wireframe transparent opacity={0.35} depthWrite={false} /></mesh>
        <mesh position={[HEAD.r * Math.cos(FACE_AZ0), 0, HEAD.r * Math.sin(FACE_AZ0)]} userData={{ keep: 1 }}><sphereGeometry args={[0.09, 12, 8]} /><meshBasicMaterial color="#ffb020" depthTest={false} /></mesh>{/* the front of the sphere: it turns with it */}
      </group>
      <mesh ref={pivot}><sphereGeometry args={[0.07, 12, 8]} /><meshBasicMaterial color="#ee4444" depthTest={false} /></mesh>
    </>
  );
}

const FACE_AZ0 = Math.PI / 2 - Math.asin(Math.min(0.95, (EYE_DEFAULTS.posX * 4) / HEAD.r)); // where the face looks, as an angle round the head
const box: React.CSSProperties = { position: 'relative', width: 300, height: 300, border: '1px solid #2a2a2a', borderRadius: 8, background: '#0c0c0e', overflow: 'hidden' };
const tag: React.CSSProperties = { position: 'absolute', left: 10, top: 8, font: '11px ui-monospace, Menlo, monospace', color: '#8a8d85', pointerEvents: 'none', zIndex: 1 };

/**
 * Two more views of the very same ghost, drawn from the same live cloth data as the main one (so every behavior shows here as it does there):
 * a side view (the front is on the right), and an x-ray view (wireframe, with the head sphere and the pivot it tips about), from the 3/4 angle.
 */
export default function ScopeViews({ live }: { live: React.MutableRefObject<Live> }) {
  const look: Look = useMemo(() => ({ bg: 'green', outline: 'light', ocolor: 'blue', overlay: false }), []);
  const ex1 = useRef<(() => object) | null>(null), ex2 = useRef<(() => object) | null>(null);
  const cam = (p: [number, number, number]) => ({ position: p, near: 0.1, far: 60, zoom: 300 / 4 });
  return (
    <div style={{ display: 'flex', gap: 12 }}>
      <div style={box}><span style={tag}>side view →front</span>
        <Canvas orthographic flat dpr={[1, 2]} gl={{ alpha: true, antialias: true }} camera={cam(heroPos(8, -90).toArray() as [number, number, number])}>
          <ClothScene live={live} look={look} exporter={ex1} /><FixedCam yaw={-90} pitch={8} />
        </Canvas>
      </div>
      <div style={box}><span style={tag}>3d x-ray</span>
        <Canvas orthographic flat dpr={[1, 2]} gl={{ alpha: true, antialias: true }} camera={cam(heroPos(16, 35).toArray() as [number, number, number])}>
          <ClothScene live={live} look={look} exporter={ex2} /><XRay live={live} /><FixedCam yaw={35} pitch={16} />
        </Canvas>
      </div>
    </div>
  );
}
