/**
 * The site's ghost: the logo in the header, on every page. It lives inside the persisted header, so it is never rebuilt when you move between pages.
 *  - It floats at the logo's spot (following it wherever the header puts it), idles and watches the cursor.
 *  - Wiggle the cursor over it and after a moment of that it giggles, and keeps going until you stop; clicking it takes you home (through the site's own router, so the ghost carries on laughing across the page change).
 *  - The first time a visit lands on the home page it plays the intro: a full-screen green, the big ghost sleeps, wakes ("waking up..." while the page really loads,
 *    never shorter than its minimum), spins, says hi, and flies into the logo's spot as the green opens out from the middle and the header opens out with it.
 *  - Reloading the home page plays the same intro in place at the logo (small, no green, no text).
 *  - Any other page it simply lands on: no intro.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import GhostStage, { type Behavior } from './GhostStage';
import { createHomeGreeting } from './homeGreeting';
import { createGiggle } from './giggle';
import { curious } from './curious';
import { createNo } from './no';
import { createNod } from './nod';
import { sad } from './sad';
import { sleep } from './sleep';
import { createGreeting } from './greeting';
import { createLoading } from './loading';
import { createIntroSound } from './introSound';
import { Typer } from './Typer';
import { DitherGreen, type DitherApi } from './DitherGreen';

const SEEN = 'ghostIntroSeen';    // sessionStorage: the intro plays once per visit (per tab); a reload of the home page plays the same intro in place at the logo
const seen = () => { try { return !!sessionStorage.getItem(SEEN); } catch { return false; } };
const SIZE = 460;                 // the big ghost's canvas, in px
const BODY = 0.5;                 // roughly how much of a canvas the ghost itself fills (so the logo one can be sized to the logo)
const CY = 0.56;                  // where the middle of the ghost's body is, down its canvas (0 = top, 1 = bottom)
const DOCK_X = 7, DOCK_Y = -7;    // nudge of the logo ghost from the logo's centre (px; right and up)
const GROW = 1.4;                 // the logo ghost is this much bigger than the logo, grown from its bottom-left corner (so it enlarges up and to the right)
const REACH_PX = 450;             // how far away the logo ghost starts to notice the cursor (px from the middle of its canvas)
const HAPPY_ZONE = 75;            // px: once the cursor is on the ghost, it stays happy (smiling) until the cursor is this far from the ghost's middle
const HAPPY_LINGER = 2000;        // ms: after the cursor leaves that zone it stays happy this much longer, then lets go
const FPS = 60;                   // the ghost draws at most this many frames a second (on a 120Hz screen it was spending about half of the main thread's time; this halves that)
const GREEN = '#38bb39';          // the first-load backdrop (the logo's green)
const TEXT_AT = 0.56 + 0.25;      // (of the ghost's height) the bottom of its body: the line of text sits just under it
const TEXT_GAP = 26;              // px between the body's bottom and the text
// the ghost and its line of text are centred as one group: the group runs from the body's top (0.56 - 0.25 of the height) to the text's bottom (about 38px of text), and sits on the middle of the screen
const BIG_LIFT = Math.round((0.56 - 0.25 + TEXT_AT + 0) / 2 * 460 + (TEXT_GAP + 38) / 2 - 230);   // px the big ghost is raised for that
const FLY = 1000;                 // ms: the flight from the big ghost to the logo
const HEADER_MS = 900;            // the header opens out from the load -> hi hand-off
const Z_INTRO = 2147483000, Z_DOCK = 20001; // above everything during the intro; just above the header (20000) once it is the logo

const headers = () => Array.from(document.querySelectorAll<HTMLElement>('.bar-navigation, .home-navigation'));
const HIDDEN = 'inset(0 50% 0 50%)', OPEN = 'inset(-60px -60px -60px -60px)'; // (open is a little past the edges so a shadow is not cut)
const root = () => document.documentElement;
/** booo's hello, by the visitor's own clock (evening runs through the night, until 5am) */
const greetingNow = () => { const h = new Date().getHours(); return h >= 5 && h < 12 ? 'booo says good morning!' : h >= 12 && h < 17 ? 'booo says good afternoon!' : 'booo says good evening!'; };

