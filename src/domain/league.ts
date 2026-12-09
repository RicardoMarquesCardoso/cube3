export type MatchStatus = 'ready' | 'in_progress' | 'awaiting_confirmation' | 'completed';
export interface Score { a: number; b: number }
/** One game inside a match. `by`: life reached 0, a concession, or a manual/simulated result. */
export interface GameRec {
  n: number; winner: string; by: 'life' | 'concede' | 'manual'; startedAt: number; endedAt: number;
  /** final life totals [a, b] and the life curve [secondsFromStart, a, b] when the synced counter was used */
  life?: [number, number]; curve?: [number, number, number][];
}
/** Who has confirmed the final result (both players must). */
export interface Confirm { a?: boolean; b?: boolean }
export interface Match {
  id: string; round: number; table: number; a: string; b: string;
  status: MatchStatus; score?: Score; startedAt?: number; reportedAt?: number; reportedBy?: string;
  games?: GameRec[]; gameStartedAt?: number; conf?: Confirm; manual?: boolean;
}
export interface Round { pairs: [string, string][]; bye: string | null; /** groups: everyone without a match this round */ sit?: string[] }
/** Players without a match in a round. */
export const sittingOut = (r: Round | undefined): string[] => (r ? r.sit ?? (r.bye ? [r.bye] : []) : []);

/** Circle method; with an odd number one player rests (bye) each round. */
export function roundRobin(players: string[]): Round[] {
  const list: (string | null)[] = players.length % 2 === 0 ? [...players] : [...players, null];
  const n = list.length, fixed = list[n - 1], rest = list.slice(0, n - 1), m = rest.length;
  const rounds: Round[] = [];
  for (let r = 0; r < m; r++) {
    const pairs: [string | null, string | null][] = [[fixed, rest[r]]];
    for (let k = 1; k < n / 2; k++) pairs.push([rest[(r + k) % m], rest[(r - k + m) % m]]);
    let bye: string | null = null; const real: [string, string][] = [];
    for (const [a, b] of pairs) {
      if (a === null) bye = b; else if (b === null) bye = a; else real.push([a, b]);
    }
    rounds.push({ pairs: real, bye });
  }
  return rounds;
}

export const POINTS = { win: 3, draw: 1, loss: 0 };
export interface Standing {
  id: string; played: number; won: number; drawn: number; lost: number; points: number; gameDiff: number;
  /** points in the mini-league among players level on points */ h2h: number;
  /** 1-based place; players still level after the tiebreaks share it */ rank: number; shared: boolean;
}

export function standings(players: string[], matches: Match[], nameOf: (id: string) => string = (x) => x): Standing[] {
  const t = new Map<string, Standing>(players.map((p) => [p, { id: p, played: 0, won: 0, drawn: 0, lost: 0, points: 0, gameDiff: 0, h2h: 0, rank: 0, shared: false }]));
  for (const m of matches) {
    if (m.status !== 'completed' || !m.score) continue;
    const a = t.get(m.a), b = t.get(m.b);
    if (!a || !b) continue;
    a.played++; b.played++;
    a.gameDiff += m.score.a - m.score.b; b.gameDiff += m.score.b - m.score.a;
    if (m.score.a > m.score.b) { a.won++; a.points += POINTS.win; b.lost++; }
    else if (m.score.a < m.score.b) { b.won++; b.points += POINTS.win; a.lost++; }
    else { a.drawn++; b.drawn++; a.points += POINTS.draw; b.points += POINTS.draw; }
  }
  return rank([...t.values()], matches, nameOf);
}

/** Tiebreak (decided 06/12): points → head-to-head among players level on points → game difference → shared place.
 *  Inside a shared place the display order is alphabetical, with no effect. */
export function rank(rows: Standing[], matches: Match[], nameOf: (id: string) => string = (x) => x): Standing[] {
  const pts = new Map(rows.map((r) => [r.id, r.points])), h = new Map(rows.map((r) => [r.id, 0]));
  for (const m of matches) {
    if (m.status !== 'completed' || !m.score || !pts.has(m.a) || !pts.has(m.b) || pts.get(m.a) !== pts.get(m.b)) continue;
    const d = m.score.a - m.score.b;
    if (d > 0) h.set(m.a, h.get(m.a)! + 3); else if (d < 0) h.set(m.b, h.get(m.b)! + 3);
    else { h.set(m.a, h.get(m.a)! + 1); h.set(m.b, h.get(m.b)! + 1); }
  }
  rows.forEach((r) => (r.h2h = h.get(r.id)!));
  const cmp = (x: Standing, y: Standing) => y.points - x.points || y.h2h - x.h2h || y.gameDiff - x.gameDiff;
  rows.sort((x, y) => cmp(x, y) || nameOf(x.id).localeCompare(nameOf(y.id)));
  rows.forEach((r, i) => (r.rank = i > 0 && cmp(rows[i - 1], r) === 0 ? rows[i - 1].rank : i + 1));
  rows.forEach((r) => (r.shared = rows.some((o) => o !== r && o.rank === r.rank)));
  return rows;
}
