import { useEffect, useRef, useState } from 'react';
import type { Action, EventState } from '../shared/engine';
import { ROSTER, nameOf } from '../domain/profiles';
import { DEFAULT_DRAFT as D, cardsLeft, pickIndex, totalPicks, dirLabel } from '../domain/draft';
import { standings, Match } from '../domain/league';
import { advanceOdds, oddsLabel } from '../domain/odds';
import { KoMatch } from '../domain/knockout';
import { FORMATS, CUBES, describeFormat, formatName, cutSize, MIN_PLAYERS, MAX_PLAYERS, CARDS_PER_PLAYER, FormatId } from '../domain/event';
import { HeroCube, photoOf } from './Fx';

const N2 = (n: number) => String(n).padStart(2, '0');
const HOLD_MS = 700;

export interface Ctx {
  s: EventState; me: string | null; now: number; busy: boolean; myVote: string | null;
  act: (a: Action) => void; openCounter: (key: string, bottom: string, top: string) => void;
}

export function Avatar({ id, on, size, className = '' }: { id: string | null | undefined; on?: boolean; size?: number; className?: string }) {
  const img = photoOf(id);
  return (
    <div className={`av ${on ? 'on' : ''} ${className}`} style={size ? { width: size, height: size } : undefined}>
      {img ? <><img src={img} alt="" /><div className="tint" /><div className="scanl" /></>
        : <div className="ghostglyph" style={{ fontSize: size ? size * 0.45 : 28 }}>?</div>}
    </div>
  );
}

// ───────── entry, abort, select ─────────
export function Entry({ onEnter, onAbort, resume }: { onEnter: () => void; onAbort: () => void; resume: string | null }) {
  return (
    <div className="col center fillv" style={{ gap: 18 }}>
      <HeroCube />
      <div className="mono label" style={{ fontSize: 10, color: 'var(--dim)', letterSpacing: '.2em' }}>SYSTEM v1.0 // {ROSTER.length} SUBJECT PROFILES ON RECORD</div>
      <h1 style={{ fontSize: 30 }}>YOU ARE ABOUT TO ENTER THE CUBE<b className="acc">{'³'}</b></h1>
      <p className="mono" style={{ margin: 0, fontSize: 13, color: 'var(--mute)', letterSpacing: '.08em' }}>ARE YOU SURE YOU WANT TO PROCEED?<span className="blink acc">_</span></p>
      <div className="col" style={{ width: '100%', gap: 10 }}>
        <button className="btn solid" style={{ height: 56, fontSize: 16 }} onClick={onEnter}>{resume ? `Reconnect as ${resume}` : 'Enter the Cube'}</button>
        <button className="btn ghost" onClick={onAbort}>Abort</button>
      </div>
    </div>
  );
}
export function Aborted({ onReconnect }: { onReconnect: () => void }) {
  return (
    <div className="col fillv" style={{ gap: 18 }}>
      <div className="mono label" style={{ color: 'var(--dim)' }}>SIGNAL LOST</div>
      <h1 className="glitch" style={{ fontSize: 34 }}>CONNECTION TERMINATED.</h1>
      <p className="mono note" style={{ fontSize: 13 }}>THE CUBE WILL WAIT.</p>
      <button className="btn" onClick={onReconnect}>Reconnect</button>
    </div>
  );
}
const PHASE_LABEL: Record<string, string> = { lobby: 'LOBBY OPEN', vote: 'ELECTION', seating: 'SEATING', draft: 'DRAFT', league: 'LEAGUE', ko: 'ELIMINATION', champion: 'RESOLVED', cancelled: 'TERMINATED' };
export function Select({ sel, onSel, onLock, active, busy, error, onWatch }: {
  sel: string | null; onSel: (id: string) => void; onLock: () => void; active: EventState | null; busy: boolean; error: string | null; onWatch: (() => void) | null;
}) {
  const inEvent = new Set(active?.players ?? []);
  const p = sel ? ROSTER.find((x) => x.id === sel) : undefined;
  const running = active && active.phase !== 'lobby';
  return (
    <div className="col">
      <div className="mono kicker">// SUBJECT REGISTRY</div>
      <h1>SELECT YOUR IDENTITY.</h1>
      <div className="panel mono" style={{ fontSize: 10, letterSpacing: '.12em', color: 'var(--mute)', padding: '8px 12px' }}>
        {active ? <>{active.code} // {PHASE_LABEL[active.phase]} {'·'} {active.players.length} SUBJECTS {'·'} OPERATOR {nameOf(active.host)}</>
          : <>NO ACTIVE PROTOCOL {'—'} LOCK IN TO OPEN ONE AS OPERATOR</>}
      </div>
      <div className="grid3">
        {ROSTER.map((x) => (
          <button key={x.id} className={`pcard ${sel === x.id ? 'on' : ''}`} aria-pressed={sel === x.id} onClick={() => onSel(x.id)}>
            <Avatar id={x.id} on={sel === x.id} />
            <span className="mono">{x.name}{inEvent.has(x.id) ? ' ●' : ''}</span>
          </button>
        ))}
        <button className="pcard locked" disabled aria-label="Register new subject (operator only)">
          <div className="av"><div className="ghostglyph" style={{ fontSize: 28 }}>+</div></div>
          <span className="mono">+ REGISTER</span>
        </button>
      </div>
      {inEvent.size > 0 && <p className="mono note">{'●'} ALREADY IN THE ACTIVE PROTOCOL. LOCK IN AS YOURSELF FROM THE SAME PHONE TO RECONNECT.</p>}
      {error && <div className="alarm col" role="alert" style={{ gap: 0 }}><div className="stripes" /><div className="mono" style={{ fontSize: 11, color: '#F0C8C4' }}>{error}</div></div>}
      <div className="panel row">
        <div>
          <div className="mono label" style={{ fontSize: 10 }}>{p ? 'IDENTITY SELECTED' : 'AWAITING SELECTION'}</div>
          <div style={{ fontSize: 22, fontWeight: 700, letterSpacing: '.08em', color: 'var(--a)' }}>{p?.name ?? '— NONE —'}</div>
        </div>
        <button className="btn solid" disabled={!p || busy} onClick={onLock}>{busy ? 'Linking…' : running && !inEvent.has(sel ?? '') ? 'Lock in' : 'Lock in'}</button>
      </div>
      {onWatch && <button className="linkbtn mono" onClick={onWatch}>WATCH THE ACTIVE PROTOCOL</button>}
    </div>
  );
}

