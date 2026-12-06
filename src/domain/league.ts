export type MatchStatus = 'ready' | 'in_progress' | 'awaiting_confirmation' | 'completed';
export interface Score { a: number; b: number }
export interface Match {
  id: string; round: number; table: number; a: string; b: string;
  status: MatchStatus; score?: Score; startedAt?: number; reportedAt?: number; reportedBy?: string;
}
export interface Round { pairs: [string, string][]; bye: string | null }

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
export interface Standing { id: string; played: number; won: number; drawn: number; lost: number; points: number; gameDiff: number }

export function standings(players: string[], matches: Match[], nameOf: (id: string) => string = (x) => x): Standing[] {
  const t = new Map(players.map((p) => [p, { id: p, played: 0, won: 0, drawn: 0, lost: 0, points: 0, gameDiff: 0 }]));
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
  // Tiebreak: points, game difference, then alphabetical (provisional).
  return [...t.values()].sort((x, y) => y.points - x.points || y.gameDiff - x.gameDiff || nameOf(x.id).localeCompare(nameOf(y.id)));
}
