/**
 * The ghost, ready to be directed. It draws the signed-off cloth ghost on a transparent canvas and moves it with a
 * `pose` (position, roll, scale, eye look). Behaviors never touch three.js; they only change the pose and the eyes.
 */
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree, addAfterEffect } from '@react-three/fiber';
import { HEAD } from '../lab/drapeShape';
import { ClothScene, heroPos, DRAPE_DEFAULTS, type Live, type Look } from '../lab/ClothLab';
import { EYE_DEFAULTS, type EyeParams, type Expression } from '../lab/eyes';
import { XRay } from './ScopeViews';

export type Pose = { x: number; y: number; scale: number; roll: number; /** squash and stretch: width and height multipliers on top of `scale` (default 1) */ sx?: number; sy?: number; /** lean forward (negative, top towards the viewer) or back (positive), in degrees. Real perspective, so the head comes closer and the base stays. */ pitch?: number; /** depth, in ghost-sizes: 0 = where it normally is, negative = further away from the viewer (real perspective: it is smaller the further off it is, and grows the way a thing coming towards you does) */ z?: number };
export const REST: Pose = { x: 0, y: 0, scale: 1, roll: 0 };

/** what a behavior returns each frame: where the ghost is, and how its eyes look */
export type Frame = { pose: Pose; /** the behavior has already eased `joy` and `pill` itself, so the stage should use them as they are (no extra smoothing) */ exact?: boolean; /** how tall the curious bars are, as a share of their normal height (1 = full) */ pillH?: number; /** 0 = ring bottom lifts into the arc (the way in); 1 = the arc's ends curl down round the bottom (the way back) */ joyPath?: number; expression: Expression; /** eyes follow the cursor (default true). Off during Sleep and Loading. */ follow?: boolean; /** eye size multiplier (default 1) */ eyeSize?: number; /** raise the eyes on the face (image units, ~0.03 is a clear lift) */ eyeLift?: number; /** pupil size inside the eye rings, 0 = none (default) .. 1 = fills the ring */ pupil?: number; /** 0 = ring eyes .. 1 = smiling arcs (^ ^); in between is a smooth morph */ joy?: number; /** at joy = 1: 1 = smiling arc, 0 = flat line (asleep). Default 1 */ joyArch?: number; /** where the pupils sit in the rings (-1..1, y up). Default: looking at the cursor */ pupilLook?: { x: number; y: number }; /** floating z z z at the ghost's top right (0 = none, 1 = shown); fades in and out */ zzz?: number; /** spin the ghost round (degrees; 0 = the normal 3/4 view). Eased, takes the short way round. */ yaw?: number; /** at joy 1 and joyArch 0: 1 = the two eyes join into one continuous line across the face */ joyBridge?: number; /** thickness of that line (1 = normal, 2 = twice as thick) */ joyThick?: number; /** a horizontal ring round the ghost's body at eye height, growing round from the face (0 = none, 1 = all the way round) */ belt?: number; /** true = the ring is a wide band, as tall as the eyes (joyThick ~7); false = a thin round tube */ beltBand?: boolean; /** the ring's own thickness, in the same units as joyThick (default: the same as joyThick) */ beltThick?: number; /** a `hehe` for every laugh bounce: 0 = none; otherwise the number of the current bounce (1, 2, 3, ...). Each new number sends up a fresh `hehe` from the ghost's top right, which floats up and fades. */ hehe?: number; /** little round hands: 0 = tucked away inside the body, 1 = out at the sides (eased) */ hands?: number; /** 0 = the hands are out in front of the ghost (always seen, never hidden by the body); 1 = they have gone round behind it (the body hides them). Used as given. */ handsBack?: number; /** the right hand raised up beside the head (0..1, eased) */ handRaise?: number; /** side-to-side swing of the raised hand, -1..1 (used as given: the behavior drives the wave) */ handWave?: number; /** a small floating caption at the ghost's top right (e.g. `*sad noises*`), and how much of it shows (0..1; eased, so it fades in and out) */ caption?: string; captionAmt?: number; /** the eyes' line thickness, as a multiple of normal (default 1; below 1 = thinner). Eased. */ eyeWeight?: number; /** tilt the eyes (degrees): negative = the outer corners droop (sad), positive = they lift. Eased. */ eyeTilt?: number; /** the head moved sideways (image units; ~0.03 is a clear nod to the side) and how far the hem has followed: the behavior owns the spring, so used as given */ headX?: number; hemX?: number; /** the head sphere tipped forward (+) or back (-) about the hem, in radians (0.25 is a clear nod), and how far the cloth has followed (it lags) */ headPitch?: number; hemPitch?: number; /** the head sphere turned about its own centre (radians; + nods forward, the face slides down the sphere) */ headSpin?: number; /** a vertical spin: degrees the camera has gone over the top of the ghost (the ghost turns end over end; 360 is one full flip; 0 is the normal view) */ tumble?: number; /** how visible the whole ghost is, 0..1 (default 1): for appearing */ fade?: number; /** the head sphere turned side to side about its vertical axis (radians, + to the viewer's right; 0.4 is a clear shake) */ headTurn?: number; /** the head pushed up (image units; ~0.06 is a clear poke) and how far the hem has risen: the behavior owns the spring, so these are used as they are */ lift?: number; liftHem?: number; /** 0 = ring eyes .. 1 = dizzy spirals (the ring winds inward; eased) */ spiral?: number; /** how far the spirals are turned (radians); the two eyes turn opposite ways */ spiralRot?: number; /** wind in the cloth: the hem lifts and flares outward, rippling (0..1, default 0). Eased. */ wind?: number; /** 0 = ring eyes .. 1 = vertical pills (filled, narrow, tall) */ pill?: number };
/** what a behavior can see: `near` = how close the cursor is to the ghost, 0 (far / not on the page) .. 1 (on it) */
export type Ctx = { near: number; /** the cursor is over the ghost's body itself (its real outline box, not the empty canvas round it) */ over: boolean; /** direction from the ghost to the cursor, -1..1 each (y up); small when the cursor is right on the ghost */ dir: { x: number; y: number } };
export type Behavior = (t: number, ctx: Ctx) => Frame; // t = seconds since the behavior started

