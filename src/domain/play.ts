// A match is a sequence of games. League/Swiss: exactly 2 games (1–1 is a draw).
// Knockouts: best of 3 (first to 2). The final result needs both players' confirmation.
import type { GameRec, Confirm, Score } from './league';

export type BestOf = 2 | 3;
export interface Playable {
  a: string; b: string; status: string; games?: GameRec[]; gameStartedAt?: number;
  conf?: Confirm; score?: Score; manual?: boolean; startedAt?: number;
}

export const wins = (m: Playable) => {
  const g = m.games ?? [];
  return { a: g.filter((x) => x.winner === m.a).length, b: g.filter((x) => x.winner === m.b).length };
};
export const gameNo = (m: Playable) => (m.games?.length ?? 0) + 1;
export function isOver(m: Playable, bestOf: BestOf): boolean {
  const w = wins(m);
  return bestOf === 2 ? (m.games?.length ?? 0) >= 2 : Math.max(w.a, w.b) >= 2;
}
export function validManual(a: number, b: number, bestOf: BestOf): boolean {
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0) return false;
  return bestOf === 2 ? a + b === 2 : (Math.max(a, b) === 2 && Math.min(a, b) <= 1);
}
export const sideOf = (m: Playable, p: string): 'a' | 'b' | null => (p === m.a ? 'a' : p === m.b ? 'b' : null);
export const bothConfirmed = (c: Confirm | undefined) => !!c?.a && !!c?.b;
/** "1–0" style running score from the games played so far. */
export const runningScore = (m: Playable) => { const w = wins(m); return `${w.a}–${w.b}`; };
