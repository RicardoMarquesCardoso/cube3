import { deSlots } from './double';
import { groupSizes, groupStageRounds } from './groups';
// Event size rules (4–10 players), cut size, rounds and duration estimates per format.
export type FormatId = 'champions' | 'swiss_top4' | 'swiss' | 'groups' | 'single_elim' | 'double_elim';
export interface FormatInfo { id: FormatId; name: string; summary: string; available: boolean }

export const FORMATS: FormatInfo[] = [
  { id: 'champions', name: 'CHAMPIONS LEAGUE', summary: 'ROUND ROBIN · TOP 4 · ~5H', available: true },
  { id: 'swiss_top4', name: 'SWISS + TOP 4', summary: '3 ROUNDS · SEMIS · FINAL · ~3H30', available: true },
  { id: 'swiss', name: 'SWISS', summary: '3 ROUNDS · BEST RECORD · ~2H30', available: true },
  { id: 'groups', name: 'GROUPS', summary: '2×4 LEAGUES · CROSS SEMIS · ~3H30', available: true },
  { id: 'single_elim', name: 'SINGLE ELIMINATION', summary: 'QF · SF · FINAL · ~2H', available: true },
  { id: 'double_elim', name: 'DOUBLE ELIMINATION', summary: 'UPPER + LOWER BRACKET · ~4H30', available: true },
];
export const formatName = (id: string) => FORMATS.find((f) => f.id === id)?.name ?? id;

export const MIN_PLAYERS = 4, MAX_PLAYERS = 10;
export const validN = (n: number) => n >= MIN_PLAYERS && n <= MAX_PLAYERS;
export const cutSize = (n: number) => (n >= 6 ? 4 : 2);
export const leagueRounds = (n: number) => (n % 2 === 0 ? n - 1 : n);
export const swissRounds = (n: number) => Math.max(2, Math.ceil(Math.log2(n)));
const groupRounds = groupStageRounds;
/** Groups from 6 players; double elimination 4–8 (decided 09/12: with 9–10 it runs past 6 hours). */
export const formatValidFor = (f: string, n: number) => (validN(n) ? (f === 'groups' ? n >= 6 : f === 'double_elim' ? n <= 8 : true) : false);

export const MIN_PER_ROUND = 35, MIN_PER_KO_ROUND = 45;
export function estimateMinutes(f: FormatId, n: number): number {
  const ko = cutSize(n) === 4 ? 2 : 1, l = Math.ceil(Math.log2(n));
  switch (f) {
    case 'champions': return leagueRounds(n) * MIN_PER_ROUND + ko * MIN_PER_KO_ROUND;
    case 'swiss_top4': return swissRounds(n) * MIN_PER_ROUND + ko * MIN_PER_KO_ROUND;
    case 'swiss': return swissRounds(n) * MIN_PER_ROUND;
    case 'groups': return groupRounds(n) * MIN_PER_ROUND + 2 * MIN_PER_KO_ROUND;
    case 'single_elim': return Math.max(2, l) * MIN_PER_KO_ROUND;
    case 'double_elim': return deSlots(n) * MIN_PER_KO_ROUND;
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
    case 'groups': return `${groupSizes(n).join('+')} GROUPS · ${groupRounds(n)} ROUNDS · SEMIS · ${d}`;
    case 'single_elim': return `${Math.max(2, Math.ceil(Math.log2(n)))} KNOCKOUT ROUNDS · BEST OF 3 · ${d}`;
    case 'double_elim': return `UPPER + LOWER BRACKET · ${deSlots(n)}–${deSlots(n) + 1} ROUNDS · ${d}`;
  }
}

export const CUBES = [{ id: 'VINTAGE', name: 'VINTAGE' }, { id: 'MODERN', name: 'MODERN' }];
export const CARDS_PER_PLAYER = 45;

