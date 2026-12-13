/** Dev page for building the behaviors one at a time. Not part of the site. Buttons switch between expressions. */
import { useRef, useState } from 'react';
import GhostStage, { type Behavior } from './GhostStage';
import { curious } from './curious';
import { sleep } from './sleep';
import { createLoading } from './loading';
import { createPoke } from './poke';
import { createHappy } from './happy';
import { sad } from './sad';
import { createGreeting } from './greeting';
import { createNod } from './nod';
import { createNo } from './no';
import ScopeViews from './ScopeViews';
import type { Live } from '../lab/ClothLab';

// one instance, so its smoothing keeps its memory from frame to frame
const reactive = curious();
const loader = createLoading();
const poker = createPoke();
const happier = createHappy();
const greeter = createGreeting();
const nodder = createNod();
const noer = createNo();

/** every expression in the PRD, in order. A behavior appears here once it is built; the rest stay greyed out. */
const EXPRESSIONS: { name: string; behavior?: Behavior }[] = [
  { name: 'Idle', behavior: reactive }, // idle, and curious takes over when the cursor comes near
  { name: 'Curious', behavior: reactive }, // eyes are normal beyond the trigger radius
  { name: 'Sleep', behavior: sleep },
  { name: 'Loading', behavior: loader.behavior },
  { name: 'Poke', behavior: poker.behavior },
  { name: 'Happy', behavior: happier.behavior },
  { name: 'Sad', behavior: sad },
  { name: 'Greeting', behavior: greeter.behavior },
  { name: 'Nod', behavior: nodder.behavior },
  { name: 'No', behavior: noer.behavior }, // the nod's twin: the head turns sideways
  { name: "Don't go", behavior: noer.behavior }, // the same head shake as No
];

export default function Preview() {
  const [name, setName] = useState('Idle');
  const [spinning, setSpinning] = useState(true); // Loading: running or stopped
  const back = useRef('Idle');
  // Happy: plays once (the smile arcs), then returns to what was playing. Loading and Poke outrank it.
  const happy = () => {
    if (name === 'Loading' || name === 'Poke') return;
    if (name !== 'Happy') back.current = name;
    happier.play(); setName('Happy');
  };
  happier.onDone = () => setName(back.current);
  // Greeting: plays once, then returns to what was playing. Loading and Poke outrank it.
  const greet = () => {
    if (name === 'Loading' || name === 'Poke') return;
    if (name !== 'Greeting') back.current = name;
    greeter.play(); setName('Greeting');
  };
  greeter.onDone = () => setName(back.current);
  poker.onDone = () => { if (back.current === 'Idle' || back.current === 'Curious') reactive.prime(); setName(back.current); }; // the poke hands back once its arcs have opened (not before: it holds them while the cursor is on the ghost)
  // click the ghost (or press Poke): it plays once, then returns to whatever was playing
  const poke = () => {
    if (name === 'Loading') return; // Loading outranks Poke
    if (name !== 'Poke') back.current = name;
    poker.play(); setName('Poke');
  };
  const base = EXPRESSIONS.find((e) => e.name === name)?.behavior ?? EXPRESSIONS[0].behavior!;
  const current = base;
  const [live, setLive] = useState<React.MutableRefObject<Live> | null>(null); // the ghost's live cloth data, for the side and x-ray views
  // something to drag, and a tall page to scroll, to test the eye behaviors
  const [chip, setChip] = useState({ x: 140, y: 140 });
  const grab = useRef<{ dx: number; dy: number } | null>(null);
  return (
    <div style={{ height: '300vh', background: 'linear-gradient(#0a0a0a, #14151c 50%, #0a0a0a)', color: '#8a8d85', font: '12px ui-monospace, Menlo, monospace' }}>
      <div onPointerMove={(e) => { if (grab.current) setChip({ x: e.clientX - grab.current.dx, y: e.clientY - grab.current.dy }); }} onPointerUp={() => { grab.current = null; }}
        style={{ position: 'fixed', left: chip.x, top: chip.y, width: 90, height: 56, borderRadius: 10, background: '#364CE4', color: '#fff', display: 'grid', placeItems: 'center', cursor: 'grab', touchAction: 'none', userSelect: 'none', zIndex: 5 }}
        onPointerDown={(e) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); grab.current = { dx: e.clientX - chip.x, dy: e.clientY - chip.y }; }}>drag me</div>
      <div style={{ position: 'sticky', top: 0, height: '100vh', display: 'grid', placeItems: 'center', pointerEvents: 'none' }}>
      <div style={{ textAlign: 'center', pointerEvents: 'auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div onPointerDown={poke} style={{ cursor: 'pointer' }}><GhostStage behavior={current} onLive={setLive} /></div>
          {live && <ScopeViews live={live} />}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, justifyContent: 'center', maxWidth: 520, marginTop: 14 }}>
          {EXPRESSIONS.map((e) => {
            const on = e.name === name, built = !!e.behavior;
            return (
              <button key={e.name} disabled={!built} onClick={() => { if (e.name === 'Poke') { poke(); return; } if (e.name === 'Happy') { happy(); return; } if (e.name === 'Greeting') { greet(); return; } setName(e.name); if (e.name === 'Loading') setSpinning(true); }}
                style={{ font: '500 12px ui-monospace, Menlo, monospace', padding: '6px 12px', borderRadius: 6, border: `1px solid ${on ? '#364CE4' : '#2a2a2a'}`, background: on ? '#364CE4' : '#141414', color: built ? '#e8eae2' : '#4a4c47', cursor: built ? 'pointer' : 'not-allowed' }}>
                {e.name}
              </button>
            );
          })}
        </div>
        {name === 'Loading' && (
          <button onClick={() => { if (spinning) loader.stop(); else loader.start(); setSpinning(!spinning); }}
            style={{ font: '600 12px ui-monospace, Menlo, monospace', marginTop: 12, padding: '7px 18px', borderRadius: 6, border: '1px solid #364CE4', background: spinning ? '#141414' : '#364CE4', color: '#e8eae2', cursor: 'pointer' }}>
            {spinning ? 'Stop' : 'Start'}
          </button>
        )}
        <div style={{ marginTop: 10, color: '#5d6058' }}>scroll · drag the blue box · move the cursor towards the ghost (Curious) · click the ghost (Poke)</div>
      </div>
      </div>
    </div>
  );
}