/** orbits the camera round the ghost; yaw 0 is the normal view */
/** hands the 3D loop's "draw a frame now" to the stage, so a capped stage can draw on its own schedule */
/** copies the ghost, a few times a second, into the tab's icon (a copy made right after the draw works without keeping the drawing buffer) */
function FaviconSync() {
  const gl = useThree((st) => st.gl);
  useEffect(() => {
    const out = document.createElement('canvas'); out.width = out.height = 64;
    const ctx = out.getContext('2d'); if (!ctx) return;
    let link = document.querySelector<HTMLLinkElement>('link[data-ghost-favicon]');
    if (!link) {
      link = document.createElement('link'); link.rel = 'icon'; link.type = 'image/png'; link.dataset.ghostFavicon = '';
      document.head.appendChild(link);
    }
    // the other icons would win otherwise: this one goes last, and the old ones are taken out of the way
    document.querySelectorAll('link[rel="icon"]:not([data-ghost-favicon])').forEach((l) => l.remove());
    let last = 0;
    const off = addAfterEffect(() => {
      const now = performance.now();
      if (now - last < 200) return;
      last = now;
      const c = gl.domElement, w = c.width, h = c.height;
      const side = w * 0.7, sx = (w - side) / 2, sy = h * 0.5 - side * 0.55;
      ctx.clearRect(0, 0, 64, 64);
      ctx.drawImage(c, sx, sy, side, side, 0, 0, 64, 64);
      try { link!.href = out.toDataURL('image/png'); } catch { /* ignore */ }
    });
    return () => { off(); };
  }, [gl]);
  return null;
}
function Invalidator({ fnRef }: { fnRef: React.MutableRefObject<(() => void) | null> }) {
  const invalidate = useThree((st) => st.invalidate);
  useEffect(() => { fnRef.current = invalidate; return () => { fnRef.current = null; }; }, [invalidate, fnRef]);
  return null;
}
/** keeps the camera's zoom in step with the stage's size, so the stage can be resized (e.g. shrunk to a logo) without being rebuilt */
function ZoomSync({ size }: { size: number }) {
  const camera = useThree((st) => st.camera) as THREE.OrthographicCamera;
  useEffect(() => { camera.zoom = size / 4; camera.updateProjectionMatrix(); }, [size, camera]);
  return null;
}
function Spin({ yawRef, tumbleRef }: { yawRef: React.MutableRefObject<number>; tumbleRef: React.MutableRefObject<number> }) {
  useFrame(({ camera }) => {
    // orbit the camera round the ghost: `yaw` goes round the upright axis (a horizontal spin), `tumble` goes over the top (a vertical spin, end over end)
    const y = ((35 + yawRef.current) * Math.PI) / 180, p = ((16 + tumbleRef.current) * Math.PI) / 180;
    camera.position.copy(heroPos(16 + tumbleRef.current, 35 + yawRef.current));
    camera.up.set(-Math.sin(y) * Math.sin(p), Math.cos(p), -Math.cos(y) * Math.sin(p)); // up follows the orbit, so going over the top is smooth (no flip at the pole)
    camera.lookAt(0, 0, 0);
  });
  return null;
}

const BELT_Y = EYE_DEFAULTS.posY * 4, BELT_R = HEAD.r + 0.035, MAX_THICK = 2.4;
const BELT_RB = BELT_R + 0.14; // the band sits further out than the head sphere: the cloth is thicker than the sphere, and a band on the sphere would be buried inside it
const BAND_H = 0.36, BAND_MAX = 7.6; // band half-height at full size (scene units), and the joyThick that fills it
// where the face is, as an angle round the head (from +x towards +z), and how far each eye is either side of the face's middle
const EYE_H = 0.138 * EYE_DEFAULTS.size, EYE_W = EYE_H * EYE_DEFAULTS.ratio;
const FACE_AZ = Math.PI / 2 - Math.asin(Math.min(0.95, (EYE_DEFAULTS.posX * 4) / HEAD.r));
const EYE_AZ = Math.asin(Math.min(0.95, ((EYE_DEFAULTS.spacing / 2 + EYE_W / 2) * 4) / HEAD.r));
// the loading eyes are the curious pills, painted on the band: same width, height, gap and colour (in scene units: x4 from image units)
const PILL_PW = EYE_W * 0.3 * 4;                       // pill width (0.3 = the pill's share of the ring width, as in lab/eyes.ts)
const PILL_R = PILL_PW / 2;                            // half-width
const PILL_H_SHARE = 0.7;                              // the pills' height as a share of the band's (the band is as tall as the eyes were), so they sit inside it
const PILL_HALF_H = Math.max(PILL_R, (EYE_H / 2) * 4 * PILL_H_SHARE); // half-height
const PILL_AZ = Math.asin(Math.min(0.95, PILL_PW / BELT_RB)); // angle of each pill from the face's middle: the gap between them is one pill-width
const FRAG = `uniform vec3 uColor; uniform float uAmt, uT, uLines, uHalf; varying vec3 vP;
void main(){ float a = atan(vP.z, vP.x); float da = abs(mod(a - ${FACE_AZ.toFixed(4)} + 3.14159, 6.28318) - 3.14159); if (da / 3.14159 > uAmt) discard;
  // the strong blue (uColor) sits with the eyes and fades to a pale blue round to the back (da is the angle from the face, so it is smooth, no seam)
  float k = pow(0.5 + 0.5 * cos(da), 0.65); // one gentle, even fade from vivid at the eyes to pale at the back; no extra easing steps (cos is smooth all the way round, so no seam)
  vec3 col = mix(vec3(0.72, 0.84, 1.0), uColor, k);
  // two vertical pills, standing in for the eyes: the same as the curious eyes
  float du = (da - ${PILL_AZ.toFixed(4)}) * ${BELT_RB.toFixed(4)};
  float r = ${PILL_R.toFixed(4)}, L = ${(PILL_HALF_H - PILL_R).toFixed(4)};
  float pd = length(vec2(du, max(abs(vP.y) - L, 0.0)));
  col = mix(col, uColor * 0.42, uLines * (1.0 - smoothstep(r - 0.006, r, pd)));
  gl_FragColor = vec4(col, 1.0);
#include <colorspace_fragment>
}`;
/**
 * The loading ring, continuous with the line the eyes become. It grows round from the front to the back (`amt`), a soft
 * highlight runs round it, and `thick` scales its width. Two looks: a thin round tube, or a wide band as tall as the eyes
 * (a zone of the head sphere, so it hugs the body).
 */
