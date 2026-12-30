import { useEffect, useRef, useState } from 'react';
import { stadiumSeats } from './seats';
import type { Action, EventState } from '../shared/engine';
import { ROSTER, nameOf } from '../domain/profiles';
import { DEFAULT_DRAFT as D, cardsLeft, pickIndex, totalPicks, dirLabel } from '../domain/draft';
import { standings, Match, sittingOut, Standing } from '../domain/league';
import { deView, deColumns, deLabel } from '../domain/double';
import { groupTables, GROUP_NAMES } from '../domain/groups';
import { advanceOdds, oddsLabel, LiveLife } from '../domain/odds';
import { KoMatch } from '../domain/knockout';
import { FORMATS, CUBES, describeFormat, formatName, cutSize, cutFor, formatGuide, tiebreakShort, MIN_PLAYERS, MAX_PLAYERS, CARDS_PER_PLAYER, FormatId } from '../domain/event';
import { rankRows, totalRounds, koLabel, rolling, canStart, boardMatches, nextMatchOf, aheadMatch } from '../shared/engine';
import { roundName } from '../domain/bracket';
import type { SwissStanding } from '../domain/swiss';
import { HeroCube, photoOf } from './Fx';
import { MatchOutcome, ManualScore, ConsoleMatch } from './LifeCounter';

const N2 = (n: number) => String(n).padStart(2, '0');
const HOLD_MS = 700;

