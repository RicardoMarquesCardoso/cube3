// Single elimination: best-of-3 matches, lose once and you are out.
// The bracket has the next power of two of slots (min 4); seeds above the number of players are
// byes, placed by the usual seeding pattern so byes go to different quarters and go straight to round 2.
// Round 1 follows the draft table (decided 09/12, MTR 10.4 for a playoff after a draft): byes are drawn at
// random, and the players who play round 1 meet the player across the table (seat 1 v 5, 2 v 6… with 8).
import type { KoMatch } from './knockout';

export interface Elim {
  size: number; rounds: number;
  /** players by drawn seed (seed 1 = index 0) */ seeds: string[];
  /** adv[0] = the slots of round 1; adv[r] = winners of round r ('' = not decided yet, null = bye/empty).
   *  Plain JSON values only: the state is stored and sent as JSON. */
  adv: (string | null)[][];
}

/** Standard seed order for a bracket: 4 → [1,4,2,3]; 8 → [1,8,4,5,2,7,3,6] */
export function seedOrder(size: number): number[] {
  let o = [1];
  while (o.length < size) { const n = o.length * 2; o = o.flatMap((s) => [s, n + 1 - s]); }
  return o;
}
export const bracketSize = (n: number) => { let s = 4; while (s < n) s *= 2; return s; };
export const elimRounds = (n: number) => Math.log2(bracketSize(n));
/** Name of round r (1-based) in a bracket of `size` slots. */
export function roundName(size: number, r: number): string {
  const left = size / 2 ** (r - 1);
  return left === 2 ? 'FINAL' : left === 4 ? 'SEMIFINAL' : left === 8 ? 'QUARTERFINAL' : `ROUND OF ${left}`;
}
export const elimKey = (rounds: number, r: number, i: number) => (r === rounds ? 'final' : `e${r}_${i}`);

function shuffle<T>(xs: T[], rng: () => number): T[] {
  const a = xs.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const seedOf = (el: Elim, p: string) => el.seeds.indexOf(p) + 1;

/** Seeds from the draft table: byes drawn at random (top seeds), then every remaining player paired with the one
 *  across the table among those who play round 1 (k-th with (k + half)-th in seat order), as seeds (b+k, size+1−b−k),
 *  which the seeding pattern puts in the same round-1 match. Without seats (or wrong seats): a random draw. */
export function seatSeeds(players: string[], seats: string[] | undefined, size: number, rng: () => number): string[] {
  const n = players.length;
  if (!seats || seats.length !== n || players.some((p) => !seats.includes(p))) return shuffle(players, rng);
  const b = size - n, byes = shuffle(seats, rng).slice(0, b);
  const rest = seats.filter((p) => !byes.includes(p)), half = rest.length / 2;
  const seeds: string[] = Array(n);
  byes.forEach((p, i) => (seeds[i] = p));
  for (let k = 0; k < half; k++) { seeds[b + k] = rest[k]; seeds[size - b - k - 1] = rest[k + half]; }
  return seeds;
}
/** Draws the bracket and creates every match that can already be played. */
export function drawElim(players: string[], rng: () => number, seats?: string[]): { el: Elim; matches: KoMatch[] } {
  const size = bracketSize(players.length), rounds = Math.log2(size), seeds = seatSeeds(players, seats, size, rng);
  const slots = seedOrder(size).map((s) => (s <= seeds.length ? seeds[s - 1] : null));
  const adv: Elim['adv'] = [slots, ...Array.from({ length: rounds }, (_, r) => Array<string | null>(size / 2 ** (r + 1)).fill(''))];
  return fill({ size, rounds, seeds, adv }, {});
}
/** A match is over: its winner moves on; new matches open when both players are known. */
export function elimAdvance(el: Elim, done: KoMatch, existing: Record<string, KoMatch>): { el: Elim; matches: KoMatch[] } {
  const m = /^e(\d+)_(\d+)$/.exec(done.key);
  const [r, i] = done.key === 'final' ? [el.rounds, 1] : [Number(m![1]), Number(m![2])];
  const adv = el.adv.map((x) => x.slice());
  adv[r][i - 1] = done.winner ?? null;
  return fill({ ...el, adv }, existing);
}
const PENDING = '';
function fill(el: Elim, existing: Record<string, KoMatch>): { el: Elim; matches: KoMatch[] } {
  const adv = el.adv.map((x) => x.slice());
  const out: KoMatch[] = [];
  for (let r = 1; r <= el.rounds; r++) {
    for (let i = 1; i <= adv[r].length; i++) {
      if (adv[r][i - 1] !== PENDING) continue;
      const a = adv[r - 1][2 * i - 2], b = adv[r - 1][2 * i - 1];
      if (a === PENDING || b === PENDING) continue;
      if (a === null || b === null) { adv[r][i - 1] = a ?? b; continue; } // bye: straight through
      const key = elimKey(el.rounds, r, i);
      if (existing[key] || out.some((x) => x.key === key)) continue;
      out.push({ key, a, b, seedA: seedOf(el, a), seedB: seedOf(el, b), status: 'ready' });
    }
  }
  return { el: { ...el, adv }, matches: out };
}