/** two little round hands. They live in the scene (so they get the same blue outline as the body) and are tucked inside it until `amt` brings them out to the sides; `raise` lifts the right one up beside the head and `wave` swings it. */
function Hands({ hands, live }: { hands: React.MutableRefObject<{ amt: number; raise: number; wave: number; back: number; pitch: number }>; live: React.MutableRefObject<Live> }) {
  const R = HEAD.r, HR = R * 0.27, OUT_W = 0.018; // OUT_W: the outline's thickness in scene units (about 2.5px)
  const geo = useMemo(() => new THREE.SphereGeometry(1, 28, 20), []);              // the waving (right) hand: a sphere
  // the other (left) hand: a plain cylindrical pill (same width all the way, round ends) whose top end is turned a little in towards the body (+x)
  const geoPill = useMemo(() => {
    const g = new THREE.CapsuleGeometry(0.6, 1.0, 10, 24);
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let n = 0; n < pos.count; n++) { const t = Math.max(0, Math.min(1, (pos.getY(n) + 0.2) / 1.3)); pos.setX(n, pos.getX(n) + 0.28 * t * t); }
    g.computeVertexNormals();
    return g;
  }, []);
  const mat = useMemo(() => new THREE.ShaderMaterial({
    uniforms: { uLit: { value: new THREE.Color('#ffffff') }, uShade: { value: new THREE.Color('#c6ccf7') } },
    vertexShader: `varying vec3 vN; void main(){ vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform vec3 uLit; uniform vec3 uShade; varying vec3 vN;
void main(){ float l = clamp(dot(normalize(vN), normalize(vec3(-0.35, 0.6, 0.7))) * 0.5 + 0.5, 0.0, 1.0); vec3 col = mix(uShade, uLit, smoothstep(0.15, 0.85, l)); gl_FragColor = vec4(col, 1.0);
#include <colorspace_fragment>
}`,
  }), []);
  // each hand has its own outline: a slightly bigger blue copy of only its back faces, so it shows as a ring round the hand and never fills it (so it stays a clean closed shape even where it overlaps the body)
  const matLine = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(EYE_DEFAULTS.color), side: THREE.BackSide }), []);
  const lo = useRef<THREE.Mesh>(null), ro = useRef<THREE.Mesh>(null);
  const l = useRef<THREE.Mesh>(null), r = useRef<THREE.Mesh>(null);
  useFrame(() => {
    const { amt, raise, wave, back, pitch } = hands.current, lift = (live.current.d.lift ?? 0) * 4 * 0.8;
    const on = amt > 0.06, ys = 1 / Math.max(0.6, Math.cos((pitch * Math.PI) / 180)); // the forward lean flattens everything a little; stretch the hands back so they stay round
    const k = amt * amt * (3 - 2 * amt), rad = HR * k, bk = back * back * (3 - 2 * back);
    // out in front they are drawn after (over) the body; going behind they are drawn before it (renderOrder below), so the body paints over them and they are never seen on top of it
    mat.depthTest = matLine.depthTest = back < 0.3; // out in front: drawn over the body, never covered by it; once they go behind, the body hides them
    // the hands sit on a circle round the ghost's axis: out at the sides and a little to the front. Going back, they swing round that circle, behind the ghost (and in a little), so the body hides them
    const reach = R * 1.6 * (0.35 + 0.65 * k) * (1 - 0.35 * bk), th = ((68 + 100 * bk) * Math.PI) / 180;
    const side = reach * Math.sin(th), y0 = HEAD.c[1] - R * 1.3 + lift, z = reach * Math.cos(th);
    if (l.current) { // the pill hangs just off the body's left edge (a small gap), leaning with the ghost's side
      l.current.visible = on; l.current.scale.set(rad, rad * ys, rad); l.current.rotation.z = -0.34; l.current.renderOrder = back < 0.3 ? 5 : -2;
      l.current.position.set(HEAD.c[0] - side * 0.9, HEAD.c[1] - R * 1.12 + lift, z);
    }
    if (l.current && lo.current) { lo.current.visible = on; lo.current.position.copy(l.current.position); lo.current.rotation.copy(l.current.rotation); { const t = on ? rad + OUT_W * 1.6 : 0; lo.current.scale.set(t, t * ys, t); } lo.current.renderOrder = back < 0.3 ? 4 : -3; }
    if (r.current) {
      const q = raise * raise * (3 - 2 * raise);
      r.current.visible = on; r.current.scale.set(rad, rad * ys, rad); r.current.renderOrder = back < 0.3 ? 5 : -2;
      r.current.position.set(HEAD.c[0] + side + (R * 0.45 * q + wave * R * 0.55 * q) * (1 - bk), y0 + R * 1.85 * q - Math.abs(wave) * R * 0.1 * q, z);
    }
    if (r.current && ro.current) { ro.current.visible = on; ro.current.position.copy(r.current.position); { const t = on ? rad + OUT_W : 0; ro.current.scale.set(t, t * ys, t); } ro.current.renderOrder = back < 0.3 ? 4 : -3; }
  });
  return (
    <>
      <mesh ref={lo} geometry={geoPill} material={matLine} frustumCulled={false} visible={false} />
      <mesh ref={ro} geometry={geo} material={matLine} frustumCulled={false} visible={false} />
      <mesh ref={l} geometry={geoPill} material={mat} frustumCulled={false} visible={false} />
      <mesh ref={r} geometry={geo} material={mat} frustumCulled={false} visible={false} />
    </>
  );
}

