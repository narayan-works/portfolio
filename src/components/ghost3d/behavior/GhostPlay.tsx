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
  { id: 'sad', label: 'Sad', trigger: 'Leave this window: it droops. It stays sad until you are back.', ms: 3200 },
  { id: 'poke', label: 'Poke', trigger: 'Click it: it squishes in, and pops back, shy.', ms: 3000 },
  { id: 'loading', label: 'Loading', trigger: 'The spin you see while a page loads (only plays from this list).', ms: 3200 },
];

const GHOST_SIZE = 280;                                              // the ghost's canvas on the popup stage, in px
const ZONE_R = 0.6 * GHOST_SIZE;                                     // the curious zone's radius: the cursor inside it makes the ghost curious
const ZONE_REACH = (ZONE_R / GHOST_SIZE - 0.18) / 0.7;               // the stage turns curious at near > 0.3, where near = 1 - (distance - 0.18 size) / (reach size)

/** what the stage's notch says for each state */
const STATUS: Record<PlayId, string> = {
  idle: 'hosty is chilling 😌', curious: 'hosty is curious 👀', happy: 'hosty is happy 😊', nod: 'hosty says yes 👍', no: 'hosty says no 🙅', giggle: 'hosty is giggling 😆',
  wave: 'hosty says hi 👋', sleep: 'hosty is sleeping 😴', sad: 'hosty is sad 😢', poke: 'hosty is shy 😳', loading: 'hosty is loading ⏳',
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
    return attachShareMenu(shareBtn.current, panel.current, { url: () => `${location.origin}/craft/ghost/`, title: () => 'Hosty', onCopied: () => cue('success', { emphasis: 'subtle' }) });
  }, []);
  useLayoutEffect(() => {                                            // the card's own box grows (all four edges) into the popup
    const el = panel.current, content = inner.current; if (!el || !content) return;
    history.replaceState(history.state, '', '#ghost');                // the address bar shows the card's link while the popup is open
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
      if (location.hash === '#ghost') history.replaceState(history.state, '', location.pathname + location.search);
    };
  }, [shut]);
  return createPortal(
    <div ref={overlay} onClick={shut} role="dialog" aria-modal="true" aria-label="Hosty"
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
          <h2 style={{ margin: 0, font: 'var(--craft-title-weight, 400) var(--craft-title-size, 22px)/1.2 "Google Sans", var(--font-sans), sans-serif', letterSpacing: 'var(--craft-title-ls, 0.02em)', color: 'var(--craft-ink, var(--text-primary))' }}>Hosty</h2>
          <p style={{ margin: 0, font: 'var(--craft-desc-weight, 300) var(--craft-desc-size, 14px)/var(--craft-desc-lh, 1.45) "Google Sans", var(--font-sans), sans-serif', color: 'var(--craft-ink-2, var(--text-secondary))' }}>My portfolio buddy, helps host my digital space when I'm not around. It can do a bunch of cool tricks (honestly a lot cooler than Grokbot). Come check it out!</p>
          <div style={{ marginTop: 20, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, padding: '3px 8px', background: '#C3BBBA', color: '#1a1a1a' }}>Interaction</span><span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, padding: '3px 8px', background: '#5B9BD9', color: '#1a1a1a' }}>Dev</span><span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, padding: '3px 8px', background: '#9ECBC0', color: '#1a1a1a' }}>Motion</span><span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, padding: '3px 8px', background: '#F1EA92', color: '#1a1a1a' }}>Form</span><span style={{ fontFamily: 'var(--font-sans)', fontSize: 11, color: 'var(--craft-ink-2, var(--text-secondary))' }}>2026</span>
          </div>
        </div>
        </div>
      </div>
    </div>, document.body);
}

const WIGGLE_FOR = 500, LAUGH_AFTER = 2000, TURN_GAP = 600, SLEEP_AFTER = 8000, EDGE = 14;