export interface Ctx {
  s: EventState; me: string | null; now: number; busy: boolean; myVote: string | null;
  act: (a: Action) => void; openCounter: (id: string) => void;
  /** life totals of every running match (live ADV) */ lives?: Record<string, LiveLife>;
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
export function Entry({ onEnter, onAbort, onProfiles, resume }: { onEnter: () => void; onAbort: () => void; onProfiles: () => void; resume: string | null }) {
  return (
    <div className="col center fillv" style={{ gap: 18 }}>
      <HeroCube />
      <div className="mono label" style={{ fontSize: 10, color: 'var(--dim)', letterSpacing: '.2em' }}>SYSTEM v1.0 // {ROSTER.length} SUBJECT PROFILES ON RECORD</div>
      <h1 style={{ fontSize: 30 }}>YOU ARE ABOUT TO ENTER THE CUBE<b className="acc">{'³'}</b></h1>
      <p className="mono" style={{ margin: 0, fontSize: 13, color: 'var(--mute)', letterSpacing: '.08em' }}>ARE YOU SURE YOU WANT TO PROCEED?<span className="blink acc">_</span></p>
      <div className="col" style={{ width: '100%', gap: 10 }}>
        <button className="btn solid" style={{ height: 56, fontSize: 16 }} onClick={onEnter}>{resume ? `Reconnect as ${resume}` : 'Enter the Cube'}</button>
        <div className="grid2">
          <button className="btn" onClick={onProfiles}>Profiles</button>
          <button className="btn ghost" onClick={onAbort}>Abort</button>
        </div>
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
export function Select({ sel, onSel, onLock, active, busy, error, onWatch, code, onCode }: {
  sel: string | null; onSel: (id: string) => void; onLock: () => void; active: EventState | null; busy: boolean; error: string | null; onWatch: (() => void) | null;
  /** null while the server has not asked for the group code */ code: string | null; onCode: (c: string) => void;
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
      <div className="dock col">
        {error && <div className="alarm col" role="alert" style={{ gap: 0 }}><div className="stripes" /><div className="mono" style={{ fontSize: 11, color: '#F0C8C4' }}>{error}</div></div>}
        {code !== null && (
          <input autoFocus className="mono" aria-label="Group code" placeholder="GROUP CODE" value={code} maxLength={64} autoCapitalize="characters" autoComplete="off" spellCheck={false}
            onChange={(e) => onCode(e.target.value)} style={{ height: 44, fontSize: 18, letterSpacing: '.2em', textAlign: 'center', background: 'transparent', color: 'inherit', border: '1.5px solid var(--line2)' }} />
        )}
        <div className="panel row">
          <div>
            <div className="mono label" style={{ fontSize: 10 }}>{p ? 'IDENTITY SELECTED' : 'AWAITING SELECTION'}</div>
            <div style={{ fontSize: 22, fontWeight: 700, letterSpacing: '.08em', color: 'var(--a)' }}>{p?.name ?? '— NONE —'}</div>
          </div>
          <button className="btn solid" disabled={!p || busy} onClick={onLock}>{busy ? 'Linking…' : running && !inEvent.has(sel ?? '') ? 'Lock in' : 'Lock in'}</button>
        </div>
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
/** "?" — how a format runs for this number of players, with the tiebreak criteria in order. */
export function FormatSheet({ f, n, onClose }: { f: string; n: number; onClose: () => void }) {
  const g = formatGuide(f as FormatId, n);
  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-label={`How ${g.name} works`} onClick={onClose}>
      <div className="sheet-in panel col" style={{ gap: 10 }} onClick={(e) => e.stopPropagation()}>
        <div className="row">
          <span className="mono kicker">{`// HOW IT RUNS · ${n} PLAYERS`}</span>
          <button className="iconbtn" aria-label="Close" onClick={onClose}>{'✕'}</button>
        </div>
        <b style={{ fontSize: 20, letterSpacing: '.06em' }}>{g.name}</b>
        <ol className="mono sheet-list">{g.lines.map((l) => <li key={l}>{l}</li>)}</ol>
        <span className="mono label">TIEBREAK · IN THIS ORDER</span>
        <ol className="mono sheet-list">{g.tiebreak.map((l) => <li key={l}>{l}</li>)}</ol>
        <span className="mono note">{`ESTIMATED DURATION ${g.duration}`}</span>
        <button className="btn" onClick={onClose}>Got it</button>
      </div>
    </div>
  );
}
const HelpBtn = ({ name, onClick }: { name: string; onClick: () => void }) => (
  <button className="qbtn mono" aria-label={`How ${name} works`} title="How it works" onClick={onClick}>?</button>
);

export function Vote({ s, me, now, act, busy, myVote }: Ctx) {
  const [help, setHelp] = useState<string | null>(null);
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
          const opt = (
            <button key={c.id} className={`opt ${y ? 'mine' : ''} ${tied ? 'tied' : ''} ${hot ? 'hot' : ''}`} disabled={!canVote || busy} aria-pressed={y}
              onClick={() => act({ type: 'castVote', choice: c.id })}>
              <div className="bar" style={{ width: `${(cnt / n) * 100}%` }} />
              <span><b>{c.name}</b><small className="mono">{K ? `MIN ${n * CARDS_PER_PLAYER} CARDS FOR ${n} SUBJECTS` : describeFormat(c.id as FormatId, n)}</small></span>
              <span className="mono" style={{ fontSize: 12, fontWeight: 700 }}>{shown ? `${cnt}/${n}` : y ? 'YOUR VOTE' : ''}</span>
            </button>
          );
          return K ? opt : <div key={c.id} className="optrow">{opt}<HelpBtn name={c.name} onClick={() => setHelp(c.id)} /></div>;
        })}
      </div>
      {v.by !== 'only' && (
        <div className="panel col" style={{ gap: 8 }}>
          <div className="mono row label"><span>VOTES CAST</span><b className="acc">{s.players.filter((p) => v.cast[p]).length}/{n}</b></div>
          <div className="grid4">{s.players.map((p) => <div key={p} className={`chip mono ${v.cast[p] ? 'on' : ''} ${p === me ? 'me' : ''}`}>{nameOf(p)}</div>)}</div>
        </div>
      )}
      {help && <FormatSheet f={help} n={n} onClose={() => setHelp(null)} />}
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
      <div className="table oval">
        <div className="felt">
          <span className="mono" style={{ fontSize: 10, color: 'var(--dim)', letterSpacing: '.2em' }}>TABLE</span>
          <span className="mono acc" style={{ fontSize: 11 }}>PACK 1 {dirLabel(1)}</span>
        </div>
        {stadiumSeats(k, { w: 300, h: 400 }, { w: 228, h: 336 }).map((pos, n) => {
          const p = s.seats[n];
          return (
            <div key={p} className={`node ph ${p === me ? 'me' : ''}`} style={{ left: `${pos.left}%`, top: `${pos.top}%` }}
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
      sent.current = true; setPending(true); setHoldAt(0); act({ type: 'confirmPick', pick: key });
    }
    if (!holding) sent.current = false;
  }, [now, holding, holdAt, pending, act, key]);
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
          onClick={(e) => { if (e.detail === 0 && started && !mineOk && !pending) { setPending(true); act({ type: 'confirmPick', pick: key }); } }}>
          <div className="fillbar" style={{ width: `${fill}%` }} />
          <span>{!started ? 'STAND BY…' : mineOk ? 'INPUT RECEIVED ✓' : pending ? 'TRANSMITTING…' : holding ? 'TRANSMITTING…' : 'HOLD TO TRANSMIT'}</span>
        </button>
      ) : <div className="pending mono">SPECTATOR // DRAFT IN PROGRESS</div>}
      {mineOk && !d.transferUntil && <button className="linkbtn mono" disabled={busy} onClick={() => act({ type: 'retract', pick: key })}>RETRACT TRANSMISSION</button>}
    </div>
  );
}

