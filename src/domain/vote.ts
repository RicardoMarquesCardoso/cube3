export interface Tally { counts: Record<string, number>; tied: string[] }
export type Resolution =
  | { kind: 'winner'; choice: string }
  | { kind: 'runoff'; options: string[] }
  | { kind: 'cube_decides'; options: string[]; choice: string };

export function tally(ballots: Record<string, string>, options: string[]): Tally {
  const counts = Object.fromEntries(options.map((o) => [o, 0])) as Record<string, number>;
  for (const c of Object.values(ballots)) if (c in counts) counts[c]++;
  const max = Math.max(...options.map((o) => counts[o]));
  return { counts, tied: options.filter((o) => counts[o] === max) };
}

/** Tie → runoff with the tied options; a second tie → the Cube picks at random among them. */
export function resolveRound(round: number, t: Tally, rng: () => number = Math.random): Resolution {
  if (t.tied.length === 1) return { kind: 'winner', choice: t.tied[0] };
  if (round === 1) return { kind: 'runoff', options: t.tied };
  return { kind: 'cube_decides', options: t.tied, choice: t.tied[Math.floor(rng() * t.tied.length)] };
}
