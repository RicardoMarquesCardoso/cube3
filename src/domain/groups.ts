// Groups (decided 09/12): 6 → 2 groups of 3; 7 → 4 + 3; 8 → 2 × 4; 9 → 3 × 3; 10 → 2 × 5. Random draw.
// Everyone plays everyone in their group (league rules: 2 games, 3/1/0, same tiebreak as the league).
// The top 2 of each group go to crossed semifinals (1st A v 2nd B, 1st B v 2nd A) and the final.
// With 3 groups: the 3 group winners and the best 2nd. Best 2nd: points → game difference → tiebreak match
// (the groups have the same size, so points compare). Semis: best winner v best 2nd (if they come from the
// same group, best winner v 3rd winner and 2nd winner v best 2nd); the other two winners meet.
// A shared place across a group's cut (2nd) is settled by a tiebreak match, as in the league.
import { Match, Round, Standing, roundRobin, standings } from './league';

export const groupSizes = (n: number): number[] => (n === 9 ? [3, 3, 3] : [Math.ceil(n / 2), Math.floor(n / 2)]);
export const groupsValid = (n: number) => n >= 6 && n <= 10;
export const GROUP_NAMES = ['A', 'B', 'C'];
/** rounds of the group stage: the largest group's round robin */
export const groupStageRounds = (n: number) => Math.max(...groupSizes(n).map((g) => (g % 2 === 0 ? g - 1 : g)));

function shuffle<T>(xs: T[], rng: () => number): T[] {
  const a = xs.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
export function drawGroups(players: string[], rng: () => number): string[][] {
  const p = shuffle(players, rng), out: string[][] = [];
  let i = 0;
  for (const size of groupSizes(players.length)) { out.push(p.slice(i, i + size)); i += size; }
  return out;
}
/** One schedule for all groups: round r has round r of every group; `sit` lists everyone without a match. */
export function groupSchedule(groups: string[][]): Round[] {
  const per = groups.map((g) => roundRobin(g));
  const rounds = Math.max(...per.map((x) => x.length));
  return Array.from({ length: rounds }, (_, r) => {
    const pairs = per.flatMap((x) => x[r]?.pairs ?? []);
    const sit = per.map((x) => x[r]?.bye).filter((b): b is string => !!b);
    return { pairs, bye: sit[0] ?? null, ...(sit.length ? { sit } : {}) };
  });
}
export const groupOf = (groups: string[][], p: string) => groups.findIndex((g) => g.includes(p));
/** Standings of each group (only its own matches count). */
export function groupTables(groups: string[][], matches: Match[], nameOf: (id: string) => string = (x) => x): Standing[][] {
  return groups.map((g) => standings(g, matches.filter((m) => g.includes(m.a) && g.includes(m.b)), nameOf));
}
/** The cut of one group: who is through, and who must play a tiebreak for how many places. */
export function groupCut(rows: Standing[]): { above: string[]; tied: string[]; spots: number } {
  if (!rows[2] || rows[2].rank !== rows[1].rank) return { above: rows.slice(0, 2).map((r) => r.id), tied: [], spots: 0 };
  const seed = rows[1].rank;
  const above = rows.filter((r) => r.rank < seed).map((r) => r.id);
  return { above, tied: rows.filter((r) => r.rank === seed).map((r) => r.id), spots: 2 - above.length };
}
/** Best 2nd of three groups: points → game difference; still level → those players play a tiebreak. */
export function bestSecond(seconds: Standing[]): { best: string | null; tied: string[] } {
  const cmp = (x: Standing, y: Standing) => y.points - x.points || y.gameDiff - x.gameDiff;
  const s = [...seconds].sort(cmp), top = s.filter((x) => cmp(x, s[0]) === 0);
  return top.length === 1 ? { best: top[0].id, tied: [] } : { best: null, tied: top.map((x) => x.id) };
}
/** Order of the group winners for the semifinals: points → game difference → group order. */
export function rankWinners(winners: Standing[]): string[] {
  return winners.map((w, i) => ({ w, i })).sort((x, y) => y.w.points - x.w.points || y.w.gameDiff - x.w.gameDiff || x.i - y.i).map((x) => x.w.id);
}
/** Semifinal pairs and labels ('1A', '2B'…) from the qualifiers of each group (ordered 1st, 2nd). */
export function groupSemis(groups: string[][], q: string[][], best2?: string, winnersOrder?: string[]):
  { pairs: [string, string][]; tag: Record<string, string> } {
  const tag: Record<string, string> = {};
  q.forEach((x, g) => x.forEach((p, i) => (tag[p] = `${i + 1}${GROUP_NAMES[g]}`)));
  if (q.length === 2) return { pairs: [[q[0][0], q[1][1]], [q[1][0], q[0][1]]], tag };
  const w = winnersOrder ?? q.map((x) => x[0]);
  const g2 = groupOf(groups, best2!);
  if (groupOf(groups, w[0]) === g2) return { pairs: [[w[0], w[2]], [w[1], best2!]], tag };
  return { pairs: [[w[0], best2!], [w[1], w[2]]], tag };
}
