import type { GameRec, Confirm, Score } from './league';
export type KoStatus = 'ready' | 'in_progress' | 'awaiting_confirmation' | 'game3' | 'completed';
/** 'sf1' | 'sf2' | 'final' | tiebreak matches 'po{round}_{n}' */
export type KoKey = string;
/** A reported outcome waiting for the opponent's counter-signature. */
export type KoPending = { kind: 'score'; a: number; b: number } | { kind: 'g3'; winner: string };
export interface KoMatch {
  key: KoKey; a: string; b: string; seedA: number; seedB: number; status: KoStatus;
  winner?: string; scoreLabel?: string; startedAt?: number;
  pending?: KoPending; reportedBy?: string; resumeTo?: 'in_progress' | 'game3';
  /** tiebreak round, for playoff matches */ po?: number;
  /** groups: the group of a tiebreak match (-1 = best 2nd) */ grp?: number;
  games?: GameRec[]; gameStartedAt?: number; conf?: Confirm; manual?: boolean; score?: Score; reportedAt?: number;
}

// ───────── tiebreak playoff (decided 06/12) ─────────
// A place shared across the cut is settled before the bracket, with knockout match rules (1–1 → game 3).
// With 3+ tied: the Cube pairs them at random, losers are out, repeat until the free slots are filled;
// a player without a pair in a round goes through that round.
export interface Playoff {
  cut: number; seed: number; above: string[]; alive: string[]; spots: number;
  round: number; cur: string[]; keys: string[]; byes: string[]; done?: boolean;
  /** groups: the group whose 2nd place is shared (0, 1, 2), or -1 for the best 2nd of three groups */ grp?: number;
}
export interface Bracket { sf1?: KoMatch | null; sf2?: KoMatch | null; final: KoMatch | null }

function shuffle<T>(xs: T[], rng: () => number): T[] {
  const a = xs.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
export function playoffRound(po: Playoff, rng: () => number): { po: Playoff; matches: KoMatch[] } {
  const r = po.round + 1, alive = shuffle(po.alive, rng);
  const n = Math.min(Math.floor(alive.length / 2), alive.length - po.spots);
  const matches: KoMatch[] = [];
  for (let m = 0; m < n; m++)
    matches.push({ key: `po${r}_${m + 1}`, a: alive[2 * m], b: alive[2 * m + 1], seedA: po.seed, seedB: po.seed, status: 'ready', po: r });
  const keys = matches.map((m) => m.key);
  return { po: { ...po, alive, round: r, cur: keys, keys: [...po.keys, ...keys], byes: alive.slice(2 * n) }, matches };
}
export function bracketFor(ids: string[], cut: number): Bracket {
  if (cut === 1) return { final: null }; // swiss title decided by the tiebreak itself
  if (cut === 2) return { final: directFinal(ids.slice(0, 2)) };
  const [a, b] = semifinals(ids.slice(0, 4));
  return { sf1: a, sf2: b, final: null };
}
/** After a tiebreak result: next tiebreak round, or the bracket with the survivors. */
export function playoffAdvance(po: Playoff, tb: Record<string, KoMatch>, rng: () => number):
  { po: Playoff; newMatches: KoMatch[]; bracket: Bracket | null; msg?: string } {
  if (po.done) return { po, newMatches: [], bracket: null };
  const cur = po.cur.map((k) => tb[k]);
  if (!cur.every((m) => m && m.status === 'completed')) return { po, newMatches: [], bracket: null };
  const losers = cur.map((m) => (m.winner === m.a ? m.b : m.a));
  const npo = { ...po, alive: po.alive.filter((p) => !losers.includes(p)) };
  if (npo.alive.length > po.spots) {
    const r = playoffRound(npo, rng);
    return { po: r.po, newMatches: r.matches, bracket: null, msg: `TIEBREAK ROUND ${r.po.round} // ${npo.alive.length} SUBJECTS FOR ${po.spots} SLOT${po.spots > 1 ? 'S' : ''}` };
  }
  return { po: { ...npo, done: true, cur: [], byes: [] }, newMatches: [], bracket: bracketFor([...po.above, ...npo.alive], po.cut), msg: 'TIEBREAK RESOLVED. BRACKET LOCKED.' };
}

export const semifinals = (top4: string[]): [KoMatch, KoMatch] => [
  { key: 'sf1', a: top4[0], b: top4[3], seedA: 1, seedB: 4, status: 'ready' },
  { key: 'sf2', a: top4[1], b: top4[2], seedA: 2, seedB: 3, status: 'ready' },
];
export const directFinal = (top2: string[]): KoMatch => ({ key: 'final', a: top2[0], b: top2[1], seedA: 1, seedB: 2, status: 'ready' });

/** Two-game result: 1–1 sends the match to game 3. */
export function reportKo(m: KoMatch, a: number, b: number): KoMatch {
  if (a === b) return { ...m, status: 'game3' };
  const winner = a > b ? m.a : m.b;
  return { ...m, status: 'completed', winner, scoreLabel: `${a}–${b}` };
}
export const resolveGame3 = (m: KoMatch, winner: string): KoMatch => ({ ...m, status: 'completed', winner, scoreLabel: '1–1 +G3' });

export function finalFrom(sf1: KoMatch, sf2: KoMatch): KoMatch | null {
  if (sf1.status !== 'completed' || sf2.status !== 'completed' || !sf1.winner || !sf2.winner) return null;
  return {
    key: 'final', a: sf1.winner, b: sf2.winner,
    seedA: sf1.winner === sf1.a ? sf1.seedA : sf1.seedB,
    seedB: sf2.winner === sf2.a ? sf2.seedA : sf2.seedB,
    status: 'ready',
  };
}
