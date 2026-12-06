// Life counter: accessory, local to this device, never synchronised, never decides anything.
import { useEffect, useRef, useState } from 'react';
import { Counter, woundState, woundLevel, recentDelta, Wound } from '../domain/life';
import { nameOf } from '../domain/profiles';
import { WOUNDS } from './photos';

const RESET_HOLD_MS = 900;
const STATES: Wound[] = ['normal', 'ferido', 'muito_ferido'];
const LABEL: Record<Wound, string> = { normal: 'STABLE', ferido: 'WOUNDED', muito_ferido: 'CRITICAL' };
export type LifeOp =
  | { type: 'lifeAdjust'; side: 0 | 1; delta: number } | { type: 'lifeSet'; side: 0 | 1; value: number }
  | { type: 'lifeUndo' } | { type: 'lifeReset' } | { type: 'closeCounter' };

function Keypad({ initial, onOk, onCancel }: { initial: number; onOk: (v: number) => void; onCancel: () => void }) {
  const [v, setV] = useState(String(initial));
  const key = (k: string) => setV((f) => {
    if (k === '±') return f.startsWith('-') ? f.slice(1) : f === '0' ? f : `-${f}`;
    if (k === '⌫') return f.length <= 1 || (f.length === 2 && f.startsWith('-')) ? '0' : f.slice(0, -1);
    const n = f === '0' ? k : f === '-0' ? `-${k}` : f + k;
    return n.replace('-', '').length > 3 ? f : n;
  });
  const num = Number(v), ok = Number.isFinite(num) && num >= -99 && num <= 999;
  return (
    <div className="lc-keypad" role="dialog" aria-label="Set life total">
      <div className="lc-kp-val mono">{v}</div>
      <div className="lc-kp-grid">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '±', '0', '⌫'].map((k) => (
          <button key={k} className="lc-kp-key mono" onClick={() => key(k)} aria-label={k === '⌫' ? 'Delete' : k === '±' ? 'Toggle sign' : k}>{k}</button>
        ))}
      </div>
      <div className="lc-kp-actions">
        <button className="btn ghost" onClick={onCancel}>Cancel</button>
        <button className="btn solid" disabled={!ok} onClick={() => onOk(num)}>Set</button>
      </div>
    </div>
  );
}
function WoundAvatar({ id, life }: { id: string; life: number }) {
  const w = woundState(life), set = WOUNDS[id];
  return (
    <div className={`lc-av w${woundLevel(w)}`}>
      {set ? STATES.map((s) => <img key={s} src={set[s] ?? set.normal} alt="" className={s === w ? 'on' : ''} />)
        : <div className="ghostglyph" style={{ fontSize: 36 }}>?</div>}
      <span className="lc-vig" />
    </div>
  );
}
function Half({ side, id, life, delta, flipped, d }: { side: 0 | 1; id: string; life: number; delta: number | null; flipped: boolean; d: (o: LifeOp) => void }) {
  const [kp, setKp] = useState(false);
  const adj = (n: number) => d({ type: 'lifeAdjust', side, delta: n });
  const w = woundState(life);
  return (
    <section className={`lc-half ${flipped ? 'flip' : ''}`} aria-label={`${nameOf(id)} life`}>
      <div className="lc-who">
        <WoundAvatar id={id} life={life} />
        <div><b>{nameOf(id)}</b><small className={`mono w${woundLevel(w)}`}>{LABEL[w]}</small></div>
      </div>
      {kp ? <Keypad initial={life} onCancel={() => setKp(false)} onOk={(v) => { d({ type: 'lifeSet', side, value: v }); setKp(false); }} /> : (
        <>
          <button className={`lc-total mono ${life <= 0 ? 'dead' : ''}`} onClick={() => setKp(true)} aria-label={`${life} life. Tap to type a value`}>
            {life}{delta !== null && <span className={`lc-delta ${delta > 0 ? 'up' : 'down'}`}>{delta > 0 ? `+${delta}` : delta}</span>}
          </button>
          <div className="lc-steps">
            <button className="lc-step mono" onClick={() => adj(-5)} aria-label="Minus 5">{'−5'}</button>
            <button className="lc-step mono" onClick={() => adj(-1)} aria-label="Minus 1">{'−1'}</button>
            <button className="lc-step mono" onClick={() => adj(1)} aria-label="Plus 1">+1</button>
            <button className="lc-step mono" onClick={() => adj(5)} aria-label="Plus 5">+5</button>
          </div>
        </>
      )}
    </section>
  );
}
export function LifeCounter({ counter, top, bottom, now, d }: { counter: Counter; top: string; bottom: string; now: number; d: (o: LifeOp) => void }) {
  const [fill, setFill] = useState(0);
  const timer = useRef<number | null>(null);
  const stop = () => { if (timer.current) window.clearInterval(timer.current); timer.current = null; setFill(0); };
  const start = () => {
    stop(); const t0 = Date.now();
    timer.current = window.setInterval(() => {
      const p = Math.min(100, ((Date.now() - t0) / RESET_HOLD_MS) * 100);
      setFill(p); if (p >= 100) { stop(); d({ type: 'lifeReset' }); }
    }, 30);
  };
  useEffect(() => stop, []);
  return (
    <div className="lc" role="region" aria-label="Life counter">
      <Half side={1} id={top} life={counter.life[1]} delta={recentDelta(counter, 1, now)} flipped d={d} />
      <div className="lc-bar">
        <button className="lc-bar-btn mono" onClick={() => d({ type: 'closeCounter' })} aria-label="Close life counter">{'✕ CLOSE'}</button>
        <button className="lc-bar-btn mono" disabled={!counter.history.length} onClick={() => d({ type: 'lifeUndo' })}>{'↶ UNDO'}</button>
        <button className="lc-bar-btn lc-reset mono" onPointerDown={start} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop}
          onContextMenu={(e) => e.preventDefault()} onClick={(e) => { if (e.detail === 0) d({ type: 'lifeReset' }); }} aria-label="Hold to reset both players to 20">
          <span className="lc-reset-fill" style={{ width: `${fill}%` }} /><span>{'HOLD · RESET'}</span>
        </button>
      </div>
      <Half side={0} id={bottom} life={counter.life[0]} delta={recentDelta(counter, 0, now)} flipped={false} d={d} />
    </div>
  );
}
