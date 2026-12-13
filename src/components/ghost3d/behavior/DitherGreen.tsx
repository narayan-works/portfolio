import { useEffect, useRef } from 'react';

/**
 * The first-load green backdrop, as a live (animated) dither: a field of 3px cells, each one of three greens, redrawn every frame. How the greens
 * move is the "look" (LOOKS); the look the page uses is the one picked on the greeting prototype page (/avatar/home-greeting), kept in localStorage.
 * At the end the green crumbles away in blocks (reveal), middle ones first, each block breaking into loose pixels.
 */
export type Look = 'fine' | 'bayer' | 'halftone' | 'lines' | 'weave';
export const LOOKS: { id: Look; label: string; hint: string }[] = [
  { id: 'fine', label: '0 · fine', hint: 'the same fine random dots as the frame at the screen edges: one screen pixel each, thicker toward the edges, thin in the middle. Still, and it is the one the page can paint from its very first frame' },
  { id: 'bayer', label: '1 · bayer', hint: 'classic ordered dither: the fine crosshatch of an old 8-bit screen, in three greens, shifting as light patches drift across' },
  { id: 'halftone', label: '2 · halftone', hint: 'a grid of round dots on the diagonal, like a print: the dots swell and shrink in slow waves' },
  { id: 'lines', label: '3 · lines', hint: 'fine horizontal lines that slide down and thicken and thin as they go, like a scanned screen' },
  { id: 'weave', label: '4 · weave', hint: 'a diagonal mesh of crossing lines, the lighter green where they cross, that slowly sways' },
];
export const DEFAULT_LOOK: Look = 'fine';
const KEY = 'ghostGreenLook';
export const getLook = (): Look => { try { const v = localStorage.getItem(KEY) as Look; return LOOKS.some((x) => x.id === v) ? v : DEFAULT_LOOK; } catch { return DEFAULT_LOOK; } };
export const setLook = (v: Look) => { try { localStorage.setItem(KEY, v); } catch { /* ignore */ } };

export type DitherApi = { reveal: (ms: number, done: () => void) => void };

const C = 3;                                                      // px per cell
const TONES = [[44, 159, 46], [56, 187, 57], [76, 205, 77]];      // a darker green, the logo's #38bb39, a lighter green
const PX = TONES.map(([r, g, b]) => (255 << 24) | (b << 16) | (g << 8) | r);   // the same, as one little-endian RGBA number each (one write per cell)
const rng = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const fract = (x: number) => x - Math.floor(x);
const BAYER = [0,32,8,40,2,34,10,42, 48,16,56,24,50,18,58,26, 12,44,4,36,14,46,6,38, 60,28,52,20,62,30,54,22, 3,35,11,43,1,33,9,41, 51,19,59,27,49,17,57,25, 15,47,7,39,13,45,5,37, 63,31,55,23,61,29,53,21].map((n) => (n + 0.5) / 64); // the 8x8 Bayer matrix, 0..1

/** the fine texture (the same one the frame at the screen edges uses): random single-pixel dots of a darker green on the logo green, more of them toward the edges. Still.
 *  pages/index.astro paints exactly this (same random numbers, same maths) on the very first frame of a first load, and this takes over from it without a visible change. */
export function makeFine(w: number, h: number, dpr: number) {
  const W = Math.ceil(w * dpr), H = Math.ceil(h * dpr), cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d')!, img = ctx.createImageData(W, H), px = new Uint32Array(img.data.buffer), r = rng(21), mx = Math.hypot(W / 2, H / 2);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const d = Math.hypot(x - W / 2, y - H / 2) / mx; px[y * W + x] = r() < 0.05 + 0.4 * d * d ? PX[0] : PX[1]; }
  ctx.putImageData(img, 0, 0);
  return cv;
}