/** What the cut means for a format: 0 = none (league/swiss decides), 1 = only the title, 2 = final, 4 = semis. */
export function cutFor(f: string, n: number): number {
  if (f === 'swiss') return 1;
  if (f === 'single_elim' || f === 'double_elim') return 0;
  if (f === 'groups') return 4;
  return cutSize(n);
}
/** Tiebreak criteria in order, exactly as the engine applies them. */
export function tiebreaks(f: string): string[] {
  if (f === 'swiss' || f === 'swiss_top4') return [
    'POINTS — WIN 3 · DRAW 1 · LOSS 0 (A BYE IS A 2–0 WIN)',
    'BUCHHOLZ — SUM OF THE POINTS OF EVERY OPPONENT YOU PLAYED (BYES ADD NOTHING)',
    'GAME DIFFERENCE — GAMES WON MINUS GAMES LOST',
    f === 'swiss' ? 'STILL LEVEL FOR 1ST — TIEBREAK MATCH, BEST OF 3. ELSEWHERE THE PLACE IS SHARED'
      : 'STILL LEVEL ACROSS THE CUT — TIEBREAK MATCH, BEST OF 3. ELSEWHERE THE PLACE IS SHARED',
  ];
  if (f === 'single_elim' || f === 'double_elim') return ['NO STANDINGS — EVERY MATCH HAS A WINNER (GAME 3 AT 1–1)'];
  if (f === 'groups') return [
    'POINTS — WIN 3 · DRAW 1 · LOSS 0 (ONLY GAMES INSIDE YOUR GROUP)',
    'HEAD-TO-HEAD — POINTS IN THE GAMES BETWEEN THE TIED PLAYERS',
    'GAME DIFFERENCE — GAMES WON MINUS GAMES LOST',
    'STILL LEVEL FOR 2ND IN A GROUP — TIEBREAK MATCH, BEST OF 3. ELSEWHERE THE PLACE IS SHARED',
    'BEST 2ND (3 GROUPS) — POINTS › GAME DIFFERENCE › TIEBREAK MATCH',
  ];
  return [
    'POINTS — WIN 3 · DRAW 1 · LOSS 0',
    'HEAD-TO-HEAD — POINTS IN THE GAMES BETWEEN THE TIED PLAYERS',
    'GAME DIFFERENCE — GAMES WON MINUS GAMES LOST',
    'STILL LEVEL ACROSS THE CUT — TIEBREAK MATCH, BEST OF 3. ELSEWHERE THE PLACE IS SHARED',
  ];
}
/** Short names of the criteria, for the standings footer. */
export const tiebreakShort = (f: string) =>
  f === 'swiss' || f === 'swiss_top4' ? 'PTS › BUCHHOLZ › GAME DIFF › SHARED' : f === 'single_elim' || f === 'double_elim' ? '' : 'PTS › HEAD-TO-HEAD › GAME DIFF › SHARED';

