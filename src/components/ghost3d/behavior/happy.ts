import { REST, type Behavior } from './GhostStage';

const IN = 0.2;     // seconds: ring -> smile arc (the same as Curious: smooth at both ends)
const HOLD = 1.3;   // seconds the smile arcs stay
const OUT = 0.2;    // seconds: the arcs open back out, the arms curling down round the bottom, as in Curious
const inOut = (x: number) => { const p = Math.max(0, Math.min(1, x)); return p * p * p * (p * (p * 6 - 15) + 10); }; // smootherstep, clamped

/**
 * 6. Happy: happiness with the eyes only. The same smile arcs as Curious (^ ^): the rings close up into arcs, hold, then open back out to rings.
 * One-shot, then it hands back (`onDone`). `play()` starts it; it also starts when first selected. For copying, downloading, sending a form, starting the game.
 */
export const createHappy = () => {
  let start = 0, lastT = 0, pending = false, finished = true;
  const api = {
    onDone: (() => {}) as () => void,
    play() { pending = true; },
    behavior: ((t) => {
      if (t < lastT) { start = t; finished = false; } // re-selected: its clock restarted
      lastT = t;
      if (pending) { start = t; pending = false; finished = false; }
      const p = t - start, idle = { ...REST, y: Math.sin(t * 1.3) * 0.012, roll: Math.sin(t * 0.8) * 1.6 };
      if (finished || p < 0) return { pose: idle, expression: 'happy' };
      const joy = p < IN ? inOut(p / IN) : p < IN + HOLD ? 1 : 1 - inOut((p - IN - HOLD) / OUT);
      const opening = p >= IN + HOLD;
      if (p >= IN + HOLD + OUT) { finished = true; setTimeout(() => api.onDone(), 0); }
      return { pose: idle, expression: 'happy', exact: true, joy, joyPath: opening ? 1 : 0, eyeLift: 0.006 * joy };
    }) as Behavior,
  };
  return api;
};