// ───────── deckbuilding ─────────
const upClock = (ms: number) => { const t = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), x = t % 60; return h ? `${h}:${N2(m)}:${N2(x)}` : `${N2(m)}:${N2(x)}`; };
export function Deckbuilding({ s, me, now, act, busy }: Ctx) {
  const dk = s.deck!, n = s.players.length;
  const mine = me ? dk.ready[me] : undefined, inIt = !!me && s.players.includes(me);
  const nReady = s.players.filter((p) => dk.ready[p] !== undefined).length;
  const next = s.format === 'single_elim' || s.format === 'double_elim' ? 'THE ELIMINATION DRAW' : s.format === 'groups' ? 'THE GROUP DRAW' : 'ROUND 1 PAIRINGS';
  return (
    <div className="col">
      <div className="mono kicker">{'// DECKBUILDING · NO TIME LIMIT'}</div>
      <h1>BUILD YOUR DECK.</h1>
      <div className="panel col center" style={{ gap: 6, padding: 18 }}>
        <span className="mono label">TIME SPENT BUILDING</span>
        <div className="timer acc" aria-live="off">{upClock(now - dk.startedAt)}</div>
        <span className="mono note">{`THE CLOCK ONLY COUNTS UP. ${next} APPEAR WHEN EVERYONE IS READY.`}</span>
      </div>
      {inIt && (mine === undefined
        ? <button className="btn solid" style={{ height: 64, fontSize: 18 }} disabled={busy} onClick={() => act({ type: 'deckReady', ready: true })}>Ready</button>
        : <div className="col" style={{ gap: 6 }}>
            <div className="verdict"><span className="mono label" style={{ fontSize: 10 }}>YOUR DECK IS LOCKED</span><b className="acc" style={{ fontSize: 20 }}>{`READY AT ${upClock(mine - dk.startedAt)}`}</b></div>
            <button className="linkbtn mono" disabled={busy} onClick={() => act({ type: 'deckReady', ready: false })}>NOT READY AFTER ALL · BACK TO BUILDING</button>
          </div>)}
      <div className="panel col" style={{ gap: 8 }}>
        <div className="mono row label"><span>READY</span><b className="acc">{nReady}/{n}</b></div>
        <div className="col" style={{ gap: 4 }}>
          {[...s.players].sort((a, b) => (dk.ready[a] ?? Infinity) - (dk.ready[b] ?? Infinity)).map((p) => (
            <div key={p} className={`mrow mono ${p === me ? 'oprow' : ''}`} style={{ gridTemplateColumns: '1fr auto' }}>
              <span className={dk.ready[p] !== undefined ? 'acc' : ''}>{nameOf(p)}</span>
              <span className="st" style={{ color: dk.ready[p] !== undefined ? 'var(--a)' : 'var(--dim)' }}>{dk.ready[p] !== undefined ? `READY ${upClock(dk.ready[p] - dk.startedAt)}` : 'BUILDING…'}</span>
            </div>
          ))}
        </div>
      </div>
      {me === s.host && nReady < n && (
        <button className="linkbtn mono" disabled={busy} onClick={() => act({ type: 'hostStartPlay' })}>{`OPERATOR · START PLAY NOW (${n - nReady} NOT READY)`}</button>
      )}
    </div>
  );
}

