import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { play as cue } from 'cuelume';
import GhostStage, { type Behavior } from './GhostStage';
import { idle } from './idle';
import { curious } from './curious';
import { sleep } from './sleep';
import { sad } from './sad';
import { createHappy } from './happy';
import { createNod } from './nod';
import { createNo } from './no';
import { createGiggle } from './giggle';
import { createGreeting } from './greeting';
import { createPoke } from './poke';
import { createLoading } from './loading';
import { attachShareMenu } from '../../../utils/shareMenu';

/**
 * The craft entry for the ghost: GhostCard (the cover on the craft page: the ghost goes through every behavior on its own) and GhostPlayground
 * (the popup it opens: a stage box where every interaction is baked in, and a list that plays each one on demand).
 */
export type PlayId = 'idle' | 'curious' | 'happy' | 'nod' | 'no' | 'giggle' | 'wave' | 'sleep' | 'sad' | 'poke' | 'loading';
export const PLAYS: { id: PlayId; label: string; trigger: string; ms: number }[] = [
  { id: 'idle', label: 'Idle', trigger: 'Nothing is happening: it sways and blinks.', ms: 2200 },
  { id: 'curious', label: 'Curious', trigger: 'Move the cursor near it: the eyes grow into bars and follow you.', ms: 2600 },
  { id: 'happy', label: 'Happy', trigger: 'Rest the cursor on it for a moment: the eyes turn into smiles.', ms: 2600 },
  { id: 'nod', label: 'Yes', trigger: 'Hover the button in the stage: "yes, yes, open it".', ms: 2600 },
  { id: 'no', label: 'No', trigger: 'Take the cursor to the edge of the stage: "no, no".', ms: 2600 },
  { id: 'giggle', label: 'Giggle', trigger: 'Wiggle the cursor over it: it laughs, and keeps laughing while you wiggle.', ms: 2400 },
  { id: 'wave', label: 'Wave', trigger: 'Wake it up, or come back from another window: it waves hello.', ms: 3200 },
  { id: 'sleep', label: 'Sleep', trigger: 'Leave it alone for 8 seconds: it nods off.', ms: 2800 },
  { id: 'sad', label: 'Sad', trigger: 'Tap Leave (then Leave anyways on touch): it droops.', ms: 3200 },
  { id: 'poke', label: 'Poke', trigger: 'Click it: it squishes in, and pops back, shy.', ms: 3000 },
  { id: 'loading', label: 'Loading', trigger: 'The spin you see while a page loads (only plays from this list).', ms: 3200 },
];

const GHOST_SIZE = 280;                                              // the ghost's canvas on the popup stage, in px
const ZONE_R = 0.6 * GHOST_SIZE;                                     // the curious zone's radius: the cursor inside it makes the ghost curious
const ZONE_REACH = (ZONE_R / GHOST_SIZE - 0.18) / 0.7;               // the stage turns curious at near > 0.3, where near = 1 - (distance - 0.18 size) / (reach size)

/** what the stage's notch says for each state */
const STATUS: Record<PlayId, string> = {
  idle: 'booo is chilling 😌', curious: 'booo is curious 👀', happy: 'booo is happy 😊', nod: 'booo says yes 👍', no: 'booo says no 🙅', giggle: 'booo is giggling 😆',
  wave: 'booo says hi 👋', sleep: 'booo is sleeping 😴', sad: 'booo is sad 😢', poke: 'booo is shy 😳', loading: 'booo is loading ⏳',
};

/** one set of behavior instances (each stage gets its own, so their smoothing and timers never mix) */
function makeKit() {
  const happier = createHappy(), greeter = createGreeting(), poker = createPoke(), loader = createLoading(), nodder = createNod(), noer = createNo(), giggler = createGiggle();
  const watch = curious(false, { barsTime: 0.4 }), forcedCurious = curious(true, { barsTime: 0.4 });
  const of = (id: PlayId): Behavior => ({
    idle, curious: forcedCurious, happy: happier.behavior, nod: nodder.behavior, no: noer.behavior, giggle: giggler.behavior, wave: greeter.behavior,
    sleep, sad, poke: poker.behavior, loading: loader.behavior,
  }[id]);
  const start = (id: PlayId) => { if (id === 'happy') happier.play(); else if (id === 'wave') greeter.play(); else if (id === 'poke') poker.play(); else if (id === 'loading') loader.start(); else if (id === 'giggle') giggler.set(true); else if (id === 'curious') forcedCurious.prime(); };
  const stop = (id: PlayId) => { if (id === 'loading') loader.stop(); else if (id === 'giggle') giggler.set(false); };
  return { happier, greeter, poker, loader, nodder, noer, giggler, watch, forcedCurious, of, start, stop };
}

