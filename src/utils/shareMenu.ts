/**
 * The popups' share button: press it (or hold it and drag) and it splits, gooey, into three smaller grey circles that fan out round it: copy the link, X and LinkedIn.
 * The circles follow the mouse: hold the share button and drag up, and they spread out as far as you have dragged (drag back down and they fold in); drag further, towards one of them (it goes grey), and let go to pick it. A plain click opens them all at once.
 * `btn` is the round share button (absolutely positioned inside `host`). The circles fan out above it, like a hand (the popup is at least 12px from the top of the window, so the middle one can touch the window's top edge in a very short window).
 */
type Opts = { url: () => string; title: () => string; onCopied?: () => void; top?: number; right?: number };

const LINK = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>';
const CHECK = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
const X = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>';
const IN = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 0 1-2.063-2.065 2.064 2.064 0 1 1 2.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0z"/></svg>';

export function attachShareMenu(btn: HTMLElement, host: HTMLElement, o: Opts): () => void {
  const top = o.top ?? 27, right = o.right ?? 67, DUR = 420, SPREAD = 56;          // SPREAD: how far (px) you drag to open them all the way
  const FAN: [number, number][] = [[-36, -30], [0, -44], [36, -30]];                // where each small circle ends up, from the share button's centre: left, middle, right
  const items = [
    { name: 'Copy link', icon: LINK, run: async () => { try { await navigator.clipboard.writeText(o.url()); o.onCopied?.(); flash(); } catch { /* no clipboard */ } } },
    { name: 'Share on X', icon: X, run: () => { window.open(`https://twitter.com/intent/tweet?url=${encodeURIComponent(o.url())}&text=${encodeURIComponent(o.title())}`, '_blank', 'noopener,noreferrer'); } },
    { name: 'Share on LinkedIn', icon: IN, run: () => { window.open(`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(o.url())}`, '_blank', 'noopener,noreferrer'); } },
  ];
  const R = 14;                                                                     // the small circles are 28px; the colour is the share button's own (white at 90%)
  const EASE = `transform ${DUR}ms cubic-bezier(.34,1.3,.5,1),opacity 160ms ease`;
  // gooey: the circles are drawn on a layer of their own that is blurred and then thresholded (the SVG "goo" filter), so they melt together as they split apart;
  // the icons sit on top of it, sharp
  if (!document.getElementById('share-goo')) {
    document.body.insertAdjacentHTML('beforeend', '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs><filter id="share-goo" color-interpolation-filters="sRGB"><feGaussianBlur in="SourceGraphic" stdDeviation="4.5" result="b"/><feColorMatrix in="b" mode="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -10"/></filter></defs></svg>');
  }
  const goo = document.createElement('div');
  goo.setAttribute('aria-hidden', 'true');
  goo.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:9;opacity:.9;filter:url(#share-goo) drop-shadow(0 1px 2px rgba(0,0,0,.18)) drop-shadow(0 2px 8px rgba(0,0,0,.14));';
  host.append(goo);
  const mk = (size: number) => {                                                    // a circle of the goo layer, centred on the share button's centre
    const d = document.createElement('div');
    d.style.cssText = `position:absolute;top:${top + 16 - size / 2}px;right:${right + 16 - size / 2}px;width:${size}px;height:${size}px;border-radius:50%;background:#fff;opacity:0;transition:${EASE};`;
    goo.append(d);
    return d;
  };
  const mother = mk(32);
  const blobs = FAN.map(() => mk(2 * R));
  const base = `position:absolute;top:${top + 16 - R}px;right:${right + 16 - R}px;width:${2 * R}px;height:${2 * R}px;padding:0;border:0;border-radius:50%;display:grid;place-items:center;cursor:pointer;z-index:10;color:#1a1a1a;background:transparent;transition:${EASE};`;
  const els = items.map((it, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.setAttribute('aria-label', it.name); b.title = it.name; b.innerHTML = it.icon; b.tabIndex = -1;
    b.style.cssText = base + 'opacity:0;pointer-events:none;';
    b.dataset.shareItem = String(i);
    b.addEventListener('mouseenter', () => { if (!held) lift(b); });
    b.addEventListener('mouseleave', () => { if (!held) lift(null); });
    b.addEventListener('click', (e) => { if (e.detail === 0) { it.run(); close(); } });   // the keyboard (a mouse pick is made on pointer up)
    host.append(b);
    return b;
  });
  btn.style.zIndex = '10';                                                          // above the goo layer, so its icon stays sharp
  const bg0 = btn.style.background, sh0 = btn.style.boxShadow;
  let open = false, held = false, moved = false, wasOpen = false, sx = 0, sy = 0;
  const flash = () => { els[0].innerHTML = CHECK; setTimeout(() => { els[0].innerHTML = LINK; }, 1400); };
  /** p: how far they are spread (0 = folded into the share button, 1 = all the way out). animate: ease there, or (while dragging) follow the mouse exactly */
  const spread = (p: number, animate: boolean) => {
    const on = p > 0;
    mother.style.transition = animate ? EASE : 'none';
    mother.style.opacity = on ? '1' : '0';
    btn.style.background = on ? 'transparent' : bg0; btn.style.boxShadow = on ? 'none' : sh0;   // the share button melts into the mother circle (the same white)
    els.forEach((b, i) => {
      const t = `translate(${FAN[i][0] * p}px,${FAN[i][1] * p}px)`;
      const bl = blobs[i];
      b.style.transition = bl.style.transition = animate ? EASE : 'none';
      b.style.transitionDelay = bl.style.transitionDelay = animate && p === 1 ? `${i * 40}ms` : '0ms';
      b.style.transform = bl.style.transform = t;
      bl.style.opacity = on ? '1' : '0';
      b.style.opacity = p >= 0.75 ? '1' : '0';                                       // the icons show once they are 75% out
      b.style.pointerEvents = p === 1 ? 'auto' : 'none'; b.tabIndex = p === 1 ? 0 : -1;
    });
  };
  const show = (on: boolean) => { open = on; spread(on ? 1 : 0, true); btn.setAttribute('aria-expanded', String(on)); };
  const close = () => show(false);
  const under = (e: PointerEvent) => (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest?.('[data-share-item]') as HTMLElement | null;
  const lift = (u: HTMLElement | null) => els.forEach((b, i) => { blobs[i].style.background = b === u ? '#d6d6d2' : '#fff'; });   // the hover state: that circle goes grey
  btn.setAttribute('aria-haspopup', 'true');
  btn.addEventListener('pointerdown', (e) => { held = true; moved = false; wasOpen = open; sx = e.clientX; sy = e.clientY; prog = wasOpen ? 1 : 0; btn.setPointerCapture?.(e.pointerId); });
  let prog = 0;                                                                     // how far out they are right now (0..1), while dragging
  const ANG = FAN.map(([x, y]) => Math.atan2(y, x));                                // the direction each circle sits in, from the share button
  /** once they are all the way out, the circle that lies in the mouse's direction from the share button is the one chosen (pointing down or sideways chooses none) */
  const aimed = (e: PointerEvent): number => {
    const r = btn.getBoundingClientRect(), dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    if (prog < 1 || Math.hypot(dx, dy) < 36) return -1;
    const a = Math.atan2(dy, dx);
    let best = -1, diff = 0.9;                                                      // (about 50 degrees either side)
    ANG.forEach((t, i) => { const d = Math.abs(Math.atan2(Math.sin(a - t), Math.cos(a - t))); if (d < diff) { diff = d; best = i; } });
    return best;
  };
  btn.addEventListener('pointermove', (e) => {
    if (!held) return;
    if (Math.hypot(e.clientX - sx, e.clientY - sy) > 3) moved = true;
    if (moved) {                                                                    // dragging up spreads them, dragging back down folds them in
      prog = Math.max(0, Math.min(1, (wasOpen ? 1 : 0) + (sy - e.clientY) / SPREAD));
      open = prog === 1;
      spread(prog, false);
    }
    const k = aimed(e);
    lift(k >= 0 ? els[k] : prog === 1 ? under(e) : null);                           // the one in the mouse's direction swells
  });
  btn.addEventListener('pointerup', (e) => {
    if (!held) return; held = false;
    const k = moved ? aimed(e) : -1;
    const u = k >= 0 ? els[k] : prog === 1 && moved ? under(e) : null;              // letting go chooses the one that is lit
    lift(null);
    if (u) { items[Number(u.dataset.shareItem)].run(); close(); }
    else if (!moved) show(!wasOpen);                                                // a click: all the way out at once, or folded back
    else if (prog < 1) show(false);                                                 // let go part way: they fold back in
    else show(true);                                                                // let go all the way out: they stay, to click one
  });
  btn.addEventListener('pointercancel', () => { held = false; if (!open) show(false); });
  btn.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(true); els[0].focus(); } });
  const away = (e: PointerEvent) => { if (open && !held && !(e.target as HTMLElement).closest?.('[data-share-item]') && e.target !== btn) close(); };
  document.addEventListener('pointerdown', away, true);
  return () => { document.removeEventListener('pointerdown', away, true); els.forEach((b) => b.remove()); goo.remove(); };
}
