import { REST, type Behavior } from './GhostStage';

const SHAKES = 4;      // left-right-left-right ("no, no"), then a short rest, then again, for as long as it plays
const SHAKE = 0.4;     // seconds per shake (to one side, the other, and back to the middle)
const REPEAT = 2.3;    // seconds from the start of one "no, no" to the next
const TURN = 0.75;     // how far the head sphere turns to each side (radians, about 43 degrees)
const HEM = 0.35;      // the hem follows with this share of the head's sideways move, a little behind it

/**
 * No: "no, no", the nod's twin: the same head sphere turning about its own centre, but sideways. The eyes ride round the sphere (left, then right,
 * then back to the middle), four times, then it rests a beat and goes again. The cloth follows: it sways a touch with the head, and the hem trails behind
 * on a soft (critically damped, so never wobbly) spring. A loop.
 */
export const createNo = () => {
  let lastT = 0, hem = 0, hemV = 0;
  const behavior: Behavior = (t) => {
    const dt = Math.max(0, Math.min(0.05, t - lastT)); lastT = t;
    const c = t % REPEAT, run = SHAKES * SHAKE;
    // smooth but forceful: a sine swing that gets going fast, stays at full width, then eases out (so it is quick, wide and aggressive, but never jerky)
    const w = c < run ? Math.sin((2 * Math.PI * (c % SHAKE)) / SHAKE) * Math.min(1, Math.sin(Math.PI * c / run) * 1.6) : 0;
    const headTurn = TURN * w, headX = 0.018 * w;
    hemV += ((HEM * headX - hem) * 80 - hemV * 17) * dt; hem += hemV * dt;
    return { pose: { ...REST, y: Math.sin(t * 1.3) * 0.012, roll: Math.sin(t * 0.8) * 1.6 }, expression: 'happy', headTurn, headX, hemX: hem };
  };
  return { behavior };
};