// ───────── league ─────────
const STATUS: Record<string, string> = { ready: 'AWAITING START', in_progress: 'MATCH CLOCK RUNNING', awaiting_confirmation: 'AWAITING CONFIRMATION', completed: 'OUTCOME LOGGED' };
const clock = (ms: number) => { const m = Math.max(0, Math.floor(ms / 60000)); return `${Math.floor(m / 60)}:${N2(m % 60)}`; };
const gameWins = (m: ConsoleMatch) => ({ a: (m.games ?? []).filter((g) => g.winner === m.a).length, b: (m.games ?? []).filter((g) => g.winner === m.b).length });
/** Controls shared by league and knockout matches for the two players in it. */
function MatchControls({ m, me, busy, act, openCounter, bestOf, host }: { m: ConsoleMatch; bestOf: 2 | 3; host?: boolean } & Pick<Ctx, 'me' | 'act' | 'busy' | 'openCounter'>) {
  const inIt = me === m.a || me === m.b || !!host;
  if (!inIt) return null;
  if (m.status === 'ready') return <button className="btn solid" disabled={busy} onClick={() => { act({ type: 'matchStart', id: m.id }); openCounter(m.id); }}>Start match</button>;
  if (m.status === 'in_progress') {
    const n = (m.games?.length ?? 0) + 1;
    return (
      <div className="col" style={{ gap: 8 }}>
        <button className="btn solid lifebtn" onClick={() => openCounter(m.id)}>Open match console · game {n}</button>
        <ManualScore m={m} me={me} host={host} bestOf={bestOf} busy={busy} act={act} />
      </div>
    );
  }
  if (m.status === 'awaiting_confirmation') return <MatchOutcome m={m} me={me} host={host} busy={busy} act={act} bestOf={bestOf} />;
  return null;
}
function MatchCard({ m, me, now, act, busy, openCounter, wait }: { m: Match; /** rolling league: the opponent is still playing */ wait?: string } & Pick<Ctx, 'me' | 'now' | 'act' | 'busy' | 'openCounter'>) {
  const meA = m.a === me, opp = meA ? m.b : m.a;
  const w = m.score ?? (m.status === 'in_progress' ? gameWins(m) : null);
  const score = w ? (meA ? `${w.a}–${w.b}` : `${w.b}–${w.a}`) : 'VS';
  const lab = m.status === 'awaiting_confirmation' ? 'CONFIRM OUTCOME' : m.status === 'in_progress' ? `GAME ${(m.games?.length ?? 0) + 1}` : STATUS[m.status];
  return (
    <div className="panel hot col" style={{ gap: 10, padding: 14 }}>
      <div className="mono row" style={{ fontSize: 10, color: 'var(--mute)', letterSpacing: '.14em' }}>
        <span>{m.status === 'ready' ? `YOUR NEXT MATCH // ROUND ${m.round}` : `YOUR MATCH // T${m.table}`}</span>
        <span className="acc">{wait ? 'WAITING' : lab}{m.status === 'in_progress' && m.startedAt ? ` · ${clock(now - m.startedAt)}` : ''}</span>
      </div>
      <div className="vs">
        <div className="who"><Avatar id={me} on size={64} />{nameOf(me)}</div>
        <span className="mono score">{score}</span>
        <div className="who"><Avatar id={opp} size={64} />{nameOf(opp)}</div>
      </div>
      {wait ? <div className="mono note center" style={{ color: 'var(--a)', letterSpacing: '.12em' }}>{wait}</div>
        : <MatchControls m={m} me={me} busy={busy} act={act} openCounter={openCounter} bestOf={2} />}
    </div>
  );
}
/** Groups: one table per group, the top 2 above the line (with 3 groups the 2nd competes for the best 2nd). */
function GroupStandings({ s, me }: { s: EventState; me: string | null }) {
  const L = s.league!, groups = L.groups!, tables = groupTables(groups, L.matches, nameOf), three = groups.length === 3;
  const row = (r: Standing, i: number) => (
    <div key={r.id} className={`std mono ${i < 2 ? 'top' : ''} ${r.id === me ? 'me' : ''} ${i === (three ? 0 : 1) ? 'cut' : ''}`}>
      <span style={{ color: i < 2 ? 'var(--a)' : '#4E5A68' }}>{r.rank}{r.shared ? '=' : ''}</span><span className="n">{nameOf(r.id)}</span>
      <span>{r.played}</span><span>{r.won}</span><span>{r.drawn}</span><span>{r.lost}</span><b className="r">{r.points}</b>
      <span className="r">{r.gameDiff > 0 ? `+${r.gameDiff}` : r.gameDiff}</span>
    </div>
  );
  return (
    <>
      {tables.map((rows, g) => (
        <div key={g} className="panel col" style={{ gap: 2, padding: '10px 12px' }}>
          <div className="std head mono"><span>{GROUP_NAMES[g]}</span><span>GROUP {GROUP_NAMES[g]}</span><span>P</span><span>W</span><span>D</span><span>L</span><span className="r">PTS</span><span className="r" title="GAME DIFFERENCE">GD</span></div>
          {rows.map(row)}
        </div>
      ))}
      <span className="mono x3note">{`TIEBREAK // ${tiebreakShort('groups')}`}</span>
      <span className="mono x3note">{three ? 'GROUP WINNERS + THE BEST 2ND (PTS › GAME DIFF › TIEBREAK) GO TO THE SEMIFINALS' : 'TOP 2 OF EACH GROUP → SEMIFINALS 1A–2B · 1B–2A'}</span>
    </>
  );
}
export function Standings({ s, me, lives }: { s: EventState; me: string | null; lives?: Record<string, LiveLife> }) {
  if (s.league?.kind === 'groups') return <GroupStandings s={s} me={me} />;
  const f = s.format ?? 'champions', L = s.league, swiss = L?.kind === 'swiss';
  const cut = Math.max(1, cutFor(f, s.players.length));
  const rows = rankRows(s);
  const odds = L && !swiss ? advanceOdds(s.players, L.schedule, L.matches, cut, lives ?? {}) : null;
  const liveNow = !!L && L.matches.some((m) => m.status === 'in_progress' || m.status === 'awaiting_confirmation');
  return (
    <div className="panel col" style={{ gap: 2, padding: '10px 12px' }}>
      <div className="std head mono"><span>#</span><span>SUBJECT</span><span>P</span><span>W</span><span>D</span><span>L</span><span className="r">PTS</span>
        {swiss ? <span className="r" title="BUCHHOLZ: SUM OF YOUR OPPONENTS' POINTS">BH</span> : <span className="r" title="P(ADVANCE) IF EVERY GAME IS 50/50">ADV</span>}</div>
      {rows.map((r, i) => {
        const o = odds?.by.get(r.id);
        return (
          <div key={r.id} className={`std mono ${i < cut ? 'top' : ''} ${r.id === me ? 'me' : ''} ${i === cut - 1 ? 'cut' : ''}`}>
            <span style={{ color: i < cut ? 'var(--a)' : '#4E5A68' }}>{r.rank}{r.shared ? '=' : ''}</span><span className="n">{nameOf(r.id)}</span>
            <span>{r.played}</span><span>{r.won}</span><span>{r.drawn}</span><span>{r.lost}</span><b className="r">{r.points}</b>
            {swiss ? <span className="r">{(r as SwissStanding).bh}</span>
              : <span className={`r x3adv ${o?.sure ? (o.p > 0.5 ? 'in' : 'out') : ''}`}>{oddsLabel(o)}</span>}
          </div>
        );
      })}
      <span className="mono x3note">{`TIEBREAK // ${tiebreakShort(f)}`}</span>
      {odds && <span className="mono x3note">{`ADV // CHANCE TO MAKE TOP ${cut}${liveNow ? ' // LIVE: MATCHES IN PROGRESS USE THEIR SCORE AND LIFE TOTALS' : ''} // FUTURE GAMES 50/50 // ${odds.exact ? 'EXACT' : 'SIMULATED x20K'}`}</span>}
      {swiss && <span className="mono x3note">{'BH // BUCHHOLZ: SUM OF THE POINTS OF EVERY OPPONENT YOU PLAYED'}</span>}
    </div>
  );
}
export function League(c: Ctx) {
  const { s, me, now, act, busy } = c;
  const L = s.league!, n = L.round + 1, roll = rolling(L), cur = boardMatches(L);
  const [help, setHelp] = useState(false);
  const f = s.format ?? 'champions', swiss = L.kind === 'swiss', total = totalRounds(L);
  // rolling leagues (Champions League, Groups): my next match as soon as it exists, even while my opponent still plays
  // (a match I am playing comes first: playing ahead leaves an earlier match of mine still waiting)
  const playingMine = roll && me ? L.matches.find((x) => (x.a === me || x.b === me) && (x.status === 'in_progress' || x.status === 'awaiting_confirmation')) : undefined;
  const mine = roll ? (me ? playingMine ?? nextMatchOf(L, me) ?? cur.find((m) => m.a === me || m.b === me) : undefined) : cur.find((m) => m.a === me || m.b === me);
  const busyWith = (p: string) => L.matches.find((x) => (x.a === p || x.b === p) && (x.status === 'in_progress' || x.status === 'awaiting_confirmation')) ?? L.matches.find((x) => (x.a === p || x.b === p) && x.status !== 'completed' && mine && x.round < mine.round);
  const waitFor = roll && mine && mine.status === 'ready' && !canStart(L, mine, s.away) ? [mine.a, mine.b].filter((p) => p !== me && (s.away?.includes(p) || busyWith(p))) : [];
  const iAmAway = !!me && !!s.away?.includes(me);
  const wait = iAmAway && mine?.status === 'ready' ? 'YOU ARE MARKED AWAY' : waitFor.length ? `WAITING FOR ${waitFor.map((p) => { const x = busyWith(p); return s.away?.includes(p) ? `${nameOf(p)} (AWAY)` : `${nameOf(p)}${x && x.status !== 'ready' ? ` (T${x.table})` : ''}`; }).join(' · ')}` : undefined;
  const ahead = roll && me ? aheadMatch(L, me, s.away) : null;
  const isOp = !!me && s.host === me;
  const others = cur.filter((m) => m !== mine && m !== ahead);
  const sit = sittingOut(L.schedule[L.round]), groups = L.kind === 'groups';
  const cut = cutFor(f, s.players.length);
  const done = cur.length > 0 && cur.every((m) => m.status === 'completed');
  const grp = (p: string) => (groups ? GROUP_NAMES[L.groups!.findIndex((g) => g.includes(p))] : '');
  const last = L.round >= total - 1;
  return (
    <div className="col">
      <div className="row">
        <b style={{ fontSize: 22, letterSpacing: '.08em' }}>{swiss ? 'SWISS ' : groups ? 'GROUP ' : ''}ROUND {n}/{total}</b>
        <span className="row" style={{ gap: 6 }}>
          <span className="mono" style={{ fontSize: 10, color: 'var(--mute)' }}>{cut === 1 ? 'BEST RECORD WINS' : groups ? (L.groups!.length === 3 ? 'WINNERS + BEST 2ND ADVANCE' : 'TOP 2 PER GROUP ADVANCE') : `TOP ${cut} ADVANCE`}</span>
          <HelpBtn name={formatName(f)} onClick={() => setHelp(true)} />
        </span>
      </div>
      {help && <FormatSheet f={f} n={s.players.length} onClose={() => setHelp(false)} />}
      {!!me && sit.includes(me) && (
        <div className="panel hot col center" style={{ gap: 4, padding: 14 }}>
          <span className="mono label">STANDBY ROUND</span>
          <b className="acc" style={{ fontSize: 18, letterSpacing: '.08em' }}>NO MATCH ASSIGNED. YOU HAVE A BYE.</b>
          <span className="mono" style={{ fontSize: 10, color: 'var(--dim)' }}>{swiss ? 'A SWISS BYE COUNTS AS A 2–0 WIN (3 PTS)' : 'BYES AWARD NO POINTS'}</span>
        </div>
      )}
      {mine && <MatchCard m={mine} {...c} wait={wait} />}
      {roll && me && s.players.includes(me) && (
        <button className="btn ghost sm" disabled={busy} onClick={() => act({ type: 'setAway', player: me, away: !iAmAway })}>{iAmAway ? "I'M BACK" : "I'M AWAY (DON'T WAIT FOR ME)"}</button>
      )}
      {ahead && me && (
        <div className="panel hot col" style={{ gap: 8, padding: 14 }}>
          <div className="mono row" style={{ fontSize: 10, color: 'var(--mute)', letterSpacing: '.14em' }}>
            <span>FREE NOW // PLAY AHEAD</span><span className="acc">ROUND {ahead.round}</span>
          </div>
          <div className="mono" style={{ fontSize: 12, letterSpacing: '.08em' }}>{nameOf(ahead.a === me ? ahead.b : ahead.a)} IS FREE TOO. DON'T WAIT: PLAY THIS ONE NOW.</div>
          <button className="btn solid" disabled={busy} onClick={() => { act({ type: 'matchStart', id: ahead.id }); c.openCounter(ahead.id); }}>Start match vs {nameOf(ahead.a === me ? ahead.b : ahead.a)}</button>
        </div>
      )}
      <div className="col" style={{ gap: 6 }}>
        {others.map((m) => {
          const op = isOp && m.status !== 'completed';
          const run = () => { if (m.status === 'ready') act({ type: 'matchStart', id: m.id }); c.openCounter(m.id); };
          const live = m.status === 'in_progress' ? gameWins(m) : null;
          return (
          <div key={m.id} className={`mrow mono ${op ? 'oprow' : ''}`} role={op ? 'button' : undefined} tabIndex={op ? 0 : undefined}
            onClick={op ? run : undefined} aria-label={op ? `Run table ${m.table} as operator` : undefined}>
            <span style={{ color: 'var(--dim)' }}>{groups ? `${grp(m.a)}·` : ''}{m.status === 'ready' && roll ? `R${m.round}` : `T${m.table}`}</span><span>{nameOf(m.a)}</span>
            <span className="acc" style={{ textAlign: 'center' }}>{m.score ? `${m.score.a}–${m.score.b}` : live ? `${live.a}–${live.b}` : 'VS'}</span>
            <span className="r">{nameOf(m.b)}</span>
            <span className="st" style={{ color: m.status === 'completed' ? 'var(--dim)' : 'var(--a)' }}>
              {m.status === 'completed' ? 'COMPLETED' : m.status === 'ready' ? (op ? 'START ›' : 'READY') : m.status === 'awaiting_confirmation' ? (op ? 'CONFIRM ›' : 'CONFIRMING') : `${op ? 'OPEN › ' : 'LIVE '}${m.startedAt ? clock(now - m.startedAt) : ''}`}
            </span>
          </div>
          );
        })}
      </div>
      {sit.filter((p) => p !== me).map((p) => (
        <div key={p} className="mrow mono" style={{ gridTemplateColumns: '1fr auto' }}>
          <span style={{ color: 'var(--dim)' }}>BYE // {groups ? `GROUP ${grp(p)} · ` : ''}{nameOf(p)}</span><span className="st" style={{ color: 'var(--dim)' }}>{swiss ? '2–0 WIN' : 'NO MATCH'}</span>
        </div>
      ))}
      <Standings s={s} me={me} lives={c.lives} />
      {me && s.players.includes(me) && (!roll || last) && (
        <button className="btn solid" disabled={!done || busy} onClick={() => act({ type: 'nextRound' })}>
          {done ? (last ? (cut === 1 ? 'Decide the champion' : groups ? 'Close the groups' : `Lock top ${cut}`) : `Advance to round ${n + 1}`) : 'Round in progress'}
        </button>
      )}
    </div>
  );
}

