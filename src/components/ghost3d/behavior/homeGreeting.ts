import { REST, type Behavior } from './GhostStage';
import { createGreeting } from './greeting';
import { createLoading } from './loading';
import { sleep } from './sleep';

const SLEEP_FOR = 1.7;     // seconds it sleeps first (eyes shut, zzz) before it wakes
const WAKE = 0.5;          // seconds the eyes take to open and it stirs, before the loading spin starts
const LOAD_FOR = 1.5 + 360 / 330;  // (the second term is one extra full turn at the spin's 330 deg/s) seconds the Loading spin runs AT LEAST (if the page is quicker than this, it still plays that long); if the page is still loading, the spin carries on until it is ready
const HAND_OFF = 300;      // degrees round (of the last turn, on its way to the front at 360) at which the greeting begins: the eyes change to the smile arcs from here
const LEAVE_AT = 1.95;     // seconds into the greeting at which the hands start going back: the flight to the logo starts here too
const BAND_LEAD = 0.25;    // seconds BEFORE the spin starts to wind down that the band starts running back into the face
const BAND_OUT = 0.3;      // seconds the band takes to run back in
const FADE_IN = 0.45;      // seconds to appear (it fades in, asleep, at the very start)
const smooth = (x: number) => { const c = Math.max(0, Math.min(1, x)); return c * c * (3 - 2 * c); };

/**
 * Home page greeting. First the Loading behavior, exactly as it is: the ghost spins up, the band runs round it, the skirt flares in the wind; it fades
 * in as that starts. Then it winds down (the same slow, smooth stop onto the front, with the eyes and band held as they were, and no dizzy eyes). When it is 300 degrees round, on its way to the front, the Greeting begins, so by the time it faces the viewer its eyes are already the smile arcs:
 * it leans forward and says hi (hands pop out, the sphere turns forward, smile arcs, a wave) and goes back to rest. One-shot; `play()` starts it again.
 */