// ───────── lobby ─────────
export function Lobby({ s, me, act, busy }: Ctx) {
  const isHost = me === s.host, n = s.players.length, ready = n >= MIN_PLAYERS;
  const slots = Array.from({ length: Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, n + 1)) }, (_, i) => s.players[i] ?? null);
  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="panel col" style={{ gap: 10, padding: 16 }}>
        <div className="mono row" style={{ fontSize: 10, letterSpacing: '.16em', color: 'var(--mute)' }}>
          <span>ACTIVE PROTOCOL</span><span>OPERATOR: {nameOf(s.host)}</span>
        </div>
        <span style={{ fontSize: 26, fontWeight: 700, letterSpacing: '.08em', color: 'var(--a)', textShadow: '0 0 16px var(--a)' }}>{s.code}</span>
        <div className="mono" style={{ fontSize: 10, color: 'var(--dim)' }}>{'CUBE // DETERMINED BY VOTE · VINTAGE OR MODERN'}</div>
        <div className="mono" style={{ fontSize: 10, color: 'var(--dim)' }}>FORMAT // DETERMINED BY VOTE</div>
      </div>
      <div className="row">
        <b style={{ letterSpacing: '.1em' }}>AWAITING SUBJECTS</b>
        <span className="mono acc" style={{ fontSize: 20, fontWeight: 700 }}>{n}/{MAX_PLAYERS}</span>
      </div>
      <div className="mono" style={{ fontSize: 10, color: 'var(--dim)', marginTop: -8 }}>{`MIN ${MIN_PLAYERS} · MAX ${MAX_PLAYERS} SUBJECTS · FRIENDS JOIN FROM THEIR OWN PHONE`}</div>
      <div className="grid2">
        {slots.map((id, i) => (
          <div key={id ?? `empty${i}`} className={`slot ${id ? 'on' : ''}`}>
            {id ? <Avatar id={id} on size={40} /> : <div className="av" style={{ width: 40, height: 40 }} />}
            <div><small className="mono">SUBJECT {N2(i + 1)}{id === s.host ? ' · OPERATOR' : ''}{id === me ? ' · YOU' : ''}</small><b>{id ? nameOf(id) : '— AWAITING —'}</b></div>
          </div>
        ))}
      </div>
      {isHost ? (
        <button className="btn solid" disabled={!ready || busy} onClick={() => act({ type: 'startVote' })}>
          {ready ? `Initiate vote · ${n} subjects` : `Need ${MIN_PLAYERS - n} more`}
        </button>
      ) : (
        <div className="pending mono">{ready ? `AWAITING OPERATOR ${nameOf(s.host)} TO INITIATE` : `NEED ${MIN_PLAYERS - n} MORE SUBJECTS`}</div>
      )}
      {me && <button className="linkbtn mono" disabled={busy} onClick={() => act({ type: 'leave' })}>LEAVE LOBBY</button>}
    </div>
  );
}

