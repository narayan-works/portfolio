import { REST, type Behavior } from './GhostStage';

// the ring is a wide band, as tall as the eyes. To go back to the thin ring: BAND = false (the eye line goes back to 1.9x thick).
const BAND = true;

const SPIN = 330;     // degrees per second once it is up to speed
const RAMP = 0.6;     // seconds to spin up
  // seconds (time constant) for the spin to wind down after Stop
const DIZZY = 0.9;    // seconds the spirals hold once it is facing front
const SETTLE = 1.0;   // seconds over which dizzy eases back to idle

const smooth = (x: number) => { const c = Math.max(0, Math.min(1, x)); return c * c * (3 - 2 * c); };
const ease = (t: number, a: number, b: number) => smooth((t - a) / (b - a)); // smoothstep from time a to b

/**
 * 4. Loading: the ghost crouches a little, then spins up and keeps spinning in the middle. The face's eyes give way to a light band that runs round the whole body at eye height; the eyes sit on it as pills. The cloth blows out in the wind of the spin.
 * Runs until Stop. Then: the spin winds down, the band runs back into the face, the eyes go dizzy (rings with pupils wheeling round, a woozy wobble), and it all eases back to idle. Start spins it up again.
 * One instance, so its state keeps its memory from frame to frame. `start()` / `stop()` are for the preview's button.
 */
export const createLoading = (spinSpeed = SPIN) => {
  let running = true, tStart = 0, tStop = 0, lastT = 0;
  let tFront = -1, rot = 0, yaw = 0, speed = 0, sweep = 0, grow = 0, thin = 0, wind = 0, cmd: 'start' | 'stop' | 'coast' | null = null;
  let coastYaw = 0, coastSpeed = 0;   // coast(): where it was let go, and how fast / which way round (deg per second, signed)
  let yaw0 = 0, rem = 0, T = 1, v0 = 0; // the stop: the spin carries on the same way round to the front-facing angle it started from
  const behavior: Behavior = (t) => {
    if (t < lastT) { running = true; tStart = 0; if (cmd !== 'coast') cmd = null; } // the behavior was re-selected: its clock restarted
    const dt = Math.max(0, Math.min(0.1, t - lastT)); lastT = t;
    if (cmd === 'start' && !running) { running = true; tStart = t; tFront = -1; }
    if (cmd === 'stop' && running) {
      running = false; tStop = t; tFront = -1;
      // keep going the same way: the next front-facing angle ahead, far enough to slow down smoothly (starts at today's speed, eases out to nothing)
      v0 = Math.max(speed, 120); yaw0 = yaw; rem = Math.ceil((yaw + v0 * 0.35) / 360) * 360 - yaw; T = (2 * rem) / v0;
    }
    if (cmd === 'coast') {
      // let go mid-spin: carry on the same way round from that angle, slow down to the front-facing angle ahead, then go dizzy (the stop below, from a spin that did not come from Start)
      running = false; tStop = t; tFront = -1; sweep = 0; grow = 0; thin = 0; wind = 0;
      yaw = coastYaw; const d = coastSpeed < 0 ? -1 : 1; v0 = Math.max(Math.abs(coastSpeed), 120); yaw0 = yaw; speed = v0;
      rem = d > 0 ? Math.ceil((yaw + v0 * 0.35) / 360) * 360 - yaw : Math.floor((yaw - v0 * 0.35) / 360) * 360 - yaw;
      T = (2 * Math.abs(rem)) / v0;
    }
    cmd = null;

    let pose = REST, joy = 1, joyThick = 1.9, spiral = 0, belt = 0, beltThick = 1.9;
    if (running) {
      const tr = t - tStart;
      speed = spinSpeed * Math.min(1, (tr / RAMP) * (tr / RAMP));
      sweep = ease(tr, 0.25, 1.0); grow = ease(tr, 0.25, 0.9); thin = ease(tr, 0.5, 0.9); wind = ease(tr, 0.2, 1.2);
      const crouch = tr < 0.35 ? Math.sin((tr / 0.35) * Math.PI) * 0.05 : 0; // a small squat before it goes
      pose = { ...REST, y: Math.sin(t * 2.2) * 0.01 + crouch * 0.4, scale: 1 - crouch };
      joy = ease(tr, 0, 0.3);
      joyThick = BAND ? 1.9 - 1.87 * thin : 1.9;
      belt = sweep; beltThick = BAND ? 1.9 + 5.7 * grow : 1.9;
      yaw += speed * dt;
    } else {
      const ts = t - tStop, u = Math.min(1, ts / T);
      yaw = yaw0 + rem * (1 - (1 - u) * (1 - u));   // slows to a stop exactly on the front-facing angle
      speed = v0 * (1 - u);
      if (tFront < 0 && u >= 1) tFront = t;
      const e = ease(ts, 0, 0.7);                   // the band runs back into the face
      belt = sweep * (1 - e); beltThick = BAND ? 1.9 + 5.7 * grow * (1 - e) : 1.9;
      joyThick = 1.9; joy = 1 - ease(ts, 0.05, 0.3); // the line the eyes were opens straight back out into rings...
      wind = wind * Math.exp(-dt / 0.7);              // the cloth settles from the wind back to its normal flow
      // ... and they wind into dizzy spirals as the spin slows, hold a moment once it is facing front, then unwind to normal eyes
      const td = tFront < 0 ? 0 : t - tFront;
      const dz = tFront < 0 ? 1 : 1 - ease(td, DIZZY, DIZZY + SETTLE), on = ease(ts, 0.2, 0.7);
      spiral = dz * on; rot += dt * 3 * (0.3 + 0.7 * dz); // a gentle turn that slows as it settles
      pose = { ...REST, y: Math.sin(t * 1.3) * 0.012, roll: Math.sin(t * 0.8) * 1.6 }; // the head stays calm: just the idle float
    }
    return {
      pose, expression: 'happy', follow: false, exact: true,
      yaw: ((yaw % 360) + 360) % 360,
      wind,
      joy, joyArch: 0, joyBridge: joy, joyThick, // band: the eyes shrink to nothing (the band takes their place). Thin ring: they become one thicker line
      beltThick, belt, beltBand: BAND,
      spiral, spiralRot: rot,
    };
  };
  return {
    behavior,
    start() { cmd = 'start'; },
    stop() { cmd = 'stop'; },
    /** let go of a spin you were driving yourself: keep turning the same way from `yaw` (degrees) at `speed` (deg/s, negative = the other way round), wind down to the front, then dizzy */
    coast(yaw: number, speed: number) { coastYaw = yaw; coastSpeed = speed; cmd = 'coast'; },
    /** true from Start until Stop */
    get running() { return running; },
    /** true once, after Stop, the spin has wound down and the ghost faces the front (the dizzy eyes are then showing) */
    get facing() { return !running && tFront >= 0; },
  };
};
