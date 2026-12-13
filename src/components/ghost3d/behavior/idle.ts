import { REST, type Behavior } from './GhostStage';

/** 1. Idle: a slow float and a tiny sway. The eyes blink on their own (that lives in the ghost itself). */
export const idle: Behavior = (t) => ({
  pose: { ...REST, y: Math.sin(t * 1.3) * 0.012, roll: Math.sin(t * 0.8) * 1.6 },
  expression: 'happy',
});
