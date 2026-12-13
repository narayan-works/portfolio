import { REST, type Behavior } from './GhostStage';

/**
 * 3. Sleep: the eyes are minus signs, the ghost stops watching the cursor, and "z z z" drifts off its top right.
 * The stage eases the eyes shut and the zzz in, so switching in and out is smooth.
 */
export const sleep: Behavior = (t) => ({
  pose: { ...REST, y: Math.sin(t * 0.9) * 0.008, scale: 1 + Math.sin(t * 0.9) * 0.01 }, // a slow breath
  expression: 'happy',
  joy: 1, joyArch: 0, // closed and flat: a minus sign
  follow: false,
  zzz: 1,
});
