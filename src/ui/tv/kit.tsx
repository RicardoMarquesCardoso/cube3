// The TV's shared kit: the pieces every TV screen is built from (faces, life bars, the spotlight card, the mini
// cards, the live feed, the QR, clocks). A new TV screen starts here; see CLAUDE.md › "TV kit".
import { useMemo, useRef } from 'react';
import type * as net from '../../client/net';
import type { KoMatch } from '../../domain/knockout';
import { nameOf, isBot } from '../../domain/profiles';
import { type Match } from '../../domain/league';
import { photoOf, woundSetOf } from '../Fx';
import { qrMatrix, qrPath } from '../../domain/qr';
import { FeedItem, EDGE } from '../feed';
import { woundState, woundLevel } from '../../domain/life';
import { WOUNDS } from '../photos';

/** The app's own address (no #central), so phones scanning the TV land on the app. */
export const appUrl = () => { try { return `${location.origin}${location.pathname}${location.search}`; } catch { return 'https://ricardomarquescardoso.github.io/cube3/'; } };
export function Qr({ text, size }: { text: string; size: string }) {
  const q = useMemo(() => { try { return qrPath(qrMatrix(text)); } catch { return null; } }, [text]);
  if (!q) return null;
  return (
    <svg className="tv-qr" viewBox={`0 0 ${q.size} ${q.size}`} style={{ width: size, height: size }} role="img" aria-label={`QR code for ${text}`} shapeRendering="crispEdges">
      <rect width={q.size} height={q.size} fill="#fff" /><path d={q.d} fill="#05070a" />
    </svg>
  );
}
export const N2 = (n: number) => String(n).padStart(2, '0');
export const clock = (ms: number) => { const t = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60; return h ? `${h}:${N2(m)}:${N2(s)}` : `${N2(m)}:${N2(s)}`; };
export const down = (ms: number) => { const t = Math.max(0, Math.ceil(ms / 1000)); return `${N2(Math.floor(t / 60))}:${N2(t % 60)}`; };
export const PHASE: Record<string, string> = { lobby: 'LOBBY', vote: 'ELECTION', seating: 'SEATING', draft: 'DRAFT', deckbuilding: 'DECKBUILDING', league: 'LEAGUE', ko: 'ELIMINATION', champion: 'RESOLVED', cancelled: 'TERMINATED' };

/** Danger colour of a life total: 'crit' at or below EDGE (5), 'warn' at 10 or less. Use it for every life number/bar. */
export const lifeTone = (x: number) => (x <= EDGE ? 'crit' : x <= 10 ? 'warn' : '');
/** Games won by each side of a match so far. */
export const gameWins = (m: { a: string; b: string; games?: { winner?: string }[] }) => {
  const g = m.games ?? [];
  return { wa: g.filter((x) => x.winner === m.a).length, wb: g.filter((x) => x.winner === m.b).length };
};
/** Status line of a match card: AWAITING START (or `ready`), GAME n · clock, CONFIRMING, FINAL. */
export const matchStatus = (m: { status: string; games?: unknown[]; gameStartedAt?: number }, now: number, ready = 'AWAITING START') =>
  m.status === 'ready' ? ready : m.status === 'in_progress' ? `GAME ${(m.games?.length ?? 0) + 1}${m.gameStartedAt ? ` · ${clock(now - m.gameStartedAt)}` : ''}` : m.status === 'awaiting_confirmation' ? 'CONFIRMING' : 'FINAL';

/** A player's face. With `life`, it shows the wounded portrait for that life (Normal 16+, Wounded 11–15,
 *  Badly wounded ≤10, like the table console), crossfading between the three and framed by the wound level. */
export function Face({ id, size, lit, dim, life }: { id: string; size: number; lit?: boolean; dim?: boolean; life?: number }) {
  const src = photoOf(id), set = life !== undefined ? woundSetOf(id, WOUNDS[id]) : undefined;
  const w = life !== undefined ? woundState(life) : null;
  return (
    <div className={`tv-face ${lit ? 'lit' : ''} ${dim ? 'dim' : ''} ${w ? `wd w${woundLevel(w)}` : ''}`} style={{ width: size, height: size }}>
      {set ? WOUND_STATES.map((k) => <img key={k} src={set[k] ?? set.normal ?? src} alt="" className={k === w ? 'on' : ''} />)
        : src ? <img src={src} alt="" className="on" /> : <span style={{ fontSize: `${Math.round(size * 0.26)}px` }}>{isBot(id) ? 'BOT' : nameOf(id).slice(0, 2)}</span>}
    </div>
  );
}
export const WOUND_STATES = ['normal', 'ferido', 'muito_ferido'] as const;

