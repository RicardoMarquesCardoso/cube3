// TV central (…/cube3/#central): a read-only big screen for the PC connected to the TV.
// It shows a link code; the operator types it in OPS → LINK CENTRAL; from then on the TV follows the event,
// from the lobby to the champion. Sound plays here only (after one click, browsers require it).
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as net from '../client/net';
import { advance, EventState, rankRows, totalRounds, koAll, koLabel, KoMatch } from '../shared/engine';
import { nameOf, isBot } from '../domain/profiles';
import { formatName, cutFor, tiebreakShort, describeFormat, FormatId } from '../domain/event';
import { advanceOdds, oddsLabel } from '../domain/odds';
import { roundName } from '../domain/bracket';
import { dirLabel, passDirection, pickIndex, totalPicks } from '../domain/draft';
import { sittingOut, type Match } from '../domain/league';
import { groupTables, GROUP_NAMES } from '../domain/groups';
import { deColumns, deNodes, deView, deLoserOut } from '../domain/double';
import type { SwissStanding } from '../domain/swiss';
import { photoOf, tone, Background } from './Fx';
import { qrMatrix, qrPath } from '../domain/qr';
import { commentary, recap, Line, Recap } from '../shared/commentary';
import { feedOf, FeedMatch, FeedItem, EDGE } from './feed';
import { stadiumSeats, stadiumPath } from './seats';
import { woundState, woundLevel } from '../domain/life';
import { WOUNDS } from './photos';
import { useNarrator, NarratorStrip } from './Narrator';
import { useMoments, TvMoment } from './Moments';

/** The app's own address (no #central), so phones scanning the TV land on the app. */
const appUrl = () => { try { return `${location.origin}${location.pathname}${location.search}`; } catch { return 'https://ricardomarquescardoso.github.io/cube3/'; } };
function Qr({ text, size }: { text: string; size: string }) {
  const q = useMemo(() => { try { return qrPath(qrMatrix(text)); } catch { return null; } }, [text]);
  if (!q) return null;
  return (
    <svg className="tv-qr" viewBox={`0 0 ${q.size} ${q.size}`} style={{ width: size, height: size }} role="img" aria-label={`QR code for ${text}`} shapeRendering="crispEdges">
      <rect width={q.size} height={q.size} fill="#fff" /><path d={q.d} fill="#05070a" />
    </svg>
  );
}
const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function myCode(): string {
  try {
    const k = 'cube3.central.code', c = localStorage.getItem(k);
    if (c && /^[A-Z0-9]{6}$/.test(c)) return c;
    const a = new Uint32Array(6); crypto.getRandomValues(a);
    const n = Array.from(a, (x) => ALPHA[x % ALPHA.length]).join('');
    localStorage.setItem(k, n); return n;
  } catch { return 'CUBE33'; }
}
const N2 = (n: number) => String(n).padStart(2, '0');
const clock = (ms: number) => { const t = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60; return h ? `${h}:${N2(m)}:${N2(s)}` : `${N2(m)}:${N2(s)}`; };
const down = (ms: number) => { const t = Math.max(0, Math.ceil(ms / 1000)); return `${N2(Math.floor(t / 60))}:${N2(t % 60)}`; };
const PHASE: Record<string, string> = { lobby: 'LOBBY', vote: 'ELECTION', seating: 'SEATING', draft: 'DRAFT', deckbuilding: 'DECKBUILDING', league: 'LEAGUE', ko: 'ELIMINATION', champion: 'RESOLVED', cancelled: 'TERMINATED' };

/** A player's face. With `life`, it shows the wounded portrait for that life (Normal 16+, Wounded 11–15,
 *  Badly wounded ≤10, like the table console), crossfading between the three and framed by the wound level. */
function Face({ id, size, lit, dim, life }: { id: string; size: number; lit?: boolean; dim?: boolean; life?: number }) {
  const src = photoOf(id), set = life !== undefined ? WOUNDS[id] : undefined;
  const w = life !== undefined ? woundState(life) : null;
  return (
    <div className={`tv-face ${lit ? 'lit' : ''} ${dim ? 'dim' : ''} ${w ? `wd w${woundLevel(w)}` : ''}`} style={{ width: size, height: size }}>
      {set ? WOUND_STATES.map((k) => <img key={k} src={set[k] ?? set.normal ?? src} alt="" className={k === w ? 'on' : ''} />)
        : src ? <img src={src} alt="" /> : <span style={{ fontSize: `${Math.round(size * 0.26)}px` }}>{isBot(id) ? 'BOT' : nameOf(id).slice(0, 2)}</span>}
    </div>
  );
}
const WOUND_STATES = ['normal', 'ferido', 'muito_ferido'] as const;