/** the cover: the ghost waving hi, on a loop with a short rest between waves, only while it is on screen */
export function GhostCard({ size = 260 }: { size?: number }) {
  const kit = useMemo(makeKit, []);
  const box = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [waving, setWaving] = useState(false);                        // false: the rest (idle) between two waves
  const [open, setOpen] = useState(false);                            // the popup with the playground
  const [from, setFrom] = useState<DOMRect | null>(null);              // the card's rect: the popup grows out of it
  useEffect(() => {                                                  // the card's own markup (craft.astro) asks for the popup with this event
    const show = (e: Event) => { setFrom((e as CustomEvent).detail?.rect ?? null); setOpen(true); };
    window.addEventListener('open-ghost', show); (window as any).__ghostModalReady = true;
    return () => { window.removeEventListener('open-ghost', show); (window as any).__ghostModalReady = false; };
  }, []);
  useEffect(() => {
    const el = box.current; if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: '100px' });
    io.observe(el); return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!visible || open) return;                                    // (paused while the popup is up)
    const wave = PLAYS.find((p) => p.id === 'wave')!;
    let timer = 0, alive = true;
    const next = () => {
      if (!alive) return;
      kit.start('wave'); setWaving(true);
      timer = window.setTimeout(() => { kit.stop('wave'); setWaving(false); timer = window.setTimeout(next, 1500); }, wave.ms);
    };
    timer = window.setTimeout(next, 600);
    return () => { alive = false; clearTimeout(timer); };
  }, [visible, open, kit]);
  return (
    <div ref={box} style={{ position: 'relative', width: '100%', aspectRatio: '4 / 3', display: 'grid', placeItems: 'center', overflow: 'hidden' }}>
      {open && <GhostModal from={from} onClose={() => setOpen(false)} />}
      {visible && !open && <GhostStage behavior={waving ? kit.of('wave') : idle} size={size} shadow fps={45} dpr={1.5} scrollLook={false} />}
    </div>
  );
}

