// The TV's big moments when a match is decided: the player in large, with their own phrase.
// (Proposal of 08/12, mockups "TV — quando alguém ganha" in the canvas CUBE³ — Narrador.)
// The player speaks first (their phrase, Portuguese, transmission bubble); THE CUBE has the last word in
// the narrator strip below, which stays visible. The tables in play stay on screen in a strip.
import { useEffect, useRef, useState } from 'react';
import type { EventState } from '../shared/engine';
import type * as net from '../client/net';
import { nameOf, isBot } from '../domain/profiles';
import { koLabel } from '../shared/engine';
import { photoOf } from './Fx';
import { momentsFor, nextMoment, Moment, MOMENT_MS, woundOf, Wound } from '../shared/moments';

type W = typeof window & { X3_AVATARS?: Record<string, string[]>; X3_QUOTES?: Record<string, Record<string, string[] | number>> };
const nk = (id: string) => nameOf(id).normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toUpperCase();
/** The portrait for a wound state (the counter's three portraits), or the profile photo. */
function portrait(id: string, w: Wound): string | null {
  const a = (window as W).X3_AVATARS?.[nk(id)];
  return a?.[w] ?? a?.[0] ?? photoOf(id) ?? null;
}
const used = new Map<string, number[]>();
/** One of the player's own phrases of that kind, at random, no repeats until the list runs out. */
function phrase(id: string, kind: 'win' | 'lose' | 'low'): string | null {
  const list = (window as W).X3_QUOTES?.[nk(id)]?.[kind];
  if (!Array.isArray(list) || !list.length) return null;
  const k = `${id}:${kind}`, u = (used.get(k) ?? []).filter((i) => i < list.length);
  const free = list.map((_, i) => i).filter((i) => !u.includes(i));
  const pool = free.length ? free : list.map((_, i) => i);
  const i = pool[Math.floor(Math.random() * pool.length)];
  used.set(k, (free.length ? u : []).concat(i));
  return list[i];
}

export interface Shown { m: Moment; started: number; quotes: Record<string, string | null> }

/** Feeds the moments from the event; one at a time. `now` is the server clock. */
export function useMoments(state: EventState | null, now: number): { cur: Shown | null; t: number } {
  const prev = useRef<EventState | null>(null), seen = useRef(new Set<string>());
  const queue = useRef<Moment[]>([]), lastMatch = useRef(-1e12);
  const [cur, setCur] = useState<Shown | null>(null);
  useEffect(() => {
    if (!state) { prev.current = null; return; }
    if (prev.current && prev.current.id !== state.id) { prev.current = null; seen.current.clear(); queue.current = []; }
    let found: Moment[] = [];
    try { found = momentsFor(prev.current, state, Date.now()); } catch (e) { console.warn('moments', e); } // never take the TV down
    for (const m of found) if (!seen.current.has(m.key)) { seen.current.add(m.key); queue.current.push(m); }
    prev.current = state;
  }, [state]);
  useEffect(() => {
    const t = Date.now();
    if (cur && t - cur.started < MOMENT_MS[cur.m.kind]) return;
    if (cur) setCur(null);
    const { m, rest } = nextMoment(queue.current, t, lastMatch.current);
    queue.current = rest;
    if (!m) return;
    if (m.kind === 'match') lastMatch.current = t;
    const quotes: Shown['quotes'] = m.kind === 'game' ? { w: phrase(m.winner, 'win') }
      : m.kind === 'match' ? { w: phrase(m.winner, 'win'), l: phrase(m.loser, 'lose') }
      : m.kind === 'sudden' ? { a: phrase(m.a, 'low'), b: phrase(m.b, 'low') }
      : { l: phrase(m.loser, 'lose'), w: phrase(m.winner, 'win') };
    setCur({ m, started: t, quotes });
  }, [now]); // eslint-disable-line react-hooks/exhaustive-deps
  return { cur, t: cur ? Date.now() - cur.started : 0 };
}

