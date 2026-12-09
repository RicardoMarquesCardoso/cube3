// Big moments on the TV when a match is decided (decided 08/12, mockups "TV — quando alguém ganha"):
//  game   — the first game of a match is won (1–0): 2 s, the winner over a wall of monitors that all show
//           them, with their phrase (mockup "Jogo ganho · C2", chosen 08/12);
//  match  — a league/Swiss match is confirmed with a winner: the winner takes the screen with their phrase;
//  sudden — a knockout match reaches 1–1: face-off before game 3;
//  out    — a knockout or tiebreak match is confirmed: the loser is removed from the protocol (the final goes
//           to the champion screen instead).
// Pure: derived from two consecutive states, keyed so each moment happens once. Only confirmed results.
import type { EventState } from './engine';
import { rankRows, koAll, koLoserOut, isLastMatch } from './engine';
import type { GameRec } from '../domain/league';
import type { KoMatch } from '../domain/knockout';
import { advanceOdds } from '../domain/odds';
import { cutFor } from '../domain/event';

/** Portrait state from a life total, as in the life counter: Normal 16+, Wounded 11–15, Badly wounded ≤10. */
export type Wound = 0 | 1 | 2;
export const woundOf = (life: number | null | undefined): Wound => (life == null ? 0 : life >= 16 ? 0 : life >= 11 ? 1 : 2);

export interface Delta { before: string; after: string; up?: boolean }
export type Moment =
  | { kind: 'game'; key: string; at: number; winner: string; loser: string; table?: number; label: string; wLife: number | null }
  | { kind: 'match'; key: string; at: number; winner: string; loser: string; score: string; sweep: boolean; table?: number; round: number;
      wLife: number | null; lLife: number | null; points: Delta; rank: Delta; adv?: Delta; cut: number }
  | { kind: 'sudden'; key: string; at: number; a: string; b: string; aLife: number | null; bLife: number | null; label: string }
  | { kind: 'out'; key: string; at: number; loser: string; winner: string; score: string; lLife: number | null; label: string; next: string;
      record?: string; hit?: number };

const lastLife = (games: GameRec[] | undefined, a: string, who: string): number | null => {
  const g = games?.[games.length - 1];
  if (!g?.life) return null;
  return who === a ? g.life[0] : g.life[1];
};
/** Biggest single drop of a player's life between two points of any life curve of the event. */
export function biggestHit(s: EventState, id: string): number {
  let best = 0;
  const all: { a: string; b: string; games?: GameRec[] }[] = [...(s.league?.matches ?? []), ...koAll(s.ko)];
  for (const m of all) {
    if (m.a !== id && m.b !== id) continue;
    const i = m.a === id ? 1 : 2;
    for (const g of m.games ?? []) {
      const c = g.curve ?? [];
      for (let k = 1; k < c.length; k++) best = Math.max(best, c[k - 1][i] - c[k][i]);
    }
  }
  return best;
}
const pct = (p: number | undefined) => (p == null ? '—' : p >= 0.995 ? 'IN' : p <= 0.005 ? 'OUT' : `${Math.round(p * 100)}%`);
const koWinner = (m: KoMatch) => m.winner ?? null;

