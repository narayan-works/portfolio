import { REST, type Behavior } from './GhostStage';

const ARCS_IN = 0.25;   // seconds: the eyes close into smile arcs, as in Happy
const ARCS_OUT = 2.1;   // seconds: the arcs start opening back out
const OUT = 0.2;
const DONE = 2.85;      // seconds in all
const WAVE_AT = 0.7, WAVE_END = 1.95, WAVES = 4.5; // the wave: when it starts and ends, and how many swings
const SPIN = 0.35;      // how far the head sphere turns forward about its own centre while it waves (radians, about 20 degrees)
const LEAN = 0.05;      // how much bigger it gets as it leans in towards the viewer
const PITCH = 24;       // degrees it leans forward (top towards the viewer)
const inOut = (x: number) => { const p = Math.max(0, Math.min(1, x)); return p * p * p * (p * (p * 6 - 15) + 10); }; // clamped: past 1 the curve overshoots and the eyes would glitch
const smooth = (x: number) => { const c = Math.max(0, Math.min(1, x)); return c * c * (3 - 2 * c); };
const win = (p: number, a: number, b: number, c: number, d: number) => smooth((p - a) / (b - a)) * (1 - smooth((p - c) / (d - c))); // up from a..b, down from c..d

/**
 * 8. Greeting: a welcome for returning visitors. Two little hands pop out at the sides, the ghost leans in towards the viewer and over to the right (it grows a little, as if coming closer), the right hand rises beside the head and waves hi,
 * with the smile arcs (as in Happy). No text. Then the hand comes down, the hands go round behind the ghost and shrink away, it leans back and the arcs open.
 * One-shot, then hands back (`onDone`). `play()` starts it; it also starts when first selected.
 */
export const createGreeting = () => {
  let start = 0, lastT = 0, pending = false, finished = true;
  const api = {
    onDone: (() => {}) as () => void,
    play() { pending = true; },
    behavior: ((t) => {
      if (t < lastT) { start = t; finished = false; } // re-selected: its clock restarted
      const dt = Math.max(0, Math.min(0.05, t - lastT)); lastT = t;
      if (pending) { start = t; pending = false; finished = false }
      const p = t - start, idleY = Math.sin(t * 1.3) * 0.012, idleRoll = Math.sin(t * 0.8) * 1.6;
      if (finished || p < 0) return { pose: { ...REST, y: idleY, roll: idleRoll }, expression: 'happy' };
      const hands = win(p, 0.05, 0.35, 2.45, 2.7);          // the hands pop out, and shrink away only once they are behind
      const back = smooth((p - 1.95) / 0.55);              // they swing round behind the ghost (a slow arc, not a pop)
      const lean = win(p, 0.0, 0.55, 2.1, 2.55);            // leaning in towards the viewer, and back
      const raise = win(p, 0.4, 0.75, 1.95, 2.2);           // the right hand goes up, then comes down
      const wq = Math.max(0, Math.min(1, (p - WAVE_AT) / (WAVE_END - WAVE_AT)));
      const wave = Math.sin(wq * Math.PI * 2 * WAVES) * Math.sin(Math.PI * wq) * (wq > 0 && wq < 1 ? 1 : 0) * 1; // swings out and back, easing in and out
      const joy = p < ARCS_IN ? inOut(p / ARCS_IN) : p < ARCS_OUT ? 1 : 1 - inOut((p - ARCS_OUT) / OUT);
      if (p >= DONE) { finished = true; setTimeout(() => api.onDone(), 0); }
      return {
        pose: { ...REST, x: 0.012 * lean, y: idleY * (1 - lean) + 0.02 * lean, roll: idleRoll * (1 - lean) + 3 * lean, scale: 1 + LEAN * lean, pitch: -PITCH * lean }, // leans forward (top towards the viewer), in, and over to the right (the side it waves with)
        expression: 'happy', exact: true,
        joy, joyPath: p >= ARCS_OUT ? 1 : 0, eyeLift: 0.006 * joy,
        headSpin: SPIN * lean, // the head sphere turns forward with the lean (the smile arcs ride round it), and back as the greeting ends
        hands, handsBack: back, handRaise: raise, handWave: wave,
      };
    }) as Behavior,
  };
  return api;
};
