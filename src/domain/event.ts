// Event size rules (4–10 players), cut size, rounds and duration estimates per format.
export type FormatId = 'champions' | 'swiss_top4' | 'swiss' | 'groups' | 'single_elim' | 'double_elim';
export interface FormatInfo { id: FormatId; name: string; summary: string; available: boolean }

export const FORMATS: FormatInfo[] = [
  { id: 'champions', name: 'CHAMPIONS LEAGUE', summary: 'ROUND ROBIN · TOP 4 · ~5H', available: true },
  { id: 'swiss_top4', name: 'SWISS + TOP 4', summary: '3 ROUNDS · SEMIS · FINAL · ~3H30', available: false },
  { id: 'swiss', name: 'SWISS', summary: '3 ROUNDS · BEST RECORD · ~2H30', available: false },
  { id: 'groups', name: 'GROUPS', summary: '2×4 LEAGUES · CROSS SEMIS · ~3H30', available: false },
  { id: 'single_elim', name: 'SINGLE ELIMINATION', summary: 'QF · SF · FINAL · ~2H', available: false },
  { id: 'double_elim', name: 'DOUBLE ELIMINATION', summary: 'WINNERS + LOSERS BRACKET · ~3H30', available: false },
];
export const formatName = (id: string) => FORMATS.find((f) => f.id === id)?.name ?? id;

export const MIN_PLAYERS = 4, MAX_PLAYERS = 10;
export const validN = (n: number) => n >= MIN_PLAYERS && n <= MAX_PLAYERS;
export const cutSize = (n: number) => (n >= 6 ? 4 : 2);
export const leagueRounds = (n: number) => (n % 2 === 0 ? n - 1 : n);
export const swissRounds = (n: number) => Math.max(2, Math.ceil(Math.log2(n)));
const groupRounds = (n: number) => { const g = Math.ceil(n / 2); return g % 2 === 0 ? g - 1 : g; };
export const formatValidFor = (f: string, n: number) => (validN(n) ? (f === 'groups' ? n >= 6 : true) : false);

export const MIN_PER_ROUND = 35, MIN_PER_KO_ROUND = 45;
export function estimateMinutes(f: FormatId, n: number): number {
  const ko = cutSize(n) === 4 ? 2 : 1, l = Math.ceil(Math.log2(n));
  switch (f) {
    case 'champions': return leagueRounds(n) * MIN_PER_ROUND + ko * MIN_PER_KO_ROUND;
    case 'swiss_top4': return swissRounds(n) * MIN_PER_ROUND + ko * MIN_PER_KO_ROUND;
    case 'swiss': return swissRounds(n) * MIN_PER_ROUND;
    case 'groups': return groupRounds(n) * MIN_PER_ROUND + 2 * MIN_PER_KO_ROUND;
    case 'single_elim': return l * MIN_PER_KO_ROUND;
    case 'double_elim': return 2 * l * MIN_PER_ROUND + MIN_PER_KO_ROUND;
  }
}
export function fmtDuration(min: number): string {
  const h = Math.floor(min / 60), q = Math.round((min % 60) / 15) * 15;
  return q === 60 ? `~${h + 1}H` : q === 0 ? `~${h}H` : `~${h}H${String(q).padStart(2, '0')}`;
}
export function describeFormat(f: FormatId, n: number): string {
  const cut = cutSize(n) === 4 ? 'TOP 4' : 'FINAL', d = fmtDuration(estimateMinutes(f, n));
  switch (f) {
    case 'champions': return `ROUND ROBIN · ${leagueRounds(n)} ROUNDS · ${cut} · ${d}`;
    case 'swiss_top4': return `${swissRounds(n)} SWISS ROUNDS · ${cut} · ${d}`;
    case 'swiss': return `${swissRounds(n)} ROUNDS · BEST RECORD · ${d}`;
    case 'groups': return `2 GROUPS · CROSS SEMIS · ${d}`;
    case 'single_elim': return `${Math.ceil(Math.log2(n))} KNOCKOUT ROUNDS · ${d}`;
    case 'double_elim': return `WINNERS + LOSERS BRACKET · ${d}`;
  }
}

export const CUBES = [{ id: 'VINTAGE', name: 'VINTAGE' }, { id: 'MODERN', name: 'MODERN' }];
export const CARDS_PER_PLAYER = 45;
