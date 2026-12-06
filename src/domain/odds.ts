// Chance of making the cut (decided 06/12): every game 50/50 (match 2–0 25 %, 1–1 50 %, 0–2 25 %),
// real tiebreak criteria, only counter-signed results count. A place shared across the cut goes to a
// tiebreak playoff, so each tied player gets (free slots ÷ tied players).
// Exact enumeration when ≤10 matches remain; otherwise 20 000 simulations with a seed derived from the results.
import type { Match, Round } from './league';

export interface Odds { p: number; sure: boolean }
export interface OddsTable { exact: boolean; sims: number; left: number; by: Map<string, Odds> }

let cache: { key: string; val: OddsTable | null } = { key: '', val: null };

export function advanceOdds(order: string[], schedule: Round[], matches: Match[], cut: number): OddsTable {
  const key = cut + '|' + order.join(',') + '|' + matches.filter((m) => m.status === 'completed' && m.score).map((m) => `${m.id}:${m.score!.a}-${m.score!.b}`).join(',');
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
  const rem: [number, number][] = [];
  for (const r of schedule) for (const [a, b] of r.pairs) {
    const i = idx.get(a), j = idx.get(b);
    if (i !== undefined && j !== undefined && !done.has(pk(i, j))) rem.push([i, j]);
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
      const [i, j] = rem[k];
      D[k] = 2; P[i] += 3; G[i] += 2; G[j] -= 2; go(k + 1, w * 0.25); P[i] -= 3; G[i] -= 2; G[j] += 2;
      D[k] = 0; P[i] += 1; P[j] += 1; go(k + 1, w * 0.5); P[i] -= 1; P[j] -= 1;
      D[k] = -2; P[j] += 3; G[j] += 2; G[i] -= 2; go(k + 1, w * 0.25); P[j] -= 3; G[j] -= 2; G[i] += 2;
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
        const [i, j] = rem[k], d = (rng() < 0.5 ? 1 : -1) + (rng() < 0.5 ? 1 : -1);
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