export interface FormatGuide { name: string; lines: string[]; tiebreak: string[]; duration: string }
/** How a format runs for n players — the "?" sheet. */
export function formatGuide(f: FormatId, n: number): FormatGuide {
  const name = formatName(f), duration = fmtDuration(estimateMinutes(f, n));
  const odd = n % 2 === 1, cut = cutSize(n);
  const league = 'LEAGUE MATCH = 2 GAMES. WIN 3 PTS · 1–1 DRAW 1 PT · LOSS 0.';
  const ko = cut === 4 ? `TOP 4 → SEMIFINALS (1ST VS 4TH, 2ND VS 3RD) → FINAL.` : `TOP 2 → FINAL.`;
  const bo3 = 'KNOCKOUT MATCHES ARE BEST OF 3 (GAME 3 ONLY AT 1–1).';
  let lines: string[] = [];
  switch (f) {
    case 'champions':
      lines = [`EVERYONE PLAYS EVERYONE: ${leagueRounds(n)} ROUNDS.`, league,
        ...(odd ? ['ODD NUMBER OF PLAYERS: EACH ROUND ONE PLAYER SITS OUT (BYE, NO POINTS).'] : []), ko, bo3];
      break;
    case 'swiss':
    case 'swiss_top4': {
      const r = swissRounds(n);
      lines = [`${r} ROUNDS. ROUND 1 PAIRINGS ARE RANDOM.`,
        'FROM ROUND 2 YOU PLAY SOMEONE ON A SIMILAR SCORE. NO REMATCHES.', league,
        ...(odd ? ['ODD NUMBER OF PLAYERS: THE LOWEST-PLACED PLAYER WITHOUT A BYE GETS ONE — A 2–0 WIN (3 PTS). MAX ONE EACH.'] : []),
        ...(f === 'swiss' ? [`NO KNOCKOUT: AFTER ROUND ${r} THE BEST RECORD IS CHAMPION.`] : [ko, bo3])];
      break;
    }
    case 'single_elim': {
      const size = bracketSlots(n), byes = size - n, rounds = Math.log2(size);
      const names = Array.from({ length: rounds }, (_, i) => { const left = size / 2 ** i; return left === 2 ? 'FINAL' : left === 4 ? 'SEMIFINAL' : left === 8 ? 'QUARTERFINAL' : `ROUND OF ${left}`; });
      lines = ['LOSE A MATCH AND YOU ARE OUT.', 'EVERY MATCH IS BEST OF 3 (FIRST TO 2 GAMES).',
        ...(byes ? [`${byes} PLAYER${byes > 1 ? 'S' : ''} DRAWN INTO A BYE GO STRAIGHT TO THE ${names[1]}.`] : []),
        SEAT_LINE, `ROUNDS: ${names.join(' → ')}.`];
      break;
    }
    case 'double_elim': {
      const size = bracketSlots(n), byes = size - n, slots = deSlots(n);
      lines = ['TWO LIVES: LOSE IN THE UPPER BRACKET AND YOU DROP TO THE LOWER BRACKET. LOSE THERE AND YOU ARE OUT.',
        'EVERY MATCH IS BEST OF 3 (FIRST TO 2 GAMES).',
        ...(byes ? [`${byes} PLAYER${byes > 1 ? 'S' : ''} DRAWN INTO A BYE SKIP UPPER ROUND 1.`] : []),
        SEAT_LINE,
        'GRAND FINAL: UPPER CHAMPION VS LOWER CHAMPION. IF THE LOWER CHAMPION WINS, A SECOND GRAND FINAL DECIDES IT — THE UPPER CHAMPION HAS NOT LOST YET.',
        `${slots} ROUNDS, ${slots + 1} WITH THE SECOND GRAND FINAL.`];
      break;
    }
    case 'groups': {
      const sz = groupSizes(n), three = sz.length === 3;
      lines = [`RANDOM DRAW INTO ${sz.length} GROUPS: ${sz.join(' + ')} PLAYERS.`,
        `EVERYONE PLAYS EVERYONE IN THEIR GROUP: ${groupRounds(n)} ROUNDS.`, league,
        ...(sz.some((g) => g % 2) ? ['GROUPS WITH AN ODD NUMBER: EACH ROUND ONE PLAYER OF THE GROUP SITS OUT (NO POINTS).'] : []),
        three ? 'THE 3 GROUP WINNERS AND THE BEST 2ND GO TO THE SEMIFINALS (BEST WINNER VS BEST 2ND, NEVER FROM THE SAME GROUP).'
          : 'TOP 2 OF EACH GROUP → CROSSED SEMIFINALS (1ST A VS 2ND B, 1ST B VS 2ND A) → FINAL.', bo3];
      break;
    }
    default: lines = [describeFormat(f, n)];
  }
  return { name, lines, tiebreak: tiebreaks(f), duration };
}
const bracketSlots = (n: number) => { let s = 4; while (s < n) s *= 2; return s; };
const SEAT_LINE = 'ROUND 1 FOLLOWS THE DRAFT TABLE: YOU PLAY THE PLAYER ACROSS THE TABLE (BYES ARE DRAWN AT RANDOM).';
