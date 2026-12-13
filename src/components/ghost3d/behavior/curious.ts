import { REST, type Behavior } from './GhostStage';

// the experiment: curious eyes are vertical pills (like the bars on the loading band) instead of rings with pupils. false = rings and pupils again.
const PILL_EYES = true;

const HOLD = 0.2;  // seconds the cursor must rest on the ghost before it smiles
const BARS_TIME = 0.1;   // seconds: ring <-> bars is quick and snappy
const SMILE_TIME = 0.2;  // seconds: ring <-> smile is a little longer, and smooth at both ends
const outCubic = (p: number) => 1 - Math.pow(1 - p, 3);            // fast start, soft landing: snappy
const inOut = (p: number) => p * p * p * (p * (p * 6 - 15) + 10);   // smootherstep: gentle start and end

const smooth = (x: number) => { const c = Math.max(0, Math.min(1, x)); return c * c * (3 - 2 * c); };

/**
 * 2. Curious: as the cursor comes in, the eyes squeeze into vertical bars in a middle band of distance, open back to rings, then flatten into domes and smile arcs once the cursor is on the ghost.
 * The eyes themselves stay the same size. With the cursor right on the ghost the eyes smoothly turn into happy arcs (^ ^).
 * `force` plays it regardless of distance (for the preview button).
 */
/**
 * Crossing a line triggers a timed change; it does not follow how far the cursor has moved. Zones, from far to near (`near` 0..1):
 *   far: normal rings  |  past ~0.3 (the trigger radius): bars (curious), and they stay for the whole radius  |  resting ON the ghost itself: bars open back to rings, then domes, then ^ ^ (happy)
 * Each line has a little slack (hysteresis) so the eyes don't flicker when the cursor sits on it.
 * The happy change waits until the bars have finished opening back up, so the shapes never jump.
 */
export const curious = (force = false, opts: { /** seconds for idle rings <-> curious bars */ barsTime?: number } = {}): Behavior & { prime: () => void } => {
  const barsTime = opts.barsTime ?? BARS_TIME;
  let fromBars = false, barsOn = false, happyOn = false, barsP = 0, smileP = 0, lastT = 0, onBody = 0, path = 0; // P = progress 0..1 of each timed change
  const behavior: Behavior = (t, { near, over }) => {
    const dt = Math.max(0, Math.min(0.1, t - lastT)); lastT = t;
    // happy needs the cursor to STAY on the ghost for a moment, so flicking across it doesn't set it off
    onBody = over ? onBody + dt : 0;
    happyOn = force ? false : onBody > (happyOn ? 0 : HOLD);
    barsOn = force ? true : !happyOn && (barsOn ? near > 0.25 : near > 0.3); // on for the whole radius, off only once the cursor rests on the body
    // the smile opens straight out of the bars (and closes straight back into them), without passing through the round idle eyes. If the cursor comes onto the ghost while the bars are
    // up, the bars stay as bars while the smile opens; if the bars were not up, the old order holds: the ring first, then the smile.
    if (happyOn && smileP < 0.02 && barsP > 0.5) fromBars = true;
    if (!happyOn && smileP <= 0.001) fromBars = false;
    barsP = fromBars ? 1 : Math.max(0, Math.min(1, barsP + ((PILL_EYES && barsOn && smileP < 0.02 ? 1 : -1) * dt) / barsTime));
    smileP = Math.max(0, Math.min(1, smileP + ((happyOn && (fromBars || barsP < 0.02) ? 1 : -1) * dt) / SMILE_TIME));
    // the way in and the way back use different paths: it is chosen at whichever end the eyes are resting on, so it never changes mid-way
    if (smileP <= 0.001) path = 0; else if (smileP >= 0.999) path = 1;
    const bars = outCubic(barsP), joy = inOut(smileP);
    const pulse = 1 + 0.08 * Math.sin(t * 3.4);
    return {
      pose: { ...REST, y: Math.sin(t * 1.3) * 0.012, roll: Math.sin(t * 0.8) * 1.6 },
      expression: 'happy',
      exact: true,
      joy,
      joyPath: path,
      pill: bars,
      pillH: 1 - 0.4 * near * bars, // the closer the cursor, the shorter the bars (down to 60% of their height right on the ghost)
      pupil: PILL_EYES ? 0 : (barsOn ? 0.3 * pulse : 0),
      eyeLift: 0.04 * bars * (1 - joy) + 0.006 * joy, // the eyes rise a little while curious
    };
  };
  /** Take over from a behavior that left the eyes as smile arcs (Poke): start as if already smiling, so the eyes carry on from the arcs and open back out (or stay) as the cursor says, never via normal rings. */
  return Object.assign(behavior, { prime() { happyOn = true; barsOn = false; smileP = 1; barsP = 0; path = 1; fromBars = false; onBody = HOLD + 1; } });
};

