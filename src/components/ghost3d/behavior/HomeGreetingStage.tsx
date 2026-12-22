import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import GhostStage from './GhostStage';
import { createHomeGreeting } from './homeGreeting';
import { Typer } from './Typer';
import { createIntroSound, PACKS, type SoundPack } from './introSound';
import { DitherGreen, LookPreview, LOOKS, getLook, setLook, type DitherApi, type Look } from './DitherGreen';

const SEEN = 'ghostIntroSeen';    // sessionStorage: the intro plays once per visit (per tab); a reload plays the same intro in place at the logo
const seen = () => { try { return !!sessionStorage.getItem(SEEN); } catch { return false; } };
const SIZE = 460;                 // the big ghost's canvas, in px
const BODY = 0.5;                 // roughly how much of a canvas the ghost itself fills (so the logo one can be sized to the logo)
const CY = 0.56;                  // where the middle of the ghost's body is, down its canvas (0 = top, 1 = bottom)
const DOCK_X = 7, DOCK_Y = -7;    // nudge of the logo ghost from the logo's centre (px; right and up)
const GREEN = '#38bb39';          // the first-load backdrop (the logo's green)
const TEXT_AT = 0.56 + 0.25;      // (of the ghost's height) the bottom of its body: the line of text sits just under it
const TEXT_GAP = 26;              // px between the body's bottom and the text
// the ghost and its line of text are centred as one group: the group runs from the body's top (0.56 - 0.25 of the height) to the text's bottom (about 38px of text), and sits on the middle of the screen
const BIG_LIFT = Math.round((0.56 - 0.25 + TEXT_AT + 0) / 2 * 460 + (TEXT_GAP + 38) / 2 - 230);   // px the big ghost is raised for that
const FLY = 1000;                 // ms: the flight from the big ghost to the logo
const HEADER_MS = 900;            // the header opens out from the load -> hi hand-off

/** the page's header bars (both variants; only one is showing). While the big ghost loads they are shut to a sliver in the middle; they open out from the middle. */
const headers = () => Array.from(document.querySelectorAll<HTMLElement>('.bar-navigation, .home-navigation'));
const HIDDEN = 'inset(0 50% 0 50%)', OPEN = 'inset(-60px -60px -60px -60px)'; // (open is a little past the edges so a shadow is not cut)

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
  const r = el.getBoundingClientRect(), size = Math.min(r.width, r.height) / BODY;
  return { left: r.left + r.width / 2 + DOCK_X - size / 2, top: r.top + r.height / 2 + DOCK_Y - size * CY, size };
}

/**
 * The home page greeting, prototyped: ONE ghost with two modes.
 *  - fresh load: it spins up (Loading), leans in and says hi; as the hands go back it flies into the logo's place, shrinking, and stays there as the logo.
 *    The header opens out from the middle at the load -> hi hand-off.
 *  - reload (already seen this visit): the same intro (spin, hi, header opening) played in place at the logo spot: no big ghost, no flight back.
 * "replay" plays the fresh load again.
 */
