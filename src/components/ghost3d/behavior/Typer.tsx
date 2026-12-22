import { useEffect, useRef, useState } from 'react';

/** the line of text under the ghost, typed out one character at a time (human-ish timing, blinking caret). When `text` changes it backspaces the old line away, then types the new one. */
export function Typer({ text, dots, left, top, size = 32, speed = 1 }: { text: string; dots?: boolean; left: number; top: number; size?: number; speed?: number }) {
  const [shown, setShown] = useState<string[]>([]);
  const [d, setD] = useState(0);
  const cur = useRef<string[]>([]);
  useEffect(() => {
    const want = Array.from(text);
    let t = 0;
    const tick = () => {
      let common = 0; while (common < cur.current.length && common < want.length && cur.current[common] === want[common]) common++;
      if (cur.current.length > common) { cur.current = cur.current.slice(0, -1); setShown(cur.current); t = window.setTimeout(tick, 34 / speed); }
      else if (cur.current.length < want.length) { cur.current = want.slice(0, cur.current.length + 1); setShown(cur.current); t = window.setTimeout(tick, (55 + Math.random() * 45) / speed); }
    };
    t = window.setTimeout(tick, 80 / speed);
    return () => clearTimeout(t);
  }, [text, speed]);
  // once the line is typed, the trailing dots keep cycling (. .. ...) for as long as it is still loading
  const typed = shown.length === Array.from(text).length && shown.length > 0;
  useEffect(() => {
    if (!dots || !typed) { setD(0); return; }
    setD(1); const i = window.setInterval(() => setD((x) => (x % 3) + 1), 380);
    return () => clearInterval(i);
  }, [dots, typed]);
  if (!shown.length && !text) return null;
  return (
    <div style={{ position: 'fixed', left, top, transform: 'translateX(-50%)', zIndex: 2147483000, pointerEvents: 'none', font: `700 ${size}px/1.2 "Google Sans", var(--font-sans, system-ui), sans-serif`, color: '#fff', whiteSpace: 'pre', textAlign: 'center' }}>
      {shown.join('')}{'.'.repeat(d)}<span style={{ display: 'inline-block', width: 3, height: '0.85em', marginLeft: 4, background: '#fff', verticalAlign: '-0.08em', animation: 'ghostCaret .7s steps(1) infinite' }} />
      <style>{'@keyframes ghostCaret{50%{opacity:0}}'}</style>
    </div>
  );
}
