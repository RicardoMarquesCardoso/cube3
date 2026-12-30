// Match console: the life counter of a running match. One phone per table is enough; a second phone
// (or the TV) that opens the same match sees the same totals live.
// Life totals live in their own server row (cube3_lives); games, the running score and the final
// confirmation live in the event. Taps are sent in small batches; what is shown = server + not-yet-sent taps.
import { useEffect, useMemo, useRef, useState } from 'react';
import { woundState, woundLevel, Wound } from '../domain/life';
import { nameOf } from '../domain/profiles';
import type { GameRec, Confirm, Score } from '../domain/league';
import type { Action } from '../shared/engine';
import * as net from '../client/net';
import { WOUNDS } from './photos';

const STATES: Wound[] = ['normal', 'ferido', 'muito_ferido'];
const LABEL: Record<Wound, string> = { normal: 'STABLE', ferido: 'WOUNDED', muito_ferido: 'CRITICAL' };
const FLUSH_MS = 400, MERGE_MS = 1500;

export interface ConsoleMatch {
  id: string; a: string; b: string; status: string; games?: GameRec[]; gameStartedAt?: number;
  conf?: Confirm; score?: Score; manual?: boolean; startedAt?: number;
}
const winsOf = (m: ConsoleMatch) => {
  const g = m.games ?? [];
  return { a: g.filter((x) => x.winner === m.a).length, b: g.filter((x) => x.winner === m.b).length };
};

// ───────── synced life hook ─────────
type Group = { side: 0 | 1; d?: number; set?: number; prev?: number; at: number };
function useSyncedLife(eventId: string, id: string, game: number, running: boolean) {
  const [srv, setSrv] = useState<net.LifeSnap | null>(null);
  const [, bump] = useState(0);
  const queue = useRef<net.LifeOp[]>([]), inflight = useRef<net.LifeOp[]>([]), held = useRef<net.LifeSnap | null>(null);
  /** a batch whose outcome is unknown: it is re-sent as it was, with the same id */
  const retry = useRef<{ bid: string; ops: net.LifeOp[] } | null>(null);
  const groups = useRef<Group[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const take = (s: net.LifeSnap) => setSrv((c) => (!c || s.version >= c.version ? s : c));

  useEffect(() => net.watchLife(eventId, id, (s) => { if (inflight.current.length) { if (!held.current || s.version > held.current.version) held.current = s; } else take(s); }), [eventId, id]);
  useEffect(() => { groups.current = []; queue.current = []; retry.current = null; bump((x) => x + 1); }, [game]);
  const flushRef = useRef<() => Promise<void>>(async () => {});
  flushRef.current = async () => {
    if (inflight.current.length || (!queue.current.length && !retry.current)) return;
    const batch = retry.current ?? { bid: net.batchId(), ops: queue.current.slice(0, 60) };
    if (!retry.current) queue.current = queue.current.slice(batch.ops.length);
    retry.current = null;
    inflight.current = batch.ops;
    const r = await net.sendLife(eventId, id, game, batch.ops, batch.bid);
    if (r.ok && r.life) { take({ row: r.life, version: r.lifeVersion ?? 0 }); setErr(null); }
    else if (r.error === 'LINK_DOWN' || r.error === 'BUSY_RETRY' || r.error === 'SERVER_ERROR') { retry.current = batch; setErr('OFFLINE — TAPS QUEUED'); }
    else setErr(r.error ?? 'ERROR');
    inflight.current = [];
    if (held.current) { take(held.current); held.current = null; }
    bump((x) => x + 1);
  };
  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(() => void flushRef.current(), FLUSH_MS);
    return () => window.clearInterval(t);
  }, [running]);
  /** sends every tap still waiting (used before closing a game, so the server sees the final totals) */
  const flushNow = async () => {
    for (let i = 0; i < 60 && inflight.current.length; i++) await new Promise((r) => setTimeout(r, 50));
    await flushRef.current();
  };

  const base: [number, number] = srv && srv.row.game === game ? [srv.row.life[0], srv.row.life[1]] : [20, 20];
  const life: [number, number] = [base[0], base[1]];
  const unsure = retry.current && !srv?.row.seen?.includes(retry.current.bid) ? retry.current.ops : [];
  for (const o of [...unsure, ...inflight.current, ...queue.current]) {
    if (typeof o.set === 'number') life[o.side] = o.set; else if (typeof o.d === 'number') life[o.side] += o.d;
  }
  const push = (o: net.LifeOp) => { queue.current = [...queue.current, o]; bump((x) => x + 1); };
  const add = (side: 0 | 1, d: number) => {
    if (!running) return;
    const g = groups.current, last = g[g.length - 1], now = Date.now();
    if (last && last.side === side && last.d !== undefined && now - last.at < MERGE_MS) { last.d += d; last.at = now; } else g.push({ side, d, at: now });
    push({ side, d });
  };
  const set = (side: 0 | 1, v: number) => { if (!running) return; groups.current.push({ side, set: v, prev: life[side], at: Date.now() }); push({ side, set: v }); };
  const undo = () => {
    const g = groups.current.pop(); if (!g) return;
    push(g.set !== undefined ? { side: g.side, set: g.prev } : { side: g.side, d: -(g.d ?? 0) });
  };
  return { life, add, set, undo, flushNow, canUndo: groups.current.length > 0, err, curve: srv && srv.row.game === game ? srv.row.curve : null };
}
function useRecent(life: [number, number]) {
  const prev = useRef(life), [rec, setRec] = useState<[{ d: number; at: number } | null, { d: number; at: number } | null]>([null, null]);
  useEffect(() => {
    const p = prev.current; prev.current = life;
    setRec((r) => {
      const n: typeof r = [r[0], r[1]];
      for (const s of [0, 1] as const) {
        const d = life[s] - p[s]; if (!d) continue;
        const cur = n[s]; n[s] = cur && Date.now() - cur.at < MERGE_MS ? { d: cur.d + d, at: Date.now() } : { d, at: Date.now() };
      }
      return n;
    });
  }, [life[0], life[1]]); // eslint-disable-line
  return (s: 0 | 1) => { const r = rec[s]; return r && Date.now() - r.at < MERGE_MS ? r.d : null; };
}