export default function HomeGreetingStage() {
  const hg = useMemo(() => createHomeGreeting(), []);
  const [mode, setMode] = useState<'fresh' | 'reload'>(() => (seen() ? 'reload' : 'fresh'));
  const [n, setN] = useState(0);
  const fresh = mode === 'fresh';
  const [line, setLine] = useState('');        // the text under the big ghost: '' -> 'waking up...' -> '' (fresh load only)
  const [green, setGreen] = useState<'on' | 'off'>('off');   // the full-screen green behind the first-load ghost
  const greenApi = useRef<DitherApi | null>(null);
  const [look, setLookState] = useState<Look>(getLook);
  const sound = useMemo(() => createIntroSound(), []);
  const [pack, setPack] = useState<SoundPack>('off');
  const packRef = useRef<SoundPack>('off');   // read by the run that is starting
  useEffect(() => () => sound.stop(), [sound]);
  const flown = useRef(false);                 // the big ghost has landed at the logo
  const [dock, setDock] = useState<{ left: number; top: number; size: number } | null>(null); // set once it is the logo
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);                // while big: follows the placeholder
  const [ready, setReady] = useState(false);                                                 // reload only: the logo has held still, so show it
  const slot = useRef<HTMLDivElement>(null), box = useRef<HTMLDivElement>(null), frozen = useRef(false);
  const logoEl = useRef<HTMLElement | null>(null);

  // while big, the ghost sits over a placeholder in the page
  useEffect(() => {
    if (!fresh) return;
    let raf = 0;
    // the middle of the screen (as on the real home page), not wherever this prototype's page layout happens to put the placeholder
    const track = () => { const left = (innerWidth - SIZE) / 2, top = (innerHeight - SIZE) / 2; if (!frozen.current) setPos((q) => (q && q.left === left && q.top === top ? q : { left, top })); raf = requestAnimationFrame(track); };
    raf = requestAnimationFrame(track); return () => cancelAnimationFrame(raf);
  }, [fresh, n]);

  useEffect(() => {
    setDock(null); frozen.current = false; flown.current = false; setLine('');
    setGreen(fresh ? 'on' : 'off');
    requestAnimationFrame(() => requestAnimationFrame(() => document.documentElement.removeAttribute('data-ghost-green'))); // (the page painted its own green until this one is up)
    if (!fresh) findLogo()?.style.setProperty('visibility', 'hidden'); // a reload: the same intro, but played right at the logo's spot (see below)
    try { sessionStorage.setItem(SEEN, '1'); } catch { /* private mode: it will just play again */ } // seen from the moment it starts: a reload never replays it
    headers().forEach((h) => { h.style.transition = 'none'; h.style.clipPath = HIDDEN; });         // no header while it loads
    // the real page load: the spin never ends before the page is ready (window load and the fonts), however long that takes - and never sooner than its minimum
    hg.loaded = false; hg.sleepy = fresh;                      // only the first-load big ghost sleeps first
    let alive = true; const ready = () => { if (alive) hg.loaded = true; };
    const whenLoaded = () => { (document as any).fonts?.ready ? (document as any).fonts.ready.then(ready, ready) : ready(); };
    if (document.readyState === 'complete') whenLoaded(); else window.addEventListener('load', whenLoaded, { once: true });
    sound.begin(packRef.current); if (fresh) sound.cue('sleep'); // (silent until a button has been clicked)
    hg.onWake = () => { sound.cue('wake'); if (fresh) setLine('waking up'); }; // it stirs: the first line comes in
    hg.onSpin = () => sound.cue('spin');
    hg.onTurn = (deg, speed, yaw) => sound.turn(deg, speed, yaw);
    hg.onHandoff = () => {
      sound.cue('hello');
      setLine('');                           // load -> hi: "waking up" is backspaced away as it turns to say hi (no text for the hi)
      // the header opens out from the middle, and the old logo image goes (the ghost is the logo)
      findLogo()?.style.setProperty('visibility', 'hidden');
      document.documentElement.removeAttribute('data-ghost-intro');
      headers().forEach((h) => { h.style.transition = `clip-path ${HEADER_MS}ms cubic-bezier(.2,.75,.2,1)`; h.style.clipPath = OPEN; });
    };
    hg.onLeave = () => {};
    if (fresh) hg.onLeave = () => {        // the hands go back: the ghost flies to the logo, shrinking
      sound.cue('fly');
      const el = box.current, lg = findLogo();
      if (!el || !lg) return;
      // the green opens out from the middle to show the page's own background (a growing hole in the green), as the ghost sets off
      greenApi.current?.reveal(FLY, () => setGreen('off'));
      frozen.current = true; logoEl.current = lg; setLine(''); // the text backspaces away
      const r = el.getBoundingClientRect(), d = dockAt(lg);
      const cx = r.left + r.width / 2, cy = r.top + r.height * CY;
      const lr = lg.getBoundingClientRect();
      const dx = lr.left + lr.width / 2 + DOCK_X - cx, dy = lr.top + lr.height / 2 + DOCK_Y - cy;
      const k = Math.min(lr.width, lr.height) / (SIZE * BODY);
      el.style.transformOrigin = `50% ${CY * 100}%`;
      el.style.transition = `transform ${FLY}ms cubic-bezier(.55,0,.25,1)`;
      el.style.transform = `translate(${dx}px, ${dy}px) scale(${k})`;
      // landed: the same ghost (not rebuilt) simply gets the logo's own size, so the lines are crisp at that size
      setTimeout(() => { sound.cue('land'); el.style.transition = 'none'; el.style.transform = ''; flown.current = true; setDock(dockAt(lg)); }, FLY);
    };
    return () => { alive = false; window.removeEventListener('load', whenLoaded); document.documentElement.removeAttribute('data-ghost-intro'); document.documentElement.removeAttribute('data-ghost-seen'); headers().forEach((h) => { h.style.transition = ''; h.style.clipPath = ''; }); };
  }, [hg, n, fresh]);

  // once it is the logo it stays on it wherever the header puts it; on a reload it only appears once the logo has held still
  const docking = !fresh || !!dock;
  useEffect(() => {
    if (!docking) return;
    let raf = 0, still = 0, last = '', tries = 0;
    const follow = () => {
      if (fresh && !flown.current) { raf = requestAnimationFrame(follow); return; }
      const el = logoEl.current ?? findLogo();
      if (el) {
        logoEl.current = el; el.style.visibility = 'hidden';
        const d = dockAt(el), key = `${Math.round(d.left)}|${Math.round(d.top)}|${Math.round(d.size)}`;
        still = key === last ? still + 1 : 0; last = key; if (still >= 12) setReady(true);
        setDock((q) => (q && Math.abs(q.left - d.left) < 0.5 && Math.abs(q.top - d.top) < 0.5 && Math.abs(q.size - d.size) < 0.5 ? q : d));
      } else if (tries++ > 300) return;
      raf = requestAnimationFrame(follow);
    };
    raf = requestAnimationFrame(follow);
    return () => cancelAnimationFrame(raf);
  }, [docking, fresh]);

  // replay: 'reload' = the intro played in place at the logo (what a reload does); 'fresh' = the first-load version with the big ghost
  const replay = (m: 'fresh' | 'reload') => {
    sound.unlock();
    try { sessionStorage.removeItem(SEEN); } catch { /* */ }
    findLogo()?.style.setProperty('visibility', ''); logoEl.current = null; setReady(false); setDock(null);
    setMode(m); hg.play(); setN((x) => x + 1);
  };
  const btnStyle: React.CSSProperties = { font: '500 12px ui-monospace, Menlo, monospace', padding: '7px 14px', borderRadius: 8, border: '1px solid #364CE4', background: '#364CE4', color: '#fff', cursor: 'pointer' };
  const big = fresh && !dock;
  const gs = dock?.size ?? SIZE;
  const ghost = (fresh || (ready && dock)) ? (   // a reload only starts once the logo has held still, so its intro never slides about
    <div ref={box} onClick={() => { if (dock) location.href = '/'; }}
      style={{ position: 'fixed', left: dock ? dock.left : (pos?.left ?? -9999), top: dock ? dock.top : (pos ? pos.top - BIG_LIFT : -9999), zIndex: 2147483000, width: gs, height: gs,
        willChange: 'transform', cursor: dock ? 'pointer' : undefined, pointerEvents: big ? 'none' : 'auto', }}>
      <GhostStage key={n} behavior={hg.behavior} size={gs} shadow={!(fresh && !dock)} />
    </div>
  ) : null;

  return (
    <div style={{ display: 'grid', placeItems: 'center', gap: 14 }}>
      <div ref={slot} style={{ width: SIZE, height: SIZE }} />
      {green === 'on' && typeof document !== 'undefined' && createPortal(<DitherGreen api={greenApi} z={2147482000} />, document.body)}
      {fresh && pos && typeof document !== 'undefined' && createPortal(<Typer text={line} dots={line === 'waking up'} left={pos.left + SIZE / 2} top={pos.top - BIG_LIFT + SIZE * TEXT_AT + TEXT_GAP} />, document.body)}
      {ghost && typeof document !== 'undefined' && createPortal(ghost, document.body)}
      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', justifyContent: 'center' }}>
        {LOOKS.map((l) => (
          <button key={l.id} onClick={() => { setLook(l.id); setLookState(l.id); }}
            style={{ all: 'unset', cursor: 'pointer', width: 220, display: 'grid', gap: 6, padding: 6, border: `2px solid ${look === l.id ? '#364CE4' : 'transparent'}`, borderRadius: 6 }}>
            <LookPreview look={l.id} />
            <span style={{ font: '600 12px ui-monospace, Menlo, monospace', color: look === l.id ? '#364CE4' : '#444' }}>{l.label}{look === l.id ? '  (picked)' : ''}</span>
            <span style={{ font: '11px/1.35 ui-monospace, Menlo, monospace', color: '#888' }}>{l.hint}</span>
          </button>
        ))}
      </div>
      <div style={{ font: '12px ui-monospace, Menlo, monospace', color: '#888', maxWidth: 520, textAlign: 'center' }}>Pick a green, then "replay (first load)". The home page uses the one picked here; it crumbles away at the end.</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
        {PACKS.map((p) => (
          <button key={p.id} aria-pressed={pack === p.id} onClick={() => { packRef.current = p.id; setPack(p.id); replay('fresh'); }}
            style={{ ...btnStyle, background: pack === p.id ? '#364CE4' : 'transparent', color: pack === p.id ? '#fff' : '#364CE4' }}>{p.label}</button>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <button onClick={() => replay('reload')} style={btnStyle}>replay (reload)</button>
        <button onClick={() => replay('fresh')} style={{ ...btnStyle, background: 'transparent', color: '#364CE4' }}>replay (first load)</button>
      </div>
    </div>
  );
}
