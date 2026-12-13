import { REST, type Behavior } from './GhostStage';

const RISE = 0.1;      // seconds for the head to be pushed up
const HOLD = 0.55;     // seconds after the last poke before it laughs
const LAUGH = 1.05;    // seconds of laughing once the cursor has left
const BEATS = 4;       // bounces in that time
const PUSH = 0.07;     // how far the head rises (image units)
const smooth = (x: number) => { const c = Math.max(0, Math.min(1, x)); return c * c * (3 - 2 * c); };

/**
 * 5. Poke: the head (the sphere inside the cloth) is pushed up and eases back down once, no bounce. The whole body rides up with it; only the hem (the ends) trails on its own critically damped spring and swings out a little as it catches up. The fabric is not stretched.
 * The eyes are smile arcs from the first frame and ride the head.
 * The arcs stay while poked. Once the poking stops they laugh (a few quick bounces that die away, even with the cursor still on the ghost), then it hands back. The behavior that takes over (Idle/Curious) is primed to carry on from the arcs,
 * so the eyes do what they normally do for where the cursor is: smile if it is on the ghost, curious bars if it is close, normal rings if it is far (opening smoothly, never via a flash of rings).
 * One-shot. `play()` starts it; it also starts when first selected.
 */
export const createPoke = () => {
  let start = 0, lastT = 0, pending = false, tLeave = -1, finished = true; // tLeave: when the laugh began (the poking stopped)
  let hem = 0, hemV = 0; // the hem's own spring, chasing the head
  const api = {
    onDone: (() => {}) as () => void,
    play() { pending = true; },
    behavior: ((t) => {
      if (t < lastT) { start = t; finished = false; tLeave = -1; } // re-selected: its clock restarted
      const dt = Math.max(0, Math.min(0.05, t - lastT)); lastT = t;
      if (pending) { start = t; pending = false; hem = 0; hemV = 0; tLeave = -1; finished = false; }
      const p = t - start, idleY = Math.sin(t * 1.3) * 0.012, idleRoll = Math.sin(t * 0.8) * 1.6;
      if (finished || p < 0) return { pose: { ...REST, y: idleY, roll: idleRoll }, expression: 'happy' };
      const u = p - RISE;
      const head = PUSH * (p < RISE ? 1 - Math.pow(1 - p / RISE, 3) : Math.exp(-4.5 * u)); // pushed up fast, then one smooth settle back down
      hemV += ((head - hem) * 150 - hemV * 24.5) * dt; hem += hemV * dt;                  // critically damped: trails the head, no overshoot
      // the arcs: on from the first frame. Once the poking stops (nobody has poked again for HOLD seconds), a little laugh whether or not the cursor is still on the ghost: the arcs bounce up and down in rhythm (ha, ha, ha), fading out.
      // After the laugh the arcs stay while the cursor is still on the ghost (no flash of normal eyes), and open back out once it is off.
      if (p > HOLD && tLeave < 0) tLeave = p;
      if (tLeave >= 0 && p >= tLeave + LAUGH) { finished = true; hem = 0; hemV = 0; setTimeout(() => api.onDone(), 0); } // the laugh is over: hand back; the one that takes over carries on from the arcs and reacts to the cursor as usual
      const q = tLeave < 0 ? 0 : Math.min(1, (p - tLeave) / LAUGH);
      const bounce = Math.pow(Math.abs(Math.sin(q * Math.PI * BEATS)), 1.35) * (1 - q * 0.85) * (q > 0 ? 1 : 0); // 0..1 per beat, dying away
      const shy = 1; // already arcs on the very first frame (the cursor is on the ghost when it is clicked, so it is often smiling already: no ring in between)
      return {
        pose: { ...REST, y: idleY + 0.01 * bounce, roll: idleRoll },
        expression: 'happy', follow: false, exact: true,
        hehe: tLeave >= 0 ? 1 + Math.min(BEATS - 1, Math.floor(q * BEATS)) : 0, // a hehe for each bounce
        eyeLift: 0.036 * bounce, // each beat: the eyes hop up and drop back (the body only a hair)
        lift: head, liftHem: hem,
        joy: shy, joyArch: 1,
      };
    }) as Behavior,
  };
  return api;
};
