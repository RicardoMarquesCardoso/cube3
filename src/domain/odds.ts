// Chance of making the cut (decided 06/12): every game 50/50 (match 2–0 25 %, 1–1 50 %, 0–2 25 %),
// except matches in progress (07/12, "live ADV"): games already played count as they are, and the game being
// played uses the life totals (see gameChance); results waiting for confirmation count as reported.
// real tiebreak criteria, only counter-signed results count. A place shared across the cut goes to a
// tiebreak playoff, so each tied player gets (free slots ÷ tied players).
// Exact enumeration when ≤10 matches remain; otherwise 20 000 simulations with a seed derived from the results.
import type { Match, Round } from './league';

export interface Odds { p: number; sure: boolean }
/** probabilities of a league match ending 2–0, 1–1, 0–2 (for player a) */
export type Outcome = [number, number, number];
/** Live life totals of the game in progress of one match */
export interface LiveLife { game: number; life: [number, number] }

/** Chance that player a wins the game in progress, from the life totals. A heuristic, not a model:
 *  equal life → 50 %, every point of difference moves it, capped at 5–95 %; anyone at 0 or less → 95/5. */
export function gameChance(life: [number, number] | null | undefined): number {
  if (!life) return 0.5;
  const [a, b] = life;
  if (a <= 0 && b > 0) return 0.05;
  if (b <= 0 && a > 0) return 0.95;
  const x = 1 / (1 + Math.exp(-0.15 * (a - b)));
  return Math.min(0.95, Math.max(0.05, x));
}
/** Outcome probabilities of a 2-game league match from what is known right now. */
export function matchOutcome(m: Match, live?: LiveLife | null): Outcome {
  if ((m.status === 'completed' || m.status === 'awaiting_confirmation') && m.score) {
    const d = m.score.a - m.score.b;
    return d > 0 ? [1, 0, 0] : d < 0 ? [0, 0, 1] : [0, 1, 0];
  }
  if (m.status !== 'in_progress') return [0.25, 0.5, 0.25];
  const g = m.games ?? [], won = g.filter((x) => x.winner === m.a).length, n = g.length + 1;
  const q = live && live.game === n ? gameChance(live.life) : 0.5;
  if (g.length === 0) return [q * 0.5, 0.5, (1 - q) * 0.5];
  if (g.length === 1) return won ? [q, 1 - q, 0] : [0, q, 1 - q];
  const lost = g.length - won;
  return won > lost ? [1, 0, 0] : won < lost ? [0, 0, 1] : [0, 1, 0];
}
export interface OddsTable { exact: boolean; sims: number; left: number; by: Map<string, Odds> }

let cache: { key: string; val: OddsTable | null } = { key: '', val: null };