// ───────── knockout ─────────
function KoCard({ m, label, me, act, busy, openCounter, host }: { m: KoMatch; label: string; host?: boolean } & Pick<Ctx, 'me' | 'act' | 'busy' | 'openCounter'>) {
  const done = m.status === 'completed';
  const side = (id: string) => `side ${done ? (m.winner === id ? 'win' : 'lose') : ''}`;
  const n = (m.games?.length ?? 0) + 1;
  const status = m.status === 'in_progress' ? (n === 3 ? 'GAME 3 // SUDDEN DEATH' : `GAME ${n}`) : ({ ready: 'AWAITING START', awaiting_confirmation: 'AWAITING CONFIRMATION', completed: 'RESOLVED' } as Record<string, string>)[m.status] ?? m.status;
  const cm: ConsoleMatch = { ...m, id: m.key };
  const w = gameWins(cm);
  const mid = done ? m.scoreLabel : m.score ? `${m.score.a}–${m.score.b}` : m.status === 'in_progress' ? `${w.a}–${w.b}` : 'VS';
  return (
    <div className="panel col ko" style={{ gap: 8 }}>
      <div className="mono row" style={{ fontSize: 10, letterSpacing: '.14em', color: 'var(--mute)' }}><span>{label}</span><span className={`acc ${n === 3 && m.status === 'in_progress' ? 'blink' : ''}`}>{status}</span></div>
      <div className="row">
        <span className={side(m.a)}><small className="mono" style={{ fontSize: 10, color: 'var(--dim)' }}>#{m.seedA} </small>{nameOf(m.a)}</span>
        <b className="mono acc">{mid}</b>
        <span className={side(m.b)}>{nameOf(m.b)}<small className="mono" style={{ fontSize: 10, color: 'var(--dim)' }}> #{m.seedB}</small></span>
      </div>
      <MatchControls m={cm} me={me} busy={busy} act={act} openCounter={openCounter} bestOf={3} host={host} />
    </div>
  );
}
export function Knockout(c: Ctx) {
  const k = c.s.ko!, po = k.po, host = c.me === c.s.host, el = k.el, de = k.de, tag = k.gc?.tag;
  const sfLabel = (m: KoMatch, n: 1 | 2) => (tag ? `SEMIFINAL // ${tag[m.a]} VS ${tag[m.b]}` : n === 1 ? 'SEMIFINAL // 1 VS 4' : 'SEMIFINAL // 2 VS 3');
  const poLabel = (m: KoMatch) => (m.grp !== undefined ? (m.grp < 0 ? `TIEBREAK R${m.po} // BEST 2ND` : `TIEBREAK R${m.po} // GROUP ${GROUP_NAMES[m.grp]} · SHARED 2ND`)
    : po?.cut === 1 ? `TITLE TIEBREAK R${m.po} // SHARED 1ST` : `TIEBREAK R${m.po} // SHARED #${po?.seed}`);
  const [help, setHelp] = useState(false);
  const f = c.s.format ?? 'champions';
  return (
    <div className="col">
      <div className="row">
        <div className="mono kicker">{el ? '// SINGLE ELIMINATION' : de ? '// DOUBLE ELIMINATION' : po?.cut === 1 ? '// TITLE TIEBREAK' : '// ELIMINATION PROTOCOL'}</div>
        <HelpBtn name={formatName(f)} onClick={() => setHelp(true)} />
      </div>
      {help && <FormatSheet f={f} n={c.s.players.length} onClose={() => setHelp(false)} />}
      <h1>ONE PLAYER WILL REMAIN.</h1>
      {po && po.keys.map((key) => k.tb?.[key] && <KoCard key={key} m={k.tb[key]} label={poLabel(k.tb[key])} {...c} host={host} />)}
      {po && !po.done && po.byes.length > 0 && <div className="pending mono">{`TIEBREAK BYE // ${po.byes.map(nameOf).join(' \u00B7 ')}`}</div>}
      {el ? <ElimBracket {...c} host={host} /> : de ? <DoubleBracket {...c} host={host} /> : (
        <>
          {k.sf1 && <KoCard m={k.sf1} label={sfLabel(k.sf1, 1)} {...c} host={host} />}
          {k.sf2 && <KoCard m={k.sf2} label={sfLabel(k.sf2, 2)} {...c} host={host} />}
          {k.final ? <KoCard m={k.final} label={k.sf1 ? 'FINAL' : 'FINAL // 1 VS 2'} {...c} host={host} />
            : po?.cut !== 1 && <div className="pending mono">{po && !po.done ? 'BRACKET // AWAITING TIEBREAK' : 'FINAL // AWAITING SEMIFINAL OUTCOMES'}</div>}
        </>
      )}
    </div>
  );
}
/** Single elimination, round by round: matches, byes and slots still waiting for a winner. */
function ElimBracket(c: Ctx & { host: boolean }) {
  const k = c.s.ko!, el = k.el!;
  const rounds = Array.from({ length: el.rounds }, (_, i) => i + 1);
  return (
    <>
      {rounds.map((r) => {
        const slots = Array.from({ length: el.size / 2 ** r }, (_, i) => i + 1);
        return (
          <div key={r} className="col" style={{ gap: 8 }}>
            <span className="mono label">{roundName(el.size, r)}</span>
            {slots.map((i) => {
              const key = r === el.rounds ? 'final' : `e${r}_${i}`;
              const m = key === 'final' ? k.final : k.em?.[key];
              if (m) return <KoCard key={key} m={m} label={`${koLabel(c.s, key)} // #${m.seedA} VS #${m.seedB}`} {...c} />;
              const a = el.adv[r - 1][2 * i - 2], b = el.adv[r - 1][2 * i - 1];
              if (a === null || b === null) {
                const who = a || b;
                return who ? <div key={key} className="pending mono">{`BYE // ${nameOf(who)} → ${roundName(el.size, r + 1)}`}</div> : null;
              }
              return <div key={key} className="pending mono">{`${roundName(el.size, r)} ${r === el.rounds ? '' : i} // AWAITING ${roundName(el.size, r - 1)} RESULTS`}</div>;
            })}
          </div>
        );
      })}
    </>
  );
}

