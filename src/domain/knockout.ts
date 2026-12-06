export type KoStatus = 'ready' | 'in_progress' | 'awaiting_confirmation' | 'game3' | 'completed';
export type KoKey = 'sf1' | 'sf2' | 'final';
/** A reported outcome waiting for the opponent's counter-signature. */
export type KoPending = { kind: 'score'; a: number; b: number } | { kind: 'g3'; winner: string };
export interface KoMatch {
  key: KoKey; a: string; b: string; seedA: number; seedB: number; status: KoStatus;
  winner?: string; scoreLabel?: string; startedAt?: number;
  pending?: KoPending; reportedBy?: string; resumeTo?: 'in_progress' | 'game3';
}

export const semifinals = (top4: string[]): [KoMatch, KoMatch] => [
  { key: 'sf1', a: top4[0], b: top4[3], seedA: 1, seedB: 4, status: 'ready' },
  { key: 'sf2', a: top4[1], b: top4[2], seedA: 2, seedB: 3, status: 'ready' },
];
export const directFinal = (top2: string[]): KoMatch => ({ key: 'final', a: top2[0], b: top2[1], seedA: 1, seedB: 2, status: 'ready' });

/** Two-game result: 1–1 sends the match to game 3. */
export function reportKo(m: KoMatch, a: number, b: number): KoMatch {
  if (a === b) return { ...m, status: 'game3' };
  const winner = a > b ? m.a : m.b;
  return { ...m, status: 'completed', winner, scoreLabel: `${a}–${b}` };
}
export const resolveGame3 = (m: KoMatch, winner: string): KoMatch => ({ ...m, status: 'completed', winner, scoreLabel: '1–1 +G3' });

export function finalFrom(sf1: KoMatch, sf2: KoMatch): KoMatch | null {
  if (sf1.status !== 'completed' || sf2.status !== 'completed' || !sf1.winner || !sf2.winner) return null;
  return {
    key: 'final', a: sf1.winner, b: sf2.winner,
    seedA: sf1.winner === sf1.a ? sf1.seedA : sf1.seedB,
    seedB: sf2.winner === sf2.a ? sf2.seedA : sf2.seedB,
    status: 'ready',
  };
}
