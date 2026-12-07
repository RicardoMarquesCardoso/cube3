// Swiss system: a fixed number of rounds; after round 1 (random) players meet someone on a similar
// score, never the same opponent twice. A bye (odd number of players) counts as a 2–0 win, at most
// one per player, given to the lowest-placed player who has not had one.
//
// Tiebreak, in this order (explicit, shown to players):
//   1. Points (win 3 · draw 1 · loss 0; a bye is a win)
//   2. Buchholz: the sum of the points of every opponent you played (byes add nothing)
//   3. Game difference (games won − games lost; a bye is +2)
//   4. Still level → shared place. If the shared place decides the title or the cut, a tiebreak match.
import { Match, Round, Standing, POINTS } from './league';

export interface SwissStanding extends Standing { bh: number; byes: number }
/** round number (1-based, as string) → player with the bye */
export type Byes = Record<string, string>;

export function swissStandings(players: string[], matches: Match[], byes: Byes, nameOf: (id: string) => string = (x) => x): SwissStanding[] {
  const t = new Map<string, SwissStanding>(players.map((p) => [p, { id: p, played: 0, won: 0, drawn: 0, lost: 0, points: 0, gameDiff: 0, h2h: 0, rank: 0, shared: false, bh: 0, byes: 0 }]));
  const opps = new Map<string, string[]>(players.map((p) => [p, []]));
  for (const m of matches) {
    if (m.status !== 'completed' || !m.score) continue;
    const a = t.get(m.a), b = t.get(m.b);
    if (!a || !b) continue;
    a.played++; b.played++;
    opps.get(m.a)!.push(m.b); opps.get(m.b)!.push(m.a);
    a.gameDiff += m.score.a - m.score.b; b.gameDiff += m.score.b - m.score.a;
    if (m.score.a > m.score.b) { a.won++; a.points += POINTS.win; b.lost++; }
    else if (m.score.a < m.score.b) { b.won++; b.points += POINTS.win; a.lost++; }
    else { a.drawn++; b.drawn++; a.points += POINTS.draw; b.points += POINTS.draw; }
  }
  for (const p of Object.values(byes)) {
    const r = t.get(p); if (!r) continue;
    r.byes++; r.won++; r.played++; r.points += POINTS.win; r.gameDiff += 2;
  }
  for (const r of t.values()) r.bh = opps.get(r.id)!.reduce((s, o) => s + (t.get(o)?.points ?? 0), 0);
  const rows = [...t.values()];
  const cmp = (x: SwissStanding, y: SwissStanding) => y.points - x.points || y.bh - x.bh || y.gameDiff - x.gameDiff;
  rows.sort((x, y) => cmp(x, y) || nameOf(x.id).localeCompare(nameOf(y.id)));
  rows.forEach((r, i) => (r.rank = i > 0 && cmp(rows[i - 1], r) === 0 ? rows[i - 1].rank : i + 1));
  rows.forEach((r) => (r.shared = rows.some((o) => o !== r && o.rank === r.rank)));
  return rows;
}

function shuffle<T>(xs: T[], rng: () => number): T[] {
  const a = xs.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** Pairings for the next round. Round 1 is random; later rounds go down the standings
 *  (players level on points are shuffled first), avoiding rematches. */
export function swissPair(players: string[], matches: Match[], byes: Byes, rng: () => number): Round {
  const played = new Set(matches.map((m) => pairKey(m.a, m.b)));
  const first = matches.length === 0 && Object.keys(byes).length === 0;
  let order: string[];
  if (first) order = shuffle(players, rng);
  else {
    const rows = swissStandings(players, matches, byes);
    // shuffle inside groups on the same points so equal records do not always meet the same way
    const groups = new Map<number, string[]>();
    for (const r of rows) groups.set(r.points, [...(groups.get(r.points) ?? []), r.id]);
    order = [...groups.keys()].sort((a, b) => b - a).flatMap((p) => shuffle(groups.get(p)!, rng));
  }
  let bye: string | null = null;
  if (order.length % 2 === 1) {
    const had = new Set(Object.values(byes));
    bye = [...order].reverse().find((p) => !had.has(p)) ?? order[order.length - 1];
    order = order.filter((p) => p !== bye);
  }
  const pairs = pairUp(order, played) ?? greedy(order);
  return { pairs, bye };
}
/** Top-down pairing with backtracking so nobody meets the same opponent twice. */
function pairUp(order: string[], played: Set<string>): [string, string][] | null {
  if (!order.length) return [];
  const [a, ...rest] = order;
  for (let i = 0; i < rest.length; i++) {
    if (played.has(pairKey(a, rest[i]))) continue;
    const sub = pairUp(rest.filter((_, j) => j !== i), played);
    if (sub) return [[a, rest[i]], ...sub];
  }
  return null;
}
const greedy = (order: string[]): [string, string][] => {
  const out: [string, string][] = [];
  for (let i = 0; i + 1 < order.length; i += 2) out.push([order[i], order[i + 1]]);
  return out;
};
