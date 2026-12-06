// Draft rules: the app only tracks positions and confirmations, never cards.
export interface DraftConfig { packs: number; cardsPerPack: number; secondsPerCard: number }
export interface Pos { pack: number; pick: number }

export const DEFAULT_DRAFT: DraftConfig = { packs: 3, cardsPerPack: 15, secondsPerCard: 10 };

export const cardsLeft = (p: Pos, c = DEFAULT_DRAFT) => c.cardsPerPack - p.pick + 1;
export const pickDurationMs = (p: Pos, c = DEFAULT_DRAFT) => cardsLeft(p, c) * c.secondsPerCard * 1000;
export const passDirection = (pack: number): 'left' | 'right' => (pack % 2 === 0 ? 'right' : 'left');
export const totalPicks = (c = DEFAULT_DRAFT) => c.packs * c.cardsPerPack;
export const pickIndex = (p: Pos, c = DEFAULT_DRAFT) => (p.pack - 1) * c.cardsPerPack + p.pick;
export function nextPosition(p: Pos, c = DEFAULT_DRAFT): Pos | null {
  if (p.pick < c.cardsPerPack) return { pack: p.pack, pick: p.pick + 1 };
  if (p.pack < c.packs) return { pack: p.pack + 1, pick: 1 };
  return null;
}
export const dirLabel = (pack: number) => (passDirection(pack) === 'left' ? '◀ LEFT' : '▶ RIGHT');