export function momentsFor(prev: EventState | null, next: EventState, now: number): Moment[] {
  if (!prev || prev.id !== next.id) return [];
  const out: Moment[] = [];

  // league / Swiss: confirmed matches with a winner
  const pl = new Map((prev.league?.matches ?? []).map((m) => [m.id, m]));
  const fresh = (next.league?.matches ?? []).filter((m) => m.status === 'completed' && pl.get(m.id)?.status !== 'completed' && m.score && m.score.a !== m.score.b);
  if (fresh.length && next.league) {
    const cut = Math.max(1, cutFor(next.format ?? 'champions', next.players.length));
    const rb = rankRows(prev), ra = rankRows(next);
    const champions = next.league.kind !== 'swiss' && next.league.kind !== 'groups';
    // the TV can skip states (polling): the previous one may be from before the league existed
    const ob = champions && prev.league ? advanceOdds(prev.players, prev.league.schedule, prev.league.matches, cut) : null;
    const oa = champions ? advanceOdds(next.players, next.league.schedule, next.league.matches, cut) : null;
    for (const m of fresh) {
      const w = m.score!.a > m.score!.b ? m.a : m.b, l = w === m.a ? m.b : m.a;
      const b = rb.find((x) => x.id === w), a = ra.find((x) => x.id === w);
      out.push({
        kind: 'match', key: `m:${m.id}`, at: now, winner: w, loser: l, table: m.table, round: m.round,
        score: w === m.a ? `${m.score!.a}–${m.score!.b}` : `${m.score!.b}–${m.score!.a}`,
        sweep: Math.max(m.score!.a, m.score!.b) === 2 && Math.min(m.score!.a, m.score!.b) === 0,
        wLife: lastLife(m.games, m.a, w), lLife: lastLife(m.games, m.a, l), cut,
        points: { before: String(b?.points ?? 0), after: String(a?.points ?? 0) },
        rank: { before: `#${b?.rank ?? '—'}`, after: `#${a?.rank ?? '—'}`, up: !!(a && b && a.rank < b.rank) },
        adv: ob && oa ? { before: pct(ob.by.get(w)?.p), after: pct(oa.by.get(w)?.p) } : undefined,
      });
    }
  }

  // a first game won (the match goes on): league/Swiss and knockout. Later games end in another moment
  // (1–1 face-off, match won, eliminated) or in a league draw.
  const game = (id: string, a: string, b: string, games: GameRec[] | undefined, pgames: GameRec[] | undefined, table: number | undefined, label: string) => {
    if ((games?.length ?? 0) !== 1 || (pgames?.length ?? 0) !== 0) return;
    const w = games![0].winner; if (!w) return;
    out.push({ kind: 'game', key: `g:${id}`, at: now, winner: w, loser: w === a ? b : a, table, label, wLife: lastLife(games, a, w) });
  };
  for (const m of next.league?.matches ?? []) game(m.id, m.a, m.b, m.games, pl.get(m.id)?.games, m.table, `ROUND ${m.round}`);

  // knockout and tiebreak
  const pk = new Map(koAll(prev.ko).map((m) => [m.key, m]));
  for (const m of koAll(next.ko)) {
    const p = pk.get(m.key);
    if (p) game(m.key, m.a, m.b, m.games, p.games, undefined, m.key);
    const g = m.games?.length ?? 0, pg = p?.games?.length ?? 0;
    const wa = (m.games ?? []).filter((x) => x.winner === m.a).length;
    if (g === 2 && pg < 2 && wa === 1 && m.status !== 'completed') {
      out.push({ kind: 'sudden', key: `sd:${m.key}`, at: now, a: m.a, b: m.b, aLife: lastLife(m.games, m.a, m.a), bLife: lastLife(m.games, m.a, m.b), label: m.key });
    }
    if (m.status === 'completed' && p && p.status !== 'completed' && !isLastMatch(next, m) && (koLoserOut(next, m) || m.key.startsWith('po'))) {
      const w = koWinner(m); if (!w) continue;
      const l = w === m.a ? m.b : m.a;
      const row = rankRows(next).find((x) => x.id === l);
      out.push({
        kind: 'out', key: `out:${m.key}`, at: now, winner: w, loser: l, label: m.key, next: m.key.startsWith('po') ? 'THROUGH' : m.key.startsWith('sf') ? 'FINAL' : 'NEXT ROUND',
        score: (() => { const gw = (m.games ?? []).filter((x) => x.winner === w).length, gl = (m.games ?? []).length - gw; return gw ? `${gw}–${gl}` : (w === m.a ? m.scoreLabel ?? '' : (m.scoreLabel ?? '').split('–').reverse().join('–')); })(),
        lLife: lastLife(m.games, m.a, l),
        record: row && next.league && row.played ? `${row.won}-${row.drawn}-${row.lost}` : undefined, hit: biggestHit(next, l) || undefined,
      });
    }
  }
  return out;
}

/** How long each moment stays on screen. */
export const MOMENT_MS: Record<Moment['kind'], number> = { game: 4000, match: 7000, sudden: 5000, out: 7000 };
/** A first game won is only worth showing right away: it is dropped after this long in the queue. */
export const GAME_TTL_MS = 8000;
/** A league result takes the screen at most once a minute; a moment waiting longer than this is dropped. */
export const MATCH_GAP_MS = 60000, MOMENT_TTL_MS = 90000;

/** Next moment to show: knockout moments first, then match won, then game won; the oldest first. A league result that cannot take the screen
 * now (one already did less than a minute ago) is dropped: the narrator and the live feed still report it. */
export function nextMoment(queue: Moment[], now: number, lastMatchAt: number): { m: Moment | null; rest: Moment[] } {
  const live = queue.filter((x) => now - x.at <= (x.kind === 'game' ? GAME_TTL_MS : MOMENT_TTL_MS) && (x.kind !== 'match' || now - lastMatchAt >= MATCH_GAP_MS));
  const rank = (k: Moment['kind']) => (k === 'game' ? 2 : k === 'match' ? 1 : 0);
  const ok = [...live].sort((a, b) => rank(a.kind) - rank(b.kind) || a.at - b.at);
  if (!ok.length) return { m: null, rest: [] };
  return { m: ok[0], rest: live.filter((x) => x !== ok[0]) };
}