/** Double elimination: upper rounds, lower rounds, grand final(s). The player's own matches come first. */
function DoubleBracket(c: Ctx & { host: boolean }) {
  const k = c.s.ko!, de = k.de!;
  const all: Record<string, KoMatch> = { ...(k.em ?? {}), ...(k.final ? { final: k.final } : {}) };
  const v = deView(de, all);
  const lives = (p: string) => 2 - Object.values(all).filter((m) => m.status === 'completed' && m.winner && m.winner !== p && (m.a === p || m.b === p)).length;
  const meIn = !!c.me && de.seeds.includes(c.me) && !c.s.champion;
  return (
    <>
      {meIn && <div className="mono label" style={{ textAlign: 'center' }}>{lives(c.me!) === 2 ? 'UPPER BRACKET // TWO LIVES LEFT' : lives(c.me!) === 1 ? 'LOWER BRACKET // ONE LIFE LEFT — LOSE AND YOU ARE OUT' : 'ELIMINATED'}</div>}
      {(() => { const cols = deColumns(de.size), open = (col: { keys: string[] }) => col.keys.some((key) => (all[key] && all[key].status !== 'completed') || (!all[key] && !v.res[key] && key !== 'gf2'));
        return [...cols.filter(open), ...cols.filter((x) => !open(x)).reverse()]; })().map((col) => {
        const rows = col.keys.map((key) => {
          const m = all[key];
          if (m) return <KoCard key={key} m={m} label={`${deLabel(de.size, key)}${key === 'final' ? ' // UPPER VS LOWER' : ''}`} {...c} />;
          if (key === 'gf2') return null; // only exists if the lower champion wins the grand final
          const w = v.who[key];
          if (w && (w[0] === null || w[1] === null)) {
            const who = w[0] ?? w[1];
            return who ? <div key={key} className="pending mono">{`BYE // ${nameOf(who)} — ${deLabel(de.size, key)}`}</div> : null;
          }
          if (v.res[key]) return null;
          return <div key={key} className="pending mono">{`${deLabel(de.size, key)} // AWAITING RESULTS`}</div>;
        }).filter(Boolean);
        if (!rows.length) return null;
        return (
          <div key={col.title} className="col" style={{ gap: 8 }}>
            <span className="mono label" style={{ color: col.side === 'l' ? '#ff8a5c' : undefined }}>{col.title}</span>
            {rows}
          </div>
        );
      })}
    </>
  );
}

