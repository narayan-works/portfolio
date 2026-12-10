import { useEffect, useRef, useState } from 'react';
import Ghost3D, { type Expression } from './Ghost3D';

type Backdrop = 'green' | 'dark' | 'transparent';
const OVERLAY: Record<Expression, string> = {
  happy: '/logos/happy%201.png',
  sad: '/logos/sad%201.png',
  dead: '/logos/dead%201.png',
};
const GREEN = '#38bb39'; // sampled from /logos/happy.png

const mono = "'Geist Mono', ui-monospace, SFMono-Regular, Menlo, monospace";

function Btn({ active, onClick, children }: { active?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      style={{
        font: `500 12px ${mono}`,
        padding: '7px 12px',
        borderRadius: 8,
        border: `1px solid ${active ? '#364CE4' : '#2a2a2a'}`,
        background: active ? '#364CE4' : '#141414',
        color: '#e8eae2',
        cursor: 'pointer',
      }}
    >
      {children}
    </button>
  );
}

export default function GhostAvatarPage() {
  const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
  const [expression, setExpression] = useState<Expression>((['happy', 'sad', 'dead'].includes(params.get('e') || '') ? params.get('e') : 'happy') as Expression);
  const [backdrop, setBackdrop] = useState<Backdrop>((['green', 'dark', 'transparent'].includes(params.get('bg') || '') ? params.get('bg') : 'green') as Backdrop);
  const [motion, setMotion] = useState(params.get('motion') !== '0');
  const [overlay, setOverlay] = useState(params.get('overlay') === '1');
  const [resetKey, setResetKey] = useState(0);
  const [size, setSize] = useState(435);
  const pointer = useRef({ x: 0, y: 0 });
  const stage = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const fit = () => setSize(Math.round(Math.max(240, Math.min(window.innerWidth - 32, window.innerHeight - 170, 760))));
    fit();
    window.addEventListener('resize', fit);
    const move = (ev: PointerEvent) => {
      const r = stage.current?.getBoundingClientRect();
      if (!r) return;
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      pointer.current.x = Math.max(-1, Math.min(1, (ev.clientX - cx) / (window.innerWidth * 0.35)));
      pointer.current.y = Math.max(-1, Math.min(1, -(ev.clientY - cy) / (window.innerHeight * 0.35)));
    };
    window.addEventListener('pointermove', move);
    const key = (ev: KeyboardEvent) => {
      if (ev.key === '1') setExpression('happy');
      if (ev.key === '2') setExpression('sad');
      if (ev.key === '3') setExpression('dead');
    };
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('resize', fit);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('keydown', key);
    };
  }, []);

  const k = size / 435; // 1 logo-pixel in screen px
  const pageBg = backdrop === 'dark' ? '#0a0a0a' : '#0a0a0a';
  return (
    <div style={{ minHeight: '100vh', background: pageBg, color: '#e8eae2', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 20, padding: 16 }}>
      <div
        ref={stage}
        style={{
          position: 'relative',
          width: size,
          height: size,
          borderRadius: backdrop === 'green' ? '50%' : 0,
          background:
            backdrop === 'green'
              ? GREEN
              : backdrop === 'transparent'
              ? 'repeating-conic-gradient(#1a1a1a 0% 25%, #121212 0% 50%) 50% / 24px 24px'
              : '#0a0a0a',
        }}
      >
        {/* soft offset drop shadow, measured from the logo PNG (≈ +14px,+11px, ~9px sigma at 435px) */}
        <div style={{ position: 'absolute', inset: 0, filter: `drop-shadow(${14 * k}px ${11 * k}px ${18 * k}px rgba(0,0,0,0.72))`, cursor: 'grab' }}>
          <Ghost3D expression={expression} motion={motion} resetKey={resetKey} pointer={pointer} />
        </div>
        {overlay && (
          <img src={OVERLAY[expression]} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0.5, pointerEvents: 'none', mixBlendMode: 'difference' }} />
        )}
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'center', maxWidth: 760 }}>
        {(['happy', 'sad', 'dead'] as Expression[]).map((e, i) => (
          <Btn key={e} active={expression === e} onClick={() => setExpression(e)}>
            {i + 1} · {e}
          </Btn>
        ))}
        <span style={{ width: 12 }} />
        {(['green', 'dark', 'transparent'] as Backdrop[]).map((b) => (
          <Btn key={b} active={backdrop === b} onClick={() => setBackdrop(b)}>
            {b === 'green' ? 'green circle' : b === 'dark' ? 'dark #0a0a0a' : 'transparent'}
          </Btn>
        ))}
        <span style={{ width: 12 }} />
        <Btn active={motion} onClick={() => setMotion((m) => !m)}>motion {motion ? 'on' : 'off'}</Btn>
        <Btn active={overlay} onClick={() => setOverlay((o) => !o)}>diff vs PNG</Btn>
        <Btn onClick={() => setResetKey((n) => n + 1)}>reset view</Btn>
      </div>
      <div style={{ font: `400 11px ${mono}`, color: '#7d7f78', textAlign: 'center' }}>
        /avatar · debug · drag = orbit, scroll = zoom, move cursor = ghost looks at you · keys 1/2/3 = happy/sad/dead · "diff vs PNG" overlays the original logo (black = identical)
      </div>
    </div>
  );
}
