import { REST, type Behavior } from './GhostStage';

const IN = 0.7;   // seconds to settle into sadness
const smooth = (x: number) => { const c = Math.max(0, Math.min(1, x)); return c * c * (3 - 2 * c); };

/**
 * 7. Sad: sadness with the eyes only. The ring eyes droop at the outer corners, shrink, thin their line and sink; they stop following the cursor and look down.
 * The head sinks a touch and now and then lets out a slow sigh (sinks a little further and comes back). A loop, until something moves it on
 * (the idle-sad and error moments loop it; a game over can play it for a few seconds and switch back).
 */
export const sad: Behavior = (t) => {
  const e = smooth(t / IN);
  const sigh = 0.5 - 0.5 * Math.cos(((t % 5) / 5) * Math.PI * 2); // a slow breath every 5s
  return {
    pose: { ...REST, y: Math.sin(t * 0.9) * 0.006 - 0.004 * e, roll: 0 },
    expression: 'happy', follow: false,
    eyeTilt: -24 * e,          // the outer corners droop, the inner ends leaning in towards each other
    eyeSize: 1 - 0.25 * e,     // smaller
    eyeWeight: 1 - 0.4 * e,    // a thinner line
    eyeLift: -0.04 * e,       // and low
    caption: '*sad noises*', captionAmt: e, // quiet text beside the head
    lift: -0.03 * e - 0.012 * sigh * e, // the head sinks, and sighs
  };
};