/** one field of cells: the random numbers each cell keeps, and paint(), which colours every cell for a moment in time */
function makeField(w: number, h: number) {
  const cw = Math.ceil(w / C), ch = Math.ceil(h / C), n = cw * ch, r = rng(7);
  const rnd = new Float32Array(n), rnd2 = new Float32Array(n), dist = new Float32Array(n);
  const mx = Math.hypot(cw / 2, ch / 2);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const i = y * cw + x; rnd[i] = r(); rnd2[i] = r(); dist[i] = Math.hypot(x - cw / 2, y - ch / 2) / mx; }
  const colS = new Float32Array(cw), rowS = new Float32Array(ch), dgS = new Float32Array(cw + ch);
  const img = new ImageData(cw, ch), px = new Uint32Array(img.data.buffer);
  // crumble: each block (8 x 8 cells = 24px) has its own delay, the middle ones first
  const TILE = 8, tw = Math.ceil(cw / TILE), th = Math.ceil(ch / TILE), tdelay = new Float32Array(tw * th), r2 = rng(11);
  for (let ty = 0; ty < th; ty++) for (let tx = 0; tx < tw; tx++) tdelay[ty * tw + tx] = Math.min(1, Math.hypot(tx - tw / 2, ty - th / 2) / Math.hypot(tw / 2, th / 2) * 0.72 + r2() * 0.22);
  /** t: seconds; u: 0..1 crumble progress (0 = whole) */
  const paint = (look: Look, t: number, u: number) => {
    for (let x = 0; x < cw; x++) colS[x] = Math.sin(x * 0.022 + t * 0.55);      // a soft light/dark field that drifts (used by every look)
    for (let y = 0; y < ch; y++) rowS[y] = Math.sin(y * 0.03 - t * 0.4);
    for (let k = 0; k < cw + ch; k++) dgS[k] = Math.sin(k * 0.015 + t * 0.35);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      const i = y * cw + x, v = Math.max(0, Math.min(1, 0.5 + 0.2 * (colS[x] + rowS[y] + dgS[x + y])));   // how light this spot is
      let tone = 1;                                                           // 0 darker, 1 the logo green, 2 lighter
      switch (look) {
        case 'fine': break;                                                   // (only the crumble's mask uses the field then)
        case 'bayer': {                                                       // ordered dither: the 8x8 Bayer threshold against the field, three greens
          const s = v * 2, lo = s < 1 ? 0 : 1; tone = lo + (s - lo > BAYER[(y & 7) * 8 + (x & 7)] ? 1 : 0); break;
        }
        case 'halftone': {                                                    // round dots on a 45-degree grid, the radius following the field
          const P = 4.6, p = (x + y) * 0.7071 / P, q = (x - y) * 0.7071 / P, fx = fract(p) - 0.5, fy = fract(q) - 0.5;
          tone = Math.hypot(fx, fy) < 0.12 + 0.4 * v ? 0 : 1; break;
        }
        case 'lines': {                                                       // horizontal lines sliding down, thickness following the field
          const ph = fract((y + t * 5) / 4); tone = ph < 0.2 + 0.55 * v ? 0 : 1; break;
        }
        default: {                                                            // weave: two crossing diagonals, lighter where they cross
          const w = 0.14 + 0.3 * v, a1 = fract((x + y + t * 4) / 6) < w, b1 = fract((x - y - t * 3) / 6) < w;
          tone = a1 && b1 ? 2 : a1 || b1 ? 0 : 1;
        }
      }
      px[i] = u > 0 && u > tdelay[((y / TILE) | 0) * tw + ((x / TILE) | 0)] * 0.72 + rnd[i] * 0.28 ? 0 : PX[tone];   // (a crumbled block breaks into loose pixels)
    }
    return img;
  };
  return { cw, ch, paint };
}