export function Central() {
  const code = useMemo(myCode, []);
  const [snap, setSnap] = useState<net.Snapshot | null>(null);
  const [linked, setLinked] = useState<string | null>(null);
  const [link, setLink] = useState<net.LinkState>('polling');
  const [lives, setLives] = useState<net.EventLives>({});
  // sound is on by default (VOICE ON); browsers only let audio start after a first click or key press,
  // so the first interaction anywhere on the TV page unlocks it
  const sound = true;
  const [, tick] = useState(0);
  const played = useRef(0), announced = useRef(0);
  const [banner, setBanner] = useState<{ text: string; until: number } | null>(null);
  const [voice, setVoice] = useState(true);
  useEffect(() => {
    const unlock = () => {
      tone(440, 0.01, 'sine');
      for (const e of ['pointerdown', 'keydown'] as const) window.removeEventListener(e, unlock);
    };
    for (const e of ['pointerdown', 'keydown'] as const) window.addEventListener(e, unlock);
    return () => { for (const e of ['pointerdown', 'keydown'] as const) window.removeEventListener(e, unlock); };
  }, []);
  const lines = useMemo<Line[]>(() => (snap ? commentary(snap.state) : []), [snap]);

  // clock: keep in step with the server
  useEffect(() => { void net.ping(); const t = setInterval(() => void net.ping(), 60000); return () => clearInterval(t); }, []);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 250); return () => clearInterval(t); }, []);
  // not linked: look at the active event until our code appears in it
  useEffect(() => {
    let off = false;
    const look = async () => {
      const a = await net.fetchActive();
      if (off) return;
      if (a && (a.state.centrals ?? []).includes(code)) { setLinked(a.id); setSnap(a); }
      else if (linked && a && a.id !== linked) { setLinked(null); setSnap(null); } // a new event: link again
    };
    void look();
    const t = setInterval(() => void look(), linked ? 15000 : 2500);
    return () => { off = true; clearInterval(t); };
  }, [code, linked]);
  // linked: follow the event live
  useEffect(() => {
    if (!linked) return;
    return net.watch(linked, (s) => {
      if (!(s.state.centrals ?? []).includes(code)) { setLinked(null); setSnap(null); return; }
      setSnap((c) => (!c || s.version >= c.version ? s : c));
    }, setLink);
  }, [linked, code]);
  const wantLives = !!snap && (snap.state.phase === 'league' || snap.state.phase === 'ko');
  useEffect(() => { if (!wantLives || !linked) return; return net.watchEventLives(linked, setLives); }, [wantLives, linked]);
  // sound and announcements
  useEffect(() => {
    const s = snap?.state; if (!s) return;
    if (!played.current) played.current = s.fx.length ? s.fx[s.fx.length - 1].id : 0;
    for (const f of s.fx) if (f.id > played.current) { if (sound) tone(f.f, f.d, f.type); played.current = f.id; }
    if (s.announce && s.announce.seq !== announced.current) {
      announced.current = s.announce.seq;
      if (s.announce.until > net.now()) setBanner({ text: s.announce.text, until: Math.max(s.announce.until, net.now() + 3500) });
    }
  }, [snap, sound]);
  // the voice: THE CUBE plays the owner's recordings at the moments of the event (while VOICE is ON)
  const narr = useNarrator(snap?.state ?? null, net.now(), sound && voice);
  // big moments when a match is decided: the player in large, with their own phrase
  const moment = useMoments(snap?.state ?? null, net.now());

  const now = net.now();
  const s = snap ? advance(snap.state, now) : null;
  if (!s) {
    return (
      <div className="tv">
        <Background fps={20} />
        <div className="tv-link">
          <div className="tv-logo">CUBE<sup>3</sup> <span>// CENTRAL</span></div>
          <div className="tv-kicker">LINK THIS SCREEN TO THE PROTOCOL</div>
          <div className="tv-code" aria-label={`Link code ${code.split('').join(' ')}`}>{code.slice(0, 3)}<i>-</i>{code.slice(3)}</div>
          <ol className="tv-steps">
            <li>On the operator&apos;s phone open <b>OPS</b></li>
            <li>Tap <b>LINK CENTRAL</b> and type this code</li>
            <li>This screen follows the event until the champion. It never controls anything.</li>
          </ol>
          <div className="tv-note">ricardomarquescardoso.github.io/cube3 · WAITING FOR THE OPERATOR…</div>
        </div>
      </div>
    );
  }
  const f = s.format ?? 'champions';
  return (
    <div className={`tv tv-${s.phase} ${narr?.speaking ? 'talk' : ''}`}>
      <Background fps={20} />
      <header className="tv-head">
        <div className="tv-logo sm">CUBE<sup>3</sup></div>
        <div className="tv-meta">{s.code} · {s.cube ?? '—'} · {s.format ? formatName(f) : 'FORMAT PENDING'} · {s.players.length} SUBJECTS</div>
        <div className={`tv-pill ${link}`}>{PHASE[s.phase] ?? s.phase}</div>
        <div className="tv-clock">{new Date(now).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</div>
        <button className="tv-sound off" onClick={() => setVoice((x) => !x)} aria-pressed={voice}>VOICE {voice ? 'ON' : 'OFF'}</button>
      </header>
      <main className="tv-main">
        {s.phase === 'lobby' && <TvLobby s={s} url={appUrl()} />}
        {s.phase === 'vote' && <TvVote s={s} now={now} />}
        {s.phase === 'seating' && <TvSeats s={s} />}
        {s.phase === 'draft' && <TvDraft s={s} now={now} />}
        {s.phase === 'deckbuilding' && <TvDeck s={s} now={now} />}
        {s.phase === 'league' && <TvLeague s={s} now={now} lives={lives} />}
        {s.phase === 'ko' && <TvKo s={s} now={now} lives={lives} />}
        {s.phase === 'champion' && <TvEnd s={s} now={now} lines={lines} />}
        {s.phase === 'cancelled' && <div className="tv-center"><h1>PROTOCOL TERMINATED.</h1></div>}
        {moment.cur && (s.phase === 'league' || s.phase === 'ko') && <TvMoment shown={moment.cur} t={moment.t} s={s} lives={lives} />}
      </main>
      {s.phase !== 'lobby' && <NarratorStrip view={narr} />}
      <footer className="tv-ticker" aria-live="polite">
        {(() => {
          const fresh = lines.filter((l) => now - l.at < 15 * 60000).slice(0, 3);
          return <>
            <span className="tv-tag">{fresh.length ? 'COMMENTARY' : 'LIVE FEED'}</span>
            <div className="tv-lines">
              {fresh.map((l, i) => <span key={l.key} className={`cm ${i === 0 && now - l.at < 90000 ? 'new' : ''}`}>{l.text}</span>)}
              {s.log.slice(0, 4 - fresh.length).map((l, i) => <span key={`${i}${l}`} className={!fresh.length && i === 0 ? 'new' : ''}>{l}</span>)}
            </div>
          </>;
        })()}
      </footer>
      {banner && banner.until > now && <div className="tv-banner"><div>{banner.text}</div></div>}
    </div>
  );
}