/** the site logo (the bar header's; falls back to the classic header's) */
function findLogo(): HTMLElement | null {
  for (const sel of ['.bar-nav-logo', '.home-navigation a']) {
    const el = document.querySelector(sel) as HTMLElement | null;
    const r = el?.getBoundingClientRect();
    if (el && r && r.width > 0 && r.height > 0) return el;
  }
  return null;
}
/** where a ghost should sit to be the logo, measured NOW (the header can still be settling) */
function dockAt(el: HTMLElement) {
  const r = el.getBoundingClientRect(), s0 = Math.min(r.width, r.height) / BODY, size = s0 * GROW;
  const left0 = r.left + r.width / 2 + DOCK_X - s0 / 2, top0 = r.top + r.height / 2 + DOCK_Y - s0 * CY;
  // the ghost's bottom-left corner (in its canvas: BODY/2 in from the left, BODY/2 below its middle) stays where it was; only the size grows
  const ax = left0 + s0 * (0.5 - BODY / 2), ay = top0 + s0 * (CY + BODY / 2);
  return { left: ax - size * (0.5 - BODY / 2), top: ay - size * (CY + BODY / 2), size };
}

// one instance each, so the smoothing keeps its memory from frame to frame
const hdrCurious = curious(true, { barsTime: 0.4 }); // over the header: the curious bars, whatever the distance
const reactive = curious(false, { barsTime: 0.4 }); // (the site ghost eases into and out of the curious bars slowly: 0.4s, against 0.1s on the preview)
const giggler = createGiggle();
const greeter = createGreeting();   // the wave when it wakes up
const loader = createLoading(1200);  // about 3.5x the usual spin speed (330°/s) for page changes     // the spin while the next page is loading (the same one the intro and the craft list show)
let navQuietUntil = 0;              // (ms, performance.now) a page change is under way / just landed: the browser's own mouse-leave and focus events then are not the cursor leaving, so no sad / hi comes from them
const NAV_QUIET = 2500;
const NAV_LOAD_AFTER = 150;         // ms a page change must still be waiting before the ghost starts spinning (a quick change never shows it)
const NAV_LOAD_SETTLE = 2800;       // ms the loading behavior stays up after the page has landed: the spin winds down, the eyes go dizzy, then it eases back to idle

/** hides the old logo image (the 3D ghost takes its place), unless the device was judged too weak for the 3D ghost: then the old logo stays */
const markGhost = () => { if (!(window as any).__siteGhostOff) root().setAttribute('data-site-ghost', ''); };
type Tier = 'full' | 'reduced' | 'minimal';
const SLEEP_AFTER = 30000;   // ms with no input at all before the ghost falls asleep; any input wakes it
const WINDOW_MS = 3000, SLOW_AVG = 26, VERY_SLOW_AVG = 45; // a 3s window averaging over 26ms a frame (under ~38fps) is slow; over 45ms is very slow
type Mode = 'fresh' | 'reload' | 'plain';
const startMode = (): Mode => ((window as any).__siteGhostGaveUp ? 'plain' : location.pathname === '/' ? (seen() ? 'reload' : 'fresh') : 'plain');