// ───────── end states ─────────
export function Champion({ s, onNew }: { s: EventState; onNew: () => void }) {
  const r = s.league ? rankRows(s).find((x) => x.id === s.champion) : null;
  const swissOnly = s.format === 'swiss';
  return (
    <div className="col center fillv" style={{ gap: 16 }}>
      <div className="stage"><div className="rays" style={{ opacity: 0.85 }} /><div className="champframe"><Avatar id={s.champion} on /></div></div>
      <div className="mono label" style={{ fontSize: 11, letterSpacing: '.2em' }}>THE CUBE HAS CHOSEN ITS CHAMPION.</div>
      <div className="champname">{nameOf(s.champion)}</div>
      {r && <div className="mono" style={{ fontSize: 12, color: '#C9D2DC' }}>{s.league?.kind === 'swiss' ? 'SWISS' : s.league?.kind === 'groups' ? 'GROUPS' : 'LEAGUE'} {r.won}W {r.drawn}D {r.lost}L // {r.points} PTS // {swissOnly ? 'BEST RECORD' : 'UNDEFEATED IN ELIMINATION'}</div>}
      {!r && s.format === 'single_elim' && <div className="mono" style={{ fontSize: 12, color: '#C9D2DC' }}>{`SINGLE ELIMINATION // ${s.ko?.el?.rounds ?? ''} ROUNDS // NEVER LOST A MATCH`}</div>}
      {!r && s.format === 'double_elim' && (() => {
        const lost = [...Object.values(s.ko?.em ?? {}), s.ko?.final].filter((m) => m && m.status === 'completed' && (m.a === s.champion || m.b === s.champion) && m.winner !== s.champion).length;
        return <div className="mono" style={{ fontSize: 12, color: '#C9D2DC' }}>{`DOUBLE ELIMINATION // ${lost ? 'CAME BACK FROM ONE LOSS' : 'NEVER LOST A MATCH'}`}</div>;
      })()}
      <div className="mono" style={{ fontSize: 10, letterSpacing: '.14em', color: s.official ? 'var(--a)' : 'var(--dim)' }}>{s.official ? 'OFFICIAL EDITION // ADDED TO THE PROFILES' : 'NOT AN OFFICIAL EDITION // THE OPERATOR CAN MARK IT IN OPS'}</div>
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
