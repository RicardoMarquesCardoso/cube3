// Double elimination (decided 09/12): an upper and a lower bracket. Lose in the upper bracket and you drop to the
// lower one; lose in the lower bracket and you are out. Grand final: upper champion vs lower champion; if the lower
// champion wins it, a second grand final is played (both then have one loss) — "true" double elimination, as in the
// Wizards events (e.g. Mythic Championship V). Every match is best of 3 (game 3 only at 1–1). 4–8 players.
//
// Keys: upper w{round}_{i}, lower l{round}_{i}, grand final 'final', second grand final 'gf2'.
// Round 1 is drawn like single elimination (byes at random, across the table): see seatSeeds in bracket.ts.
// The bracket is a fixed graph from the size; who plays where is recomputed from the seeds and the results,
// so the state only keeps the size and the seeds. A bye is an empty slot: whoever meets it goes through without playing.
import type { KoMatch } from './knockout';
import { seedOrder, bracketSize } from './bracket';

export interface Double { size: number; seeds: string[] }
/** where a player of a match comes from: a seed slot, or the winner/loser of another match */
export type Src = { seed: number } | { w: string } | { l: string };
export interface DNode { key: string; a: Src; b: Src; side: 'w' | 'l' | 'gf' }
/** outcome of a node: winner and loser (null = nobody: a bye); undefined = not decided yet */
export interface Out { w: string | null; l: string | null }

export const deValid = (n: number) => n >= 4 && n <= 8;
export const deLevels = (size: number) => Math.log2(size);
/** lower bracket rounds: 2·(k−1) */
export const lowerRounds = (size: number) => 2 * (deLevels(size) - 1);
/** time slots for the whole bracket without the second grand final: 2·k (4 → 4, 8 → 6) */
export const deSlots = (n: number) => 2 * deLevels(bracketSize(n));

/** Every match of the bracket, in an order where sources come first. */
export function deNodes(size: number): DNode[] {
  const k = deLevels(size), so = seedOrder(size), out: DNode[] = [];
  for (let i = 1; i <= size / 2; i++) out.push({ key: `w1_${i}`, a: { seed: so[2 * i - 2] }, b: { seed: so[2 * i - 1] }, side: 'w' });
  const upper = (r: number) => { const c = size / 2 ** r; for (let i = 1; i <= c; i++) out.push({ key: `w${r}_${i}`, a: { w: `w${r - 1}_${2 * i - 1}` }, b: { w: `w${r - 1}_${2 * i}` }, side: 'w' }); };
  // lower round 1: the losers of upper round 1, two by two
  const lower1 = () => { for (let i = 1; i <= size / 4; i++) out.push({ key: `l1_${i}`, a: { l: `w1_${2 * i - 1}` }, b: { l: `w1_${2 * i}` }, side: 'l' }); };
  // lower even round 2t: survivors meet the losers of upper round t+1, in reverse order (no immediate rematch)
  const lowerDrop = (t: number) => {
    const r = 2 * t, c = size / 2 ** (t + 1);
    for (let i = 1; i <= c; i++) out.push({ key: `l${r}_${i}`, a: { w: `l${r - 1}_${i}` }, b: { l: `w${t + 1}_${c + 1 - i}` }, side: 'l' });
  };
  // lower odd round 2t+1: survivors meet each other
  const lowerHalf = (t: number) => {
    const r = 2 * t + 1, c = size / 2 ** (t + 2);
    for (let i = 1; i <= c; i++) out.push({ key: `l${r}_${i}`, a: { w: `l${r - 1}_${2 * i - 1}` }, b: { w: `l${r - 1}_${2 * i}` }, side: 'l' });
  };
  for (let r = 2; r <= k; r++) upper(r);
  lower1();
  for (let t = 1; t <= k - 1; t++) { lowerDrop(t); if (t <= k - 2) lowerHalf(t); }
  out.push({ key: 'final', a: { w: `w${k}_1` }, b: { w: `l${lowerRounds(size)}_1` }, side: 'gf' });
  return out;
}