/** the popup: the playground in a window over the page. Esc, the backdrop or the close button shuts it. */
function GhostModal({ onClose, from }: { onClose: () => void; from: DOMRect | null }) {
  const panel = useRef<HTMLDivElement>(null), overlay = useRef<HTMLDivElement>(null);
  const closing = useRef(false), to = useRef<DOMRect | null>(null);
  const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)', DUR = 440, R = '8px';   // R: the card's own bevel
  const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const box = (r: { left: number; top: number; width: number; height: number }, radius: string) => ({ left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', borderRadius: radius });
  const inner = useRef<HTMLDivElement>(null);
  const zoomK = useRef(1);                                           // the shrink that makes the popup fit the window (1 = none)
  const shareBtn = useRef<HTMLButtonElement>(null);
  const round: React.CSSProperties = { position: 'absolute', zIndex: 10, top: 27, width: 32, height: 32, display: 'grid', placeItems: 'center', border: 0, borderRadius: '50%', background: 'rgba(255,255,255,0.9)', color: '#1a1a1a', fontSize: 13, cursor: 'pointer', padding: 0, boxShadow: '0 1px 2px rgba(0,0,0,0.14), 0 2px 8px rgba(0,0,0,0.12)' };
  useEffect(() => {                                                  // press (or hold and drag) the share button: it splits into copy link, X and LinkedIn
    if (!shareBtn.current || !panel.current) return;
    return attachShareMenu(shareBtn.current, panel.current, { url: () => `${location.origin}/craft/booo/`, title: () => 'booo', onCopied: () => cue('success', { emphasis: 'subtle' }) });
  }, []);
  useLayoutEffect(() => {                                            // the card's own box grows (all four edges) into the popup
    const el = panel.current, content = inner.current; if (!el || !content) return;
    history.replaceState(history.state, '', '#booo');                // the address bar shows the card's link while the popup is open
    document.documentElement.style.overflow = 'hidden';               // lock the scroll first, so the centering is measured without the scrollbar
    {
      const room = innerHeight - 24, chrome = 2 * 15 + 2;               // the window height the popup may use; its padding (15 x 2) and border
      let h = el.getBoundingClientRect().height;
      if (h > room) {
        const cw = content.clientWidth;
        let k = 1;
        for (let i = 0; i < 4 && h > room; i++) {
          k *= (room - chrome) / (h - chrome);
          content.style.zoom = String(k);
          content.style.width = cw / k + 'px';
          h = el.getBoundingClientRect().height;
        }
        zoomK.current = k;
      }
    }
    const r = el.getBoundingClientRect();
    to.current = r;
    Object.assign(el.style, { position: 'fixed', ...box(r, R) });   // pin it where the grid centered it, so its box can be animated
    if (!from || reduce()) return;
    const pad = parseFloat(getComputedStyle(el).paddingLeft) || 0;
    const k = zoomK.current;
    content.style.width = (r.width - 2 * pad - 2) / k + 'px';         // the content keeps its final width while the box grows (the 3D stage never resizes mid-way)
    el.style.overflow = 'hidden';
    overlay.current?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: DUR, easing: EASE });
    el.animate([box(from, R), box(r, R)], { duration: DUR, easing: EASE }).finished.then(() => { el.style.overflow = ''; content.style.width = k !== 1 ? (r.width - 2 * pad - 2) / k + 'px' : ''; }, () => {});
    Array.from(el.children).forEach((k) => k.animate([{ opacity: 0 }, { opacity: 0, offset: 0.4 }, { opacity: 1 }], { duration: DUR, easing: EASE }));
  }, []);
  const shut = useCallback(() => {                                   // and close back into it
    if (closing.current) return; closing.current = true;
    const el = panel.current;
    if (!el || !from || reduce()) return onClose();
    overlay.current?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: DUR * 0.8, easing: EASE, fill: 'forwards' });
    Array.from(el.children).forEach((k) => k.animate([{ opacity: 1 }, { opacity: 0 }], { duration: DUR * 0.4, easing: EASE, fill: 'forwards' }));
    el.style.overflow = 'hidden'; if (inner.current) inner.current.style.width = (to.current!.width - 2 * (parseFloat(getComputedStyle(el).paddingLeft) || 0) - 2) / zoomK.current + 'px';
    el.animate([box(to.current!, R), box(from, R)], { duration: DUR * 0.8, easing: EASE, fill: 'forwards' }).finished.then(onClose, onClose);
  }, [from, onClose]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') shut(); };
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('keydown', key); document.documentElement.style.overflow = '';
      if (location.hash === '#booo') history.replaceState(history.state, '', location.pathname + location.search);
    };
  }, [shut]);
  return createPortal(
    <div ref={overlay} onClick={shut} role="dialog" aria-modal="true" aria-label="booo"
      style={{ position: 'fixed', inset: 0, zIndex: 30000, background: 'rgba(20,20,18,0.55)', display: 'grid', placeItems: 'center', padding: 'clamp(8px, 3vw, 32px)' }}>
      <div ref={panel} className="craft-pop-surface" onClick={(e) => e.stopPropagation()} data-lenis-prevent
        style={{ position: 'relative', width: 'clamp(380px, 33.333vw, 100%)', borderRadius: R, padding: 15, boxSizing: 'border-box' }}>   {/* (no scrollbar: the content is shrunk to fit the window) */}
        <button ref={shareBtn} aria-label="Share" title="Share" style={{ ...round, right: 67 }}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ display: 'block', transform: 'translateY(0.5px)' }}><path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7" /><path d="m16 6-4-4-4 4" /><path d="M12 2v13" /></svg>
        </button>
        <button onClick={shut} aria-label="Close" style={{ ...round, right: 27 }}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true" style={{ display: 'block' }}><path d="M5 5l14 14M19 5L5 19" /></svg></button>
        <div ref={inner}>
        <GhostPlayground compact />
        <div style={{ padding: '15px 0 0', display: 'flex', flexDirection: 'column', gap: 4 }}>   {/* the same text block as the other popups: title, description, tags and year */}
          <h2 style={{ margin: 0, font: 'var(--craft-title-weight, 400) var(--craft-title-size, 22px)/1.2 "Google Sans", var(--font-sans), sans-serif', letterSpacing: 'var(--craft-title-ls, 0.02em)', color: 'var(--craft-ink, var(--text-primary))', textTransform: 'lowercase' }}>booo</h2>
          <p style={{ margin: 0, font: 'var(--craft-desc-weight, 300) var(--craft-desc-size, 14px)/var(--craft-desc-lh, 1.45) "Google Sans", var(--font-sans), sans-serif', color: 'var(--craft-ink-2, var(--text-secondary))' }}>My portfolio buddy, helps host my digital space when I'm not around. It can do a bunch of cool tricks (honestly a lot cooler than Grokbot). Come check it out!</p>
          <div style={{ marginTop: 20, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, padding: '3px 8px', background: '#C3BBBA', color: '#1a1a1a' }}>Interaction</span><span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, padding: '3px 8px', background: '#5B9BD9', color: '#1a1a1a' }}>Dev</span><span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, padding: '3px 8px', background: '#9ECBC0', color: '#1a1a1a' }}>Motion</span><span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, padding: '3px 8px', background: '#F1EA92', color: '#1a1a1a' }}>Form</span><span style={{ fontFamily: 'var(--font-sans)', fontSize: 11, color: 'var(--craft-ink-2, var(--text-secondary))' }}>2026</span>
          </div>
        </div>
        </div>
      </div>
    </div>, document.body);
}

