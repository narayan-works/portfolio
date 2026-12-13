import { REST, type Behavior } from './GhostStage';

const BEAT_HZ = 3.8;     // laugh bounces per second
const BEATS = 4;         // "hehe" words cycle through this many before repeating
const EASE = 0.12;       // seconds for the laugh to build up / die away
const PUSH = 0.012;      // how far the body hops on each beat (image units)

/**
 * Giggle: the poke's laugh, but it keeps going. The eyes are the smile arcs, the whole thing bounces in rhythm and a "hehe" pops up on each bounce, for as long as it is switched on
 * (`set(true)`). Switched off, it eases out over a moment and hands back (`onDone`). Used when the cursor is wiggled over the ghost for a while.
 */
export const createGiggle = () => {
  let on = false, amp = 0, lastT = 0, started = false;
  const api = {
    onDone: (() => {}) as () => void,
    set(v: boolean) { on = v; if (v) started = true; },
    behavior: ((t) => {
      const dt = Math.max(0, Math.min(0.05, t - lastT)); lastT = t;
      amp += ((on ? 1 : 0) - amp) * (1 - Math.exp(-dt / EASE));
      if (!on && started && amp < 0.02) { started = false; amp = 0; setTimeout(() => api.onDone(), 0); }
      const idleY = Math.sin(t * 1.3) * 0.012, idleRoll = Math.sin(t * 0.8) * 1.6;
      const ph = t * BEAT_HZ, bounce = Math.pow(Math.abs(Math.sin(ph * Math.PI)), 1.35) * amp;
      return {
        pose: { ...REST, y: idleY + PUSH * bounce, roll: idleRoll },
        expression: 'happy', follow: false, exact: true,
        hehe: amp > 0.3 ? 1 + (Math.floor(ph) % BEATS) : 0,   // a new word on each bounce
        eyeLift: 0.036 * bounce,
        joy: 1, joyArch: 1,
      };
    }) as Behavior,
  };
  return api;
};
