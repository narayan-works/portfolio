// Sound for the home greeting PROTOTYPE (/avatar/home-greeting): three synthesized versions of the intro, one call per phase.
// Raw Web Audio (no files): the spin's sound is a loop that lasts as long as the page takes to load, then is released.
export type SoundPack = 'off' | 'mix' | 'creature' | 'musicbox' | 'lofi';
export const PACKS: { id: SoundPack; label: string }[] = [
  { id: 'off', label: 'no sound' }, { id: 'mix', label: 'A + B mix' }, { id: 'creature', label: 'A · creature' }, { id: 'musicbox', label: 'B · music box' }, { id: 'lofi', label: 'C · lo-fi' },
];
export type Phase = 'sleep' | 'wake' | 'spin' | 'hello' | 'fly' | 'land';

type Tone = { at?: number; dur: number; from: number; to?: number; gain: number; type?: OscillatorType; attack?: number; cutoff?: number };
const FULL_SPEED = 330;   // degrees per second of the intro's spin at full speed (SPIN in loading.ts)
const SPIN_GAIN = 0.06;   // how loud the spinning air is at full speed

type Noise = { at?: number; dur: number; from: number; to?: number; gain: number; attack?: number; q?: number };

export const createIntroSound = () => {
  let ctx: AudioContext | null = null, out: GainNode | null = null, pack: SoundPack = 'off';
  let release: (() => void) | null = null;   // ends a timed spin loop
  let voice: ReturnType<typeof spinVoice> | null = null;   // the spin that follows the rotation

  const tone = ({ at = 0, dur, from, to, gain, type = 'sine', attack = 0.01, cutoff }: Tone) => {
    const c = ctx!, t = c.currentTime + at, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(from, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let head: AudioNode = o;
    if (cutoff) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cutoff; o.connect(f); head = f; }
    head.connect(g).connect(out!); o.start(t); o.stop(t + dur + 0.05);
  };
  const noiseSource = (seconds: number) => {
    const c = ctx!, b = c.createBuffer(1, Math.ceil(c.sampleRate * seconds), c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const s = c.createBufferSource(); s.buffer = b; return s;
  };
  const noise = ({ at = 0, dur, from, to, gain, attack = 0.02, q = 1 }: Noise) => {
    const c = ctx!, t = c.currentTime + at, s = noiseSource(dur + 0.1), f = c.createBiquadFilter(), g = c.createGain();
    f.type = 'bandpass'; f.Q.value = q; f.frequency.setValueAtTime(from, t);
    if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(out!); s.start(t); s.stop(t + dur + 0.05);
  };
  /** a struck metal tine: the note, plus a quieter high partial that dies sooner */
  const bell = (freq: number, at = 0, gain = 0.12) => { tone({ at, from: freq, dur: 1.1, gain, attack: 0.004 }); tone({ at, from: freq * 3.01, dur: 0.35, gain: gain * 0.25, attack: 0.002 }); };
  const chord = (freqs: number[], at: number, dur: number, gain: number, cutoff: number) => freqs.forEach((f) => tone({ at, from: f, dur, gain, type: 'triangle', attack: 0.08, cutoff }));

  /** repeats `step` every `every` seconds until released; returns the release */
  const loop = (every: number, step: (i: number) => void) => {
    let i = 0; step(i++);
    const id = window.setInterval(() => step(i++), every * 1000);
    return () => clearInterval(id);
  };
  /** the spin's voice, driven by the ghost's real rotation: air that swells and falls with its speed, one sweep per turn, and (in the mix) a note every
   *  sixth of a turn, so the notes spread out as it slows. Nothing here runs on its own timer: when the ghost stops turning, it is silent. */
  const spinVoice = (twinkle: boolean) => {
    const c = ctx!, s = noiseSource(2), f = c.createBiquadFilter(), g = c.createGain();
    s.loop = true; f.type = 'bandpass'; f.Q.value = 1.2; f.frequency.value = 250; g.gain.value = 0;
    s.connect(f).connect(g).connect(out!); s.start();
    const notes = [1046.5, 1318.5, 1568, 1760, 1568, 1318.5];
    let travelled = 0, i = 0;
    return {
      turn(deg: number, speed: number, yaw: number) {
        const n = c.currentTime, k = Math.min(1, speed / FULL_SPEED);
        g.gain.cancelScheduledValues(n); g.gain.setTargetAtTime(SPIN_GAIN * k, n, 0.15);   // in step with the speed: it dies away as the spin does
        g.gain.setTargetAtTime(0, n + 0.25, 0.3);   // if the frames stop coming (a hidden tab), it fades by itself
        f.frequency.setTargetAtTime(250 + 500 * k + 180 * k * Math.sin((yaw * Math.PI) / 180), n, 0.04);
        travelled += deg;
        if (twinkle && travelled >= 60) { travelled %= 60; bell(notes[i++ % notes.length], 0, 0.006 + 0.01 * k); }
      },
      end() { const n = c.currentTime; g.gain.cancelScheduledValues(n); g.gain.setTargetAtTime(0, n, 0.35); s.stop(n + 2); },
    };
  };

  const scores: Record<Exclude<SoundPack, 'off' | 'mix'>, Partial<Record<Phase, () => void>>> = {
    creature: {
      sleep: () => { noise({ at: 0.15, dur: 0.8, from: 300, to: 520, gain: 0.1, attack: 0.4, q: 3 }); noise({ at: 1.05, dur: 0.65, from: 480, to: 240, gain: 0.07, attack: 0.2, q: 3 }); },
      wake: () => { tone({ from: 330, to: 620, dur: 0.22, gain: 0.14, type: 'triangle', attack: 0.04 }); tone({ at: 0.2, from: 620, to: 440, dur: 0.25, gain: 0.1, type: 'triangle' }); },
      spin: () => { voice = spinVoice(false); },
      // "hi!" lands with the wave, 0.7s into the greeting; the two giggle blips follow the hand
      hello: () => { tone({ at: 0.55, from: 520, to: 660, dur: 0.14, gain: 0.16, type: 'triangle' }); tone({ at: 0.74, from: 700, to: 1040, dur: 0.24, gain: 0.16, type: 'triangle' }); bell(1568, 1.0, 0.04); bell(2093, 1.1, 0.03); },
      fly: () => { tone({ from: 900, to: 320, dur: 0.8, gain: 0.07, attack: 0.15 }); noise({ dur: 0.9, from: 1400, to: 300, gain: 0.06, attack: 0.25 }); },
      land: () => { tone({ from: 880, to: 1320, dur: 0.09, gain: 0.14 }); bell(1760, 0.06, 0.07); },
    },
    musicbox: {
      sleep: () => { bell(523.25, 0.2, 0.07); bell(659.25, 0.95, 0.06); },
      wake: () => [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => bell(f, i * 0.11, 0.09)),
      spin: () => { const notes = [1046.5, 1318.5, 1568, 1760, 1568, 1318.5]; release = loop(0.14, (i) => bell(notes[i % notes.length], 0, 0.05)); },
      hello: () => { [1318.5, 1568, 2093].forEach((f, i) => bell(f, 0.6 + i * 0.16, 0.09)); [523.25, 659.25, 783.99].forEach((f) => bell(f, 0.92, 0.06)); },
      fly: () => [1760, 1568, 1318.5, 1046.5].forEach((f, i) => bell(f, i * 0.18, 0.05)),
      land: () => bell(2093, 0, 0.13),
    },
    lofi: {
      sleep: () => chord([174.61, 220, 261.63, 329.63], 0, 1.9, 0.06, 500),
      wake: () => chord([196, 246.94, 293.66, 369.99], 0, 0.9, 0.07, 1400),
      spin: () => {
        const bass = [65.41, 65.41, 82.41, 98];
        release = loop(0.33, (i) => {
          if (i % 2 === 0) tone({ from: 140, to: 45, dur: 0.18, gain: 0.3 }); else noise({ dur: 0.1, from: 1800, gain: 0.09, attack: 0.004 });
          noise({ at: 0.165, dur: 0.04, from: 7000, gain: 0.035, attack: 0.003, q: 2 });
          tone({ from: bass[i % bass.length] * 2, dur: 0.3, gain: 0.09, type: 'triangle', cutoff: 600 });
        });
      },
      hello: () => { [[659.25, 0.5], [783.99, 0.68], [987.77, 0.86]].forEach(([f, at]) => tone({ at, from: f, dur: 0.4, gain: 0.1, type: 'triangle', cutoff: 2200 })); chord([261.63, 329.63, 392, 493.88], 0.86, 1.6, 0.05, 1600); },
      fly: () => noise({ dur: 0.9, from: 3000, to: 300, gain: 0.04, attack: 0.3 }),
      land: () => { tone({ from: 130.81, dur: 0.8, gain: 0.16, type: 'triangle', cutoff: 500 }); bell(1046.5, 0, 0.05); },
    },
  };

  // the mix: the creature is the voice, the music box sits quietly underneath it
  const { creature, musicbox } = scores;
  const mix: Record<Phase, () => void> = {
    sleep: () => { creature.sleep!(); bell(523.25, 0.2, 0.035); bell(659.25, 1.05, 0.03); },
    wake: () => { creature.wake!(); [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => bell(f, 0.1 + i * 0.1, 0.045)); },
    spin: () => { voice = spinVoice(true); },
    hello: () => { creature.hello!(); [523.25, 659.25, 783.99].forEach((f) => bell(f, 0.74, 0.05)); },
    fly: () => { creature.fly!(); [1760, 1568, 1318.5, 1046.5].forEach((f, i) => bell(f, i * 0.18, 0.025)); },
    land: () => { creature.land!(); musicbox.land!(); },
  };

  /** `fade`: seconds to die away. A timed loop keeps playing underneath while it does, so it gets quieter instead of just ending */
  const stop = (fade = 0.1) => {
    const end = release, spin = voice, o = out; release = null; voice = null; out = null;
    spin?.end();
    if (!o || !ctx) { end?.(); return; }
    const n = ctx.currentTime;
    o.gain.setValueAtTime(1, n); o.gain.linearRampToValueAtTime(0, n + fade);
    setTimeout(() => { end?.(); o.disconnect(); }, fade * 1000 + 50);
  };
  return {
    /** call from a click or key: browsers only allow sound after one */
    unlock() { ctx ??= new AudioContext(); void ctx.resume(); },
    /** silences the run before and starts a new one with this version */
    begin(next: SoundPack) {
      stop(); pack = next;
      if (ctx && next !== 'off') { out = ctx.createGain(); out.connect(ctx.destination); }
    },
    cue(phase: Phase) {
      if (!ctx || !out || pack === 'off') return;   // (only true after a click; a context still resuming plays these as soon as it has)
      if (phase === 'hello' || phase === 'spin') { release?.(); release = null; }   // (the rotation-driven voice carries on: the ghost is still turning at 'hello')
      (pack === 'mix' ? mix : scores[pack])[phase]?.();
    },
    /** call every frame the ghost turns: degrees since the last frame, degrees per second, and where it faces */
    turn(deg: number, speed: number, yaw: number) { voice?.turn(deg, speed, yaw); },
    stop,
  };
};