const TURNS = 4, WIGGLE_FOR = 500, LAUGH_AFTER = 2000, TURN_GAP = 600, SLEEP_AFTER = 8000, EDGE = 14;

/** the playground: a stage with the real triggers baked in, and a list that plays each behavior on demand */
export function GhostPlayground({ compact = false, calm = false }: { compact?: boolean; calm?: boolean }) {   // calm: no "no" at the edge of the stage and no hello when it wakes (for recordings, where the cursor comes and goes)
  const kit = useMemo(makeKit, []);
  const stage = useRef<HTMLDivElement>(null), ghostBox = useRef<HTMLDivElement>(null);
  const [forced, setForced] = useState<PlayId | null>(null);
  const [yes, setYes] = useState(false), [edge, setEdge] = useState(false), [asleep, setAsleep] = useState(false);
  const [waving, setWaving] = useState(false), [poking, setPoking] = useState(false), [giggling, setGiggling] = useState(false);
  const asleepRef = useRef(false);
  const wig = useRef({ lx: 0, ly: 0, dx: 0, dy: 0, last: 0, streak: 0, nx: 0, ny: 0, on: false, timer: 0 });

  useEffect(() => {
    kit.greeter.onDone = () => { kit.watch.prime(); setWaving(false); };
    kit.poker.onDone = () => { kit.watch.prime(); setPoking(false); };
    kit.giggler.onDone = () => { kit.watch.prime(); setGiggling(false); };
  }, [kit]);

  // sleep after 8s of no input; any input wakes it with a wave. (Leaving the window changes nothing: it stays idle.)
  useEffect(() => {
    let timer = 0;
    const arm = () => { clearTimeout(timer); timer = window.setTimeout(() => { asleepRef.current = true; setAsleep(true); }, SLEEP_AFTER); };
    const wake = () => { if (asleepRef.current) { asleepRef.current = false; setAsleep(false); if (!calm) { kit.greeter.play(); setWaving(true); } } };
    const input = () => { wake(); arm(); };
    const evs = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'scroll', 'touchstart'];
    evs.forEach((e) => window.addEventListener(e, input, { passive: true })); arm();
    return () => { clearTimeout(timer); evs.forEach((e) => window.removeEventListener(e, input)); };
  }, [kit, calm]);

  // the stage: the edge of the box says "no"; wiggling over the ghost makes it laugh
  const onStageMove = (e: React.PointerEvent) => {
    if (spin.current.active) return;                                  // spinning it: no petting / wiggle logic
    const r = stage.current!.getBoundingClientRect();
    const gb = ghostBox.current?.getBoundingClientRect();               // the body, the same box the ghost uses for "over"
    setPetMe(!!gb && Math.abs(e.clientX - (gb.left + gb.width / 2)) < 0.26 * gb.width && Math.abs(e.clientY - (gb.top + gb.height / 2)) < 0.34 * gb.height);
    const zr = zoneEl.current?.getBoundingClientRect(); if (zr) setInZone(Math.hypot(e.clientX - (zr.left + zr.width / 2), e.clientY - (zr.top + zr.height / 2)) < zr.width / 2);
    setEdge(!calm && (e.clientX - r.left < EDGE || r.right - e.clientX < EDGE || e.clientY - r.top < EDGE || r.bottom - e.clientY < EDGE));
    const g = ghostBox.current?.getBoundingClientRect(), w = wig.current, now = performance.now();
    if (!g || Math.hypot(e.clientX - (g.left + g.width / 2), e.clientY - (g.top + g.height * 0.56)) > 110) { w.streak = 0; w.nx = w.ny = 0; return; }
    const dx = e.clientX - w.lx, dy = e.clientY - w.ly;
    const tx = Math.abs(dx) > 8 && Math.sign(dx) !== Math.sign(w.dx) && !!w.dx, ty = Math.abs(dy) > 8 && Math.sign(dy) !== Math.sign(w.dy) && !!w.dy;
    if (tx || ty) {                                                    // a wiggle is several quick turns back and forth along one line; a straight or curved move has none (or one)
      if (now - w.last > TURN_GAP) { w.streak = now; w.nx = w.ny = 0; }
      if (tx) w.nx++; if (ty) w.ny++; w.last = now;
      if (!w.on && Math.max(w.nx, w.ny) >= TURNS && now - w.streak >= WIGGLE_FOR) { w.on = true; kit.giggler.set(true); setGiggling(true); }
      if (w.on) { clearTimeout(w.timer); w.timer = window.setTimeout(() => { w.on = false; kit.giggler.set(false); }, LAUGH_AFTER); }
    }
    if (Math.abs(dx) > 8) { w.dx = dx; w.lx = e.clientX; } if (Math.abs(dy) > 8) { w.dy = dy; w.ly = e.clientY; }
  };

  const play = (p: (typeof PLAYS)[number]) => {                      // the list: force one behavior for a few seconds
    if (forced) kit.stop(forced);
    setForced(p.id); kit.start(p.id);
    window.setTimeout(() => { kit.stop(p.id); kit.watch.prime(); setForced((f) => (f === p.id ? null : f)); }, p.ms + (p.id === 'loading' ? 0 : 0));
  };

  const zoneEl = useRef<HTMLDivElement>(null);
  const [petMe, setPetMe] = useState(false);                          // the cursor is on the ghost's body: the "Pet it" prompt
  const [dizzy, setDizzy] = useState(false);                          // the loading spin has wound down: the spiral eyes
  const [petting, setPetting] = useState(false);                     // petted for a moment: it giggles
  const [inZone, setInZone] = useState(false);                         // the cursor is inside the curious zone
  const [xray, setXray] = useState(false);                            // the see-through wireframe view
  const [held, setHeld] = useState<PlayId | null>(null);              // the stage button that is switched on: its behavior holds until it is switched off or another is picked (X-ray is its own on/off, apart from these)
  type Hold = 'wave' | 'sad' | 'sleep' | 'loading';
  const toggle = (id: Hold) => {
    if (held === id) {                                                // switched off: back to normal (the spin winds down to the dizzy eyes first)
      setHeld(null);
      if (id === 'loading') { kit.stop('loading'); window.setTimeout(() => { kit.watch.prime(); setForced((f) => (f === 'loading' ? null : f)); }, 4600); }
      else { kit.stop(id); kit.watch.prime(); setForced(null); }
      return;
    }
    if (forced && forced !== id) kit.stop(forced);                    // another one was on: it lets go as this one takes over
    setHeld(id); setForced(id); kit.start(id);
  };
  const sel = (id: Hold): React.CSSProperties => (held === id ? { background: '#1a1a1a', color: '#fff' } : {});   // a switched-on button is filled, like X-ray
  useEffect(() => {                                                   // a wave is one short animation: while "Say hi!" is on, it waves again and again
    if (held !== 'wave') return;
    const i = window.setInterval(() => kit.start('wave'), 3600);
    return () => clearInterval(i);
  }, [held, kit]);
  const spin = useRef({ down: false, active: false, sx: 0, sy: 0, yaw: 0, tumble: 0, t0: 0, id: -1, last: 0, lastY: 0, dir: 0, tm: 0, turned: 0, vel: 0 });   // hold + move: the drag turns the ghost (yaw from the sideways move, tumble from the up/down one)
  const [spinning, setSpinning] = useState(false);
  const wraps = useRef(new WeakMap<Behavior, Behavior>());
  const withSpin = (b: Behavior): Behavior => {                       // the same behavior, but its yaw / tumble come from the drag while one is going (one wrapper per behavior, so a switch still restarts the clock)
    let w = wraps.current.get(b);
    if (!w) { w = (t, ctx) => { const f = b(t, ctx); return spin.current.active ? { ...f, yaw: spin.current.yaw, tumble: spin.current.tumble } : f; }; wraps.current.set(b, w); }
    return w;
  };
  const SPIN_FROM = 6;                                                // px of movement before a hold turns into a spin
  const spinDown = (e: React.PointerEvent) => {
    const sp = spin.current; sp.down = true; sp.active = false; sp.sx = e.clientX; sp.sy = e.clientY; sp.yaw = 0; sp.tumble = 0; sp.turned = 0; sp.vel = 0; sp.t0 = performance.now(); sp.id = e.pointerId;
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* not capturable: the move events just stay on the ghost */ }
  };
  const spinMove = (e: React.PointerEvent) => {
    const sp = spin.current; if (!sp.down) return;
    const dx = e.clientX - sp.sx, dy = e.clientY - sp.sy;
    if (!sp.active) {
      if (Math.hypot(dx, dy) < SPIN_FROM) return;
      sp.last = e.clientX; sp.lastY = e.clientY; sp.dir = 0; sp.tm = performance.now();
      sp.active = true; setSpinning(true); setPetMe(false); setPetting(false); setPoking(false);   // moving cancels the hold-to-laugh
      wig.current.on = false; wig.current.streak = 0; kit.giggler.set(false);
    }
    const now = performance.now(), prevTm = sp.tm, ddx = e.clientX - sp.last, ddy = e.clientY - sp.lastY;
    if (now - sp.tm > 300) sp.dir = 0;                                // a pause: the next move picks the direction again
    if (sp.dir === 0 && Math.abs(ddx) > 1) sp.dir = ddx < 0 ? 1 : -1;  // the first sideways move sets which way it turns (left turns it left, right turns it right)...
    sp.tm = now; sp.last = e.clientX; sp.lastY = e.clientY;
    const step = sp.dir * Math.hypot(ddx, ddy) * 1.1; sp.yaw += step; sp.turned += Math.abs(step);
    const dtm = Math.max(8, now - prevTm); sp.vel += ((step / dtm) * 1000 - sp.vel) * 0.35;   // how fast, and which way round, it is turning now (deg/s, smoothed)                     // ...and every move after that, whichever way it goes (the other half of a circle too), keeps it turning the same way: it revolves, it does not swing back
  };
  const spinUp = (e: React.PointerEvent) => {
    const sp = spin.current; if (!sp.down) return;
    const wasSpin = sp.active, held = performance.now() - sp.t0, dizzy = wasSpin && sp.turned >= 720;   // more than two full turns: it lets go dizzy
    sp.down = false; sp.active = false; setSpinning(false);          // it eases back to facing front by itself
    try { (e.currentTarget as HTMLElement).releasePointerCapture(sp.id); } catch { /* already released */ }
    if (dizzy) {                                                      // more than two turns: it carries on from the angle it was let go at, the same way round, slows to the front, then the dizzy eyes
      if (forced) kit.stop(forced);
      setHeld(null); setForced('loading'); kit.loader.coast(sp.yaw, performance.now() - sp.tm > 120 || Math.abs(sp.vel) < 240 ? 240 * (sp.dir || 1) : sp.vel);   // (let go while still, or slowly: a gentle coast the way it was going)
      window.setTimeout(() => { kit.watch.prime(); setForced((f) => (f === 'loading' ? null : f)); }, 4600);
    }
    else if (!wasSpin && held < 400 && e.type === 'pointerup') { kit.poker.play(); setPoking(true); }   // a quick tap still pokes it
  };
  const [armed, setArmed] = useState(false);                         // touch only: "Don't click" was tapped once (Boo says no), the button now reads "Leave anyways" and the next tap makes it sad
  const armTimer = useRef(0), lastPtr = useRef('mouse');
  const tapNope = () => {
    if (held === 'sad' || lastPtr.current === 'mouse') { toggle('sad'); return; }   // a mouse already got the "no" from hovering; and tapping it again while it is on switches it off
    clearTimeout(armTimer.current);
    if (armed) { setArmed(false); setNope(false); toggle('sad'); return; }
    setArmed(true); setNope(true);
    armTimer.current = window.setTimeout(() => { setArmed(false); setNope(false); }, 4000);   // not tapped again: it relaxes back
  };
  const [nope, setNope] = useState(false);                            // the cursor is on "Don't click": it says no (and clicking it anyway makes it sad)
  useEffect(() => {                                                  // rest on the body for a moment ("Pet it") and it giggles, until you leave it
    if (!petMe || forced || calm) { setPetting(false); if (!wig.current.on) kit.giggler.set(false); return; }
    const t = window.setTimeout(() => { setPetting(true); kit.giggler.set(true); }, 700);
    return () => clearTimeout(t);
  }, [petMe, forced, kit, calm]);

  useEffect(() => {                                                  // while the loading plays, watch for the spin to wind down to the dizzy eyes
    if (forced !== 'loading') { setDizzy(false); return; }
    const t = window.setInterval(() => setDizzy(kit.loader.facing), 120);
    return () => { clearInterval(t); setDizzy(false); };
  }, [forced, kit]);


  const now: PlayId = forced ?? (edge || nope ? 'no' : giggling || petting ? 'giggle' : waving ? 'wave' : poking ? 'poke' : yes ? 'nod' : asleep ? 'sleep' : inZone ? 'curious' : 'idle');
  const behavior = forced ? kit.of(forced) : edge || nope ? kit.noer.behavior : giggling || petting ? kit.giggler.behavior : waving ? kit.greeter.behavior : poking ? kit.poker.behavior : yes ? kit.nodder.behavior : asleep ? sleep : kit.watch;

  const status = spinning ? 'booo is spinning 🌀' : petMe && !forced && !petting && !giggling && !calm ? 'pet booo 🐾' : dizzy ? 'booo is dizzy 😵‍💫' : STATUS[now];
  const mono = (size: number, color: string, weight = 500): React.CSSProperties => ({ font: `${weight} ${size}px ui-monospace, Menlo, monospace`, color });

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: compact ? 20 : 28, alignItems: 'start' }} className="ghost-play">
      <div>
        <div ref={stage} onPointerMove={onStageMove} onPointerLeave={() => { setEdge(false); setInZone(false); setPetMe(false); }} onPointerCancel={() => { setEdge(false); setInZone(false); setPetMe(false); }}
          style={{ position: 'relative', aspectRatio: '1 / 1', maxWidth: '100%', border: '1px solid #cfcdc5', background: '#fff', display: 'grid', placeItems: 'center', overflow: 'hidden', touchAction: 'manipulation', userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none' }}>
          <div ref={ghostBox} onPointerDown={(e) => { spinDown(e); onStageMove(e); }} onPointerMove={spinMove} onPointerUp={spinUp} onPointerCancel={spinUp} style={{ cursor: spinning ? 'grabbing' : 'pointer', position: 'relative', touchAction: 'none' }}>
            <div ref={zoneEl} aria-hidden="true" style={{ position: 'absolute', left: '50%', top: '42%', width: 2 * ZONE_R, height: 2 * ZONE_R, transform: 'translate(-50%, -50%)', borderRadius: '50%', background: 'radial-gradient(circle, rgba(56,187,57,0) 40%, rgba(56,187,57,0.22) 100%)', boxShadow: '0 0 36px 6px rgba(56,187,57,0.22)', opacity: inZone ? 1 : 0, transition: 'opacity .25s ease', pointerEvents: 'none', zIndex: 1 }} />   {/* the curious zone: invisible until the cursor is inside it, then only a green glow */}
            <GhostStage behavior={withSpin(behavior)} xray={xray} size={GHOST_SIZE} shadow lookAt reach={ZONE_REACH} fps={60} scrollLook={false} />
          </div>
          <div className="gp-btns" style={{ position: 'absolute', bottom: 18, left: 12, right: 12, display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8, whiteSpace: 'nowrap' }}>
            <style>{`@media (max-width: 700px) { .gp-btns { bottom: 10px !important; left: 8px !important; right: 8px !important; flex-wrap: nowrap !important; gap: 5px !important; } .gp-btns button { font-size: 11px !important; padding: 6px 9px !important; line-height: 1.1 !important; flex: 0 0 auto; } .gp-btns button svg { width: 12px; height: 12px; } .gp-btns button { position: relative; } .gp-btns button::after { content: ''; position: absolute; inset: -9px -2px; } }`}</style>
            <button aria-pressed={held === 'wave'} onPointerEnter={(e) => e.pointerType === 'mouse' && setYes(true)} onPointerLeave={() => setYes(false)} onClick={() => toggle('wave')} style={{ font: '500 13px "Google Sans", sans-serif', padding: '9px 18px', border: '1px solid #1a1a1a', background: '#fff', color: '#1a1a1a', cursor: 'pointer', ...sel('wave') }}>Say hi!</button>
            <button aria-pressed={held === 'sad'} onPointerEnter={(e) => e.pointerType === 'mouse' && setNope(true)} onPointerLeave={() => { if (!armed) setNope(false); }} onPointerDown={(e) => { lastPtr.current = e.pointerType; }} onClick={tapNope} style={{ font: '500 13px "Google Sans", sans-serif', padding: '9px 18px', border: '1px solid #1a1a1a', background: nope || armed ? '#ffc9c4' : '#fff', color: '#1a1a1a', cursor: 'pointer', ...sel('sad') }}>{armed ? 'Leave anyways' : 'Leave'}</button>
            <button aria-pressed={held === 'sleep'} onClick={() => toggle('sleep')} style={{ font: '500 13px "Google Sans", sans-serif', padding: '9px 18px', border: '1px solid #1a1a1a', background: '#fff', color: '#1a1a1a', cursor: 'pointer', ...sel('sleep') }}>Sleep</button>
            <button aria-pressed={held === 'loading'} onClick={() => toggle('loading')} aria-label="Loading" title="Loading" style={{ font: '500 13px "Google Sans", sans-serif', padding: '9px 14px', border: '1px solid #1a1a1a', background: '#fff', color: '#1a1a1a', cursor: 'pointer', ...sel('loading'), display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M12 3a9 9 0 1 0 9 9"><animateTransform attributeName="transform" type="rotate" from="0 12 12" to="360 12 12" dur="0.9s" repeatCount="indefinite" /></path></svg>
            </button>
            <button onClick={() => setXray((x) => !x)} aria-pressed={xray} style={{ font: '500 13px "Google Sans", sans-serif', padding: '9px 18px', border: '1px solid #1a1a1a', background: '#fff', color: '#1a1a1a', cursor: 'pointer', ...(xray ? { background: '#1a1a1a', color: '#fff' } : {}) }}>X-ray</button>
          </div>
          <span style={{ position: 'absolute', left: '50%', top: -1, transform: 'translateX(-50%)', minWidth: 200, boxSizing: 'border-box', padding: '8px 22px 10px', textAlign: 'center', lineHeight: 1, font: '500 13px "Google Sans", sans-serif', color: 'var(--craft-ink, #1a1a1a)', letterSpacing: '0.02em', pointerEvents: 'none', whiteSpace: 'nowrap', background: 'var(--craft-outer, #f1f1ef)', borderRadius: '0 0 14px 14px', zIndex: 3 }}>   {/* a notch: the panel's colour hangs into the stage from its top edge */}
            {status}
          </span>
        </div>
      </div>
    </div>
  );
}