const TYPE_CPS = 30, TYPE_DELAY = 500;
function Tx({ name, text, t, size, dim, typing = true }: { name: string; text: string; t: number; size: 'xxl' | 'xl' | 'm' | 's'; dim?: boolean; typing?: boolean }) {
  const n = typing ? Math.max(0, Math.min(text.length, Math.floor(((t - TYPE_DELAY) / 1000) * TYPE_CPS))) : text.length;
  return (
    <div className={`tv-tx ${size} ${dim ? 'dim' : ''}`}>
      <div><small>▸ TX // {name}</small><p className="typed" aria-label={text}><span className="gh" aria-hidden="true">“{text}”{typing && <i className="tv-caret">▌</i>}</span><span>“{text.slice(0, n)}{n >= text.length ? '”' : ''}{typing && n < text.length && <i className="tv-caret" aria-hidden="true">▌</i>}</span></p></div>
    </div>
  );
}
function Pic({ id, w, cls, label }: { id: string; w: Wound; cls?: string; label?: string }) {
  const src = portrait(id, w);
  return (
    <div className={`tv-mo-pic ${cls ?? ''}`}>
      {src ? <img src={src} alt={nameOf(id)} /> : <span>{isBot(id) ? 'BOT' : nameOf(id).slice(0, 2)}</span>}
      {label && <em>{label}</em>}
    </div>
  );
}
const STATE = ['UNHARMED', 'WOUNDED', 'BADLY WOUNDED'];

/** The other tables in play, so nothing disappears while a moment is on screen. */
function Strip({ s, lives, skip }: { s: EventState; lives: net.EventLives; skip?: string }) {
  const L = s.league;
  const ms = L ? L.matches.filter((m) => m.round === L.round + 1 && m.id !== skip && m.status !== 'completed') : [];
  if (!ms.length) return null;
  return (
    <div className="tv-mo-strip">
      {ms.map((m) => {
        const lv = lives[m.id], n = (m.games?.length ?? 0) + 1, run = m.status === 'in_progress' && lv && lv.game === n;
        const wa = (m.games ?? []).filter((g) => g.winner === m.a).length, wb = (m.games ?? []).length - wa;
        return <span key={m.id}><b>T{m.table}</b> {nameOf(m.a)}{run ? ` ${lv.life[0]} · ${lv.life[1]} ` : ' · '}{nameOf(m.b)} · {m.status === 'ready' ? 'AWAITING START' : `${wa}–${wb}`}</span>;
      })}
      <i>THE TABLES STAY ON SCREEN</i>
    </div>
  );
}

