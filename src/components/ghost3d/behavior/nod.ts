import { REST, type Behavior } from './GhostStage';

const NODS = 5;        // nods in a row ("yes, yes"), then a short rest, then again, for as long as it plays
const NOD = 0.33;      // seconds per nod (forward and back)
const REPEAT = 2.3;    // seconds from the start of one "yes, yes" to the next
const SPIN = 0.55;     // how far the head sphere turns about its own centre (radians, about 32 degrees)
const LEAN = 0.08;     // the body below only leans a little with it (radians): it reacts, it does not lead
const HEM = 0.4;       // the hem follows with this share of the head's movement, a little behind it

/**
 * 9. Nod: "yes, yes, open it", to nudge the visitor to click. The head sphere turns forward about its own centre (like a ball spinning on its axle: the face rides down and round it), and comes back, twice, then
 * rests a beat and does it again. The face rides on it. The cloth follows: the body moves less and less with the head going down, and the hem
 * trails behind on a soft (critically damped, so never wobbly) spring. A loop, for while the visitor hovers a card or link.
 */
export const createNod = () => {
  let lastT = 0, hem = 0, hemV = 0;
  const behavior: Behavior = (t) => {
    const dt = Math.max(0, Math.min(0.05, t - lastT)); lastT = t;
    const c = t % REPEAT, run = NODS * NOD;
    const d = c < run ? 0.5 - 0.5 * Math.cos((2 * Math.PI * (c % NOD)) / NOD) : 0; // 0 .. 1 .. 0 per nod
    const headSpin = SPIN * d, headPitch = LEAN * d;
    hemV += ((HEM * headPitch - hem) * 60 - hemV * 15.5) * dt; hem += hemV * dt;
    return { pose: { ...REST, y: Math.sin(t * 1.3) * 0.012, roll: Math.sin(t * 0.8) * 1.6 }, expression: 'happy', headSpin, headPitch, hemPitch: hem };
  };
  return { behavior };
};