function Belt({ amt, thick, band }: { amt: React.MutableRefObject<number>; thick: React.MutableRefObject<number>; band: React.MutableRefObject<boolean> }) {
  const tube = 0.0123 * 4 * MAX_THICK; // tube radius at the maximum thickness; the shader shrinks it
  const geoTube = useMemo(() => { const g = new THREE.TorusGeometry(BELT_R, tube, 14, 160); g.rotateX(Math.PI / 2); return g; }, [tube]);
  const geoBand = useMemo(() => { const a = Math.asin(BAND_H / BELT_RB); return new THREE.SphereGeometry(BELT_RB, 160, 28, 0, Math.PI * 2, Math.PI / 2 - a, a * 2); }, []);
  const mk = (vertex: string) => new THREE.ShaderMaterial({ uniforms: { uColor: { value: new THREE.Color(EYE_DEFAULTS.color) }, uAmt: { value: 0 }, uT: { value: 0 }, uK: { value: 1 }, uLines: { value: 0 }, uHalf: { value: 1 } }, vertexShader: vertex, fragmentShader: FRAG, side: THREE.DoubleSide });
  const matTube = useMemo(() => mk(`uniform float uK; varying vec3 vP;
void main(){ vec2 d = normalize(position.xz); vec3 c = vec3(d.x * ${BELT_R.toFixed(4)}, 0.0, d.y * ${BELT_R.toFixed(4)}); vec3 p = c + (position - c) * uK; vP = p; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`), []);
  const matBand = useMemo(() => mk(`uniform float uK; varying vec3 vP;
void main(){ float y = position.y * uK; float r = sqrt(max(0.0, ${(BELT_RB * BELT_RB).toFixed(5)} - y * y)); vec2 d = normalize(position.xz); vec3 p = vec3(d.x * r, y, d.y * r); vP = p; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`), []);
  const rTube = useRef<THREE.Mesh>(null), rBand = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    for (const m of [matTube, matBand]) { m.uniforms.uAmt.value = amt.current; m.uniforms.uT.value = clock.elapsedTime; }
    matTube.uniforms.uK.value = thick.current / MAX_THICK; matBand.uniforms.uK.value = Math.min(1, thick.current / BAND_MAX); matBand.uniforms.uLines.value = 1; matBand.uniforms.uHalf.value = BAND_H * matBand.uniforms.uK.value;
    const on = amt.current > 0.005;
    if (rTube.current) rTube.current.visible = on && !band.current;
    if (rBand.current) rBand.current.visible = on && band.current;
  });
  return (
    <>
      <mesh ref={rTube} geometry={geoTube} material={matTube} position={[HEAD.c[0], BELT_Y, 0]} frustumCulled={false} visible={false} />
      <mesh ref={rBand} geometry={geoBand} material={matBand} position={[HEAD.c[0], BELT_Y, 0]} frustumCulled={false} visible={false} />
    </>
  );
}

/** the header caption's cursor: a thin bar after the words, blinking like a text caret */
const CARET_CSS = '.boo-cap::after{content:"";display:inline-block;width:1.5px;height:13px;margin-left:3px;vertical-align:-2px;background:currentColor;animation:booCaret 1.06s steps(1) infinite}@keyframes booCaret{50%{opacity:0}}';

/** the header caption's change: a small cursor of change passes left to right, and each letter that differs flickers faintly through an ASCII mark before it settles.
 *  Letters that are the same stay still. Only two are ever in flux, so it stays quiet. */
const MARKS = '-+=:.*/<>~^', STEP = 24, FLUX = 2;   // ms per letter
function morph(el: HTMLElement, from: string, to: string, ms: number) {
  const at = Math.floor(ms / STEP), done = at - FLUX;
  const key = `${to}|${Math.min(at, Math.max(from.length, to.length) + FLUX)}`;
  if (el.dataset.morph === key) return;
  el.dataset.morph = key;
  const faint = document.createElement('span');
  faint.style.opacity = '0.4';
  faint.textContent = Array.from({ length: Math.max(0, Math.min(at, to.length) - Math.max(0, done)) }, (_, n) => {
    const i = Math.max(0, done) + n;
    return from[i] === to[i] || to[i] === ' ' ? to[i] : MARKS[(i * 7 + at) % MARKS.length];
  }).join('');
  el.replaceChildren(to.slice(0, Math.max(0, done)), faint, from.slice(Math.max(0, at)));
}