// ───────── pieces ─────────
function Keypad({ name, initial, onOk, onCancel }: { name: string; initial: number; onOk: (v: number) => void; onCancel: () => void }) {
  const [v, setV] = useState(String(initial));
  const key = (k: string) => setV((f) => {
    if (k === '±') return f.startsWith('-') ? f.slice(1) : f === '0' ? f : `-${f}`;
    if (k === '⌫') return f.length <= 1 || (f.length === 2 && f.startsWith('-')) ? '0' : f.slice(0, -1);
    const n = f === '0' ? k : f === '-0' ? `-${k}` : f + k;
    return n.replace('-', '').length > 3 ? f : n;
  });
  const num = Number(v), ok = Number.isFinite(num) && num >= -99 && num <= 999;
  // an overlay over the whole half: always fits, and Cancel is always on screen
  return (
    <div className="lc-keypad" role="dialog" aria-label={`Set ${name} life total`}>
      <div className="lc-kp-head mono"><span>SET LIFE · {name}</span><b>{v}</b></div>
      <div className="lc-kp-grid">
        {['1', '2', '3', '±', '4', '5', '6', '⌫', '7', '8', '9', '0'].map((k) => (
          <button key={k} className="lc-kp-key mono" onClick={() => key(k)} aria-label={k === '⌫' ? 'Delete' : k === '±' ? 'Toggle sign' : k}>{k}</button>
        ))}
      </div>
      <div className="lc-kp-actions">
        <button className="btn ghost sm" onClick={onCancel}>Cancel</button>
        <button className="btn solid sm" disabled={!ok} onClick={() => onOk(num)}>Set {ok ? num : ''}</button>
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
const HOLD_TYPE_MS = 550;
function Half({ id, life, delta, flipped, wins, running, onAdj, onSet, onConcede }: {
  id: string; life: number; delta: number | null; flipped: boolean; wins: number; running: boolean;
  onAdj: (n: number) => void; onSet: (v: number) => void; onConcede: () => void;
}) {
  const [kp, setKp] = useState(false), [arm, setArm] = useState(false), [hint, setHint] = useState(false);
  useEffect(() => { if (!arm) return; const t = setTimeout(() => setArm(false), 3000); return () => clearTimeout(t); }, [arm]);
  useEffect(() => { if (!hint) return; const t = setTimeout(() => setHint(false), 1600); return () => clearTimeout(t); }, [hint]);
  // typing a value needs a press-and-hold on the number, so a stray tap never hides the ± buttons
  const holdT = useRef(0), held = useRef(false);
  const down = () => { held.current = false; clearTimeout(holdT.current); holdT.current = window.setTimeout(() => { held.current = true; setKp(true); }, HOLD_TYPE_MS); };
  const up = () => clearTimeout(holdT.current);
  useEffect(() => () => clearTimeout(holdT.current), []);
  const w = woundState(life);
  return (
    <section className={`lc-half ${flipped ? 'flip' : ''}`} aria-label={`${nameOf(id)} life`}>
      <div className="lc-who">
        <WoundAvatar id={id} life={life} />
        <div className="lc-id"><b>{nameOf(id)}</b><small className={`mono w${woundLevel(w)}`}>{LABEL[w]}</small></div>
        <div className="lc-pips mono" aria-label={`${wins} games won`}>{Array.from({ length: 2 }, (_, i) => <i key={i} className={i < wins ? 'on' : ''} />)}</div>
      </div>
      <button className={`lc-total mono ${life <= 0 ? 'dead' : ''}`} disabled={!running}
        onPointerDown={down} onPointerUp={up} onPointerLeave={up} onPointerCancel={up} onContextMenu={(e) => e.preventDefault()}
        onClick={(e) => { if (e.detail === 0) setKp(true); else if (!held.current) setHint(true); }}
        aria-label={`${life} life. Press and hold to type a value`}>
        {life}{delta !== null && <span className={`lc-delta ${delta > 0 ? 'up' : 'down'}`}>{delta > 0 ? `+${delta}` : delta}</span>}
        {hint && <span className="lc-hint">HOLD TO TYPE A VALUE</span>}
      </button>
      <div className="lc-steps">
        <button className="lc-step mono" disabled={!running} onClick={() => onAdj(-5)} aria-label="Minus 5">{'−5'}</button>
        <button className="lc-step mono" disabled={!running} onClick={() => onAdj(-1)} aria-label="Minus 1">{'−1'}</button>
        <button className="lc-step mono" disabled={!running} onClick={() => onAdj(1)} aria-label="Plus 1">+1</button>
        <button className="lc-step mono" disabled={!running} onClick={() => onAdj(5)} aria-label="Plus 5">+5</button>
      </div>
      <button className={`lc-concede mono ${arm ? 'armed' : ''}`} disabled={!running} onClick={() => { if (arm) { setArm(false); onConcede(); } else setArm(true); }}>
        {arm ? 'TAP AGAIN · CONCEDE THIS GAME' : 'CONCEDE GAME'}
      </button>
      {kp && <Keypad name={nameOf(id)} initial={life} onCancel={() => setKp(false)} onOk={(v) => { onSet(v); setKp(false); }} />}
    </section>
  );
}

/** Game list + the single confirmation; also used on the match card. */
export function MatchOutcome({ m, me, host, busy, act, bestOf }: { m: ConsoleMatch; me: string | null; host?: boolean; busy: boolean; act: (a: Action) => void; bestOf: 2 | 3 }) {
  const can = me === m.a || me === m.b || !!host;
  const sc = m.score ?? winsOf(m);
  return (
    <div className="col" style={{ gap: 10 }}>
      <div className="lc-final mono">
        <span>{nameOf(m.a)}</span><b>{sc.a}{'–'}{sc.b}</b><span>{nameOf(m.b)}</span>
      </div>
      {!!m.games?.length && !m.manual && (
        <div className="lc-games mono">
          {m.games.map((g) => (
            <div key={g.n}><span>G{g.n}</span><b>{nameOf(g.winner)}</b><small>{g.by === 'concede' ? 'CONCEDED' : g.by === 'life' ? `LIFE ${g.life ? `${g.life[0]}–${g.life[1]}` : ''}` : ''}</small></div>
          ))}
        </div>
      )}
      {m.manual && <span className="note mono center">SCORE TYPED IN MANUALLY</span>}
      {bestOf === 2 && sc.a === sc.b && <span className="note mono center">LEAGUE MATCH · 1–1 IS A DRAW</span>}
      {m.status === 'awaiting_confirmation' && can && (
        <>
          <div className="grid2">
            <button className="btn solid" disabled={busy} onClick={() => act({ type: 'matchConfirm', id: m.id })}>Confirm {sc.a}{'–'}{sc.b}</button>
            <button className="btn ghost" disabled={busy} onClick={() => act({ type: m.manual ? 'matchDispute' : 'gameUndo', id: m.id })}>{m.manual ? 'Wrong score' : 'Reopen game'}</button>
          </div>
          <span className="note mono center">ONE TAP CONFIRMS FOR BOTH PLAYERS · AFTER THAT ONLY THE OPERATOR CAN CHANGE IT</span>
        </>
      )}
      {m.status === 'awaiting_confirmation' && !can && <span className="note mono center">AWAITING CONFIRMATION AT THE TABLE</span>}
      {m.status === 'completed' && <span className="kicker center">OFFICIAL // RESULT LOGGED</span>}
    </div>
  );
}

// ───────── the console ─────────
export function MatchConsole({ eventId, m, me, host, bestOf, busy, act, onClose }: {
  eventId: string; m: ConsoleMatch; me: string; host: boolean; bestOf: 2 | 3; busy: boolean; act: (a: Action) => void; onClose: () => void;
}) {
  const running = m.status === 'in_progress';
  const game = (m.games?.length ?? 0) + 1;
  const L = useSyncedLife(eventId, m.id, game, running);
  const recent = useRecent(L.life);
  const bottom: 0 | 1 = me === m.b ? 1 : 0, top: 0 | 1 = bottom === 0 ? 1 : 0;
  const ids = [m.a, m.b], w = winsOf(m), wv = [w.a, w.b];
  const [sheet, setSheet] = useState(false);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const dead = useMemo(() => ([0, 1] as const).filter((s) => L.life[s] <= 0), [L.life[0], L.life[1]]); // eslint-disable-line
  const deadKey = `${game}:${dead.join(',')}`;
  const end = async (loserSide: 0 | 1) => { setDismissed(`${game}:${loserSide}`); await L.flushNow(); act({ type: 'gameEnd', id: m.id, loser: ids[loserSide], game }); };
  const label = `GAME ${Math.min(game, bestOf)} · ${wv[bottom]}–${wv[top]}`;
  const sudden = bestOf === 3 && game === 3 && running;
  return (
    <div className="lc" role="region" aria-label="Match console">
      <Half id={ids[top]} life={L.life[top]} delta={recent(top)} flipped wins={wv[top]} running={running}
        onAdj={(n) => L.add(top, n)} onSet={(v) => L.set(top, v)} onConcede={() => void end(top)} />
      <div className="lc-bar">
        <button className="lc-bar-btn mono" onClick={onClose} aria-label="Close match console">{'✕ CLOSE'}</button>
        <button className={`lc-bar-btn lc-game mono ${sudden ? 'sudden' : ''}`} onClick={() => setSheet(true)} aria-label="Match menu">
          {running ? label : m.status === 'completed' ? 'OFFICIAL' : 'MATCH OVER'}
        </button>
        <button className="lc-bar-btn mono" disabled={!L.canUndo || !running} onClick={L.undo}>{'↶ UNDO'}</button>
      </div>
      <Half id={ids[bottom]} life={L.life[bottom]} delta={recent(bottom)} flipped={false} wins={wv[bottom]} running={running}
        onAdj={(n) => L.add(bottom, n)} onSet={(v) => L.set(bottom, v)} onConcede={() => void end(bottom)} />
      {L.err && <div className="lc-err mono">{L.err}</div>}
      {running && dead.length === 1 && dismissed !== deadKey && (
        <div className="lc-prompt" role="dialog" aria-label="End game">
          <div className="kicker">{nameOf(ids[dead[0]])} AT {L.life[dead[0]]}</div>
          <b>END GAME {game}?</b>
          <span className="note mono">{nameOf(ids[dead[0] === 0 ? 1 : 0])} WINS · SCORE BECOMES {dead[0] === bottom ? `${wv[bottom]}–${wv[top] + 1}` : `${wv[bottom] + 1}–${wv[top]}`}</span>
          <div className="grid2" style={{ width: '100%' }}>
            <button className="btn ghost" onClick={() => setDismissed(deadKey)}>Not yet</button>
            <button className="btn solid" disabled={busy} onClick={() => void end(dead[0])}>End game</button>
          </div>
        </div>
      )}
      {!running && (
        <div className="lc-over">
          <div className="kicker">{m.status === 'completed' ? 'RESULT LOGGED' : 'MATCH OVER // CONFIRM THE RESULT'}</div>
          <MatchOutcome m={m} me={me} host={host} busy={busy} act={act} bestOf={bestOf} />
          <button className="btn ghost" onClick={onClose}>Close</button>
        </div>
      )}
      {sheet && (
        <div className="lc-over" onClick={() => setSheet(false)}>
          <div className="col" style={{ gap: 10, width: '100%' }} onClick={(e) => e.stopPropagation()}>
            <div className="kicker">{bestOf === 3 ? 'BEST OF 3 · FIRST TO 2' : 'LEAGUE · 2 GAMES · 1–1 IS A DRAW'}</div>
            <MatchOutcome m={m} me={me} host={host} busy={busy} act={act} bestOf={bestOf} />
            {running && !!m.games?.length && (
              <button className="btn ghost" disabled={busy} onClick={() => { act({ type: 'gameUndo', id: m.id }); setSheet(false); }}>Undo game {m.games.length}</button>
            )}
            {running && <ManualScore m={m} me={me} host={host} bestOf={bestOf} busy={busy} act={(a) => { act(a); setSheet(false); }} />}
            <button className="btn" onClick={() => setSheet(false)}>Back to the table</button>
          </div>
        </div>
      )}
    </div>
  );
}
/** Fallback: type the final score (no game data is kept). The other player still confirms. */
export function ManualScore({ m, me, host, bestOf, busy, act }: { m: ConsoleMatch; me: string | null; host?: boolean; bestOf: 2 | 3; busy: boolean; act: (a: Action) => void }) {
  const [open, setOpen] = useState(false);
  if (me !== m.a && me !== m.b && !host) return null;
  const meA = me !== m.b;
  const opts: [number, number][] = bestOf === 2 ? [[2, 0], [1, 1], [0, 2]] : [[2, 0], [2, 1], [1, 2], [0, 2]];
  if (!open) return <button className="linkbtn mono" onClick={() => setOpen(true)}>REPORT FINAL SCORE MANUALLY</button>;
  return (
    <div className="col" style={{ gap: 6 }}>
      <span className="note mono">{me === m.a || me === m.b ? 'YOUR SCORE FIRST' : `${nameOf(m.a)} FIRST`} · THEN ONE TAP CONFIRMS</span>
      <div className={bestOf === 2 ? 'grid3' : 'grid4'}>
        {opts.map(([mine, theirs]) => (
          <button key={`${mine}${theirs}`} className="btn" style={{ padding: 0 }} disabled={busy}
            onClick={() => act({ type: 'matchReport', id: m.id, a: meA ? mine : theirs, b: meA ? theirs : mine })}>{mine}{'–'}{theirs}</button>
        ))}
      </div>
    </div>
  );
}