/** the playground: a stage with the real triggers baked in, and a list that plays each behavior on demand */
export function GhostPlayground({ compact = false }: { compact?: boolean }) {
  const kit = useMemo(makeKit, []);
  const stage = useRef<HTMLDivElement>(null), ghostBox = useRef<HTMLDivElement>(null);
  const [forced, setForced] = useState<PlayId | null>(null);
  const [yes, setYes] = useState(false), [edge, setEdge] = useState(false), [away, setAway] = useState(false), [asleep, setAsleep] = useState(false);
  const [waving, setWaving] = useState(false), [poking, setPoking] = useState(false), [giggling, setGiggling] = useState(false);
  const asleepRef = useRef(false), awayRef = useRef(false);
  const wig = useRef({ lx: 0, ly: 0, dx: 0, dy: 0, last: 0, streak: 0, on: false, timer: 0 });

  useEffect(() => {
    kit.greeter.onDone = () => { kit.watch.prime(); setWaving(false); };
    kit.poker.onDone = () => { kit.watch.prime(); setPoking(false); };
    kit.giggler.onDone = () => { kit.watch.prime(); setGiggling(false); };
  }, [kit]);

  // sleep after 8s of no input; any input wakes it with a wave. Leaving the window is sad; coming back is a wave.
  useEffect(() => {
    let timer = 0;
    const arm = () => { clearTimeout(timer); timer = window.setTimeout(() => { asleepRef.current = true; setAsleep(true); }, SLEEP_AFTER); };
    const wake = () => { if (asleepRef.current) { asleepRef.current = false; setAsleep(false); kit.greeter.play(); setWaving(true); } };
    const input = () => { wake(); arm(); };
    const gone = () => { awayRef.current = true; setAway(true); };
    const back = () => { if (document.hidden) return; if (awayRef.current) { awayRef.current = false; kit.greeter.play(); setWaving(true); } setAway(false); };
    const evs = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'scroll', 'touchstart'];
    evs.forEach((e) => window.addEventListener(e, input, { passive: true })); arm();
    window.addEventListener('blur', gone); window.addEventListener('focus', back); document.addEventListener('visibilitychange', () => (document.hidden ? gone() : back()));
    document.documentElement.addEventListener('mouseleave', gone); document.documentElement.addEventListener('mouseenter', back);
    return () => { clearTimeout(timer); evs.forEach((e) => window.removeEventListener(e, input)); window.removeEventListener('blur', gone); window.removeEventListener('focus', back); document.documentElement.removeEventListener('mouseleave', gone); document.documentElement.removeEventListener('mouseenter', back); };
  }, [kit]);

  // the stage: the edge of the box says "no"; wiggling over the ghost makes it laugh
  const onStageMove = (e: React.PointerEvent) => {
    const r = stage.current!.getBoundingClientRect();
    const gb = ghostBox.current?.getBoundingClientRect();               // the body, the same box the ghost uses for "over"
    setPetMe(!!gb && Math.abs(e.clientX - (gb.left + gb.width / 2)) < 0.26 * gb.width && Math.abs(e.clientY - (gb.top + gb.height / 2)) < 0.34 * gb.height);
    const zr = zoneEl.current?.getBoundingClientRect(); if (zr) setInZone(Math.hypot(e.clientX - (zr.left + zr.width / 2), e.clientY - (zr.top + zr.height / 2)) < zr.width / 2);
    setEdge(e.clientX - r.left < EDGE || r.right - e.clientX < EDGE || e.clientY - r.top < EDGE || r.bottom - e.clientY < EDGE);
    const g = ghostBox.current?.getBoundingClientRect(), w = wig.current, now = performance.now();
    if (!g || Math.hypot(e.clientX - (g.left + g.width / 2), e.clientY - (g.top + g.height * 0.56)) > 110) { w.streak = 0; return; }
    const dx = e.clientX - w.lx, dy = e.clientY - w.ly;
    if ((Math.abs(dx) > 5 && Math.sign(dx) !== Math.sign(w.dx) && w.dx) || (Math.abs(dy) > 5 && Math.sign(dy) !== Math.sign(w.dy) && w.dy)) {
      if (now - w.last > TURN_GAP) w.streak = now; w.last = now;
      if (!w.on && now - w.streak >= WIGGLE_FOR) { w.on = true; kit.giggler.set(true); setGiggling(true); }
      if (w.on) { clearTimeout(w.timer); w.timer = window.setTimeout(() => { w.on = false; kit.giggler.set(false); }, LAUGH_AFTER); }
    }
    if (Math.abs(dx) > 5) { w.dx = dx; w.lx = e.clientX; } if (Math.abs(dy) > 5) { w.dy = dy; w.ly = e.clientY; }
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
  const [nope, setNope] = useState(false);                            // the cursor is on "Don't click": it says no (and clicking it anyway makes it sad)
  useEffect(() => {                                                  // rest on the body for a moment ("Pet it") and it giggles, until you leave it
    if (!petMe || forced) { setPetting(false); if (!wig.current.on) kit.giggler.set(false); return; }
    const t = window.setTimeout(() => { setPetting(true); kit.giggler.set(true); }, 700);
    return () => clearTimeout(t);
  }, [petMe, forced, kit]);

  useEffect(() => {                                                  // while the loading plays, watch for the spin to wind down to the dizzy eyes
    if (forced !== 'loading') { setDizzy(false); return; }
    const t = window.setInterval(() => setDizzy(kit.loader.facing), 120);
    return () => { clearInterval(t); setDizzy(false); };
  }, [forced, kit]);


  const playFor = (id: PlayId, ms: number, tail = 0) => {            // a stage button: force one behavior for a while (tail: how long it is kept after stop(), for the loading spin to wind down and go dizzy)
    if (forced) kit.stop(forced);
    setForced(id); kit.start(id);
    window.setTimeout(() => kit.stop(id), ms);
    window.setTimeout(() => { kit.stop(id); kit.watch.prime(); setForced((f) => (f === id ? null : f)); }, ms + tail);
  };

  const now: PlayId = forced ?? (away ? 'sad' : edge || nope ? 'no' : giggling || petting ? 'giggle' : waving ? 'wave' : poking ? 'poke' : yes ? 'nod' : asleep ? 'sleep' : inZone ? 'curious' : 'idle');
  const behavior = forced ? kit.of(forced) : away ? sad : edge || nope ? kit.noer.behavior : giggling || petting ? kit.giggler.behavior : waving ? kit.greeter.behavior : poking ? kit.poker.behavior : yes ? kit.nodder.behavior : asleep ? sleep : kit.watch;

  const status = petMe && !forced && !petting ? 'pet hosty 🐾' : dizzy ? 'hosty is dizzy 😵‍💫' : STATUS[now];
  const mono = (size: number, color: string, weight = 500): React.CSSProperties => ({ font: `${weight} ${size}px ui-monospace, Menlo, monospace`, color });

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: compact ? 20 : 28, alignItems: 'start' }} className="ghost-play">
      <div>
        <div ref={stage} onPointerMove={onStageMove} onPointerLeave={() => { setEdge(false); setInZone(false); setPetMe(false); }}
          style={{ position: 'relative', aspectRatio: '1 / 1', maxWidth: '100%', border: '1px solid #cfcdc5', background: '#fff', display: 'grid', placeItems: 'center', overflow: 'hidden', touchAction: 'manipulation' }}>
          <div ref={ghostBox} onPointerDown={() => { kit.poker.play(); setPoking(true); }} style={{ cursor: 'pointer', position: 'relative' }}>
            <div ref={zoneEl} aria-hidden="true" style={{ position: 'absolute', left: '50%', top: '42%', width: 2 * ZONE_R, height: 2 * ZONE_R, transform: 'translate(-50%, -50%)', borderRadius: '50%', background: 'radial-gradient(circle, rgba(56,187,57,0) 40%, rgba(56,187,57,0.22) 100%)', boxShadow: '0 0 36px 6px rgba(56,187,57,0.22)', opacity: inZone ? 1 : 0, transition: 'opacity .25s ease', pointerEvents: 'none', zIndex: 1 }} />   {/* the curious zone: invisible until the cursor is inside it, then only a green glow */}
            <GhostStage behavior={behavior} xray={xray} size={GHOST_SIZE} shadow lookAt reach={ZONE_REACH} fps={60} scrollLook={false} />
          </div>
          <div style={{ position: 'absolute', bottom: 18, left: 12, right: 12, display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8, whiteSpace: 'nowrap' }}>
            <button onPointerEnter={() => setYes(true)} onPointerLeave={() => setYes(false)} onClick={() => playFor('wave', 3200)} style={{ font: '500 13px "Google Sans", sans-serif', padding: '9px 18px', border: '1px solid #1a1a1a', background: '#fff', color: '#1a1a1a', cursor: 'pointer' }}>Say hi!</button>
            <button onPointerEnter={() => setNope(true)} onPointerLeave={() => setNope(false)} onClick={() => playFor('sad', 3200)} style={{ font: '500 13px "Google Sans", sans-serif', padding: '9px 18px', border: '1px solid #1a1a1a', background: '#fff', color: '#1a1a1a', cursor: 'pointer' }}>Don't click</button>
            <button onClick={() => playFor('sleep', 5000)} style={{ font: '500 13px "Google Sans", sans-serif', padding: '9px 18px', border: '1px solid #1a1a1a', background: '#fff', color: '#1a1a1a', cursor: 'pointer' }}>Sleep</button>
            <button onClick={() => playFor('loading', 3000, 4600)} aria-label="Loading" title="Loading" style={{ font: '500 13px "Google Sans", sans-serif', padding: '9px 14px', border: '1px solid #1a1a1a', background: '#fff', color: '#1a1a1a', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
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