// ───────── phases ─────────
// Lobby (08/12): ten places, taken or waiting; the count large; the QR in its own panel.
function TvLobby({ s, url }: { s: EventState; url: string }) {
  const n = s.players.length, slots = Array.from({ length: 10 }, (_, i) => s.players[i] ?? null);
  return (
    <div className="tv-lob">
      <section className="tv-lb-left">
        <div className="tv-kicker">PROTOCOL OPEN // SUBJECTS ROUTED TO LOBBY</div>
        <div className="tv-slots">{slots.map((p, i) => p ? (
          <div key={p} className="tv-slot"><Face id={p} size={176} lit /><b>{nameOf(p)}</b><small className={p === s.host ? 'acc' : ''}>{p === s.host ? 'OPERATOR' : `SUBJECT ${String(i + 1).padStart(2, '0')}`}</small></div>
        ) : (
          <div key={`e${i}`} className="tv-slot empty"><div className="tv-slot-box"><span>{String(i + 1).padStart(2, '0')}</span></div><b>AWAITING</b><small>&nbsp;</small></div>
        ))}</div>
        <div className="tv-count"><em>{n}<span>/10</span></em><p>{n >= 4 ? 'MINIMUM 4 REACHED' : `MINIMUM 4 · ${4 - n} MORE`}<br /><span>THE OPERATOR STARTS THE ELECTION</span></p></div>
      </section>
      <section className="tv-join">
        <div className="tv-kicker">SCAN TO JOIN</div>
        <div className="tv-qr-box"><Qr text={url} size="min(20vw, 36vh)" /></div>
        <div className="tv-url">{url.replace(/^https?:\/\//, '').replace(/\/$/, '')}</div>
        <div className="tv-note">PICK YOUR FACE · LOCK IN</div>
      </section>
    </div>
  );
}
// Election (08/12): big cards; while sealed only who has voted (faces light up); on the reveal each card fills with its share.
function TvVote({ s, now }: { s: EventState; now: number }) {
  const v = s.vote; if (!v) return null;
  const N = s.players.length, cast = s.players.filter((p) => v.cast[p]).length;
  const names = (id: string) => (v.kind === 'cube' ? id : formatName(id));
  const sub = (id: string) => (v.kind === 'cube' ? `CUBE · AT LEAST ${N * 45} CARDS FOR ${N}` : describeFormat(id as FormatId, N));
  const shown = !!v.counts && v.phase !== 'open', total = shown ? Math.max(1, Object.values(v.counts!).reduce((a, b) => a + b, 0)) : 1;
  const title = v.phase === 'done' ? `SELECTED: ${names(v.winner!)}` : v.phase === 'decide' ? 'THE CUBE WILL DECIDE.' : v.phase === 'reveal' ? 'DEADLOCK.' : v.kind === 'cube' ? 'CHOOSE YOUR CUBE.' : 'CHOOSE YOUR PROTOCOL.';
  const status = v.phase === 'open' ? `${cast}/${N} BALLOTS SEALED · RESULTS HIDDEN UNTIL EVERYONE VOTES` : v.phase === 'done' ? (v.by === 'cube' ? 'THE CUBE HAS DECIDED' : v.by === 'only' ? 'ONLY ONE OPTION' : `${cast}/${N} BALLOTS · MAJORITY`) : v.phase === 'decide' ? 'A SECOND TIE. THE CUBE WILL CHOOSE.' : 'TIE · RUNOFF BETWEEN THE TIED OPTIONS';
  return (
    <div className="tv-vot">
      <div><div className="tv-kicker">ELECTION {v.kind === 'cube' ? '1/2 · CUBE' : `2/2 · FORMAT · CUBE LOCKED // ${s.cube ?? '—'}`}{v.round > 1 ? ' · RUNOFF' : ''}</div><h1>{title}</h1></div>
      <div className={`tv-cards n${v.options.length}`}>{v.options.map((o) => {
        const n = v.counts?.[o] ?? 0, win = v.winner === o;
        return (
          <div key={o} className={`tv-card ${win ? 'win' : ''} ${v.tied.includes(o) && v.phase !== 'done' ? 'tied' : ''}`}>
            {shown && <i className="tv-card-fill" style={{ width: `${(n / total) * 100}%` }} />}
            <div><b>{names(o)}</b><small>{sub(o)}</small></div>
            {shown ? <em>{n}</em> : <span className="tv-sealed">■ SEALED</span>}
          </div>
        );
      })}</div>
      <div className="tv-voters">
        <div className="tv-voters-row">{s.players.map((p) => (
          <div key={p} className={`tv-voter ${v.cast[p] ? 'on' : ''}`}><Face id={p} size={104} lit={!!v.cast[p]} dim={!v.cast[p]} /><b>{nameOf(p)}</b><small>{v.cast[p] ? 'SEALED' : 'THINKING…'}</small></div>
        ))}</div>
        <div className="tv-vote-status">{status}{v.until > now && v.phase !== 'open' ? ` · ${down(v.until - now)}` : ''}</div>
      </div>
    </div>
  );
}
/** Seating: the oval table with every seat, and faint LED chevrons between neighbours that chase in the
 *  direction pack 1 travels (LEFT = to the next seat clockwise, as on the phones). */
function TvSeats({ s }: { s: EventState }) {
  const n = s.seats.length, box = { w: 220, h: 100 };
  const cw = passDirection(1) === 'left'; // clockwise = seat i → i+1
  const at = stadiumPath(box, { w: 182, h: 64 });
  const leds = n > 1 ? Array.from({ length: n }, (_, i) => [0.36, 0.5, 0.64].map((f, k) => ({ p: at((i + f) / n), k: cw ? k : 2 - k }))) : [];
  return (
    <div className="tv-col fill">
      <div className="tv-seatwrap">
        <div className="tv-oval" style={{ ['--n' as string]: n }}>
          <div className="tv-felt"><span>THE TABLE</span><b>PACK 1 PASSES {dirLabel(1)}</b><small>PACK 2 {dirLabel(2)} · PACK 3 {dirLabel(3)}</small></div>
          <svg className="tv-leds" viewBox={`0 0 ${box.w} ${box.h}`} aria-hidden="true">
            {leds.flat().map(({ p, k }, j) => (
              <path key={j} d="M-1.3,-1.9 L1.1,0 L-1.3,1.9" className={`k${k}`} transform={`translate(${p.x.toFixed(2)} ${p.y.toFixed(2)}) rotate(${(p.deg + (cw ? 0 : 180)).toFixed(1)})`} />
            ))}
          </svg>
          {stadiumSeats(n, box, { w: 196, h: 76 }).map((pos, i) => {
            const p = s.seats[i];
            return <div key={p} className="tv-seat" style={{ left: `${pos.left}%`, top: `${pos.top}%` }}><Face id={p} size={120} lit /><b><span>{i + 1}</span> {nameOf(p)}</b></div>;
          })}
        </div>
      </div>
    </div>
  );
}
// Draft: the timer is the screen. It grows and turns from cyan to amber to red as the pick runs out;
// at zero it blinks and waits (the draft never advances on its own). THE CUBE comments in the narrator strip.
// Thresholds scale with the pick: warn at min(30 s, 50 %), critical at min(10 s, 25 %).
function TvDraft({ s, now }: { s: EventState; now: number }) {
  const d = s.draft; if (!d) return null;
  const dur = Math.max(1000, d.durationMs ?? d.deadline - d.startedAt);
  const waiting = now < d.startedAt, moving = !!d.transferUntil;
  const left = moving ? 0 : waiting ? dur : d.deadline - now;
  const pending = s.seats.filter((p) => !d.confirmed[p]);
  const done = s.seats.length - pending.length;
  const st: 'calm' | 'warn' | 'crit' | 'exp' = moving || waiting || !pending.length ? 'calm'
    : left <= 0 ? 'exp' : left <= Math.min(10000, dur * 0.25) ? 'crit' : left <= Math.min(30000, dur * 0.5) ? 'warn' : 'calm';
  const danger = st === 'crit' || st === 'exp';
  const who = pending.map(nameOf);
  const arrow = dirLabel(d.pos.pack).startsWith('◀') ? '◀' : '▶';
  return (
    <div className={`tv-drs ${st}`}>
      {danger && <div className="tv-dr-veil" aria-hidden="true" />}
      <div className="tv-dr-mid">
        <div className="tv-kicker">PACK {d.pos.pack}/3 · PICK {d.pos.pick}/15 · PASS {dirLabel(d.pos.pack)}</div>
        <div className="tv-dr-timer">{moving ? 'TRANSFER' : waiting ? 'READY' : down(left)}</div>
        <div className="tv-bar"><i style={{ width: `${Math.max(0, Math.min(1, left / dur)) * 100}%` }} /></div>
        <div className="tv-dr-status">{st === 'exp' ? `TIME EXPIRED · AWAITING ${who.join(', ')}` : `${done}/${s.seats.length} INPUTS RECEIVED · ${pickIndex(d.pos)}/${totalPicks()} · NEXT: DECKBUILDING`}</div>
      </div>
      <div className="tv-dr-seats">
        <span className="tv-dr-tag">SEATING<br />ORDER {arrow}</span>
        <div className="tv-dr-row">
          {s.seats.map((p, i) => {
            const ok = !!d.confirmed[p];
            return (
              <div key={p} className={`tv-dr-seat ${ok ? 'ok' : 'wait'}`}>
                <div className="tv-dr-p"><Face id={p} size={80} lit={!ok} dim={ok && danger} /><b>{nameOf(p)}</b><small>{ok ? 'IN' : danger ? 'AWAITING' : '···'}</small></div>
                {i < s.seats.length - 1 && <span className="tv-dr-arrow" aria-hidden="true">{arrow}</span>}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
// Deckbuilding (08/12): like the draft, the clock is the screen (counting up); who is still building stays lit.
function TvDeck({ s, now }: { s: EventState; now: number }) {
  const dk = s.deck; if (!dk) return null;
  const order = s.seats.length ? s.seats : s.players, N = order.length;
  const done = order.filter((p) => dk.ready[p] !== undefined).length;
  return (
    <div className="tv-deck">
      <div className="tv-dk-mid">
        <div className="tv-kicker">DECKBUILDING · NO TIME LIMIT</div>
        <div className="tv-dk-clock">{clock(now - dk.startedAt)}</div>
        <div className="tv-dk-bar" style={{ gridTemplateColumns: `repeat(${N}, minmax(0, 1fr))` }}>{order.map((p, i) => <i key={p} className={i < done ? 'on' : ''} />)}</div>
        <div className="tv-dr-status">{done}/{N} READY · {s.format === 'single_elim' || s.format === 'double_elim' || s.format === 'groups' ? 'THE DRAW' : 'ROUND 1'} STARTS WHEN EVERYONE IS READY</div>
      </div>
      <div className="tv-dk-row">{order.map((p) => {
        const r = dk.ready[p];
        return <div key={p} className={`tv-dk-p ${r !== undefined ? 'ok' : 'wait'}`}><Face id={p} size={120} lit={r === undefined} /><b>{nameOf(p)}</b><small>{r !== undefined ? `✓ READY ${clock(r - dk.startedAt)}` : 'BUILDING…'}</small></div>;
      })}</div>
    </div>
  );
}

/** Life as a row of 20 cells (one per point), coloured by danger; more than 20 keeps it full. */
function LifeBar({ life }: { life: number }) {
  const on = Math.max(0, Math.min(20, life)), lvl = life <= EDGE ? 'crit' : life <= 10 ? 'warn' : '';
  return <div className={`tv-lb ${lvl}`} aria-hidden="true">{Array.from({ length: 20 }, (_, i) => <i key={i} className={i < on ? 'on' : ''} />)}</div>;
}
function TvSide({ id, life, wins, right, lose, lit, feature }: { id: string; life: number | null; wins: number; right?: boolean; lose?: boolean; lit?: boolean; feature?: boolean }) {
  return (
    <div className={`tv-sd ${right ? 'r' : ''} ${lose ? 'lose' : ''}`}>
      <div className="tv-sd-top">
        <Face id={id} size={feature ? 140 : 76} lit={lit} life={life ?? undefined} />
        <div className="tv-sd-id"><b>{nameOf(id)}</b><span className="tv-pips" aria-label={`${wins} games won`}>{[0, 1].map((i) => <i key={i} className={i < wins ? 'on' : ''} />)}</span></div>
      </div>
      {life !== null && (
        <div className={`tv-sd-life ${life <= EDGE ? 'crit' : life <= 10 ? 'warn' : ''}`}>
          <em>{life}</em><LifeBar life={life} />
        </div>
      )}
    </div>
  );
}
/** One table: each player on their own side (photo, name, games won, life with a 20-cell bar); the games score alone in the middle. */
function TvTable({ label, m, live, now, feature }: { label: string; m: Match | KoMatch; live?: net.EventLives[string]; now: number; feature?: boolean }) {
  const g = m.games ?? [], wa = g.filter((x) => x.winner === m.a).length, wb = g.filter((x) => x.winner === m.b).length;
  const n = g.length + 1, running = m.status === 'in_progress';
  const life = running && live && live.game === n ? live.life : null;
  const winner = 'winner' in m ? m.winner : m.status === 'completed' && m.score ? (m.score.a > m.score.b ? m.a : m.score.b > m.score.a ? m.b : null) : null;
  const st = m.status === 'ready' ? 'AWAITING START' : running ? `GAME ${n}${m.gameStartedAt ? ` · ${clock(now - m.gameStartedAt)}` : ''}` : m.status === 'awaiting_confirmation' ? 'CONFIRMING' : 'FINAL';
  const edge = !!life && Math.min(life[0], life[1]) <= EDGE;
  const mid = m.score ? `${m.score.a}–${m.score.b}` : running ? `${wa}–${wb}` : 'VS';
  return (
    <div className={`tv-table ${running ? 'run' : ''} ${edge ? 'edge' : ''} ${feature ? 'feature' : ''} ${m.status === 'completed' ? 'done' : ''}`}>
      <div className="tv-table-head"><span>{label}</span><span className={running ? 'acc' : ''}>{running && <i className="tv-dot" />}{st}{edge ? ' · ON THE EDGE' : ''}</span></div>
      <div className="tv-tb">
        <TvSide id={m.a} life={life ? life[0] : null} wins={wa} lose={winner === m.b} lit={running || winner === m.a} feature={feature} />
        <div className="tv-mid"><b>{mid}</b><small>{running ? 'GAMES' : m.score ? 'FINAL' : ''}</small></div>
        <TvSide id={m.b} life={life ? life[1] : null} wins={wb} right lose={winner === m.a} lit={running || winner === m.b} feature={feature} />
      </div>
    </div>
  );
}
const hms = (t: number) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
function TvFeed({ items }: { items: FeedItem[] }) {
  return (
    <div className="tv-feed">
      <div className="tv-feed-head"><span><i className="tv-dot" />LIVE FEED</span></div>
      {items.length ? items.map((x, i) => (
        <div key={x.key} className={`tv-fd ${x.tone ?? ''} ${i === 0 ? 'new' : ''}`}><span>{hms(x.at)}</span><span>{x.tag}</span><span>{x.text}</span></div>
      )) : <div className="tv-fd"><span /><span /><span>WAITING FOR THE TABLES</span></div>}
    </div>
  );
}
/** How tense a table is right now: someone low on life (most), a running game, then nothing. */
type Tense = { status: string; games?: { n: number }[] };
function tension(m: Tense, live?: net.EventLives[string]) {
  if (m.status !== 'in_progress') return -1;
  const n = (m.games?.length ?? 0) + 1, l = live && live.game === n ? Math.min(live.life[0], live.life[1]) : 20;
  return (l <= EDGE ? 100 : 0) + (20 - Math.max(0, Math.min(20, l))) + (n >= 2 ? 3 : 0);
}
const SPOT_MIN_MS = 20000;
/** Which match is in the spotlight: the tensest, held for at least 20 s unless it is over. */
function useSpotlight<T extends Tense>(cur: T[], idOf: (m: T) => string, lives: net.EventLives, now: number, order: (a: T, b: T) => number = () => 0): T | undefined {
  const spot = useRef<{ id: string; since: number } | null>(null);
  const t = (m: T) => tension(m, lives[idOf(m)]);
  const best = [...cur].sort((a, b) => t(b) - t(a) || order(a, b))[0];
  const held = spot.current && cur.find((m) => idOf(m) === spot.current!.id);
  if (best && (!held || (idOf(held) !== idOf(best) && (t(held) < 0 || (now - spot.current!.since >= SPOT_MIN_MS && t(best) > t(held)))))) spot.current = { id: idOf(best), since: now };
  return cur.find((m) => idOf(m) === spot.current?.id) ?? best;
}
// Tournament (08/12, option B "spotlight"): a round bar on top; the tensest table large; the others in small cards;
// standings and the live feed on the right. The spotlight moves to a tenser table after at least 20 s.
function TvLeague({ s, now, lives }: { s: EventState; now: number; lives: net.EventLives }) {
  const L = s.league!, r = L.round + 1, f = s.format ?? 'champions', swiss = L.kind === 'swiss';
  const cur = L.matches.filter((m) => m.round === r);
  const sit = sittingOut(L.schedule[L.round]), groups = L.kind === 'groups';
  const rows = rankRows(s), cut = Math.max(1, cutFor(f, s.players.length));
  const odds = swiss || groups ? null : advanceOdds(s.players, L.schedule, L.matches, cut, lives);
  const feed = useMemo(() => feedOf(cur.map((m): FeedMatch => ({ ...m, tag: `T${m.table}` })), lives, nameOf, 5), [cur, lives]); // eslint-disable-line
  const sp = useSpotlight(cur, (m) => m.id, lives, now, (a, b) => a.table - b.table);
  const others = cur.filter((m) => m !== sp);
  const edge = (m: Match) => { const l = lives[m.id], n = (m.games?.length ?? 0) + 1; return m.status === 'in_progress' && !!l && l.game === n && Math.min(l.life[0], l.life[1]) <= EDGE; };
  const next = r < totalRounds(L) ? `NEXT: ROUND ${r + 1}` : groups ? 'NEXT: SEMIFINALS' : cut > 1 ? `NEXT: TOP ${cut}` : 'LAST ROUND';
  const groupStd = groups ? groupTables(L.groups!, L.matches, nameOf).map((g, gi) => (
            <div key={gi} className="tv-std">
              <div className="tv-std-row head"><span>{GROUP_NAMES[gi]}</span><span>GROUP {GROUP_NAMES[gi]}</span><span>W-D-L</span><span>PTS</span><span>GD</span></div>
              {g.map((x, i) => (
                <div key={x.id} className={`tv-std-row ${i < 2 ? 'top' : ''} ${i === (L.groups!.length === 3 ? 0 : 1) ? 'cut' : ''}`}>
                  <span>{x.rank}{x.shared ? '=' : ''}</span><span className="nm"><Face id={x.id} size={32} lit={i < 2} />{nameOf(x.id)}</span>
                  <span>{x.won}-{x.drawn}-{x.lost}</span><b>{x.points}</b><span>{x.gameDiff > 0 ? `+${x.gameDiff}` : x.gameDiff}</span>
                </div>
              ))}
            </div>
          )) : null;
  // Groups (09/12): the knockout layout — spotlight + live feed on top; the group tables and the round's tables
  // (the league's mini cards) underneath, using the whole height
  if (groups) {
    const gi = (m: Match) => L.groups!.findIndex((g) => g.includes(m.a));
    return (
      <div className="tv-kot grp">
        <div className="tv-kot-top">
          {sp && <TvSpot m={sp} live={lives[sp.id]} now={now} label={`GROUP ${GROUP_NAMES[gi(sp)]} · TABLE ${sp.table}`} />}
          <TvFeed items={feed} />
        </div>
        <div className="tv-kot-bar"><b>GROUPS · THE TOP TWO CROSS IN THE SEMIS</b><span>{sit.length ? `BYE // ${sit.map(nameOf).join(' · ')} · ` : ''}ROUND {r}/{totalRounds(L)} · {next}</span></div>
        <div className="tv-grp">
          <div className="tv-grp-tables">{groupStd}</div>
          <div className="tv-grp-now">{cur.map((m) => <TvMini key={m.id} m={m} live={lives[m.id]} now={now} />)}</div>
        </div>
      </div>
    );
  }
  return (
    <div className="tv-tour">
      <div className="tv-roundbar">
        <b>{swiss ? 'SWISS ' : groups ? 'GROUP ' : ''}ROUND {r}/{totalRounds(L)}</b>
        <div className="tv-rb-segs" style={{ gridTemplateColumns: `repeat(${Math.max(1, cur.length)}, minmax(0, 1fr))` }}>{cur.map((m) => {
          const st = m.status === 'completed' ? 'done' : edge(m) ? 'edge' : m.status === 'in_progress' ? 'live' : m.status === 'awaiting_confirmation' ? 'conf' : 'wait';
          return <div key={m.id} className={`tv-rb ${st}`}><i /><span>T{m.table} · {({ done: 'DONE', edge: 'EDGE', live: 'LIVE', conf: 'CONFIRMING', wait: 'AWAITING' } as Record<string, string>)[st]}</span></div>;
        })}</div>
        <span>{sit.length ? `BYE // ${sit.map(nameOf).join(' · ')} · ` : ''}{next}</span>
      </div>
      <div className="tv-tour-body">
        <section className="tv-tour-left">
          {sp && <TvSpot m={sp} live={lives[sp.id]} now={now} />}
          {others.length > 0 && <div className="tv-minis" style={{ gridTemplateColumns: `repeat(${Math.min(4, others.length)}, minmax(0, 1fr))` }}>{others.map((m) => <TvMini key={m.id} m={m} live={lives[m.id]} now={now} />)}</div>}
        </section>
        <section className="tv-tour-right">
          {groups ? groupStd : (
          <div className="tv-std">
            <div className="tv-std-row head"><span>#</span><span>SUBJECT</span><span>W-D-L</span><span>PTS</span><span>{swiss ? 'BH' : 'ADV'}</span></div>
            {rows.map((x, i) => {
              const o = odds?.by.get(x.id);
              return (
                <div key={x.id} className={`tv-std-row ${i < cut ? 'top' : ''} ${i === cut - 1 ? 'cut' : ''}`}>
                  <span>{x.rank}{x.shared ? '=' : ''}</span><span className="nm"><Face id={x.id} size={40} lit={i < cut} />{nameOf(x.id)}</span>
                  <span>{x.won}-{x.drawn}-{x.lost}</span><b>{x.points}</b>
                  <span>{swiss ? (x as SwissStanding).bh : oddsLabel(o)}</span>
                </div>
              );
            })}
            <div className="tv-note">{odds ? `ADV // CHANCE TO MAKE TOP ${cut} · LIVE · ` : ''}{tiebreakShort(f)}</div>
          </div>)}
          <TvFeed items={feed} />
        </section>
      </div>
    </div>
  );
}
/** The spotlight table: faces and names on top, the games score in the middle, huge lives with their bars below. */
function TvSpot({ m, live, now, label, stakes }: { m: Match | KoMatch; live?: net.EventLives[string]; now: number; label?: string; stakes?: string }) {
  const g = m.games ?? [], wa = g.filter((x) => x.winner === m.a).length, wb = g.filter((x) => x.winner === m.b).length;
  const n = g.length + 1, running = m.status === 'in_progress';
  // life is always shown, so the card keeps its shape: 20–20 before the start, the live totals while playing,
  // the totals the last game ended on once the match is over
  const lastLife = g[g.length - 1]?.life;
  const life: [number, number] = running ? (live && live.game === n ? live.life : [20, 20]) : m.status === 'ready' ? [20, 20] : lastLife ?? [20, 20];
  const edge = running && Math.min(life[0], life[1]) <= EDGE;
  const lvl = (x: number) => (x <= EDGE ? 'crit' : x <= 10 ? 'warn' : '');
  // the side glint marks whoever is behind on life, only while a game is running
  const low = running && life[0] !== life[1] ? (life[0] < life[1] ? 'low-a' : 'low-b') : '';
  const st = m.status === 'ready' ? 'AWAITING START' : running ? `GAME ${n}${m.gameStartedAt ? ` · ${clock(now - m.gameStartedAt)}` : ''}` : m.status === 'awaiting_confirmation' ? 'CONFIRMING' : 'FINAL';
  const mid = m.score ? `${m.score.a}–${m.score.b}` : `${wa}–${wb}`;
  return (
    <div className={`tv-spot chamf ${edge ? 'edge' : ''} ${running ? 'run' : ''} ${low}`}>
      <SpotBackdrop />
      <div className="tv-spot-head"><span>SPOTLIGHT · {label ?? ('table' in m ? `TABLE ${m.table}` : '')}{edge ? ' · ON THE EDGE' : ''}</span><span>{running && <i className="tv-dot" />}{st}</span></div>
      <div className="tv-spot-who">
        <div className="tv-spot-p"><Face id={m.a} size={150} lit life={life[0]} /><div><b>{nameOf(m.a)}</b><span className="tv-pips">{[0, 1].map((i) => <i key={i} className={i < wa ? 'on' : ''} />)}</span></div></div>
        <div className="tv-mid"><b>{mid}</b><small>{m.score ? 'FINAL' : 'GAMES'}</small></div>
        <div className="tv-spot-p r"><Face id={m.b} size={150} lit life={life[1]} /><div><b>{nameOf(m.b)}</b><span className="tv-pips">{[0, 1].map((i) => <i key={i} className={i < wb ? 'on' : ''} />)}</span></div></div>
      </div>
      {(
        <div className={`tv-spot-life ${running ? '' : 'idle'} ${stakes ? 'st' : ''}`}>
          <em className={lvl(life[0])}>{life[0]}</em><div className="tv-sd r0"><LifeBar life={life[0]} /></div>
          {stakes ? <span className="tv-spot-stakes">{stakes}</span> : <span />}
          <div className="tv-sd r"><LifeBar life={life[1]} /></div><em className={`r ${lvl(life[1])}`}>{life[1]}</em>
        </div>
      )}
    </div>
  );
}
/** The Spotlight's backdrop: THE CUBE watching the duel. A cube outline behind the score, dim cyan at rest; its red
 *  edges light up when a player is on the edge (.tv-spot.edge) and flash while THE CUBE speaks (.tv.talk). */
function SpotBackdrop() {
  const hex = '0,-100 86.6,-50 86.6,50 0,100 -86.6,50 -86.6,-50';
  return (
    <div className="tv-spot-bg" aria-hidden>
      <svg className="tv-spot-cube" viewBox="-110 -110 220 220">
        <polygon points={hex} className="c-out" />
        <path d="M0,0 L-86.6,-50 M0,0 L86.6,-50 M0,0 L0,100" className="c-in" />
        <path d="M0,-100 L0,0 M-86.6,50 L0,0 M86.6,50 L0,0" className="c-back" />
        <path d="M-86.6,-50 L0,-100 L86.6,-50 M-86.6,50 L0,100 L86.6,50" className="c-red" />
      </svg>
      <i className="tv-glint a" /><i className="tv-glint b" />
    </div>
  );
}
function TvMini({ m, live, now }: { m: Match; live?: net.EventLives[string]; now: number }) {
  const g = m.games ?? [], wa = g.filter((x) => x.winner === m.a).length, wb = g.filter((x) => x.winner === m.b).length;
  const n = g.length + 1, running = m.status === 'in_progress';
  const life = running && live && live.game === n ? live.life : null;
  const lvl = (x: number) => (x <= EDGE ? 'crit' : x <= 10 ? 'warn' : '');
  const st = m.status === 'ready' ? 'AWAITING' : running ? `GAME ${n}${m.gameStartedAt ? ` · ${clock(now - m.gameStartedAt)}` : ''}` : m.status === 'awaiting_confirmation' ? 'CONFIRMING' : 'FINAL';
  const done = m.status === 'completed' || m.status === 'awaiting_confirmation';
  const wA = done && m.score ? m.score.a >= m.score.b : true, wB = done && m.score ? m.score.b >= m.score.a : true;
  return (
    <div className={`tv-mini chamf ${running ? 'run' : ''} ${done ? 'done' : ''} ${life && Math.min(life[0], life[1]) <= EDGE ? 'edge' : ''}`}>
      <div className="tv-mini-head"><span>TABLE {m.table}</span><span>{running && <i className="tv-dot" />}{st}</span></div>
      <div className="tv-mini-row">
        <Face id={m.a} size={64} lit={wA} dim={!wA} life={life ? life[0] : undefined} />
        {life ? <><em className={lvl(life[0])}>{life[0]}</em><small>{wa}–{wb}</small><em className={lvl(life[1])}>{life[1]}</em></> : <b>{m.score ? `${m.score.a}–${m.score.b}` : 'VS'}</b>}
        <Face id={m.b} size={64} lit={wB} dim={!wB} life={life ? life[1] : undefined} />
      </div>
      {life && <div className="tv-mini-bars"><div className="tv-sd"><LifeBar life={life[0]} /></div><div className="tv-sd r"><LifeBar life={life[1]} /></div></div>}
      <div className="tv-mini-names"><span className={wA ? '' : 'lose'}>{nameOf(m.a)}</span><span className={wB ? '' : 'lose'}>{nameOf(m.b)}</span></div>
    </div>
  );
}
// Knockouts (09/12, owner): like the league, a match is always in the spotlight (with the live feed beside it), and
// underneath, the shape of the format: single elimination as a mirrored tree with the final in the middle, double
// elimination as the upper bracket (two lives) and the lower bracket (last life), the league's top 4 / tiebreaks as a
// small tree. The spotlighted match is marked inside the bracket; the eliminated are struck through in red.
type Slot = string | null | undefined; // undefined = not known yet, null = bye
interface KNode { key: string; label: string; a: Slot; b: Slot; m?: KoMatch; side: 'L' | 'C' | 'R' | 'w' | 'l' | 'gf'; col: number; ta?: string; tb?: string }
interface KEdge { from: string; to: string; drop?: boolean }
function koShape(s: EventState): { nodes: KNode[]; edges: KEdge[]; mode: 'el' | 'de' | 'plain' } {
  const k = s.ko!, nodes: KNode[] = [], edges: KEdge[] = [];
  if (k.el) {
    const { size, rounds, adv } = k.el;
    for (let r = 1; r <= rounds; r++) {
      const c = size / 2 ** r;
      for (let i = 1; i <= c; i++) {
        const key = r === rounds ? 'final' : `e${r}_${i}`;
        const m = r === rounds ? k.final ?? undefined : k.em?.[key];
        const en = (x: string | null | undefined): Slot => (x === '' ? undefined : x);
        const left = i <= c / 2;
        nodes.push({ key, label: r === rounds ? 'FINAL' : `${roundName(size, r)} ${i}`, a: m ? m.a : en(adv[r - 1][2 * i - 2]), b: m ? m.b : en(adv[r - 1][2 * i - 1]), m,
          side: r === rounds ? 'C' : left ? 'L' : 'R', col: r === rounds ? rounds : left ? r : 2 * rounds - r });
        if (r < rounds) edges.push({ from: key, to: r + 1 === rounds ? 'final' : `e${r + 1}_${Math.ceil(i / 2)}` });
      }
    }
    return { nodes, edges, mode: 'el' };
  }
  if (k.de) {
    const ms: Record<string, KoMatch> = { ...(k.em ?? {}), ...(k.final ? { final: k.final } : {}) };
    const v = deView(k.de, ms), cols = deColumns(k.de.size);
    const colOf = (key: string) => cols.findIndex((c) => c.keys.includes(key));
    const upper = cols.filter((c) => c.side === 'w').length;
    for (const n of deNodes(k.de.size)) {
      const w = v.who[n.key], side = n.side;
      const ci = colOf(n.key);
      // a slot not known yet says where its player comes from: "WINNER US1", "LOSER UQ2" (drops are not drawn)
      const from = (src: (typeof n)['a']) => ('w' in src ? `WINNER ${koTag(s, src.w)}` : 'l' in src ? `LOSER ${koTag(s, src.l)}` : undefined);
      nodes.push({ key: n.key, label: koLabel(s, n.key).replace('UPPER ', '').replace('LOWER ', ''), a: ms[n.key]?.a ?? w?.[0], b: ms[n.key]?.b ?? w?.[1], m: ms[n.key], side,
        col: side === 'w' ? ci : side === 'l' ? ci - upper : 0, ta: from(n.a), tb: from(n.b) });
      for (const src of [n.a, n.b]) if ('w' in src && src.w.slice(0, 1) === n.key.slice(0, 1)) edges.push({ from: src.w, to: n.key });
    }
    if (v.who.gf2) nodes.push({ key: 'gf2', label: 'GRAND FINAL 2', a: v.who.gf2[0], b: v.who.gf2[1], m: k.em?.gf2, side: 'gf', col: 1 });
    return { nodes, edges, mode: 'de' };
  }
  const tb = Object.values(k.tb ?? {});
  tb.forEach((m, i) => nodes.push({ key: m.key, label: `TIEBREAK ${i + 1}`, a: m.a, b: m.b, m, side: 'L', col: 0 }));
  if (k.sf1) nodes.push({ key: 'sf1', label: 'SEMIFINAL 1', a: k.sf1.a, b: k.sf1.b, m: k.sf1, side: 'L', col: 1 });
  if (k.sf1 || k.sf2 || k.final) nodes.push({ key: 'final', label: 'FINAL', a: k.final?.a, b: k.final?.b, m: k.final ?? undefined, side: 'C', col: 2 });
  if (k.sf2) nodes.push({ key: 'sf2', label: 'SEMIFINAL 2', a: k.sf2.a, b: k.sf2.b, m: k.sf2, side: 'R', col: 3 });
  if (k.sf1) edges.push({ from: 'sf1', to: 'final' });
  if (k.sf2) edges.push({ from: 'sf2', to: 'final' });
  return { nodes, edges, mode: 'plain' };
}
/** what is at stake in the spotlighted match, in a few words */
function koStakes(s: EventState, key: string): string {
  const k = s.ko!;
  if (key.startsWith('po')) return 'TIEBREAK · THE LOSER IS OUT';
  if (k.de) {
    if (key === 'final') return 'GRAND FINAL';
    if (key === 'gf2') return 'ONE LIFE EACH · FOR THE TITLE';
    return deLoserOut(key) ? 'LAST LIFE · THE LOSER IS OUT' : 'THE LOSER DROPS TO THE LOWER BRACKET';
  }
  return key === 'final' ? 'FOR THE TITLE' : 'THE LOSER IS OUT';
}
function TvKo({ s, now, lives }: { s: EventState; now: number; lives: net.EventLives }) {
  const k = s.ko!, all = koAll(k);
  const { nodes, edges, mode } = useMemo(() => koShape(s), [s.ko]); // eslint-disable-line
  const open = all.filter((m) => m.status === 'in_progress' || m.status === 'ready' || m.status === 'awaiting_confirmation');
  const sp = useSpotlight(open.length ? open : all.slice(-1), (m) => m.key, lives, now);
  const feed = useMemo(() => feedOf(all.map((m): FeedMatch => ({ ...m, id: m.key, tag: koTag(s, m.key) })), lives, nameOf, 6), [s.ko, lives]); // eslint-disable-line
  // who is out, and (double) how many lives each one has left
  const losses = new Map<string, number>(), out = new Set<string>();
  for (const m of all) if (m.status === 'completed' && m.winner) {
    const l = m.winner === m.a ? m.b : m.a;
    losses.set(l, (losses.get(l) ?? 0) + 1);
    if (!k.de || deLoserOut(m.key)) out.add(l);
  }
  const livesLeft = (p: string) => Math.max(0, 2 - (losses.get(p) ?? 0));
  const remain = s.players.filter((p) => !out.has(p)).length;
  const title = mode === 'de' ? 'DOUBLE ELIMINATION · TWO LIVES EACH' : mode === 'el' ? 'THE BRACKET · LOSE ONCE AND YOU ARE OUT' : 'ONE PLAYER WILL REMAIN';
  return (
    <div className={`tv-kot ${mode}`}>
      <div className="tv-kot-top">
        {sp ? <TvSpot m={sp} live={lives[sp.key]} now={now} label={koLabel(s, sp.key)} stakes={`${(sp.games?.length ?? 0) === 2 && sp.status === 'in_progress' ? 'SUDDEN DEATH · ' : ''}${koStakes(s, sp.key)}`} />
          : <div className="tv-spot chamf"><div className="tv-spot-head"><span>AWAITING THE NEXT MATCH</span></div></div>}
        <TvFeed items={feed} />
      </div>
      <div className="tv-kot-bar"><b>{title}</b><span>{remain} OF {s.players.length} REMAIN</span></div>
      <KoBracket nodes={nodes} edges={edges} mode={mode} spot={sp?.key} lives={lives} out={out} livesLeft={k.de ? livesLeft : undefined} />
    </div>
  );
}
function KoRow({ p, m, side, live, out, lifeLeft, tbd }: { p: Slot; m?: KoMatch; side: 0 | 1; live: [number, number] | null; out: boolean; lifeLeft?: number; tbd?: string }) {
  if (p === undefined) return <div className="tv-kn-row tbd"><i className="tv-kn-ph" /><span>{tbd ?? 'TBD'}</span></div>;
  if (p === null) return <div className="tv-kn-row tbd"><i className="tv-kn-ph" /><span>BYE</span></div>;
  const g = m?.games ?? [], won = g.filter((x) => x.winner === p).length;
  const sc = live ? String(live[side]) : m?.score ? String(side === 0 ? m.score.a : m.score.b) : m?.status === 'in_progress' ? String(won) : '';
  const win = m?.status === 'completed' && m.winner === p;
  const lv = live ? (live[side] <= EDGE ? 'crit' : live[side] <= 10 ? 'warn' : '') : '';
  return (
    <div className={`tv-kn-row ${out ? 'out' : ''} ${win ? 'win' : ''}`}>
      <Face id={p} size={36} lit={!out} life={live ? live[side] : undefined} />
      <b>{nameOf(p)}</b>
      {lifeLeft !== undefined && !out && <span className={`tv-kn-lives ${lifeLeft === 1 ? 'last' : ''}`}>{[0, 1].map((i) => <i key={i} className={i < lifeLeft ? 'on' : ''} />)}</span>}
      <em className={`${live ? 'life' : ''} ${lv}`}>{sc}</em>
    </div>
  );
}
function KoBracket({ nodes, edges, mode, spot, lives, out, livesLeft }: { nodes: KNode[]; edges: KEdge[]; mode: 'el' | 'de' | 'plain'; spot?: string; lives: net.EventLives; out: Set<string>; livesLeft?: (p: string) => number }) {
  const box = useRef<HTMLDivElement>(null);
  const [paths, setPaths] = useState<{ d: string; cls: string }[]>([]);
  useLayoutEffect(() => {
    const el = box.current; if (!el) return;
    const measure = () => {
      const r0 = el.getBoundingClientRect(), at = (key: string) => el.querySelector<HTMLElement>(`[data-k="${key}"]`)?.getBoundingClientRect();
      const ps: { d: string; cls: string }[] = [];
      for (const e of edges) {
        const a = at(e.from), b = at(e.to); if (!a || !b) continue;
        const fromRight = a.left + a.width / 2 < b.left + b.width / 2;
        const x1 = (fromRight ? a.right : a.left) - r0.left, y1 = a.top + a.height / 2 - r0.top;
        const x2 = (fromRight ? b.left : b.right) - r0.left, y2 = b.top + b.height / 2 - r0.top;
        if (e.drop) { const yb = a.bottom - r0.top, yt = b.top - r0.top, xa = a.left + a.width * .7 - r0.left, xb = b.left + b.width * .3 - r0.left; ps.push({ d: `M${xa},${yb} V${(yb + yt) / 2} H${xb} V${yt}`, cls: 'drop' }); continue; }
        const mx = (x1 + x2) / 2;
        const lit = nodes.find((n) => n.key === e.from)?.m?.status === 'completed';
        ps.push({ d: `M${x1},${y1} H${mx} V${y2} H${x2}`, cls: lit ? 'lit' : '' });
      }
      const key = JSON.stringify(ps);
      setPaths((old) => (JSON.stringify(old) === key ? old : ps));
    };
    measure();
    const ro = new ResizeObserver(measure); ro.observe(el);
    return () => ro.disconnect();
  });
  const node = (n: KNode) => {
    const m = n.m, run = m?.status === 'in_progress', g = (m?.games?.length ?? 0) + 1;
    const lv = run && lives[n.key] && lives[n.key].game === g ? lives[n.key].life : null;
    const isOut = (p: Slot) => !!p && out.has(p) && m?.status === 'completed' && m.winner !== p;
    const st = n.key === spot ? '★ SPOTLIGHT' : run ? `● G${g}` : m?.status === 'awaiting_confirmation' ? 'CONFIRMING' : m?.status === 'completed' ? 'DONE' : '';
    const bye = !m && (n.a === null || n.b === null);
    if (bye) {
      const p = n.a ?? n.b;
      return (
        <div key={n.key} data-k={n.key} className="tv-kn bye">
          <div className="tv-kn-head"><span>{n.label}</span><span>BYE</span></div>
          {p ? <KoRow p={p} side={0} live={null} out={false} lifeLeft={livesLeft ? livesLeft(p) : undefined} /> : <div className="tv-kn-row tbd"><span>EMPTY</span></div>}
        </div>
      );
    }
    return (
      <div key={n.key} data-k={n.key} className={`tv-kn ${n.key === spot ? 'spot' : ''} ${run ? 'run' : ''} ${m?.status === 'completed' ? 'done' : ''} ${n.side === 'l' ? 'low' : ''} ${n.key === 'final' || n.key === 'gf2' ? 'gold' : ''} ${bye ? 'bye' : ''}`}>
        <div className="tv-kn-head"><span>{n.label}</span><span>{st}</span></div>
        <KoRow p={n.a} m={m} side={0} live={lv} out={isOut(n.a)} lifeLeft={n.a && livesLeft && m?.status !== 'completed' ? livesLeft(n.a) : undefined} tbd={n.ta} />
        <KoRow p={n.b} m={m} side={1} live={lv} out={isOut(n.b)} lifeLeft={n.b && livesLeft && m?.status !== 'completed' ? livesLeft(n.b) : undefined} tbd={n.tb} />
      </div>
    );
  };
  const colsOf = (side: KNode['side'][]) => {
    const ns = nodes.filter((n) => side.includes(n.side)), cols = [...new Set(ns.map((n) => n.col))].sort((a, b) => a - b);
    return cols.map((c) => <div key={c} className="tv-kc">{ns.filter((n) => n.col === c).map(node)}</div>);
  };
  return (
    <div ref={box} className={`tv-kb ${mode}`}>
      <svg className="tv-kb-lines" aria-hidden="true">{paths.map((p, i) => <path key={i} d={p.d} className={p.cls} />)}</svg>
      {mode === 'de' ? (<>
        <div className="tv-kb-band up"><small>UPPER BRACKET · TWO LIVES</small><div className="tv-kb-cols">{colsOf(['w'])}</div></div>
        <div className="tv-kb-band low"><small>LOWER BRACKET · LAST LIFE</small><div className="tv-kb-cols">{colsOf(['l'])}</div></div>
        <div className="tv-kb-gf">{colsOf(['gf'])}</div>
      </>) : <div className={`tv-kb-cols mirror ${mode}`}>{colsOf(['L', 'C', 'R'])}</div>}
    </div>
  );
}
/** short tag for the feed: SF1, SF2, FINAL, TB, QF1… */
function koTag(s: EventState, key: string) {
  if (key === 'final') return 'FINAL';
  if (key === 'sf1' || key === 'sf2') return key.toUpperCase();
  if (key.startsWith('po')) return 'TB';
  const l = koLabel(s, key);
  if (key === 'gf2') return 'GF2';
  return l.split(' ').filter((w) => w !== '·').map((w) => (/^\d+$/.test(w) ? w : w[0])).join('');
}
/** End of the event: the champion first, then it alternates with the recap. */
// End of the event (08/12): the champion for 30 s (option A, coronation), then the recap in three pages
// (final order, the night in numbers, awards of the night), 12 s each, with the champion back between cycles.
const END_CHAMP_MS = 30000, END_PAGE_MS = 12000, END_BACK_MS = 15000;
function TvEnd({ s, now, lines }: { s: EventState; now: number; lines: Line[] }) {
  const r = useMemo(() => recap(s), [s]);
  const at = lines.find((l) => l.key === 'champ')?.at ?? now, t = now - at;
  if (t < END_CHAMP_MS) return <TvChampion s={s} r={r} />;
  const pages = r.awards.length ? 3 : 2, cycle = pages * END_PAGE_MS + END_BACK_MS, u = (t - END_CHAMP_MS) % cycle;
  if (u >= pages * END_PAGE_MS) return <TvChampion s={s} r={r} />;
  const i = Math.floor(u / END_PAGE_MS), left = END_PAGE_MS - (u % END_PAGE_MS);
  const head = <TvRecapHead i={i} n={pages} left={left} title={['FINAL ORDER', 'THE NIGHT IN NUMBERS', 'AWARDS OF THE NIGHT'][i]} />;
  return <div className="tv-end">{head}{i === 0 ? <TvRecapOrder r={r} /> : i === 1 ? <TvRecapNumbers r={r} /> : <TvRecapAwards r={r} />}</div>;
}
function TvRecapHead({ i, n, left, title }: { i: number; n: number; left: number; title: string }) {
  return (
    <div className="tv-rc-head"><b>RECAP {i + 1}/{n} · {title}</b>
      <div className="tv-rc-segs">{Array.from({ length: n }, (_, k) => <i key={k} className={k < i ? 'done' : k === i ? 'now' : ''} style={k === i ? { ['--p' as string]: `${(1 - left / END_PAGE_MS) * 100}%` } : undefined} />)}</div>
      <span>NEXT IN {Math.ceil(left / 1000)} S</span></div>
  );
}
function TvRecapOrder({ r }: { r: Recap }) {
  const [c, ...rest] = r.order;
  const col = (p: number) => (p === 2 ? 'silver' : p <= 4 ? 'bronze' : '');
  return (
    <div className="tv-rc-order">
      {c && <div className="tv-rc-champ"><em>1</em><Face id={c.id} size={340} lit /><b>{nameOf(c.id)}</b><small>{c.note}</small></div>}
      <div className={`tv-rc-list ${rest.length > 8 ? 'dense' : ''}`}>{rest.map((o) => (
        <div key={o.id} className={`tv-rc-row ${col(o.place)}`}><em>{o.place}</em><Face id={o.id} size={104} lit={o.place <= 4} /><div><b>{nameOf(o.id)}</b><small>{o.note}</small></div></div>
      ))}</div>
    </div>
  );
}
function TvRecapNumbers({ r }: { r: Recap }) {
  return (
    <div className="tv-rc-num">
      {r.moment && <div className="tv-rc-moment"><small>MOMENT OF THE NIGHT</small><p>{r.moment.text}</p></div>}
      <div className="tv-rc-tiles" style={{ gridTemplateColumns: `repeat(${Math.min(4, Math.max(2, Math.ceil(r.tiles.length / 2)))}, minmax(0, 1fr))` }}>{r.tiles.map((x) => (
        <div key={x.k} className={`tv-rc-tile ${x.tone ?? ''}`}><span>{x.k}</span><div>{x.who && <Face id={x.who} size={64} lit />}<b>{x.v}</b></div><small>{x.sub}</small></div>
      ))}</div>
    </div>
  );
}
function TvRecapAwards({ r }: { r: Recap }) {
  return (
    <div className="tv-rc-awards" style={{ gridTemplateColumns: `repeat(${r.awards.length <= 4 ? 2 : 3}, minmax(0, 1fr))` }}>{r.awards.map((a) => (
      <div key={a.name} className="tv-rc-award"><div className={`tv-rc-aw ${a.tone}`}><i />{a.name}</div><Face id={a.who} size={160} lit /><b>{nameOf(a.who)}</b><small>{a.why}</small></div>
    ))}</div>
  );
}
// Champion, option A "coronation": the portrait large, the name huge, the record, the route match by match.
function TvChampion({ s, r }: { s: EventState; r: Recap }) {
  const c = s.champion!;
  const rec = r.record ? `${r.record.w}W ${r.record.d}D ${r.record.l}L` : '';
  return (
    <div className="tv-champa">
      <div className="tv-ca-photo"><div className="tv-ca-glow" /><Face id={c} size={600} lit /><span className="tv-ca-badge">{s.code}</span></div>
      <div className="tv-ca-text">
        <div className="tv-kicker">PROTOCOL COMPLETE // CHAMPION</div>
        <h1>{nameOf(c)}</h1>
        <div className="tv-ca-line">{[rec, r.final ? `FINAL ${r.final.score} VS ${nameOf(r.final.opp)}` : '', r.duration].filter(Boolean).join(' · ')}</div>
        <div className="tv-ca-sub">{s.cube} · {formatName(s.format ?? 'champions')}</div>
        {r.route.length > 0 && <>
          <div className="tv-ca-lbl">THE ROUTE</div>
          <div className="tv-ca-route">{r.route.slice(-6).map((x, i) => (
            <div key={i} className={`tv-ca-chip ${x.won ? 'w' : x.won === false ? 'l' : 'd'}`}>
              <div><span>{x.label.replace('ROUND ', 'R').replace('SEMIFINAL', 'SEMI')}</span><b>{x.won ? 'W' : x.won === false ? 'L' : 'D'}</b></div>
              <div><Face id={x.opp} size={56} /><div><span className="nm">{nameOf(x.opp)}</span><em>{x.score}</em></div></div>
            </div>
          ))}</div>
        </>}
      </div>
    </div>
  );
}