/** Life as a row of 20 cells (one per point), coloured by danger; more than 20 keeps it full. */
export function LifeBar({ life }: { life: number }) {
  const on = Math.max(0, Math.min(20, life)), lvl = lifeTone(life);
  return <div className={`tv-lb ${lvl}`} aria-hidden="true">{Array.from({ length: 20 }, (_, i) => <i key={i} className={i < on ? 'on' : ''} />)}</div>;
}
export const hms = (t: number) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
export function TvFeed({ items }: { items: FeedItem[] }) {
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
export type Tense = { status: string; games?: { n: number }[] };
export function tension(m: Tense, live?: net.EventLives[string]) {
  if (m.status !== 'in_progress') return -1;
  const n = (m.games?.length ?? 0) + 1, l = live && live.game === n ? Math.min(live.life[0], live.life[1]) : 20;
  return (l <= EDGE ? 100 : 0) + (20 - Math.max(0, Math.min(20, l))) + (n >= 2 ? 3 : 0);
}
export const SPOT_MIN_MS = 20000;
/** Which match is in the spotlight: the tensest, held for at least 20 s unless it is over. */
export function useSpotlight<T extends Tense>(cur: T[], idOf: (m: T) => string, lives: net.EventLives, now: number, order: (a: T, b: T) => number = () => 0): T | undefined {
  const spot = useRef<{ id: string; since: number } | null>(null);
  const t = (m: T) => tension(m, lives[idOf(m)]);
  const best = [...cur].sort((a, b) => t(b) - t(a) || order(a, b))[0];
  const held = spot.current && cur.find((m) => idOf(m) === spot.current!.id);
  if (best && (!held || (idOf(held) !== idOf(best) && (t(held) < 0 || (now - spot.current!.since >= SPOT_MIN_MS && t(best) > t(held)))))) spot.current = { id: idOf(best), since: now };
  return cur.find((m) => idOf(m) === spot.current?.id) ?? best;
}
/** The spotlight table: faces and names on top, the games score in the middle, huge lives with their bars below. */
export function TvSpot({ m, live, now, label, stakes }: { m: Match | KoMatch; live?: net.EventLives[string]; now: number; label?: string; stakes?: string }) {
  const g = m.games ?? [], { wa, wb } = gameWins(m);
  const n = g.length + 1, running = m.status === 'in_progress';
  // life is always shown, so the card keeps its shape: 20–20 before the start, the live totals while playing,
  // the totals the last game ended on once the match is over
  const lastLife = g[g.length - 1]?.life;
  const life: [number, number] = running ? (live && live.game === n ? live.life : [20, 20]) : m.status === 'ready' ? [20, 20] : lastLife ?? [20, 20];
  const edge = running && Math.min(life[0], life[1]) <= EDGE;
  const lvl = lifeTone;
  // the side glint marks whoever is behind on life, only while a game is running
  const low = running && life[0] !== life[1] ? (life[0] < life[1] ? 'low-a' : 'low-b') : '';
  const st = matchStatus(m, now);
  const mid = m.score ? `${m.score.a}–${m.score.b}` : `${wa}–${wb}`;
  return (
    <div className={`tv-spot chamf ${edge ? 'edge' : ''} ${running ? 'run' : ''} ${low}`}>
      <SpotBackdrop />
      <div className="tv-spot-head"><span>SPOTLIGHT · {label ?? ('table' in m ? `TABLE ${m.table}` : '')}{edge ? ' · ON THE EDGE' : ''}</span><span>{running && <i className="tv-dot" />}{st}</span></div>
      <div className="tv-spot-who">
        <div className="tv-spot-p"><Face id={m.a} size={150} lit life={life[0]} /><div><b>{nameOf(m.a)}</b><span className="tv-pips">{[0, 1].map((i) => <i key={i} className={i < wa ? 'on' : ''} />)}</span></div></div>
        <div className="tv-mid"><b key={mid} className="tv-pop">{mid}</b><small>{m.score ? 'FINAL' : 'GAMES'}</small></div>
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
export function SpotBackdrop() {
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
export function TvMini({ m, live, now }: { m: Match; live?: net.EventLives[string]; now: number }) {
  const g = m.games ?? [], { wa, wb } = gameWins(m);
  const n = g.length + 1, running = m.status === 'in_progress';
  const life = running && live && live.game === n ? live.life : null;
  const lvl = lifeTone;
  const st = matchStatus(m, now, 'AWAITING');
  const done = m.status === 'completed' || m.status === 'awaiting_confirmation';
  const wA = done && m.score ? m.score.a >= m.score.b : true, wB = done && m.score ? m.score.b >= m.score.a : true;
  return (
    <div className={`tv-mini chamf ${running ? 'run' : ''} ${done ? 'done' : ''} ${life && Math.min(life[0], life[1]) <= EDGE ? 'edge' : ''}`}>
      <div className="tv-mini-head"><span>TABLE {m.table}</span><span>{running && <i className="tv-dot" />}{st}</span></div>
      <div className="tv-mini-row">
        <Face id={m.a} size={64} lit={wA} dim={!wA} life={life ? life[0] : undefined} />
        {life ? <><em className={lvl(life[0])}>{life[0]}</em><small key={`${wa}-${wb}`} className="tv-pop">{wa}–{wb}</small><em className={lvl(life[1])}>{life[1]}</em></> : <b key={m.score ? `${m.score.a}-${m.score.b}` : 'vs'} className="tv-pop">{m.score ? `${m.score.a}–${m.score.b}` : 'VS'}</b>}
        <Face id={m.b} size={64} lit={wB} dim={!wB} life={life ? life[1] : undefined} />
      </div>
      {life && <div className="tv-mini-bars"><div className="tv-sd"><LifeBar life={life[0]} /></div><div className="tv-sd r"><LifeBar life={life[1]} /></div></div>}
      <div className="tv-mini-names"><span className={wA ? '' : 'lose'}>{nameOf(m.a)}</span><span className={wB ? '' : 'lose'}>{nameOf(m.b)}</span></div>
    </div>
  );
}