// ───────── vote ─────────
export function Vote({ s, me, now, act, busy, myVote }: Ctx) {
  const v = s.vote!, K = v.kind === 'cube', N = K ? 'CUBES' : 'PROTOCOLS', n = s.players.length;
  const shown = !!v.counts && v.phase !== 'open';
  const cycling = v.phase === 'decide' ? v.tied[Math.floor(now / 110) % v.tied.length] : null;
  const title = v.phase === 'decide' ? 'THE CUBE WILL DECIDE.' : v.phase === 'reveal' ? 'DEADLOCK DETECTED.'
    : v.phase === 'done' ? (K ? 'CUBE SELECTED.' : 'PROTOCOL SELECTED.') : v.round === 1 ? (K ? 'CHOOSE THE CUBE.' : 'CHOOSE THE PROTOCOL.') : 'DEADLOCK. VOTE AGAIN.';
  const note = v.phase === 'decide' ? `SECOND DEADLOCK. HUMAN CONSENSUS HAS FAILED. RANDOMIZING BETWEEN TIED ${N}.`
    : v.phase === 'reveal' ? (K ? 'BOTH CUBES TIED. THEY ADVANCE TO A RUNOFF.' : 'TIED PROTOCOLS ADVANCE TO A RUNOFF. ALL OTHERS ARE PURGED.')
    : v.by === 'only' ? 'ONLY ONE PROTOCOL IS OPERATIONAL IN THIS BUILD. NO ELECTION REQUIRED.'
    : v.phase === 'done' ? (v.by === 'cube' ? 'HUMAN CONSENSUS FAILED. THE CUBE HAS SPOKEN.' : 'ELECTION SEALED. THE RESULT IS FINAL.')
    : v.round === 1 ? 'ONE VOTE PER SUBJECT. VOTES ARE SEALED UNTIL ALL ARE CAST. YOU MAY CHANGE YOURS UNTIL THEN.'
    : `ONLY THE TIED ${N} REMAIN. A SECOND DEADLOCK HANDS THE DECISION TO THE CUBE.`;
  const list = K ? CUBES : FORMATS;
  const mine = myVote && v.options.includes(myVote) ? myVote : null;
  const canVote = !!me && s.players.includes(me) && v.phase === 'open';
  return (
    <div className="col">
      <div className="mono kicker">{(K ? '// ELECTION 1/2 · CUBE' : '// ELECTION 2/2 · FORMAT') + (v.round === 1 ? '' : ' · RUNOFF')}</div>
      {!K && s.cube && <div className="mono label" style={{ fontSize: 10 }}>CUBE LOCKED // <b className="acc">{s.cube}</b></div>}
      <h1>{title}</h1>
      <p className="mono note">{note}</p>
      <div className="col" style={{ gap: 8 }}>
        {list.filter((c) => v.options.includes(c.id)).map((c) => {
          const cnt = shown ? v.counts![c.id] ?? 0 : 0;
          const hot = (v.phase === 'done' && v.winner === c.id) || cycling === c.id;
          const tied = shown && v.tied.length > 1 && v.tied.includes(c.id);
          const y = mine === c.id;
          return (
            <button key={c.id} className={`opt ${y ? 'mine' : ''} ${tied ? 'tied' : ''} ${hot ? 'hot' : ''}`} disabled={!canVote || busy} aria-pressed={y}
              onClick={() => act({ type: 'castVote', choice: c.id })}>
              <div className="bar" style={{ width: `${(cnt / n) * 100}%` }} />
              <span><b>{c.name}</b><small className="mono">{K ? `MIN ${n * CARDS_PER_PLAYER} CARDS FOR ${n} SUBJECTS` : describeFormat(c.id as FormatId, n)}</small></span>
              <span className="mono" style={{ fontSize: 12, fontWeight: 700 }}>{shown ? `${cnt}/${n}` : y ? 'YOUR VOTE' : ''}</span>
            </button>
          );
        })}
      </div>
      {v.by !== 'only' && (
        <div className="panel col" style={{ gap: 8 }}>
          <div className="mono row label"><span>VOTES CAST</span><b className="acc">{s.players.filter((p) => v.cast[p]).length}/{n}</b></div>
          <div className="grid4">{s.players.map((p) => <div key={p} className={`chip mono ${v.cast[p] ? 'on' : ''} ${p === me ? 'me' : ''}`}>{nameOf(p)}</div>)}</div>
        </div>
      )}
      {v.phase === 'done' && v.winner && (
        <>
          <div className="verdict">
            <span className="mono label" style={{ fontSize: 10 }}>{v.by === 'cube' ? 'THE CUBE HAS DECIDED' : v.by === 'only' ? 'PROTOCOL ASSIGNED' : 'THE SUBJECTS HAVE CHOSEN'}</span>
            <span className="glitch acc" style={{ fontSize: 24, fontWeight: 700, letterSpacing: '.06em' }}>{K ? v.winner : formatName(v.winner)}</span>
          </div>
          {me && s.players.includes(me) && (
            <button className="btn solid" disabled={busy} onClick={() => act({ type: K ? 'toFormatVote' : 'toSeating' })}>
              {K ? 'Proceed to format election' : 'Proceed to seating'}
            </button>
          )}
        </>
      )}
    </div>
  );
}

// ───────── seating ─────────
export function Seating({ s, me, act, busy }: Ctx) {
  const i = me ? s.seats.indexOf(me) : -1, k = s.seats.length;
  const left = i >= 0 ? s.seats[(i + 1) % k] : null, right = i >= 0 ? s.seats[(i - 1 + k) % k] : null;
  return (
    <div className="col">
      <div className="mono kicker">// NODE ASSIGNMENT</div>
      <h1>SEATING IS FINAL.</h1>
      <div className="table">
        <div className="ring">
          <span className="mono" style={{ fontSize: 10, color: 'var(--dim)', letterSpacing: '.2em' }}>TABLE</span>
          <span className="mono acc" style={{ fontSize: 11 }}>PACK 1 {dirLabel(1)}</span>
        </div>
        {s.seats.map((p, n) => {
          const a = ((-90 + (n * 360) / k) * Math.PI) / 180;
          return (
            <div key={p} className={`node ph ${p === me ? 'me' : ''}`} style={{ left: `${50 + 39 * Math.cos(a)}%`, top: `${50 + 39 * Math.sin(a)}%` }}
              role="img" aria-label={`${nameOf(p)}${p === me ? ' (YOU)' : ''}`} title={nameOf(p)}>
              <Avatar id={p} on={p === me} />
              {!photoOf(p) && <span className="nm mono">{nameOf(p)}</span>}
            </div>
          );
        })}
      </div>
      {left && right && (
        <div className="panel mono row" style={{ fontSize: 11, letterSpacing: '.1em' }}>
          <span>{'◀'} PASS TO <b className="acc">{nameOf(left)}</b></span><span>PASS TO <b className="acc">{nameOf(right)}</b> {'▶'}</span>
        </div>
      )}
      <p className="mono note center" style={{ textAlign: 'center' }}>TAKE YOUR PHYSICAL SEAT. BOOSTERS PASS TO THE NEIGHBOUR IN THE ANNOUNCED DIRECTION.</p>
      {me && s.players.includes(me) && <button className="btn solid" disabled={busy} onClick={() => act({ type: 'beginDraft' })}>Begin draft sequence</button>}
    </div>
  );
}

// ───────── draft ─────────
export function Draft({ s, me, now, act, busy }: Ctx) {
  const d = s.draft!;
  const [holdAt, setHoldAt] = useState(0);
  const [pending, setPending] = useState(false);
  const key = `${d.pos.pack}.${d.pos.pick}`;
  useEffect(() => { setPending(false); setHoldAt(0); }, [key]);
  const mineOk = !!me && !!d.confirmed[me];
  useEffect(() => { if (mineOk) setPending(false); }, [mineOk]);
  const started = now >= d.startedAt;
  const left = Math.max(0, d.deadline - Math.max(now, d.startedAt));
  const secs = Math.ceil(left / 1000), out = started && left <= 0;
  const all = s.players.every((p) => d.confirmed[p]);
  const warn = (out || secs <= 10) && !all && started;
  const color = warn ? '#FF3B30' : 'var(--a)';
  const holding = holdAt > 0 && !mineOk;
  const fill = mineOk || pending ? 100 : holding ? Math.min(100, (now - holdAt) / (HOLD_MS / 100)) : 0;
  const missing = s.players.filter((p) => !d.confirmed[p]).map(nameOf);
  const player = !!me && s.players.includes(me);
  const sent = useRef(false);
  useEffect(() => {
    if (holding && !pending && now - holdAt >= HOLD_MS && !sent.current) {
      sent.current = true; setPending(true); setHoldAt(0); act({ type: 'confirmPick' });
    }
    if (!holding) sent.current = false;
  }, [now, holding, holdAt, pending, act]);
  const i = me ? s.seats.indexOf(me) : -1, k = s.seats.length;
  const passTo = i >= 0 ? s.seats[(d.pos.pack % 2 === 1 ? i + 1 : i - 1 + k) % k] : null;
  const cards = cardsLeft(d.pos);
  return (
    <div className="col">
      <div className="mono row label"><span>PACK {d.pos.pack}/{D.packs}</span><span>EXTRACTION {N2(pickIndex(d.pos))}/{totalPicks()}</span></div>
      <div className="col center" style={{ gap: 2 }}>
        <span className={`timer ${out && !all ? 'blink' : ''}`} style={{ color, textShadow: `0 0 22px ${warn ? '#FF3B30' : 'currentColor'}` }} role="timer" aria-live="off">
          {N2(Math.floor(secs / 60))}:{N2(secs % 60)}
        </span>
        <span className="mono label" style={{ fontSize: 12 }}>{cards} {cards === 1 ? 'UNIT' : 'UNITS'} IN BOOSTER</span>
      </div>
      <div className="tbar"><div style={{ width: `${Math.min(100, (left / d.durationMs) * 100)}%`, background: color }} /></div>
      {out && !all && (
        <div className="alarm col" style={{ gap: 0 }} role="alert">
          <div className="stripes" />
          <div><b className="blink" style={{ color: '#FF6B60', letterSpacing: '.12em' }}>COMPLIANCE REQUIRED</b>
            <div className="mono" style={{ fontSize: 11, color: '#F0C8C4' }}>FINISH YOUR PICK: {missing.join(', ')}</div></div>
        </div>
      )}
      <div className="panel col" style={{ gap: 10 }}>
        <div className="row"><span className="mono label">SUBJECTS CONFIRMED</span><b className="mono acc" style={{ fontSize: 20 }}>{s.players.filter((p) => d.confirmed[p]).length}/{s.players.length}</b></div>
        <div className="grid4">{s.seats.map((p) => <div key={p} className={`chip mono ${d.confirmed[p] ? 'on' : ''} ${out && !d.confirmed[p] ? 'late' : ''} ${p === me ? 'me' : ''}`}>{nameOf(p)}</div>)}</div>
        <div className="mono row label"><span>PASS DIRECTION</span><b className="acc">{dirLabel(d.pos.pack)}{passTo ? ` · ${nameOf(passTo)}` : ''}</b></div>
      </div>
      {d.transferUntil ? (
        <div className="transfer">
          <span className="mono label">ALL INPUTS RECEIVED</span>
          <span className="glitch acc" style={{ fontSize: 26, fontWeight: 700, letterSpacing: '.1em' }}>PASS {dirLabel(d.pos.pack)}</span>
        </div>
      ) : player ? (
        <button className="btn hold" disabled={!started || mineOk || pending}
          onPointerDown={() => { if (started && !mineOk && !pending && !busy) setHoldAt(now); }}
          onPointerUp={() => setHoldAt(0)} onPointerLeave={() => setHoldAt(0)} onPointerCancel={() => setHoldAt(0)}
          onContextMenu={(e) => e.preventDefault()}
          onClick={(e) => { if (e.detail === 0 && started && !mineOk && !pending) { setPending(true); act({ type: 'confirmPick' }); } }}>
          <div className="fillbar" style={{ width: `${fill}%` }} />
          <span>{!started ? 'STAND BY…' : mineOk ? 'INPUT RECEIVED ✓' : pending ? 'TRANSMITTING…' : holding ? 'TRANSMITTING…' : 'HOLD TO TRANSMIT'}</span>
        </button>
      ) : <div className="pending mono">SPECTATOR // DRAFT IN PROGRESS</div>}
      {mineOk && !d.transferUntil && <button className="linkbtn mono" disabled={busy} onClick={() => act({ type: 'retract' })}>RETRACT TRANSMISSION</button>}
    </div>
  );
}

// ───────── league ─────────
const STATUS: Record<string, string> = { ready: 'AWAITING START', in_progress: 'MATCH CLOCK RUNNING', awaiting_confirmation: 'AWAITING COUNTER-SIGNATURE', completed: 'OUTCOME LOGGED' };
const clock = (ms: number) => { const m = Math.max(0, Math.floor(ms / 60000)); return `${Math.floor(m / 60)}:${N2(m % 60)}`; };
function MatchCard({ m, me, now, act, busy, openCounter }: { m: Match } & Pick<Ctx, 'me' | 'now' | 'act' | 'busy' | 'openCounter'>) {
  const meA = m.a === me, opp = meA ? m.b : m.a;
  const score = m.score ? (meA ? `${m.score.a}–${m.score.b}` : `${m.score.b}–${m.score.a}`) : 'VS';
  const report = (mine: number, theirs: number) => act({ type: 'matchReport', id: m.id, a: meA ? mine : theirs, b: meA ? theirs : mine });
  const mineReport = m.reportedBy === me;
  return (
    <div className="panel hot col" style={{ gap: 10, padding: 14 }}>
      <div className="mono row" style={{ fontSize: 10, color: 'var(--mute)', letterSpacing: '.14em' }}>
        <span>YOUR MATCH // T{m.table}</span>
        <span className="acc">{m.status === 'awaiting_confirmation' && !mineReport ? 'CONFIRM OUTCOME' : STATUS[m.status]}{m.status === 'in_progress' && m.startedAt ? ` · ${clock(now - m.startedAt)}` : ''}</span>
      </div>
      <div className="vs">
        <div className="who"><Avatar id={me} on size={64} />{nameOf(me)}</div>
        <span className="mono score">{score}</span>
        <div className="who"><Avatar id={opp} size={64} />{nameOf(opp)}</div>
      </div>
      {m.status === 'ready' && <button className="btn solid" disabled={busy} onClick={() => act({ type: 'matchStart', id: m.id })}>Start match</button>}
      {m.status === 'in_progress' && <button className="btn ghost lifebtn" onClick={() => openCounter(m.id, me!, opp)}>Life counter</button>}
      {m.status === 'in_progress' && (
        <div className="grid3">
          <button className="btn" style={{ padding: 0 }} disabled={busy} onClick={() => report(2, 0)}>{'2–0'}</button>
          <button className="btn" style={{ padding: 0 }} disabled={busy} onClick={() => report(1, 1)}>{'1–1'}</button>
          <button className="btn" style={{ padding: 0 }} disabled={busy} onClick={() => report(0, 2)}>{'0–2'}</button>
        </div>
      )}
      {m.status === 'awaiting_confirmation' && (mineReport ? (
        <button className="linkbtn mono" disabled={busy} onClick={() => act({ type: 'matchDispute', id: m.id })}>WITHDRAW REPORT</button>
      ) : (
        <div className="grid2">
          <button className="btn solid" disabled={busy} onClick={() => act({ type: 'matchConfirm', id: m.id })}>Confirm {score}</button>
          <button className="btn ghost" disabled={busy} onClick={() => act({ type: 'matchDispute', id: m.id })}>Dispute</button>
        </div>
      ))}
    </div>
  );
}
export function Standings({ s, me }: { s: EventState; me: string | null }) {
  const cut = cutSize(s.players.length), L = s.league;
  const rows = standings(s.players, L?.matches ?? [], nameOf);
  const odds = L ? advanceOdds(s.players, L.schedule, L.matches, cut) : null;
  return (
    <div className="panel col" style={{ gap: 2, padding: '10px 12px' }}>
      <div className="std head mono"><span>#</span><span>SUBJECT</span><span>P</span><span>W</span><span>D</span><span>L</span><span className="r">PTS</span><span className="r" title="P(ADVANCE) IF EVERY GAME IS 50/50">ADV</span></div>
      {rows.map((r, i) => {
        const o = odds?.by.get(r.id);
        return (
          <div key={r.id} className={`std mono ${i < cut ? 'top' : ''} ${r.id === me ? 'me' : ''} ${i === cut - 1 ? 'cut' : ''}`}>
            <span style={{ color: i < cut ? 'var(--a)' : '#4E5A68' }}>{r.rank}{r.shared ? '=' : ''}</span><span className="n">{nameOf(r.id)}</span>
            <span>{r.played}</span><span>{r.won}</span><span>{r.drawn}</span><span>{r.lost}</span><b className="r">{r.points}</b>
            <span className={`r x3adv ${o?.sure ? (o.p > 0.5 ? 'in' : 'out') : ''}`}>{oddsLabel(o)}</span>
          </div>
        );
      })}
      {odds && <span className="mono x3note">{`ADV // CHANCE TO MAKE TOP ${cut} IF EVERY GAME IS 50/50 // ${odds.exact ? 'EXACT' : 'SIMULATED x20K'}`}</span>}
    </div>
  );
}
export function League(c: Ctx) {
  const { s, me, now, act, busy } = c;
  const L = s.league!, n = L.round + 1, cur = L.matches.filter((m) => m.round === n);
  const mine = cur.find((m) => m.a === me || m.b === me);
  const others = cur.filter((m) => m !== mine);
  const bye = L.schedule[L.round]?.bye ?? null;
  const cut = cutSize(s.players.length);
  const done = cur.length > 0 && cur.every((m) => m.status === 'completed');
  const last = L.round >= L.schedule.length - 1;
  return (
    <div className="col">
      <div className="row">
        <b style={{ fontSize: 22, letterSpacing: '.08em' }}>ROUND {n}/{L.schedule.length}</b>
        <span className="mono" style={{ fontSize: 10, color: 'var(--mute)' }}>TOP {cut} ADVANCE</span>
      </div>
      {bye === me && me && (
        <div className="panel hot col center" style={{ gap: 4, padding: 14 }}>
          <span className="mono label">STANDBY ROUND</span>
          <b className="acc" style={{ fontSize: 18, letterSpacing: '.08em' }}>NO MATCH ASSIGNED. YOU HAVE A BYE.</b>
          <span className="mono" style={{ fontSize: 10, color: 'var(--dim)' }}>BYES AWARD NO POINTS</span>
        </div>
      )}
      {mine && <MatchCard m={mine} {...c} />}
      <div className="col" style={{ gap: 6 }}>
        {others.map((m) => (
          <div key={m.id} className="mrow mono">
            <span style={{ color: 'var(--dim)' }}>T{m.table}</span><span>{nameOf(m.a)}</span>
            <span className="acc" style={{ textAlign: 'center' }}>{m.score ? `${m.score.a}–${m.score.b}` : 'VS'}</span>
            <span className="r">{nameOf(m.b)}</span>
            <span className="st" style={{ color: m.status === 'completed' ? 'var(--dim)' : 'var(--a)' }}>
              {m.status === 'completed' ? 'COMPLETED' : m.status === 'ready' ? 'READY' : m.status === 'awaiting_confirmation' ? 'CONFIRMING' : `LIVE ${m.startedAt ? clock(now - m.startedAt) : ''}`}
            </span>
          </div>
        ))}
      </div>
      {bye && bye !== me && (
        <div className="mrow mono" style={{ gridTemplateColumns: '1fr auto' }}>
          <span style={{ color: 'var(--dim)' }}>BYE // {nameOf(bye)}</span><span className="st" style={{ color: 'var(--dim)' }}>NO MATCH</span>
        </div>
      )}
      <Standings s={s} me={me} />
      {me && s.players.includes(me) && (
        <button className="btn solid" disabled={!done || busy} onClick={() => act({ type: 'nextRound' })}>
          {done ? (last ? `Lock top ${cut}` : `Advance to round ${n + 1}`) : 'Round in progress'}
        </button>
      )}
    </div>
  );
}

// ───────── knockout ─────────
function KoCard({ m, label, me, act, busy, openCounter }: { m: KoMatch; label: string } & Pick<Ctx, 'me' | 'act' | 'busy' | 'openCounter'>) {
  const done = m.status === 'completed';
  const side = (id: string) => `side ${done ? (m.winner === id ? 'win' : 'lose') : ''}`;
  const status = { ready: 'AWAITING START', in_progress: 'IN PROGRESS', game3: 'GAME 3', awaiting_confirmation: 'AWAITING COUNTER-SIGNATURE', completed: 'RESOLVED' }[m.status];
  const inIt = me === m.a || me === m.b;
  const p = m.pending;
  const claim = p ? (p.kind === 'score' ? `${nameOf(m.a)} ${p.a}–${p.b} ${nameOf(m.b)}` : `GAME 3 → ${nameOf(p.winner)}`) : '';
  return (
    <div className="panel col ko" style={{ gap: 8 }}>
      <div className="mono row" style={{ fontSize: 10, letterSpacing: '.14em', color: 'var(--mute)' }}><span>{label}</span><span className="acc">{status}</span></div>
      <div className="row">
        <span className={side(m.a)}><small className="mono" style={{ fontSize: 10, color: 'var(--dim)' }}>#{m.seedA} </small>{nameOf(m.a)}</span>
        <b className="mono acc">{done ? m.scoreLabel : 'VS'}</b>
        <span className={side(m.b)}>{nameOf(m.b)}<small className="mono" style={{ fontSize: 10, color: 'var(--dim)' }}> #{m.seedB}</small></span>
      </div>
      {m.status === 'ready' && inIt && <button className="btn" disabled={busy} onClick={() => act({ type: 'koStart', key: m.key })}>Start match</button>}
      {(m.status === 'in_progress' || m.status === 'game3') && inIt && (
        <button className="btn ghost lifebtn" onClick={() => openCounter(`ko-${m.key}${m.status === 'game3' ? '-g3' : ''}`, me!, me === m.a ? m.b : m.a)}>
          Life counter{m.status === 'game3' ? ' · game 3' : ''}
        </button>
      )}
      {m.status === 'in_progress' && inIt && (
        <div className="grid3">
          {([[2, 0], [1, 1], [0, 2]] as const).map(([a, b]) => (
            <button key={`${a}${b}`} className="btn" style={{ padding: 0 }} disabled={busy} onClick={() => act({ type: 'koReport', key: m.key, a, b })}>{a}{'–'}{b}</button>
          ))}
        </div>
      )}
      {m.status === 'game3' && (
        <div className="col" style={{ gap: 8 }}>
          <span className="mono blink" style={{ fontSize: 11, color: '#FF6B60', textAlign: 'center', letterSpacing: '.14em' }}>{'DEADLOCK — GAME 3 // SUDDEN DEATH'}</span>
          {inIt && (
            <div className="grid2">
              <button className="btn" style={{ padding: '0 8px' }} disabled={busy} onClick={() => act({ type: 'koGame3', key: m.key, winner: m.a })}>{nameOf(m.a)} wins</button>
              <button className="btn" style={{ padding: '0 8px' }} disabled={busy} onClick={() => act({ type: 'koGame3', key: m.key, winner: m.b })}>{nameOf(m.b)} wins</button>
            </div>
          )}
        </div>
      )}
      {m.status === 'awaiting_confirmation' && (
        <div className="col" style={{ gap: 8 }}>
          <span className="mono" style={{ fontSize: 11, textAlign: 'center', letterSpacing: '.1em', color: 'var(--mute)' }}>CLAIMED: <b className="acc">{claim}</b></span>
          {inIt && (m.reportedBy === me ? (
            <button className="linkbtn mono" disabled={busy} onClick={() => act({ type: 'koDispute', key: m.key })}>WITHDRAW REPORT</button>
          ) : (
            <div className="grid2">
              <button className="btn solid" disabled={busy} onClick={() => act({ type: 'koConfirm', key: m.key })}>Confirm</button>
              <button className="btn ghost" disabled={busy} onClick={() => act({ type: 'koDispute', key: m.key })}>Dispute</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
export function Knockout(c: Ctx) {
  const k = c.s.ko!, po = k.po;
  return (
    <div className="col">
      <div className="mono kicker">// ELIMINATION PROTOCOL</div>
      <h1>ONE PLAYER WILL REMAIN.</h1>
      {po && po.keys.map((key) => k.tb?.[key] && <KoCard key={key} m={k.tb[key]} label={`TIEBREAK R${k.tb[key].po} // SHARED #${po.seed}`} {...c} />)}
      {po && !po.done && po.byes.length > 0 && <div className="pending mono">{`TIEBREAK BYE // ${po.byes.map(nameOf).join(' \u00B7 ')}`}</div>}
      {k.sf1 && <KoCard m={k.sf1} label="SEMIFINAL // 1 VS 4" {...c} />}
      {k.sf2 && <KoCard m={k.sf2} label="SEMIFINAL // 2 VS 3" {...c} />}
      {k.final ? <KoCard m={k.final} label={k.sf1 ? 'FINAL' : 'FINAL // 1 VS 2'} {...c} />
        : <div className="pending mono">{po && !po.done ? 'BRACKET // AWAITING TIEBREAK' : 'FINAL // AWAITING SEMIFINAL OUTCOMES'}</div>}
    </div>
  );
}

// ───────── end states ─────────
export function Champion({ s, onNew }: { s: EventState; onNew: () => void }) {
  const r = standings(s.players, s.league?.matches ?? [], nameOf).find((x) => x.id === s.champion);
  return (
    <div className="col center fillv" style={{ gap: 16 }}>
      <div className="stage"><div className="rays" style={{ opacity: 0.85 }} /><div className="champframe"><Avatar id={s.champion} on /></div></div>
      <div className="mono label" style={{ fontSize: 11, letterSpacing: '.2em' }}>THE CUBE HAS CHOSEN ITS CHAMPION.</div>
      <div className="champname">{nameOf(s.champion)}</div>
      {r && <div className="mono" style={{ fontSize: 12, color: '#C9D2DC' }}>LEAGUE {r.won}W {r.drawn}D {r.lost}L // {r.points} PTS // UNDEFEATED IN ELIMINATION</div>}
      <button className="btn" style={{ alignSelf: 'stretch', marginTop: 8 }} onClick={onNew}>New protocol</button>
    </div>
  );
}
export function Cancelled({ s, onNew }: { s: EventState; onNew: () => void }) {
  return (
    <div className="col fillv" style={{ gap: 18 }}>
      <div className="mono label" style={{ color: 'var(--dim)' }}>{s.code}</div>
      <h1 className="glitch" style={{ fontSize: 32 }}>PROTOCOL TERMINATED.</h1>
      <p className="mono note" style={{ fontSize: 13 }}>THE OPERATOR HAS SHUT DOWN THIS PROTOCOL.</p>
      <button className="btn" onClick={onNew}>Return to the Cube</button>
    </div>
  );
}
