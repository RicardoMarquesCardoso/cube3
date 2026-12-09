// TV central (…/cube3/#central): a read-only big screen for the PC connected to the TV.
// It shows a link code; the operator types it in OPS → LINK CENTRAL; from then on the TV follows the event,
// from the lobby to the champion. Sound plays here only (after one click, browsers require it).
import { useEffect, useMemo, useRef, useState } from 'react';
import * as net from '../client/net';
import { advance, EventState, rankRows, totalRounds, koAll, koLabel, KoMatch } from '../shared/engine';
import { nameOf, isBot } from '../domain/profiles';
import { formatName, cutFor, tiebreakShort, describeFormat, FormatId } from '../domain/event';
import { advanceOdds, oddsLabel } from '../domain/odds';
import { roundName } from '../domain/bracket';
import { dirLabel, passDirection, pickIndex, totalPicks } from '../domain/draft';
import { sittingOut, type Match } from '../domain/league';
import { groupTables, GROUP_NAMES } from '../domain/groups';
import { deColumns } from '../domain/double';
import type { SwissStanding } from '../domain/swiss';
import { photoOf, tone, Background } from './Fx';
import { qrMatrix, qrPath } from '../domain/qr';
import { commentary, recap, Line, Recap } from '../shared/commentary';
import { feedOf, FeedMatch, FeedItem, EDGE } from './feed';
import { stadiumSeats, stadiumPath } from './seats';
import { woundState, woundLevel } from '../domain/life';
import { WOUNDS } from './photos';
import { useNarrator, NarratorStrip, useNewBuild } from './Narrator';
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
  const newBuild = useNewBuild(); // a newer version is published: this page goes quiet until it is reloaded
  const narr = useNarrator(snap?.state ?? null, net.now(), sound && voice && !newBuild);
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
        {newBuild
          ? <button className="tv-sound" onClick={() => location.reload()}>NEW VERSION · RELOAD</button>
          : <button className="tv-sound off" onClick={() => setVoice((x) => !x)} aria-pressed={voice}>VOICE {voice ? 'ON' : 'OFF'}</button>}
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
const hms = (t: number) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
function TvFeed({ items }: { items: FeedItem[] }) {
  return (
    <div className="tv-feed">
      <div className="tv-feed-head"><span><i className="tv-dot" />LIVE FEED</span><span>FROM THE TABLES · LIFE AND GAMES ONLY</span></div>
      {items.length ? items.map((x, i) => (
        <div key={x.key} className={`tv-fd ${x.tone ?? ''} ${i === 0 ? 'new' : ''}`}><span>{hms(x.at)}</span><span>{x.tag}</span><span>{x.text}</span></div>
      )) : <div className="tv-fd"><span /><span /><span>NO DATA YET. THE TABLES ARE BEING OBSERVED.</span></div>}
    </div>
  );
}
/** How tense a table is right now: someone low on life (most), a running game, then nothing. */
function tension(m: Match, live?: net.EventLives[string]) {
  if (m.status !== 'in_progress') return -1;
  const n = (m.games?.length ?? 0) + 1, l = live && live.game === n ? Math.min(live.life[0], live.life[1]) : 20;
  return (l <= EDGE ? 100 : 0) + (20 - Math.max(0, Math.min(20, l))) + (n >= 2 ? 3 : 0);
}
const SPOT_MIN_MS = 20000;
// Tournament (08/12, option B "spotlight"): a round bar on top; the tensest table large; the others in small cards;
// standings and the live feed on the right. The spotlight moves to a tenser table after at least 20 s.
function TvLeague({ s, now, lives }: { s: EventState; now: number; lives: net.EventLives }) {
  const L = s.league!, r = L.round + 1, f = s.format ?? 'champions', swiss = L.kind === 'swiss';
  const cur = L.matches.filter((m) => m.round === r);
  const sit = sittingOut(L.schedule[L.round]), groups = L.kind === 'groups';
  const rows = rankRows(s), cut = Math.max(1, cutFor(f, s.players.length));
  const odds = swiss || groups ? null : advanceOdds(s.players, L.schedule, L.matches, cut, lives);
  const feed = useMemo(() => feedOf(cur.map((m): FeedMatch => ({ ...m, tag: `T${m.table}` })), lives, nameOf, 5), [cur, lives]); // eslint-disable-line
  const spot = useRef<{ id: string; since: number } | null>(null);
  const best = [...cur].sort((a, b) => tension(b, lives[b.id]) - tension(a, lives[a.id]) || a.table - b.table)[0];
  const held = spot.current && cur.find((m) => m.id === spot.current!.id);
  if (best && (!held || (held.id !== best.id && (tension(held, lives[held.id]) < 0 || (now - spot.current!.since >= SPOT_MIN_MS && tension(best, lives[best.id]) > tension(held, lives[held.id])))))) spot.current = { id: best.id, since: now };
  const sp = cur.find((m) => m.id === spot.current?.id) ?? best;
  const others = cur.filter((m) => m !== sp);
  const edge = (m: Match) => { const l = lives[m.id], n = (m.games?.length ?? 0) + 1; return m.status === 'in_progress' && !!l && l.game === n && Math.min(l.life[0], l.life[1]) <= EDGE; };
  const next = r < totalRounds(L) ? `NEXT: ROUND ${r + 1}` : groups ? 'NEXT: SEMIFINALS' : cut > 1 ? `NEXT: TOP ${cut}` : 'LAST ROUND';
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
          {groups ? groupTables(L.groups!, L.matches, nameOf).map((g, gi) => (
            <div key={gi} className="tv-std">
              <div className="tv-std-row head"><span>{GROUP_NAMES[gi]}</span><span>GROUP {GROUP_NAMES[gi]}</span><span>W-D-L</span><span>PTS</span><span>GD</span></div>
              {g.map((x, i) => (
                <div key={x.id} className={`tv-std-row ${i < 2 ? 'top' : ''} ${i === (L.groups!.length === 3 ? 0 : 1) ? 'cut' : ''}`}>
                  <span>{x.rank}{x.shared ? '=' : ''}</span><span className="nm"><Face id={x.id} size={32} lit={i < 2} />{nameOf(x.id)}</span>
                  <span>{x.won}-{x.drawn}-{x.lost}</span><b>{x.points}</b><span>{x.gameDiff > 0 ? `+${x.gameDiff}` : x.gameDiff}</span>
                </div>
              ))}
            </div>
          )) : (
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
function TvSpot({ m, live, now }: { m: Match; live?: net.EventLives[string]; now: number }) {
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
      <div className="tv-spot-head"><span>SPOTLIGHT · TABLE {m.table}{edge ? ' · ON THE EDGE' : ''}</span><span>{running && <i className="tv-dot" />}{st}</span></div>
      <div className="tv-spot-who">
        <div className="tv-spot-p"><Face id={m.a} size={150} lit life={life[0]} /><div><b>{nameOf(m.a)}</b><span className="tv-pips">{[0, 1].map((i) => <i key={i} className={i < wa ? 'on' : ''} />)}</span></div></div>
        <div className="tv-mid"><b>{mid}</b><small>{m.score ? 'FINAL' : 'GAMES'}</small></div>
        <div className="tv-spot-p r"><Face id={m.b} size={150} lit life={life[1]} /><div><b>{nameOf(m.b)}</b><span className="tv-pips">{[0, 1].map((i) => <i key={i} className={i < wb ? 'on' : ''} />)}</span></div></div>
      </div>
      {(
        <div className={`tv-spot-life ${running ? '' : 'idle'}`}>
          <em className={lvl(life[0])}>{life[0]}</em><div className="tv-sd r0"><LifeBar life={life[0]} /></div>
          <span />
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
function TvKo({ s, now, lives }: { s: EventState; now: number; lives: net.EventLives }) {
  const k = s.ko!, all = koAll(k);
  const live = all.filter((m) => m.status === 'in_progress');
  const feature = live.find((m) => (m.games?.length ?? 0) === 2) ?? (k.final && k.final.status !== 'completed' ? k.final : live[0])
    ?? all.find((m) => m.status === 'ready' || m.status === 'awaiting_confirmation');
  const kl = useMemo(() => Object.fromEntries(all.map((m) => [m.key, { ...m, id: m.key }])), [all]); // eslint-disable-line
  const feed = useMemo(() => feedOf(all.map((m): FeedMatch => ({ ...m, id: m.key, tag: koTag(s, m.key) })), lives, nameOf, 6), [kl, lives]); // eslint-disable-line
  let groups: { title: string; ms: KoMatch[] }[];
  if (k.de) {
    // seven columns do not fit: the rounds still being played, and only their unfinished matches when crowded
    const cols = deColumns(k.de.size).map((col) => ({ title: col.title, ms: col.keys.map((key) => (key === 'final' ? k.final : k.em?.[key])).filter(Boolean) as KoMatch[] })).filter((g) => g.ms.length);
    const open = cols.filter((g) => g.ms.some((m) => m.status !== 'completed'));
    const crowded = open.reduce((n, g) => n + g.ms.length, 0) > 4;
    groups = open.length ? open.map((g) => ({ ...g, ms: crowded ? g.ms.filter((m) => m.status !== 'completed') : g.ms })) : cols.slice(-2);
  } else if (k.el) {
    groups = Array.from({ length: k.el.rounds }, (_, i) => i + 1).map((r) => ({
      title: roundName(k.el!.size, r),
      ms: r === k.el!.rounds ? (k.final ? [k.final] : []) : Object.values(k.em ?? {}).filter((m) => m.key.startsWith(`e${r}_`)),
    })).filter((g) => g.ms.length);
  } else {
    groups = [
      ...(k.po ? [{ title: k.po.cut === 1 ? 'TITLE TIEBREAK' : k.gc ? 'GROUP TIEBREAKS' : 'TIEBREAK', ms: Object.values(k.tb ?? {}) }] : []),
      ...(k.sf1 || k.sf2 ? [{ title: 'SEMIFINALS', ms: [k.sf1, k.sf2].filter(Boolean) as KoMatch[] }] : []),
      ...(k.final ? [{ title: 'FINAL', ms: [k.final] }] : []),
    ];
  }
  return (
    <div className="tv-split wide">
      <div className="tv-col fill">
        <div className="tv-kicker">ONE PLAYER WILL REMAIN</div>
        {feature ? <TvTable label={`${koLabel(s, feature.key)}${(feature.games?.length ?? 0) === 2 && feature.status === 'in_progress' ? ' // GAME 3 · SUDDEN DEATH' : ''}`} m={feature} live={lives[feature.key]} now={now} feature />
          : <h1>AWAITING THE NEXT MATCH.</h1>}
        <TvFeed items={feed} />
      </div>
      <div className="tv-bracket">{groups.map((g) => (
        <div key={g.title} className="tv-round"><div className="tv-kicker">{g.title}</div>
          {g.ms.map((m) => <TvTable key={m.key} label={koLabel(s, m.key)} m={m} live={lives[m.key]} now={now} />)}
        </div>
      ))}</div>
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