export const createHomeGreeting = () => {
  const load = createLoading(), hi = createGreeting();
  let turnT = 0, turnYaw = 0, maxSleep = 0, tapped = false, slept = SLEEP_FOR;
  let sleepy = true, bandT = -1, phase: 'sleep' | 'wake' | 'run' = 'run', t0 = 0, left = false, tHand = 0, start = 0, lastT = 0, pending = true, stopped = false, low = false, greeting = false, over = true;
  let held: Partial<ReturnType<Behavior>> | null = null; // the eyes as they were while spinning
  let bandFull = { belt: 1, beltThick: 7.6 };                // the band as it was at full size
  // the band runs back into the face (it shrinks round to the face and thins away), finishing by the time the greeting begins, not at the front
  const bandNow = (p: number) => { const e = bandT < 0 ? 0 : smooth((p - bandT) / BAND_OUT); return e <= 0 ? {} : e >= 1 ? { belt: 0, beltThick: 1.9, beltBand: true } : { belt: bandFull.belt * (1 - e), beltThick: 1.9 + (bandFull.beltThick - 1.9) * (1 - e), beltBand: true }; };
  const api = {
    onDone: (() => {}) as () => void,
    /** fires once, when it starts to wake (the "waking up…" text comes in now) */
    onWake: (() => {}) as () => void,
    /** fires every frame: how far it has turned since the last one (degrees), how fast (deg/s), and the angle it is at */
    onTurn: (() => {}) as (deg: number, speed: number, yaw: number) => void,
    /** fires once, as the loading spin starts */
    onSpin: (() => {}) as () => void,
    /** fires once, as the hands start going back: the ghost can start for the logo now */
    onLeave: (() => {}) as () => void,
    /** fires once, at the moment the spin hands over to the greeting (the load -> hi transition) */
    onHandoff: (() => {}) as () => void,
    /** set true once the page has really loaded (window load + fonts): the spin holds until then, however long it takes */
    loaded: false as boolean,
    /** the first-load version sleeps and wakes first; set false (a reload) to go straight to the loading spin */
    get sleepy() { return sleepy; }, set sleepy(v: boolean) { sleepy = v; },
    play() { pending = true; },
    /** > 0: it sleeps until `wake()` is called, or for this many seconds at most. 0: it wakes on its own schedule */
    set maxSleep(v: number) { maxSleep = v; },
    wake() { tapped = true; },
    /** already seen this visit: no intro, just the idle ghost */
    skip() { pending = false; over = true; },
    behavior: ((t, ctx) => {
      const frame = ((): ReturnType<Behavior> => {
      if (t < lastT && !over) pending = true; // re-selected mid-way: its clock restarted (but once it is over, a restarted clock - e.g. the ghost being redrawn at the logo's size - must not play it again)
      lastT = t;
      if (pending) {
        pending = false; t0 = t; start = t; stopped = false; greeting = false; over = false; phase = sleepy ? 'sleep' : 'run'; bandT = -1; if (!sleepy && !load.running) load.start(); // it sleeps first; the loading spin starts when it has woken
        if (!sleepy) setTimeout(() => api.onSpin(), 0);
      }
      if (phase !== 'run') {
        const q = t - t0;
        if (phase === 'sleep' && (tapped || q >= (maxSleep || SLEEP_FOR))) { phase = 'wake'; slept = q; setTimeout(() => api.onWake(), 0); }
        if (phase === 'wake' && q >= slept + WAKE) { phase = 'run'; start = t; if (!load.running) load.start(); setTimeout(() => api.onSpin(), 0); }
        else {
          const fade = smooth(q / FADE_IN);
          if (phase === 'sleep') return { ...sleep(t, ctx), fade };
          return { pose: { ...REST, y: Math.sin(t * 0.9) * 0.008, scale: 1 + 0.025 * Math.sin(Math.PI * smooth((q - slept) / WAKE)) }, expression: 'happy', joy: 0, zzz: 0, fade }; // the eyes open, a little stretch
        }
      }
      const p = t - start;
      if (over) return { pose: { ...REST, y: Math.sin(t * 1.3) * 0.012, roll: Math.sin(t * 0.8) * 1.6 }, expression: 'happy' }; // all done: just idle. (Not the greeting's own rest frame: it replays itself whenever its clock restarts, e.g. when the ghost is redrawn at the logo)
      if (!greeting) {
        if (bandT < 0 && api.loaded && p >= LOAD_FOR - BAND_LEAD) bandT = p;                    // loaded, and it has spun for its minimum: the band starts running back in...
        if (!stopped && bandT >= 0 && p >= bandT + BAND_LEAD) { stopped = true; low = false; load.stop(); } // ...and the spin winds down a moment later
        const f = load.behavior(t, ctx), yaw = f.yaw ?? 0;
        if (stopped && yaw < HAND_OFF) low = true;                       // (it may have been stopped past the mark: wait until it comes round again)
        if (stopped && low && yaw >= HAND_OFF) {                         // 300 degrees round, on its way to the front: start the greeting now
          greeting = true; tHand = t; left = false; setTimeout(() => api.onHandoff(), 0); hi.onDone = () => { over = true; setTimeout(() => api.onDone(), 0); }; hi.play();
        } else {
          // while it winds down the eyes and band stay exactly as they were in the spin (no rings, no dizzy spirals)
          if (!stopped) held = { joy: f.joy, joyArch: f.joyArch, joyBridge: f.joyBridge, joyThick: f.joyThick };
          if (bandT < 0) bandFull = { belt: f.belt ?? 0, beltThick: f.beltThick ?? 1.9 };
          const g = { ...(stopped && held ? { ...f, ...held, spiral: 0 } : f), ...bandNow(p) };
          return !sleepy && p < FADE_IN ? { ...g, fade: smooth(p / FADE_IN) } : g; // (no sleep first: it just fades in as it starts to spin)
        }
      }
      // the greeting: its eyes are the smile arcs from the start, so by the time the spin finishes on the front they are already there. Until it faces the viewer the spin carries on underneath.
      if (!left && t - tHand >= LEAVE_AT) { left = true; setTimeout(() => api.onLeave(), 0); }
      const gf = hi.behavior(t, ctx);
      if (!load.facing) { const f = load.behavior(t, ctx); return { ...gf, yaw: f.yaw, wind: f.wind, ...bandNow(p) }; }
      return { ...gf, ...bandNow(p) };
      })();
      const yaw = frame.yaw ?? 0, dt = t - turnT;
      if (dt > 0 && dt < 0.2) { const deg = Math.abs(((yaw - turnYaw + 540) % 360) - 180); api.onTurn(deg, deg / dt, yaw); }
      turnT = t; turnYaw = yaw;
      return frame;
    }) as Behavior,
  };
  return api;
};