export default function SiteGhost() {
  const hg = useMemo(() => createHomeGreeting(), []);
  const introSound = useMemo(() => createIntroSound(), []);
  const [mode] = useState<Mode>(startMode);
  const fresh = mode === 'fresh';
  const [intro, setIntro] = useState(mode !== 'plain');          // the intro behavior is driving the ghost
  const [giggling, setGiggling] = useState(false);
  const [hello, setHello] = useState('');                        // the greeting as a header caption
  useEffect(() => { if (!hello) return; const id = window.setTimeout(() => setHello(''), 6000); return () => clearTimeout(id); }, [hello]);
  const [line, setLine] = useState('');                          // the text under the big ghost: '' -> 'waking up...' -> ''
  const [green, setGreen] = useState<'on' | 'off'>(fresh ? 'on' : 'off');
  const [landed, setLanded] = useState(false);                   // fresh: the big ghost has flown into the logo
  const [dock, setDock] = useState<{ left: number; top: number; size: number } | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null); // the big ghost's spot: the middle of the screen
  const [tier, setTier] = useState<Tier>(() => {
    const nav: any = navigator, c = nav.connection, reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || c?.saveData) return 'reduced';
    try { // a software renderer (the CPU doing the 3D) is a sure sign of a weak setup
      const gl = document.createElement('canvas').getContext('webgl'); const info = gl?.getExtension('WEBGL_debug_renderer_info');
      if (gl && info && /swiftshader|llvmpipe|software/i.test(String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)))) return 'reduced';
    } catch { /* ignore */ }
    return (nav.hardwareConcurrency && nav.hardwareConcurrency <= 2) || (nav.deviceMemory && nav.deviceMemory <= 2) ? 'reduced' : 'full';
  });
  const [ready, setReady] = useState(false);                     // the logo has held still, so the small ghost can show
  const box = useRef<HTMLDivElement>(null), greenApi = useRef<DitherApi | null>(null), logoEl = useRef<HTMLElement | null>(null);
  const frozen = useRef(false);
  const hostRef = useRef<HTMLElement | null>(null);
  useEffect(() => { (window as any).__siteGhostBooted = true; }, []);
  // a page swap resets the <html> attributes: put back the ones the ghost owns (the old logo stays hidden, the layer keeps its level)
  useEffect(() => {
    const back = () => requestAnimationFrame(() => { if (logoEl.current) markGhost(); });
    document.addEventListener('astro:after-swap', back); return () => document.removeEventListener('astro:after-swap', back);
  }, []);   // (the home page's own script checks this, so a later client-side visit to / does not hide the header again)

  // the big ghost sits in the middle of the screen
  useEffect(() => {
    if (!fresh) return;
    const place = () => { if (!frozen.current) setPos({ left: (innerWidth - SIZE) / 2, top: (innerHeight - SIZE) / 2 }); };
    place(); window.addEventListener('resize', place); return () => window.removeEventListener('resize', place);
  }, [fresh]);

  // the intro
  useEffect(() => {
    if (mode === 'plain') return;
    requestAnimationFrame(() => requestAnimationFrame(() => root().removeAttribute('data-ghost-green'))); // (the page painted its own green until this one is up)
    if (!fresh) markGhost();   // a reload: the old logo image goes at once; the same intro is played right at the logo's spot
    try { sessionStorage.setItem(SEEN, '1'); } catch { /* private mode: it will just play again */ } // seen from the moment it starts
    if (fresh) root().style.overflow = 'hidden';               // no scrolling behind the green
    if (fresh) headers().forEach((h) => { h.style.transition = 'none'; h.style.clipPath = HIDDEN; });  // no header while it loads (first load only: on a reload the header is there from the start)
    // the real page load: the spin never ends before the page is ready (window load and the fonts), however long that takes - and never sooner than its minimum
    hg.loaded = false; hg.sleepy = fresh;                      // only the first-load big ghost sleeps first; a reload goes straight to the spin
    let alive = true; const ok = () => { if (alive) hg.loaded = true; };
    const whenLoaded = () => { (document as any).fonts?.ready ? (document as any).fonts.ready.then(ok, ok) : ok(); };
    if (document.readyState === 'complete') whenLoaded(); else window.addEventListener('load', whenLoaded, { once: true });
    // sound: only after a click or a key, never by itself
    let spinning = false, heard = false;
    const start = () => {
      if (heard || !alive) return;
      heard = true; introSound.begin('mix');
      if (spinning) introSound.cue('spin');                       // joining late: pick up where the intro is
    };
    const tap = (e: Event) => {
      if (e.type === 'click' && fresh) { e.preventDefault(); e.stopPropagation(); }   // nothing under the green gets the click
      void introSound.unlock(); start(); hg.wake();
    };
    const unlisten = () => { window.removeEventListener('click', tap, true); window.removeEventListener('keydown', tap, true); };
    window.addEventListener('click', tap, true); window.addEventListener('keydown', tap, true);
    hg.maxSleep = fresh ? Infinity : 0;                          // the big ghost sleeps until that click: nothing starts by itself
    if (fresh) setLine(matchMedia('(pointer: coarse)').matches ? 'tap to wake booo up' : 'click to wake booo up');
    hg.onWake = () => { introSound.cue('wake'); if (fresh) setLine('waking up'); };    // it stirs: the first line comes in
    hg.onSpin = () => { spinning = true; introSound.cue('spin'); };
    hg.onTurn = (deg, speed, yaw) => introSound.turn(deg, speed, yaw);
    hg.onHandoff = () => {                                     // load -> hi: "waking up" is backspaced away, the header opens out from the middle, the old logo image goes
      spinning = false; introSound.cue('hello');
      setLine(fresh ? greetingNow() : '');
      if (!fresh) setHello(`*${greetingNow()}*`);                 // a reload: no big ghost, so it says it in the header
      markGhost(); root().removeAttribute('data-ghost-intro');
      if (root().hasAttribute('data-ghost-reload')) {                       // a reload: the content (held back until now, everything but the header) comes in with the header opening
        root().setAttribute('data-ghost-reveal', ''); root().removeAttribute('data-ghost-reload');
        setTimeout(() => root().removeAttribute('data-ghost-reveal'), HEADER_MS + 80);
      }
      headers().forEach((h) => { h.style.transition = `clip-path ${HEADER_MS}ms cubic-bezier(.2,.75,.2,1)`; h.style.clipPath = OPEN; });
    };
    hg.onDone = () => { unlisten(); setIntro(false); setHello(`*${greetingNow()}*`); };                         // the intro is over: it idles and watches the cursor from here
    if (fresh) hg.onLeave = () => {                            // the hands go back: the ghost flies to the logo, shrinking, as the green opens out
      const el = box.current, lg = findLogo();
      if (!el || !lg) return;
      unlisten(); introSound.cue('fly');                       // the page is clickable again
      setTimeout(() => root().removeAttribute('data-ghost-framehold'), FLY * 0.55);                         // the edge frame comes up out of the crumble, as the last blocks (the edge ones) go
      greenApi.current?.reveal(FLY, () => { setGreen('off'); root().style.overflow = ''; });   // the dithered green crumbles away
      frozen.current = true; logoEl.current = lg; setLine('');
      const r = el.getBoundingClientRect(), d = dockAt(lg);
      const cx = r.left + r.width / 2, cy = r.top + r.height * CY;               // the middle of the big ghost's body
      const dx = d.left + d.size / 2 - cx, dy = d.top + d.size * CY - cy;        // ...to the middle of where the (bigger) logo ghost's body will be
      const k = d.size / SIZE;
      el.style.transformOrigin = `50% ${CY * 100}%`;
      el.style.transition = `transform ${FLY}ms cubic-bezier(.55,0,.25,1)`;
      el.style.transform = `translate(${dx}px, ${dy}px) scale(${k})`;
      // landed: the same ghost (not rebuilt) simply gets the logo's own size, so the lines are crisp at that size
      setTimeout(() => { introSound.cue('land'); el.style.transition = 'none'; el.style.transform = ''; setDock(dockAt(lg)); setLanded(true); }, FLY);
    };
    return () => { alive = false; unlisten(); introSound.stop(); window.removeEventListener('load', whenLoaded); root().removeAttribute('data-ghost-intro'); root().removeAttribute('data-ghost-reload'); root().style.overflow = ''; headers().forEach((h) => { h.style.transition = ''; h.style.clipPath = ''; }); };
  }, [hg, introSound, mode, fresh]);

  // once it is the logo it stays on the logo wherever the header puts it (the split on case studies, resizing); it only shows once the logo has held still
  const docking = !fresh || landed;
  useEffect(() => {
    if (!docking) return;
    let raf = 0, still = 0, last = '', missing = 0;
    const follow = () => {
      const el = logoEl.current && logoEl.current.isConnected && logoEl.current.getBoundingClientRect().width > 0 ? logoEl.current : findLogo();
      if (el) {
        missing = 0;
        logoEl.current = el; markGhost();
        const d = dockAt(el), key = `${Math.round(d.left)}|${Math.round(d.top)}|${Math.round(d.size)}`;
        still = key === last ? still + 1 : 0; last = key; if (still >= 12) setReady(true);
        setDock((q) => (q && Math.abs(q.left - d.left) < 0.5 && Math.abs(q.top - d.top) < 0.5 && Math.abs(q.size - d.size) < 0.5 ? q : d));
      } else if (++missing > 60) { root().removeAttribute('data-site-ghost'); setDock(null); } // (the logo is out of the page for a frame or two while a page change swaps things over: keep the ghost where it was, so it is not torn down and rebuilt)
      raf = requestAnimationFrame(follow);
    };
    raf = requestAnimationFrame(follow);
    return () => cancelAnimationFrame(raf);
  }, [docking]);

  // giggle: wiggle the cursor back and forth over the ghost for about 1.5s and it starts to laugh; it keeps laughing while you keep wiggling and for about 2s after you stop.
  const WIGGLE_ZONE = 100;   // px: once the cursor is on the ghost, wiggling anywhere inside this radius counts
  const WIGGLE_FOR = 500, LAUGH_AFTER = 2000, TURN_GAP = 600;
  const gig = useRef({ x: { last: NaN, dir: 0, run: 0 }, y: { last: NaN, dir: 0, run: 0 }, streak: 0, lastTurn: 0, on: false, timer: 0 });
  useEffect(() => { giggler.onDone = () => { reactive.prime(); setGiggling(false); }; return () => clearTimeout(gig.current.timer); }, []);
  const turned = () => {
    const g = gig.current, now = performance.now();
    if (now - g.lastTurn > TURN_GAP) g.streak = now;            // a gap: a new wiggle begins
    g.lastTurn = now;
    if (!g.on && now - g.streak >= WIGGLE_FOR && !intro) { g.on = true; giggler.set(true); setGiggling(true); }
    if (g.on) { clearTimeout(g.timer); g.timer = window.setTimeout(() => { g.on = false; giggler.set(false); }, LAUGH_AFTER); } // each turnaround pushes the end back
  };
  const wiggle = (x: number, y: number) => {
    const g = gig.current;
    for (const [axis, v] of [['x', x], ['y', y]] as const) {
      const a = g[axis]; const d = Number.isNaN(a.last) ? 0 : v - a.last; a.last = v;
      if (Math.abs(d) < 1) continue;
      const dir = Math.sign(d);
      if (a.dir !== 0 && dir !== a.dir) { if (a.run >= 5) turned(); a.run = 0; }  // a turnaround, after moving at least 5px the other way
      a.dir = dir; a.run += Math.abs(d);
    }
  };
  const wiggleEnd = () => { for (const a of [gig.current.x, gig.current.y]) { a.last = NaN; a.dir = 0; a.run = 0; } };
  // once the cursor has come onto the ghost, the wiggle zone is a wide circle round it (WIGGLE_ZONE px), much bigger than the ghost itself; leaving the circle ends it
  const armed = useRef(false), wiggleRef = useRef(wiggle); wiggleRef.current = wiggle;
  useEffect(() => {
    const move = (e: PointerEvent) => {
      if (!armed.current) return;
      const r = box.current?.getBoundingClientRect();
      if (!r || Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height * CY)) > WIGGLE_ZONE) { armed.current = false; wiggleEnd(); return; }
      wiggleRef.current(e.clientX, e.clientY);
    };
    window.addEventListener('pointermove', move); return () => window.removeEventListener('pointermove', move);
  }, []);
  // click: the logo's own link, so the site's router takes us home (and the ghost, which is in the persisted header, carries on laughing)
  // How it really runs, measured after the page has finished loading (so a slow connection can't look like a weak device): two slow 3s windows in a row step the tier down.
  useEffect(() => {
    if (tier === 'minimal') return;
    let raf = 0, alive = true, bad = 0, last = 0, sum = 0, n = 0, start = 0;
    const tick = (t: number) => {
      if (!alive) return;
      if (document.hidden) { last = 0; sum = 0; n = 0; start = 0; bad = 0; raf = requestAnimationFrame(tick); return; }
      if (last) { const d = t - last; if (d < 250) { sum += d; n++; } }   // (a gap of 250ms+ is a hidden tab or a page change, not slowness)
      last = t; if (!start) start = t;
      if (t - start >= WINDOW_MS && n > 10) {
        const avg = sum / n; sum = 0; n = 0; start = t;
        if (!hg.loaded && document.readyState !== 'complete') bad = 0;     // still loading: don't judge
        else if (avg > (tier === 'reduced' ? VERY_SLOW_AVG : SLOW_AVG)) { if (++bad >= 2) { setTier(tier === 'reduced' ? 'minimal' : 'reduced'); return; } }
        else bad = 0;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { alive = false; cancelAnimationFrame(raf); };
  }, [tier]);
  useEffect(() => {
    if (tier !== 'minimal') return;
    (window as any).__siteGhostOff = true; root().removeAttribute('data-site-ghost'); root().removeAttribute('data-ghost-big'); root().removeAttribute('data-ghost-intro'); root().removeAttribute('data-ghost-green'); root().removeAttribute('data-ghost-reload'); root().removeAttribute('data-ghost-framehold');
    document.querySelectorAll<HTMLElement>('.bar-navigation, .home-navigation').forEach((h) => { h.style.transition = ''; h.style.clipPath = ''; });
    document.querySelectorAll<HTMLLinkElement>('link[data-ghost-favicon]').forEach((l) => { l.href = '/happy.png'; });
  }, [tier]);

  const go = () => { (logoEl.current as HTMLAnchorElement | null)?.click(); };

  const big = fresh && !landed;
  useEffect(() => { if (big || green === 'on') root().setAttribute('data-ghost-big', ''); else root().removeAttribute('data-ghost-big'); }, [big, green]); // (the layer sits over everything while the big intro runs)
  const gs = big ? SIZE : (dock?.size ?? SIZE);
  const show = tier !== 'minimal' && (big || (!!dock && (fresh || ready || mode === 'reload')));
  // leaving: at the edge of the window (or heading up toward the tab bar) the ghost says "no, no"; once the cursor is out of the page (or the window / tab lost focus) it is sad (with its "*sad noises*" caption), and stays sad until you are back
  const [edge, setEdge] = useState(false), [away, setAway] = useState(false);
  const awayRef = useRef(false);
  const noer = useMemo(() => createNo(), []);
  const noder = useMemo(() => createNod(), []);
  const [asleep, setAsleep] = useState(false), [waving, setWaving] = useState(false);
  const [navLoad, setNavLoad] = useState(false);               // a page change is loading: the ghost spins until the new page lands
  useEffect(() => {
    let wait = 0, release = 0, spinning = false;
    const sound = createIntroSound();                          // the lo-fi beat, for as long as the page-change spin shows
    const begin = () => {                                      // astro:before-preparation: the router has started fetching the next page
      navQuietUntil = performance.now() + 60000;
      setWaving(false);                                          // a wave that was already queued is dropped
      sound.unlock();                                            // still inside the click that started the change, so the browser lets it play
      clearTimeout(wait); clearTimeout(release);
      wait = window.setTimeout(() => { wait = 0; spinning = true; loader.start(); setNavLoad(true); sound.begin('lofi'); sound.cue('spin'); }, NAV_LOAD_AFTER);
    };
    const landed = () => {                                     // astro:page-load: the new page is in (also fires on the first load: then nothing was started)
      navQuietUntil = performance.now() + NAV_QUIET;
      if (wait) { clearTimeout(wait); wait = 0; }
      if (!spinning) return;
      spinning = false; loader.stop(); sound.stop(1.4);   // fades out as the spin winds down
      clearTimeout(release);
      release = window.setTimeout(() => setNavLoad(false), NAV_LOAD_SETTLE);
    };
    document.addEventListener('astro:before-preparation', begin);
    document.addEventListener('astro:page-load', landed);
    return () => { sound.stop(); clearTimeout(wait); clearTimeout(release); document.removeEventListener('astro:before-preparation', begin); document.removeEventListener('astro:page-load', landed); };
  }, []);
  const asleepRef = useRef(false);
  useEffect(() => { greeter.onDone = () => { reactive.prime(); setWaving(false); }; }, []);
  useEffect(() => {
    let timer = 0;
    const arm = () => { clearTimeout(timer); timer = window.setTimeout(() => { asleepRef.current = true; setAsleep(true); }, SLEEP_AFTER); };
    const input = () => {
      if (asleepRef.current) {                                  // woken by input: a wave, then back to idle (but not while a page is changing: the scroll reset / click of the change itself must not make it say hi)
        asleepRef.current = false; setAsleep(false);
        if (performance.now() >= navQuietUntil) { greeter.play(); setWaving(true); }
      }
      arm();
    };
    const evs = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'scroll', 'touchstart'];
    evs.forEach((e) => window.addEventListener(e, input, { passive: true })); arm();
    return () => { clearTimeout(timer); evs.forEach((e) => window.removeEventListener(e, input)); };
  }, []);
  const [hdr, setHdr] = useState(false);                       // the cursor is over the header (all of it): curious eyes
  const [smiling, setSmiling] = useState(false);              // the cursor is on Boo
  const [near, setNear] = useState(false);                      // the cursor is close enough for the curious eyes (the same distance the face uses)
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const r = box.current?.getBoundingClientRect();
      if (!r) return;
      const x = e.clientX - (r.left + r.width / 2), d = Math.hypot(x, e.clientY - (r.top + r.height * 0.42));
      setNear(d < REACH_PX);
      const on = Math.abs(x) < 0.26 * r.width && Math.abs(e.clientY - (r.top + r.height / 2)) < 0.34 * r.height; // on Boo's body; the smile then holds to HAPPY_ZONE
      setSmiling((was) => on || (was && Math.hypot(x, e.clientY - (r.top + r.height / 2)) <= HAPPY_ZONE));
    };
    window.addEventListener('pointermove', move, { passive: true }); return () => window.removeEventListener('pointermove', move);
  }, []);
  const [yes, setYes] = useState(false);                         // the cursor is over something clickable: "yes, yes, open it"
  useEffect(() => {
    const CLICKABLE = 'a[href], button, [role="button"], [role="link"], summary, label[for], input:not([type="hidden"]), select, textarea, [onclick]';
    const over = (e: PointerEvent) => {
      setHdr(!!(e.target as Element | null)?.closest?.('.bar-navigation, .home-navigation'));
      const el = (e.target as Element | null)?.closest?.(CLICKABLE); setYes(!!el && !el.closest('.site-ghost-box') && !el.closest('.bar-nav-logo'));
    };
    window.addEventListener('pointerover', over, { capture: true, passive: true }); document.addEventListener('pointerleave', () => { setYes(false); setHdr(false); });
    return () => window.removeEventListener('pointerover', over, true);
  }, []);
  useEffect(() => {
    const EDGE = 15;
    // a fast flick toward the tab bar often skips the last few pixels, so heading up while near the top counts as being at the edge too
    let lastY = 0;
    const move = (e: PointerEvent) => {
      const up = e.clientY < lastY - 2; lastY = e.clientY;
      setEdge(e.clientX <= EDGE || e.clientY <= EDGE || e.clientX >= innerWidth - EDGE || e.clientY >= innerHeight - EDGE || (up && e.clientY < 70 && !(e.target as Element | null)?.closest?.('.bar-navigation, .home-navigation, .site-ghost-box')));   // (not while on the header itself: going up to it is not leaving)
    };
    const gone = () => { if (performance.now() < navQuietUntil) return; awayRef.current = true; setAway(true); setEdge(false); };
    const back = () => {                                         // back from away (sad): the same wave, happy
      if (document.hidden) return;
      if (awayRef.current && performance.now() >= navQuietUntil) { awayRef.current = false; greeter.play(); setWaving(true); }
      else if (awayRef.current) awayRef.current = false;
      setAway(false);
    };
    const leave = (e: MouseEvent) => { if (!e.relatedTarget) gone(); };
    const vis = () => { if (document.hidden) gone(); else back(); };
    window.addEventListener('pointermove', move, { passive: true });
    document.documentElement.addEventListener('mouseleave', gone); document.documentElement.addEventListener('mouseenter', back);
    document.addEventListener('mouseleave', leave);
    window.addEventListener('blur', gone); window.addEventListener('focus', back); document.addEventListener('visibilitychange', vis);
    return () => {
      window.removeEventListener('pointermove', move);
      document.documentElement.removeEventListener('mouseleave', gone); document.documentElement.removeEventListener('mouseenter', back);
      document.removeEventListener('mouseleave', leave);
      window.removeEventListener('blur', gone); window.removeEventListener('focus', back); document.removeEventListener('visibilitychange', vis);
    };
  }, []);
  useEffect(() => { if (!away && !edge && !yes && !hdr && !asleep && !waving) { reactive.prime(); hdrCurious.prime(); } }, [away, edge, yes, hdr, asleep, waving]);   // back to normal: the cursor-watching starts fresh (no snapping)
  const behavior = intro ? hg.behavior : navLoad ? loader.behavior : away ? sad : edge ? noer.behavior : giggling ? giggler.behavior : waving ? greeter.behavior : yes ? noder.behavior : hdr ? hdrCurious : asleep ? sleep : reactive;
  // what Boo says in the header for each mood (sad brings its own "*sad noises*"; idle and asleep say nothing). The same order as above; smiling is the cursor on Boo itself.
  // an interaction's line comes first; then the greeting (6s); only then the passing "curious" of a cursor that is just nearby
  const says = big ? '' : intro ? hello : navLoad || away ? '' : edge ? '*booo says nooo*' : giggling ? '*booo giggles*' : waving ? `*${greetingNow()}*` : smiling ? '*booo smiles*' : yes ? '*booo says yes!*' : hdr ? "*booo's curious*" : hello || (near ? "*booo's curious*" : '');
  const ghost = show ? (
    <div ref={box} className="site-ghost-box" aria-hidden="true" onPointerEnter={() => { armed.current = true; }} onClick={() => { if (!big) go(); }}
      style={{
        position: 'fixed', left: big ? (pos?.left ?? -9999) : dock!.left, top: big ? (pos ? pos.top - BIG_LIFT : -9999) : dock!.top, zIndex: big ? Z_INTRO : Z_DOCK, width: gs, height: gs,
        willChange: 'transform', cursor: big ? undefined : 'pointer', pointerEvents: big ? 'none' : 'auto', opacity: 1, transition: !fresh ? 'opacity 250ms ease' : undefined
      }}>
      <GhostStage key="site-ghost" captionBox says={says} behavior={behavior} size={gs} shadow={!big} lookAt={!big} holdRadius={big ? 0 : HAPPY_ZONE} holdDelay={HAPPY_LINGER} fps={tier === 'full' ? FPS : 30} dpr={tier === 'full' ? 2 : 1} favicon={!big && tier === 'full'} reach={big ? 1 : (REACH_PX - 0.18 * gs) / (0.7 * gs)} />
    </div>
  ) : null;

  if (typeof document === 'undefined') return null;
  // the layer the ghost is drawn into (persisted with the header, so a page change does not wipe the ghost out). Remembered once found: during a page change a second, empty layer briefly exists, and drawing into that would rebuild the ghost.
  const host = hostRef.current ?? (hostRef.current = document.getElementById('site-ghost-layer')) ?? document.body;
  return (
    <>
      {green === 'on' && createPortal(<DitherGreen api={greenApi} z={Z_INTRO - 1000} />, host)}
      {big && pos && createPortal(<Typer size={20} speed={2.5} text={line} dots={line === 'waking up'} left={pos.left + SIZE / 2} top={pos.top - BIG_LIFT + SIZE * TEXT_AT + TEXT_GAP} />, host)}
      {ghost && createPortal(ghost, host)}
    </>
  );
}