export function TvMoment({ shown, t, s, lives }: { shown: Shown; t: number; s: EventState; lives: net.EventLives }) {
  const { m, quotes } = shown;
  const leaving = t > MOMENT_MS[m.kind] - 450;
  const cls = `tv-mo tv-mo-${m.kind} ${leaving ? 'out' : ''}`;
  if (m.kind === 'game') {
    // C2 (chosen 08/12): every monitor of the Cube shows the winner; A's layout; the phrase is the headline
    const w = woundOf(m.wLife), tiles = [portrait(m.winner, 0), portrait(m.winner, w || 1)];
    return (
      <div className={cls} role="status" aria-label={`${nameOf(m.winner)} wins the game`}>
        <div className="tv-mo-wall" aria-hidden="true">
          {Array.from({ length: 40 }, (_, k) => <i key={k} style={{ ['--k' as string]: k % 4 }}>{tiles[k % 2] && <img src={tiles[k % 2]!} alt="" style={{ objectPosition: `${30 + ((k * 17) % 50)}% ${20 + ((k * 11) % 50)}%`, transform: `scale(${1 + (k % 3) * 0.18})` }} />}</i>)}
        </div>
        <div className="tv-mo-main">
          <div className="tv-mo-pic-wrap"><Pic id={m.winner} w={w} cls="lit big" /><span className="tv-mo-stamp">GAME 1 ▸ {nameOf(m.winner)}</span></div>
          <div className="tv-mo-info">
            <span className="tv-mo-kick">ALL MONITORS{m.table ? ` · TABLE ${m.table}` : ''} · {m.label.startsWith('ROUND') ? m.label : koLabel(s, m.label)} · GAME WON</span>
            {quotes.w ? <Tx name={nameOf(m.winner)} text={quotes.w} t={t} size="xxl" typing={false} /> : <div className="tv-mo-name"><b>{nameOf(m.winner)}</b></div>}
            <div className="tv-mo-score"><b>1–0</b><span>vs {nameOf(m.loser)} · GAME 2 STARTS</span></div>
          </div>
        </div>
      </div>
    );
  }
  if (m.kind === 'match') {
    const w = woundOf(m.wLife);
    return (
      <div className={cls} role="status" aria-label={`${nameOf(m.winner)} wins ${m.score}`}>
        <div className="tv-mo-main">
          <Pic id={m.winner} w={w} cls="lit big" label={m.wLife != null ? `STATE · ${STATE[w]} · FINISHED ON ${m.wLife}` : undefined} />
          <div className="tv-mo-info">
            <span className="tv-mo-kick">MATCH WON{m.table ? ` · TABLE ${m.table}` : ''} · ROUND {m.round}</span>
            <div className="tv-mo-name"><b>{nameOf(m.winner)}</b><span><strong>{m.score}</strong>{m.sweep && <small>CLEAN SWEEP</small>}</span></div>
            {quotes.w && <Tx name={nameOf(m.winner)} text={quotes.w} t={t} size="xl" />}
            <div className="tv-mo-stats">
              <div><small>POINTS</small><b><i>{m.points.before}</i> → {m.points.after}</b></div>
              <div><small>STANDING</small><b><i>{m.rank.before}</i> → {m.rank.after}{m.rank.up && <sup>▲</sup>}</b></div>
              {m.adv && <div><small>ADV · TOP {m.cut}</small><b><i>{m.adv.before}</i> → {m.adv.after}</b></div>}
            </div>
            <div className="tv-mo-loser">
              <Pic id={m.loser} w={woundOf(m.lLife ?? 0)} cls="gray sm" />
              <div><small>{nameOf(m.loser)} · {m.score.split('–').reverse().join('–')}</small>{quotes.l && <Tx name={nameOf(m.loser)} text={quotes.l} t={t} size="s" dim typing={false} />}</div>
            </div>
          </div>
        </div>
        <Strip s={s} lives={lives} />
      </div>
    );
  }
  if (m.kind === 'sudden') {
    return (
      <div className={cls} role="status" aria-label={`${nameOf(m.a)} versus ${nameOf(m.b)}: game 3, sudden death`}>
        <div className="tv-mo-slash" aria-hidden="true" />
        <div className="tv-mo-face">
          <div className="tv-mo-side"><Pic id={m.a} w={woundOf(m.aLife)} cls="lit mid" /><b>{nameOf(m.a)}</b>{quotes.a && <Tx name={nameOf(m.a)} text={quotes.a} t={t} size="m" typing={false} />}</div>
          <div className="tv-mo-vs"><span>{koLabel(s, m.label)} · 1–1</span><b>GAME 3</b><em>SUDDEN DEATH</em><small>20 · LIFE RESET · 20</small></div>
          <div className="tv-mo-side r"><Pic id={m.b} w={woundOf(m.bLife)} cls="lit mid" /><b>{nameOf(m.b)}</b>{quotes.b && <Tx name={nameOf(m.b)} text={quotes.b} t={t} size="m" typing={false} />}</div>
        </div>
      </div>
    );
  }
  return (
    <div className={cls} role="status" aria-label={`${nameOf(m.loser)} eliminated`}>
      <div className="tv-mo-main">
        <div className="tv-mo-pic-wrap"><Pic id={m.loser} w={Math.max(1, woundOf(m.lLife ?? 0)) as Wound} cls="gray big" /><div className="tv-mo-band">REMOVED FROM PROTOCOL</div></div>
        <div className="tv-mo-info">
          <span className="tv-mo-kick red">ELIMINATED · {koLabel(s, m.label)}</span>
          <div className="tv-mo-name gray"><b>{nameOf(m.loser)}</b>{m.score && <span><strong>{m.score.split('–').reverse().join('–')}</strong></span>}</div>
          {quotes.l && <Tx name={nameOf(m.loser)} text={quotes.l} t={t} size="xl" dim />}
          <div className="tv-mo-facts">{m.record && <span>LEAGUE RECORD <b>{m.record}</b></span>}{m.hit ? <span>BIGGEST HIT TAKEN <b>−{m.hit}</b></span> : null}</div>
          <div className="tv-mo-loser win">
            <Pic id={m.winner} w={0} cls="lit sm" />
            <div><small>{nameOf(m.winner)} ▸ {m.next}</small>{quotes.w && <Tx name={nameOf(m.winner)} text={quotes.w} t={t} size="s" typing={false} />}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