/** the full-screen green (a portal'd canvas): animates the chosen look, and crumbles away on reveal() */
export function DitherGreen({ api, z }: { api: React.MutableRefObject<DitherApi | null>; z: number }) {
  const cv = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = cv.current!, ctx = canvas.getContext('2d')!, look = getLook(), t0 = performance.now();
    const dpr = 1;                                                // the fine texture is one css pixel per dot (not one device pixel): a quarter of the pixels on a retina screen, so it is cheap to paint
    let f = makeField(innerWidth, innerHeight), raf = 0, rev: { t0: number; ms: number; done: () => void } | null = null;
    let base: HTMLCanvasElement | null = null, mask: HTMLCanvasElement | null = null, lastDraw = 0;
    const size = () => {
      f = makeField(innerWidth, innerHeight);
      if (look === 'fine') {                                       // the still fine texture at screen resolution; the crumble is a coarse mask laid over it
        const boot = (window as any).__bootGreen as HTMLCanvasElement | undefined, W = Math.ceil(innerWidth * dpr), H = Math.ceil(innerHeight * dpr);
        base = boot && boot.width === W && boot.height === H ? boot : makeFine(innerWidth, innerHeight, dpr);   // (the page's own first-frame one, if it painted it: the very same pixels)
        canvas.width = W; canvas.height = H;
        mask = document.createElement('canvas'); mask.width = f.cw; mask.height = f.ch;
        ctx.drawImage(base, 0, 0);
        requestAnimationFrame(() => requestAnimationFrame(() => { document.getElementById('boot-green')?.remove(); }));
      } else { canvas.width = f.cw; canvas.height = f.ch; }
    };
    size();
    const frame = (now: number) => {
      if (look === 'fine' && !rev) return;                         // still: nothing to redraw until it crumbles
      if (!rev && now - lastDraw < 32) { raf = requestAnimationFrame(frame); return; }   // the moving looks run at 30fps (cheaper, and it reads fine); the crumble runs at full rate
      lastDraw = now;
      let u = 0;
      if (rev) { const p = Math.min(1, (now - rev.t0) / rev.ms); u = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2; if (p >= 1) { const d = rev.done; rev = null; ctx.clearRect(0, 0, canvas.width, canvas.height); d(); return; } }
      if (look === 'fine' && base && mask) {
        mask.getContext('2d')!.putImageData(f.paint('fine', 0, u), 0, 0);
        ctx.globalCompositeOperation = 'source-over'; ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.drawImage(base, 0, 0);
        ctx.globalCompositeOperation = 'destination-in'; ctx.imageSmoothingEnabled = false; ctx.drawImage(mask, 0, 0, canvas.width, canvas.height); ctx.globalCompositeOperation = 'source-over';
      } else ctx.putImageData(f.paint(look, (now - t0) / 1000, u), 0, 0);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    api.current = { reveal: (ms, done) => { rev = { t0: performance.now(), ms, done }; cancelAnimationFrame(raf); raf = requestAnimationFrame(frame); } };
    const onResize = () => { if (!rev) size(); };
    addEventListener('resize', onResize);
    return () => { cancelAnimationFrame(raf); removeEventListener('resize', onResize); api.current = null; };
  }, [api]);
  return <canvas ref={cv} style={{ position: 'fixed', inset: 0, width: '100vw', height: '100vh', imageRendering: 'pixelated', zIndex: z, pointerEvents: 'none' }} />;
}

/** a small live preview of one look, for the picker */
export function LookPreview({ look, w = 220, h = 130 }: { look: Look; w?: number; h?: number }) {
  const cv = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = cv.current!, ctx = canvas.getContext('2d')!;
    if (look === 'fine') { canvas.width = w; canvas.height = h; ctx.drawImage(makeFine(w, h, 1), 0, 0); return; }
    const f = makeField(w, h);
    canvas.width = f.cw; canvas.height = f.ch;
    let raf = 0; const t0 = performance.now();
    const frame = (now: number) => { ctx.putImageData(f.paint(look, (now - t0) / 1000, 0), 0, 0); raf = requestAnimationFrame(frame); };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [look, w, h]);
  return <canvas ref={cv} style={{ width: w, height: h, imageRendering: 'pixelated', display: 'block' }} />;
}