export function advanceOdds(order: string[], schedule: Round[], matches: Match[], cut: number, lives: Record<string, LiveLife> = {}): OddsTable {
  // matches that are not final yet get their own outcome probabilities (live state); the rest are 25/50/25
  const liveOut = new Map<string, Outcome>();
  for (const m of matches) if (m.status === 'in_progress' || m.status === 'awaiting_confirmation') liveOut.set(`${m.a}|${m.b}`, matchOutcome(m, lives[m.id]));
  const key = cut + '|' + order.join(',') + '|' + matches.filter((m) => m.status === 'completed' && m.score).map((m) => `${m.id}:${m.score!.a}-${m.score!.b}`).join(',')
    + '|' + [...liveOut].map(([k, o]) => `${k}:${o.map((x) => x.toFixed(3)).join('/')}`).join(',');
  if (cache.key === key && cache.val) return cache.val;
  const n = order.length, idx = new Map(order.map((p, i) => [p, i]));
  const pts = new Array(n).fill(0), gd = new Array(n).fill(0), done = new Set<string>(), C: [number, number, number][] = [];
  const pk = (i: number, j: number) => `${Math.min(i, j)}-${Math.max(i, j)}`;
  for (const m of matches) {
    if (m.status !== 'completed' || !m.score) continue;
    const i = idx.get(m.a), j = idx.get(m.b);
    if (i === undefined || j === undefined) continue;
    done.add(pk(i, j));
    const d = m.score.a - m.score.b;
    C.push([i, j, d]); gd[i] += d; gd[j] -= d;
    pts[i] += d > 0 ? 3 : d === 0 ? 1 : 0; pts[j] += d < 0 ? 3 : d === 0 ? 1 : 0;
  }
  const rem: [number, number][] = [], pr: Outcome[] = [];
  for (const r of schedule) for (const [a, b] of r.pairs) {
    const i = idx.get(a), j = idx.get(b);
    if (i !== undefined && j !== undefined && !done.has(pk(i, j))) { rem.push([i, j]); pr.push(liveOut.get(`${a}|${b}`) ?? [0.25, 0.5, 0.25]); }
  }
  const hit = new Array(n).fill(0), P = pts.slice(), G = gd.slice(), H = new Array(n).fill(0), D = new Array(rem.length).fill(0);
  const h2h = (i: number, j: number, d: number) => {
    if (P[i] !== P[j]) return;
    if (d > 0) H[i] += 3; else if (d < 0) H[j] += 3; else { H[i] += 1; H[j] += 1; }
  };
  const tally = (w: number) => {
    H.fill(0);
    for (const [i, j, d] of C) h2h(i, j, d);
    for (let k = 0; k < rem.length; k++) h2h(rem[k][0], rem[k][1], D[k]);
    for (let i = 0; i < n; i++) {
      let above = 0, eq = 0;
      for (let j = 0; j < n; j++) { const c = P[j] - P[i] || H[j] - H[i] || G[j] - G[i]; if (c > 0) above++; else if (c === 0) eq++; }
      if (above >= cut) continue;
      hit[i] += above + eq <= cut ? w : (w * (cut - above)) / eq;
    }
  };
  const exact = rem.length <= 10;
  let total = 1, sims = 0;
  if (exact) {
    const go = (k: number, w: number) => {
      if (k === rem.length) return tally(w);
      const [i, j] = rem[k], [p20, p11, p02] = pr[k];
      if (p20 > 0) { D[k] = 2; P[i] += 3; G[i] += 2; G[j] -= 2; go(k + 1, w * p20); P[i] -= 3; G[i] -= 2; G[j] += 2; }
      if (p11 > 0) { D[k] = 0; P[i] += 1; P[j] += 1; go(k + 1, w * p11); P[i] -= 1; P[j] -= 1; }
      if (p02 > 0) { D[k] = -2; P[j] += 3; G[j] += 2; G[i] -= 2; go(k + 1, w * p02); P[j] -= 3; G[j] -= 2; G[i] += 2; }
    };
    go(0, 1);
  } else {
    let h = 2166136261;
    for (let c = 0; c < key.length; c++) h = Math.imul(h ^ key.charCodeAt(c), 16777619);
    let s = h >>> 0;
    const rng = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    sims = 20000;
    for (let q = 0; q < sims; q++) {
      for (let i = 0; i < n; i++) { P[i] = pts[i]; G[i] = gd[i]; }
      for (let k = 0; k < rem.length; k++) {
        const [i, j] = rem[k], u = rng(), d = u < pr[k][0] ? 2 : u < pr[k][0] + pr[k][1] ? 0 : -2;
        D[k] = d; G[i] += d; G[j] -= d;
        if (d > 0) P[i] += 3; else if (d < 0) P[j] += 3; else { P[i] += 1; P[j] += 1; }
      }
      tally(1);
    }
    total = sims;
  }
  const val: OddsTable = { exact, sims, left: rem.length, by: new Map(order.map((p, i) => [p, { p: hit[i] / total, sure: exact && (hit[i] < 1e-12 || Math.abs(hit[i] - 1) < 1e-12) }])) };
  cache = { key, val };
  return val;
}
export function oddsLabel(o: Odds | undefined): string {
  if (!o) return '';
  if (o.sure) return o.p > 0.5 ? 'IN' : 'OUT';
  const v = Math.round(o.p * 100);
  return v < 1 ? '<1%' : v > 99 ? '>99%' : `${v}%`;
}