export default function GhostStage({ behavior, size = 420, onLive, shadow = true, scrollLook = true, reach = 1, lookAt = false, holdRadius = 0, holdDelay = 0, fps = 0, favicon = false, dpr = 2, xray = false, captionBox = false, says = '' }: { /** a line to caption it with, in place of the behavior's own */ says?: string; /** a see-through rectangle behind the caption text ("*sad noises*"), so it reads in front of the ghost and the page: used by the header ghost only */ captionBox?: boolean; /** see-through wireframe view of the ghost (with its head sphere and pivot) */ xray?: boolean; /** the sharpest pixel ratio the canvas may use (1 on weak devices) */ dpr?: number; /** mirror the 3D ghost into the browser tab's icon */ favicon?: boolean; /** cap the ghost at this many frames a second (0 = every display frame). On a 120Hz screen this halves the work. */ fps?: number; /** ms: it stays "over" this long after the cursor has gone past the hold radius, before it lets go */ holdDelay?: number; /** px: once the cursor is on the ghost, it still counts as being on it (the happy smile holds) until it is this far from the ghost's middle. 0 = only on the body itself. */ holdRadius?: number; /** the eyes point along the true line from the eyes to the cursor (not a screen-proportional offset from the ghost's centre) */ lookAt?: boolean; /** how far away the cursor is still noticed, in ghost-sizes (1 = about a ghost and a bit) */ reach?: number; /** glance down / up while the page scrolls (left-right stays on the cursor) */ scrollLook?: boolean; behavior: Behavior; size?: number; /** the soft ground shadow under it */ shadow?: boolean; /** hands the live cloth data to a parent, so other views can draw the same ghost */ onLive?: (live: React.MutableRefObject<Live>) => void }) {
  const wrap = useRef<HTMLDivElement>(null);
  const zs = useRef<(HTMLSpanElement | null)[]>([]);
  const hs = useRef<(HTMLSpanElement | null)[]>([]);
  const cap = useRef<HTMLSpanElement | null>(null);
  const handsRef = useRef({ amt: 0, raise: 0, wave: 0, back: 0, pitch: 0 });
  const yawRef = useRef(0), tumbleRef = useRef(0);
  const beltAmt = useRef(0), beltThick = useRef(1), beltBand = useRef(false);
  const behaviorRef = useRef(behavior); behaviorRef.current = behavior;
  const saysRef = useRef(says); saysRef.current = says;
  const eyes: EyeParams = useMemo(() => ({ ...EYE_DEFAULTS }), []);
  const live = useRef<Live>({ d: { ...DRAPE_DEFAULTS }, eyes, paused: false, rebind: 0 });
  const look: Look = useMemo(() => ({ bg: 'green', outline: 'light', ocolor: 'blue', overlay: false }), []);
  const exporter = useRef<(() => object) | null>(null);
  useEffect(() => { onLive?.(live); }, []); // eslint-disable-line

  // what the visitor is doing, anywhere on the page. Normalised around the ghost: -1..1, y up.
  const scrollLookRef = useRef(scrollLook); scrollLookRef.current = scrollLook;
  const fpsRef = useRef(fps); fpsRef.current = fps;
  const invalidateRef = useRef<(() => void) | null>(null);
  const holdRef = useRef(holdRadius); holdRef.current = holdRadius;
  const holdDelayRef = useRef(holdDelay); holdDelayRef.current = holdDelay;
  const lookAtRef = useRef(lookAt); lookAtRef.current = lookAt;
  const input = useRef({ px: -9999, py: -9999, cx: 0, cy: 0, vx: 0, vy: 0, lastMove: 0, pressed: false, scrollDir: 0, lastScroll: 0 });
  useEffect(() => {
    const I = input.current;
    let lastY = scrollY;
    const center = () => { const r = wrap.current?.getBoundingClientRect(); return { x: r ? r.left + r.width / 2 : innerWidth / 2, y: r ? r.top + r.height / 2 : innerHeight / 2 }; };
    const norm = (px: number, py: number) => { const c = center(); return { x: Math.max(-1, Math.min(1, (px - c.x) / (innerWidth / 2))), y: Math.max(-1, Math.min(1, -(py - c.y) / (innerHeight / 2))) }; };
    const move = (e: PointerEvent) => {
      const n = norm(e.clientX, e.clientY), now = performance.now(), dt = Math.max(8, now - I.lastMove) / 1000;
      I.vx = I.vx * 0.6 + ((n.x - I.cx) / dt) * 0.4; I.vy = I.vy * 0.6 + ((n.y - I.cy) / dt) * 0.4;
      I.cx = n.x; I.cy = n.y; I.px = e.clientX; I.py = e.clientY; I.lastMove = now;
    };
    const down = () => { I.pressed = true; };
    const up = () => { I.pressed = false; };
    const scroll = () => { const d = scrollY - lastY; lastY = scrollY; if (Math.abs(d) > 0) { I.scrollDir = Math.sign(d); I.lastScroll = performance.now(); } };
    window.addEventListener('pointermove', move); window.addEventListener('pointerdown', down); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    window.addEventListener('scroll', scroll, { passive: true });
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerdown', down); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); window.removeEventListener('scroll', scroll); };
  }, []);

  useEffect(() => {
    let raf = 0;
    let t0 = performance.now(), cur = behaviorRef.current; // switching behavior restarts its clock
    // the hehe: a few spots around the ghost's top right (fractions of the canvas, the top-left of the word), a pool of three words; a hehe lives HE_LIFE ms
    const hStart = [-9999, -9999, -9999], hPos = [[0, 0, 0, 1], [0, 0, 0, 1], [0, 0, 0, 1]], HE_LIFE = 500;
    const HE_SPOTS = [[0.56, 0.06], [0.66, 0.16], [0.5, 0.17], [0.64, 0.04], [0.58, 0.23]];
    let hSpot = -1;
    let shown = '', was = '', changedAt = 0;   // the header caption on show now, the one it is changing from, and since when
    let overSticky = false, outSince = 0, capV = 0, capText = '', weightV = 1, tiltV = 0, hLast = 0, spiralV = 0, wind = 0, lastExpr: Expression | null = null, last = t0, joy = 0, arch = 1, zFade = 0, yawCur = 0, pill = 0, bridge = 0, thick = 1, bThick = 1, dirX = 0, dirY = 0, scrollW = 0, dragW = 0;
    let lastWork = 0;
    const tick = (now: number) => {
      if (fpsRef.current > 0 && now - lastWork < 1000 / fpsRef.current - 2) { raf = requestAnimationFrame(tick); return; } // over the cap: skip this display frame
      lastWork = now;
      if (fpsRef.current > 0) invalidateRef.current?.();                                                                  // ...and draw one (the 3D loop runs on demand when capped)
      if (behaviorRef.current !== cur) { cur = behaviorRef.current; t0 = now; }
      const c = wrap.current?.getBoundingClientRect(), I0 = input.current;
      const dist = c ? Math.hypot(I0.px - (c.left + c.width / 2), I0.py - (c.top + c.height / 2)) : 1e5;
      const eyeY = c ? c.top + c.height * (lookAtRef.current ? 0.42 : 0.5) : 0; // (the eyes sit above the middle of the canvas)
      const dx = c ? I0.px - (c.left + c.width / 2) : 0, dy = c ? -(I0.py - eyeY) : 0, dl = Math.hypot(dx, dy) || 1;
      const reachDir = Math.min(1, dist / (0.3 * size)); // right on the ghost the direction is unreliable, so it relaxes to centre
      const kd = 1 - Math.exp(-Math.min(0.05, (now - last) / 1000) / 0.07);
      dirX += ((dx / dl) * reachDir - dirX) * kd; dirY += ((dy / dl) * reachDir - dirY) * kd;
      const onBody = !!c && Math.abs(I0.px - (c.left + c.width / 2)) < 0.26 * c.width && Math.abs(I0.py - (c.top + c.height / 2)) < 0.34 * c.height; // c already includes the ghost's scale
      // with a hold radius, landing on the body keeps it "over" until the cursor is that many px away
      const outside = !c || Math.hypot(I0.px - (c.left + c.width / 2), I0.py - (c.top + c.height / 2)) > holdRef.current;
      if (onBody) { overSticky = true; outSince = 0; }
      else if (!outside) outSince = 0;                                             // back inside the radius: the timer starts again
      else if (overSticky) { if (!outSince) outSince = now; if (now - outSince >= holdDelayRef.current) { overSticky = false; outSince = 0; } } // gone past it: let go after the delay
      const over = onBody || (holdRef.current > 0 && overSticky);
      const ctx: Ctx = { over, dir: { x: dirX, y: dirY }, near: Math.max(0, Math.min(1, 1 - ((lookAtRef.current && c ? Math.hypot(dx, I0.py - eyeY) : dist) - 0.18 * size) / (reach * size))) }; // 1 on the ghost, 0 about a ghost-and-a-bit away (measured from the eyes when the ghost looks at the cursor)
      const { pose, expression, follow = true, eyeSize = 1, pillH: pillHT = 1, eyeLift = 0, pupil = 0, zzz = 0, hehe: heheT = 0, yaw: yawT = 0, wind: windT = 0, hands: handsT = 0, handsBack: backT = 0, handRaise: raiseT = 0, handWave: waveT = 0, caption: capT = '', captionAmt: capAmtT = 0, eyeWeight: weightT = 1, eyeTilt: tiltT = 0, headX: headXT = 0, hemX: hemXT = 0, headSpin: headSpinT = 0, fade: fadeT = 1, tumble: tumbleT = 0, headTurn: headTurnT = 0, headPitch: headPitchT = 0, hemPitch: hemPitchT = 0, lift: liftT = 0, liftHem: liftHemT = 0, spiral: spiralT = 0, spiralRot: sRotT = 0, joyBridge: bridgeT = 0, joyThick: thickT = 1, belt: beltT = 0, beltBand: bandT = false, beltThick: bThickT = thickT, pill: pillT = 0, joyPath = 0, joy: joyT = 0, joyArch: archT = 1, pupilLook = { x: dirX, y: dirY }, exact = false } = cur((now - t0) / 1000, ctx);
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      const I = input.current, k = (tau: number) => 1 - Math.exp(-dt / tau);
      I.vx *= Math.exp(-dt / 0.15); I.vy *= Math.exp(-dt / 0.15); // speed fades when the cursor stops
      const clamp = (v: number) => Math.max(-1, Math.min(1, v));
      // 1) the cursor  2) scrolling: glance down / up, then ease back  3) dragging: look ahead of the cursor, where it is heading
      scrollW += ((scrollLookRef.current && now - I.lastScroll < 350 ? 1 : 0) - scrollW) * k(0.12);
      dragW += ((I.pressed && Math.hypot(I.vx, I.vy) > 0.08 ? 1 : 0) - dragW) * k(0.1);
      let lx = I.cx, ly = I.cy;
      if (lookAtRef.current) { lx = dirX * 0.95; ly = dirY * 0.95; } // the true direction to the cursor, the same on a wide or a tall screen
      // while the page scrolls it glances down / up with the scroll, as before, but keeps its left-right on the cursor (the cursor's own x, not a pulled-in third of it)
      ly += (-I.scrollDir * 0.85 - ly) * scrollW;
      lx += (clamp(I.cx + I.vx * 0.5) - lx) * dragW; ly += (clamp(I.cy + I.vy * 0.5) - ly) * dragW;
      live.current.look = follow ? { x: lx, y: ly } : { x: 0, y: 0 };
      tumbleRef.current = tumbleT;
      if (wrap.current) wrap.current.style.opacity = fadeT >= 1 ? '' : String(Math.max(0, fadeT));
      if (wrap.current) wrap.current.style.transform = `perspective(2600px) translate3d(${pose.x * size}px, ${pose.y * size}px, ${(pose.z ?? 0) * size}px) rotate(${pose.roll}deg) rotateX(${pose.pitch ?? 0}deg) scale(${pose.scale * (pose.sx ?? 1)}, ${pose.scale * (pose.sy ?? 1)})`;
      const es = Math.round(EYE_DEFAULTS.size * eyeSize * 1000) / 1000;
      const py = Math.round((EYE_DEFAULTS.posY + eyeLift) * 10000) / 10000;
      // spin: ease toward the wanted yaw the short way round (so leaving a spin never snaps back), then the loader streak
      const dyaw = ((((yawT - yawCur + 180) % 360) + 360) % 360) - 180;
      yawCur += dyaw * (1 - Math.exp(-dt / 0.05)); yawRef.current = yawCur;
      // the z z z: three letters drift up and to the right, each a little bigger, looping, fading in and out with `zzz`
      zFade += (zzz - zFade) * (1 - Math.exp(-dt / 0.25));
      zs.current.forEach((el, i) => {
        if (!el) return;
        const ph = (((now / 1000) / 3.2 + i / 3) % 1 + 1) % 1; // each letter is a third of a cycle behind the last
        el.style.opacity = String(Math.sin(Math.PI * ph) * zFade);
        el.style.transform = `translate(${ph * size * 0.1}px, ${-ph * size * 0.14}px) scale(${0.55 + ph * 0.7}) rotate(${-8 + ph * 14}deg)`;
      });
      // the hehe: every new bounce number puts a word in a random spot that is clear of every word still showing (and not the last spot), with a little jitter, tilt and size variation of its own
      if (heheT > 0 && Math.floor(heheT) !== hLast) {
        hLast = Math.floor(heheT);
        const age = (k: number) => now - hStart[k];
        let w = [0, 1, 2].find((k) => age(k) >= HE_LIFE); if (w === undefined) w = hStart.indexOf(Math.min(...hStart)); // a free word (the oldest if the beats come faster than a hehe lives)
        const alive = [0, 1, 2].filter((k) => k !== w && age(k) < HE_LIFE);
        const clear = (sp: number[]) => alive.every((k) => Math.abs(hPos[k][0] - sp[0]) > 0.19 || Math.abs(hPos[k][1] - sp[1]) > 0.09); // a word is about 0.17 wide and 0.08 tall
        let ok = HE_SPOTS.map((_, n) => n).filter((n) => n !== hSpot && clear(HE_SPOTS[n]));
        if (!ok.length) ok = HE_SPOTS.map((_, n) => n).filter((n) => n !== hSpot);
        hSpot = ok[Math.floor(Math.random() * ok.length)];
        hPos[w] = [HE_SPOTS[hSpot][0] + (Math.random() - 0.5) * 0.02, HE_SPOTS[hSpot][1] + (Math.random() - 0.5) * 0.02, -12 + Math.random() * 20, 0.95 + Math.random() * 0.2];
        hStart[w] = now;
      } else if (heheT <= 0) hLast = 0;
      hs.current.forEach((el, i) => {
        if (!el) return;
        const age = (now - hStart[i]) / HE_LIFE, sm = (a: number, b: number) => { const c = Math.max(0, Math.min(1, (age - a) / (b - a))); return c * c * (3 - 2 * c); };
        if (age < 0 || age > 1) { el.style.opacity = '0'; return; }
        el.style.opacity = String(sm(0, 0.4) * (1 - sm(0.72, 0.9))); // eases in gently, and is gone about twice as fast
        el.style.transform = `translate(${hPos[i][0] * size}px, ${hPos[i][1] * size}px) scale(${hPos[i][3] * (0.9 + 0.12 * sm(0, 0.4))}) rotate(${hPos[i][2]}deg)`;
      });
      pill = exact ? pillT : pill + (pillT - pill) * (1 - Math.exp(-dt / 0.12));
      const pillH = Math.round(pillHT * 50) / 50;
      wind += (windT - wind) * (1 - Math.exp(-dt / 0.35)); live.current.d.wind = wind;
      bridge += (bridgeT - bridge) * (1 - Math.exp(-dt / 0.15));
      thick += (thickT - thick) * (1 - Math.exp(-dt / 0.15)); bThick += (bThickT - bThick) * (1 - Math.exp(-dt / 0.15));
      beltAmt.current = exact && beltT <= 0 ? 0 : beltAmt.current + (beltT - beltAmt.current) * (1 - Math.exp(-dt / 0.22)); beltThick.current = bThick; beltBand.current = bandT;
      live.current.d.headX = headXT; live.current.d.hemX = hemXT; live.current.d.headSpin = headSpinT; live.current.d.headTurn = headTurnT; live.current.d.headPitch = headPitchT; live.current.d.hemPitch = hemPitchT; live.current.d.lift = liftT; live.current.d.liftHem = liftHemT;
      { const H = handsRef.current, kh = 1 - Math.exp(-dt / 0.09); H.amt += (handsT - H.amt) * kh; H.raise += (raiseT - H.raise) * kh; H.wave = waveT; H.back = backT; H.pitch = pose.pitch ?? 0; }
      // the caption: a quiet line of text beside the head that fades in and out and floats a little
      if (captionBox && size < 200 && cap.current) {
        // a new line changes letter by letter; leaving is a gentle fade
        const want = saysRef.current || (capAmtT > 0.5 ? capT : '');
        if (want && want !== shown) {
          was = capV > 0.3 ? cap.current.textContent ?? '' : ''; shown = want; changedAt = now;
          cap.current.style.fontSize = want.length > 22 ? '12px' : '14px';   // (a long line is set smaller, to stop short of the links)
        }
        if (shown) morph(cap.current, was, shown, matchMedia('(prefers-reduced-motion: reduce)').matches ? 1e6 : now - changedAt);
        capV += ((want ? 1 : 0) - capV) * (1 - Math.exp(-dt / 0.16));
        cap.current.style.opacity = String(capV);
      } else {
        const line = saysRef.current || capT;
        capV += ((saysRef.current ? 1 : capAmtT) - capV) * (1 - Math.exp(-dt / 0.35));
        if (line && line !== capText && cap.current) { capText = line; cap.current.textContent = line; if (captionBox && size < 200) cap.current.style.fontSize = line.length > 22 ? '12px' : '14px'; }   // (a long line in the header is set smaller, to stop short of the links)
        if (cap.current) cap.current.style.opacity = String(capV);
      }
      // in the header the line only shows where there is clear room for it: never on a phone, nor where it would reach (or nearly reach) a link
      if (captionBox && size < 200 && cap.current && capV > 0.01) {
        const r = cap.current.getBoundingClientRect(), GAP = 12;
        const crowded = innerWidth <= 640 || Array.from(document.querySelectorAll('.bar-nav-link, .bar-navigation .bar-theme, .home-navigation a + a')).some((el) => { const l = el.getBoundingClientRect(); return l.width > 0 && l.left < r.right + GAP && l.right > r.left - GAP && l.top < r.bottom && l.bottom > r.top; });
        cap.current.style.visibility = crowded ? 'hidden' : 'visible';
      }
      weightV += (weightT - weightV) * (1 - Math.exp(-dt / 0.2)); const wv = Math.round(EYE_DEFAULTS.lineWeight * weightV * 50) / 50;
      tiltV += (tiltT - tiltV) * (1 - Math.exp(-dt / 0.2)); const tv = Math.round(tiltV * 2) / 2;
      spiralV += (spiralT - spiralV) * (1 - Math.exp(-dt / 0.18));
      const spv = Math.round(spiralV * 50) / 50, srv = Math.round(sRotT * 8) / 8;
      // closing / opening the eyes is always eased, whichever behavior asks for it
      const ke = 1 - Math.exp(-dt / 0.1);
      joy = exact ? joyT : joy + (joyT - joy) * ke; if (joyT > 0.02) arch += (archT - arch) * ke; // keep the last arch while opening, so a smile opens as a smile
      const jj = Math.round(joy * 100) / 100, pp = Math.round(pupil * 100) / 100, px = Math.round(pupilLook.x * 50) / 50, pyy = Math.round(pupilLook.y * 50) / 50;
      if (expression !== lastExpr || es !== live.current.eyes.size || py !== live.current.eyes.posY || jj !== (live.current.eyes.joy ?? 0) || Math.round(arch * 50) / 50 !== (live.current.eyes.joyArch ?? 1) || joyPath !== (live.current.eyes.joyPath ?? 0) || Math.round(pill * 50) / 50 !== (live.current.eyes.pill ?? 0) || pillH !== (live.current.eyes.pillH ?? 1) || Math.round(bridge * 50) / 50 !== (live.current.eyes.joyBridge ?? 0) || Math.round(thick * 10) / 10 !== (live.current.eyes.joyThick ?? 1) || wv !== live.current.eyes.lineWeight || tv !== live.current.eyes.tilt || spv !== (live.current.eyes.spiral ?? 0) || (spv > 0 && srv !== (live.current.eyes.spiralRot ?? 0)) || pp !== (live.current.eyes.pupil ?? 0) || px !== (live.current.eyes.pupilX ?? 0) || pyy !== (live.current.eyes.pupilY ?? 0)) { lastExpr = expression; live.current.eyes = { ...live.current.eyes, pillH, expression, size: es, posY: py, pupil: pp, joy: jj, joyArch: Math.round(arch * 50) / 50, pill: Math.round(pill * 50) / 50, joyPath, joyBridge: Math.round(bridge * 50) / 50, joyThick: Math.round(thick * 10) / 10, pupilX: px, pupilY: pyy, spiral: spv, spiralRot: srv, tilt: tv, lineWeight: wv }; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [size]);

  const small = size < 200;   // at the logo's size the caption is a readable 14px line: level, inside the header beside the logo for the header ghost, otherwise above the head and a little to the right
  return (
    // the caption sits outside the moving part, so it stays perfectly still while the ghost floats and sways
    <div style={{ position: 'relative', width: size, height: size }}>
      <div ref={wrap} style={{ position: 'relative', width: size, height: size, transformOrigin: '50% 60%', willChange: 'transform' }}>
        <Canvas orthographic flat frameloop={fps > 0 ? 'demand' : 'always'} dpr={[1, dpr]} resize={{ offsetSize: true }} gl={{ alpha: true, antialias: true }} camera={{ position: heroPos(16, 35).toArray(), near: 0.1, far: 60, zoom: size / 4 }} style={{ width: '100%', height: '100%', display: 'block' }}>
          <Invalidator fnRef={invalidateRef} />
          {favicon && <FaviconSync />}
          <ClothScene live={live} look={look} exporter={exporter} shadow={shadow} />
          {xray && <XRay live={live} />}
          <ZoomSync size={size} />
          <Spin yawRef={yawRef} tumbleRef={tumbleRef} />
          <Belt amt={beltAmt} thick={beltThick} band={beltBand} />
        <Hands hands={handsRef} live={live} />
        </Canvas>
        <div style={{ position: 'absolute', left: '58%', top: '20%', pointerEvents: 'none' }}>
          {[0, 1, 2].map((i) => (
            <span key={i} ref={(el) => { zs.current[i] = el; }} style={{ position: 'absolute', left: 0, top: 0, opacity: 0, font: `700 ${Math.round(size * 0.14)}px ui-rounded, 'Arial Rounded MT Bold', system-ui, sans-serif`, color: EYE_DEFAULTS.color, transformOrigin: '0 100%', willChange: 'transform, opacity' }}>z</span>
          ))}
        </div>
        <div style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }}>
          {[0, 1, 2].map((i) => (
            <span key={i} ref={(el) => { hs.current[i] = el; }} style={{ position: 'absolute', left: 0, top: 0, opacity: 0, whiteSpace: 'nowrap', font: `700 ${Math.max(Math.round(size * 0.08), 14)}px ui-rounded, 'Arial Rounded MT Bold', system-ui, sans-serif`, color: EYE_DEFAULTS.color, transformOrigin: '0 100%', willChange: 'transform, opacity' }}>hehe</span>
          ))}
        </div>
      </div>
      {captionBox && small && <style>{CARET_CSS}</style>}
      <span ref={cap} className={captionBox && small ? 'boo-cap' : undefined} style={{ position: 'absolute', left: small ? '74%' : '68%', top: small ? '17%' : '20%', transform: small ? 'translateX(-50%) rotate(12deg)' : 'translateX(-50%) rotate(30deg)', opacity: 0, whiteSpace: 'nowrap', pointerEvents: 'none', font: `600 ${Math.max(Math.round(size * 0.045), 14)}px ui-rounded, 'Arial Rounded MT Bold', system-ui, sans-serif`, color: EYE_DEFAULTS.color, willChange: 'opacity', ...(small && captionBox ? { left: '86%', top: 'calc(56% + 5px)', transform: 'none', lineHeight: '18px', font: '400 14px "Google Sans", var(--font-sans), sans-serif', letterSpacing: '-0.01em', color: 'color-mix(in srgb, var(--text-primary) 35%, #7d7b77)', willChange: 'auto', background: 'none', backdropFilter: 'none' } : {}) }} />
    </div>
  );
}