const done = (m: KoMatch | undefined) => !!m && m.status === 'completed' && !!m.winner;
export interface DeView {
  /** outcome of every decided node (byes included) */ res: Record<string, Out>;
  /** players of every node whose players are known: [a, b] (null = bye) */ who: Record<string, [string | null, string | null]>;
  /** matches to create now (both players known, not created yet) */ open: KoMatch[];
  champion: string | null;
}
/** Where the bracket stands, from the seeds and the matches played so far. */
export function deView(de: Double, matches: Record<string, KoMatch>): DeView {
  const res: Record<string, Out> = {}, who: DeView['who'] = {}, open: KoMatch[] = [];
  const seedOf = (p: string) => de.seeds.indexOf(p) + 1;
  const val = (src: Src): string | null | undefined => {
    if ('seed' in src) return src.seed <= de.seeds.length ? de.seeds[src.seed - 1] : null;
    if ('w' in src) return res[src.w]?.w;
    return res[src.l]?.l;
  };
  for (const n of deNodes(de.size)) {
    const a = val(n.a), b = val(n.b);
    if (a === undefined || b === undefined) continue;
    who[n.key] = [a, b];
    if (a === null || b === null) { res[n.key] = { w: a ?? b, l: null }; continue; }
    const m = matches[n.key];
    if (done(m)) res[n.key] = { w: m!.winner!, l: m!.winner === m!.a ? m!.b : m!.a };
    else if (!m) open.push({ key: n.key, a, b, seedA: seedOf(a), seedB: seedOf(b), status: 'ready' });
  }
  // grand final: the upper champion (a) needs one win, the lower champion (b) two
  let champion: string | null = null;
  const gf = res.final, w = who.final;
  if (gf && w) {
    if (gf.w === w[0] || w[1] === null) champion = gf.w;
    else {
      who.gf2 = [w[0], w[1]];
      const m2 = matches.gf2;
      if (done(m2)) { res.gf2 = { w: m2!.winner!, l: m2!.winner === m2!.a ? m2!.b : m2!.a }; champion = m2!.winner!; }
      else if (!m2) open.push({ key: 'gf2', a: w[0]!, b: w[1]!, seedA: seedOf(w[0]!), seedB: seedOf(w[1]!), status: 'ready' });
    }
  }
  return { res, who, open, champion };
}
/** Is the loser of this match out of the event? Upper bracket losers drop to the lower bracket; the upper champion
 *  losing the grand final gets a second one. */
export function deLoserOut(key: string): boolean {
  return key.startsWith('l') || key === 'gf2';
}
/** Name of a match: UPPER QUARTERFINAL 2, LOWER ROUND 1, LOWER FINAL, GRAND FINAL… */
export function deLabel(size: number, key: string): string {
  if (key === 'final') return 'GRAND FINAL';
  if (key === 'gf2') return 'GRAND FINAL 2';
  const m = /^([wl])(\d+)_(\d+)$/.exec(key);
  if (!m) return key.toUpperCase();
  const r = Number(m[2]), i = Number(m[3]);
  if (m[1] === 'w') {
    const left = size / 2 ** (r - 1);
    const nm = left === 2 ? 'UPPER FINAL' : left === 4 ? 'UPPER SEMIFINAL' : left === 8 ? 'UPPER QUARTERFINAL' : `UPPER ROUND ${r}`;
    return left === 2 ? nm : `${nm} · ${i}`;
  }
  const count = deNodes(size).filter((x) => x.key.startsWith(`l${r}_`)).length;
  return r === lowerRounds(size) ? 'LOWER FINAL' : `LOWER ROUND ${r}${count > 1 ? ` · ${i}` : ''}`;
}
/** The bracket by columns, for the screens: upper rounds, lower rounds, grand final(s). */
export function deColumns(size: number): { title: string; keys: string[]; side: 'w' | 'l' | 'gf' }[] {
  const nodes = deNodes(size), k = deLevels(size), cols: { title: string; keys: string[]; side: 'w' | 'l' | 'gf' }[] = [];
  for (let r = 1; r <= k; r++) {
    const keys = nodes.filter((x) => x.key.startsWith(`w${r}_`)).map((x) => x.key);
    cols.push({ title: deLabel(size, keys[0]).replace(/ · \d+$/, ''), keys, side: 'w' });
  }
  for (let r = 1; r <= lowerRounds(size); r++) {
    const keys = nodes.filter((x) => x.key.startsWith(`l${r}_`)).map((x) => x.key);
    cols.push({ title: deLabel(size, keys[0]).replace(/ · \d+$/, ''), keys, side: 'l' });
  }
  cols.push({ title: 'GRAND FINAL', keys: ['final', 'gf2'], side: 'gf' });
  return cols;
}
export { bracketSize };
