// THE CURATOR / THE CUBE — the voice of the TV. Rebuilt on 09/12 around the owner's recordings
// (src/shared/voice.ts, public/voice/<id>.mp3): nothing is generated, nothing else is played.
//
// Pure: which announcements are due comes only from two consecutive states and the clock; which recording
// is said comes from an injected rng and a history (no repeat until every variant was said). The TV plays them
// (src/ui/Narrator.tsx): one at a time, a player's name first when the line is about that player.
// Only confirmed results are announced; operator actions are silent; nothing about cards.
import type { EventState } from './engine';
import type { KoMatch } from '../domain/knockout';
import { koAll, rankRows, koLoserOut, isLastMatch } from './engine';
import { commentary } from './commentary';
import { passDirection } from '../domain/draft';
import { deLoserOut } from '../domain/double';
import { nameOf } from '../domain/profiles';
import { CLIP } from './voice';
import { TIMED_CUES } from './voicetime';

/** In a variant: where the player's name recording goes. */
export const NAME_SLOT = '@name';
/** In a variant: where the second player's name goes (the loser of a match won, the other side of a draw). */
export const OTHER_SLOT = '@other';

export type Prio = 1 | 2 | 3 | 4; // low · normal · high · max
export const PRIO_NAME: Record<Prio, string> = { 1: 'LOW', 2: 'NORMAL', 3: 'HIGH', 4: 'MAX' };

export interface EventDef {
  id: string; prio: Prio; when: string;
  /** short name of the moment (docs and tests; the TV shows the recordings' words) */ label: string;
  /** the player's name recording is said first */ name?: boolean;
  /** the recordings that can be said: each variant is a sequence of clip ids, played in order; '@name' = the player's
   * name goes there (a line cut in two, _a and _b), otherwise the name comes first */ variants: string[][];
  /** the lines without a name slot are said without any name (a draw: both names inside the line, or none) */ bare?: boolean;
}
const one = (...ids: string[]) => ids.map((id) => [id]);
const seq = (n: number, f: (k: number) => string[]) => Array.from({ length: n }, (_, i) => f(i + 1));
const nn = (k: number) => String(k).padStart(2, '0');

/** Every announcement and its recordings, in the order of a tournament. */
export const EVENTS: EventDef[] = [
  { id: 'SYSTEM_ONLINE', prio: 2, label: 'SYSTEM ONLINE', when: 'The TV links to the event.', variants: [['system_online']] },
  { id: 'LOBBY_WELCOME', prio: 3, label: 'WELCOME', when: 'The lobby passes 2 players (the 3rd joins). Once per event.',
    variants: [['tournament_welcome', 'tournament_purpose']] },
  { id: 'PROTOCOL_OPEN', prio: 3, label: 'PROTOCOL OPEN', when: 'The operator starts the election: every player is in (the lobby closes). The TV keeps the lobby on screen until it is said.',
    variants: [['all_players_ready']] },
  { id: 'VOTE_RUNOFF', prio: 2, label: 'TIED VOTE · RUNOFF', when: 'An election (cube or format) is tied: runoff with the tied options.', variants: one('vote_runoff_01') },
  { id: 'CUBE_DECIDES', prio: 3, label: 'THE CUBE DECIDES', when: 'The runoff is tied too: the Cube decides.', variants: one('cube_decides_01') },
  { id: 'VOTE_DONE', prio: 2, label: 'VOTE CLOSED', when: 'The cube election is decided by the players, without a tie (the format election has FORMAT_SET).', variants: one('vote_done_01') },
  { id: 'FORMAT_SET', prio: 2, label: 'FORMAT SET', when: 'The tournament format is decided (vote, the Cube, or the only one available).', variants: one('format_set_01') },
  { id: 'SEATING', prio: 2, label: 'SEATING', when: 'The seats are drawn.', variants: one('seating_01') },
  { id: 'DRAFT_START', prio: 3, label: 'DRAFT · BOOSTER 1', when: 'Booster 1 opens, before the first pick.',
    variants: [['draft_format', 'draft_rules', 'draft_start']] },
  { id: 'BOOSTER_2', prio: 3, label: 'BOOSTER 2', when: 'Booster 1 is finished and booster 2 opens, before its first pick.',
    variants: seq(3, (k) => [`pack_complete_${nn(k)}`, 'booster_2_01']) },
  { id: 'BOOSTER_3', prio: 3, label: 'BOOSTER 3', when: 'Booster 2 is finished and booster 3 opens, before its first pick.',
    variants: seq(3, (k) => [`pack_complete_${nn(k)}`, 'booster_3_01']) },
  { id: 'PASS_LEFT', prio: 3, label: 'PASS LEFT', when: 'The first pass of a booster that goes left: the table has made pick 1 and the packs move ("…Pass your packs to the left.").', variants: seq(4, (k) => [`pass_left_${nn(k)}`]) },
  { id: 'PASS_RIGHT', prio: 3, label: 'PASS RIGHT', when: 'The first pass of a booster that goes right: the table has made pick 1 and the packs move.', variants: seq(4, (k) => [`pass_right_${nn(k)}`]) },
  { id: 'PACK_RETURN', prio: 2, label: 'PACK RETURNS', when: 'The packs have gone round the table: each player gets back the pack they opened (pick N+1 with N players). Once per booster; about the table, no name.',
    variants: seq(3, (k) => [`pack_return_${nn(k)}`]) },
  { id: 'PICK_TIMEOUT', prio: 3, name: true, label: 'PICK TIMEOUT', when: 'Pick timer over and exactly one player has not picked; still not picked 3 s later. Name first. Once per player per booster; cancelled if they pick before it plays.',
    variants: one('pick_timeout_01', 'pick_timeout_02', 'pick_timeout_03') },
  { id: 'DRAFT_OVERTIME', prio: 3, name: true, label: 'STILL DECIDING', when: 'The same single player still has not picked 15 s after PICK_TIMEOUT (18 s past the timer). Once per player per booster; cancelled if they pick before it plays.',
    variants: [['draft_overtime_01_a', '@name', 'draft_overtime_01_b'], ['draft_overtime_02'], ['draft_overtime_03_a', '@name', 'draft_overtime_03_b']] },
  { id: 'TIMEOUT', prio: 2, name: true, label: 'AUTOMATIC SELECTION', when: 'The operator forces a player\'s pick ("An automatic selection has been made on your behalf"). Name first.',
    variants: seq(3, (k) => [`timeout_${nn(k)}`]) },
  { id: 'GROUP_SLOW', prio: 1, label: 'SLOW TABLE', when: 'Pick timer over and half the table or more has not picked, 5 s later. Once per booster.', variants: seq(5, (k) => [`group_slow_${nn(k)}`]) },
  { id: 'ALL_SELECTIONS', prio: 1, label: 'ALL SELECTIONS COMPLETE', when: 'The table finally completes, without a forced pick, a pick that ran 3 s or more past the timer. Once per booster; not on pick 1 (the pass line speaks then).',
    variants: seq(3, (k) => [`all_selections_complete_${nn(k)}`]) },
  { id: 'DRAFT_COMPLETE', prio: 3, label: 'DRAFT COMPLETE', when: 'The last pick is done: deckbuilding starts.', variants: [['draft_complete', 'deckbuilding_available']] },
  { id: 'PLAY_START', prio: 2, label: 'DECKS LOCKED', when: 'Every deck is ready: the first round is paired.', variants: seq(3, (k) => ['decks_locked', `matches_assigned_${nn(k)}`]) },
  { id: 'ROUND_START', prio: 2, label: 'NEW ROUND', when: 'A new Swiss round is paired (from round 2). Not in Champions League / Groups: their rounds roll.', variants: seq(3, (k) => [`new_round_${nn(k)}`, `matches_assigned_${nn(k)}`]) },
  { id: 'MATCH_START', prio: 1, label: 'MATCHES UNDERWAY', when: 'The first START of a league/Swiss round, or of the first round of an elimination bracket.', variants: seq(3, (k) => [`match_start_${nn(k)}`]) },
  { id: 'GAME_WIN', prio: 1, name: true, label: 'GAME WON', when: 'A game is won at the table (life or concession, not a manual score) and the match goes on: game 1, and game 2 of a best-of-3 at 1–1 (where the loser is out, the first 1–1 of a stage says SUDDEN_DEATH instead). Never the game that ends the match: that one speaks through MATCH_WIN / MATCH_DRAW when confirmed. At most one a minute (src/ui/Narrator.tsx).',
    variants: [['game_win_01'], ['game_win_02_a', '@name', 'game_win_02_b'], ['game_win_03_a', '@name', 'game_win_03_b'], ['game_win_04'], ['game_win_05_a', '@name', 'game_win_05_b']] },
  { id: 'MATCH_WIN', prio: 2, name: true, label: 'MATCH WON', when: 'A match is confirmed with a winner (league, Swiss, groups, and knockout matches where the loser is not out, e.g. the upper bracket). Winner\'s name, then the loser\'s name where the script had {OPPONENT}. Never with an UPSET/COMEBACK/EDGE line, KO_ELIMINATED or CHAMPION for the same match.',
    variants: seq(5, (k) => [NAME_SLOT, OTHER_SLOT, `match_win_${nn(k)}`]) },
  { id: 'MATCH_DRAW', prio: 2, name: true, bare: true, label: 'MATCH DRAWN', when: 'A league / Swiss / group match is confirmed 1–1. Both names where the line has them; without both name recordings, one of the lines without names.',
    variants: [...seq(3, (k) => [`match_draw_${nn(k)}_a`, NAME_SLOT, `match_draw_${nn(k)}_b`, OTHER_SLOT, `match_draw_${nn(k)}_c`]), ['match_draw_04'], ['match_draw_05']] },
  { id: 'RESULT', prio: 2, label: 'RESULTS', when: 'Fallback of MATCH_WIN when the loser has no name recording (a bot): "Results registered…", no name.', variants: seq(3, (k) => [`result_${nn(k)}`]) },
  { id: 'RESULT_UPSET', prio: 2, name: true, label: 'UPSET', when: 'League match confirmed: the winner had 3+ points fewer before it (winner\'s name first).', variants: one('result_upset_01') },
  { id: 'RESULT_COMEBACK', prio: 2, name: true, label: 'COMEBACK', when: 'League match confirmed: the winner lost game 1 (winner\'s name first).', variants: one('result_comeback_01') },
  { id: 'RESULT_EDGE', prio: 2, name: true, label: 'ON THE EDGE', when: 'League match confirmed: the winner finished on 3 life or less (winner\'s name first).', variants: one('result_edge_01') },
  { id: 'ROUND_COMPLETE', prio: 1, label: 'ROUND COMPLETE', when: 'The last match of a league/Swiss round is confirmed (rolling leagues: even while later rounds are already being played).', variants: seq(3, (k) => [`round_complete_${nn(k)}`]) },
  { id: 'QUALIFIED', prio: 2, name: true, label: 'QUALIFIED', when: 'A player becomes mathematically sure of the cut (name first).', variants: one('qualified_01') },
  { id: 'ELIMINATED_MATH', prio: 2, name: true, label: 'OUT OF CONTENTION', when: 'A player can no longer make the cut (name first).', variants: [['eliminated_math_01'], ['player_eliminated_01'], ['player_eliminated_02'], ['player_eliminated_03_a', '@name', 'player_eliminated_03_b'], ['player_eliminated_04'], ['player_eliminated_05_a', '@name', 'player_eliminated_05_b']] },
  { id: 'TIEBREAK', prio: 3, label: 'TIEBREAK', when: 'A shared place crosses the cut: tiebreak match.', variants: one('tiebreak_01') },
  { id: 'CUT', prio: 3, label: 'THE CUT', when: 'The league closes into the semifinals: the others are out ("The weaker specimens have been filtered out").',
    variants: seq(3, (k) => [`few_remaining_${nn(k)}`]) },
  { id: 'BRACKET_ROUND', prio: 1, label: 'NEW ROUND', when: 'Elimination bracket: the first START of a later round (not the semifinals or the final; in double elimination only the upper rounds).', variants: seq(3, (k) => [`new_round_${nn(k)}`]) },
  { id: 'FEW_REMAINING', prio: 2, label: 'FOUR REMAIN', when: 'Double elimination: only four players are still in.', variants: seq(3, (k) => [`few_remaining_${nn(k)}`]) },
  { id: 'SEMIFINAL_START', prio: 3, label: 'SEMIFINALS', when: 'The first START of a semifinal (league formats, or the single-elimination semifinals: four remain).', variants: seq(3, (k) => [`semifinal_${nn(k)}`]) },
  { id: 'FINAL_START', prio: 3, label: 'THE FINAL', when: 'START of the final.', variants: seq(4, (k) => [`final_${nn(k)}`]) },
  { id: 'SUDDEN_DEATH', prio: 3, label: 'SUDDEN DEATH', when: 'A knockout match where the loser is out reaches 1–1 (game 3); once per stage of the bracket, not if the match is already over.', variants: one('sudden_death_01') },
  { id: 'KO_ELIMINATED', prio: 3, name: true, label: 'ELIMINATED', when: 'A player loses a knockout or tiebreak match and is out (name first).',
    variants: [['ko_eliminated_01'], ...seq(5, (k) => [`elimination_${nn(k)}`]), ['player_eliminated_06']] },
  { id: 'CHAMPION', prio: 4, name: true, label: 'CHAMPION', when: 'Champion who was the favourite: 1st in the league or seed 1 (name first).', variants: seq(4, (k) => [`winner_${nn(k)}`]) },
  { id: 'CHAMPION_UPSET', prio: 4, name: true, label: 'CHAMPION', when: 'Champion who was not the favourite (name first).', variants: one('champion_upset_01') },
  { id: 'PROTOCOL_END', prio: 2, label: 'PROTOCOL COMPLETE', when: 'Right after the champion.', variants: seq(3, (k) => [`tournament_end_${nn(k)}`]) },
];
export const EVENT = Object.fromEntries(EVENTS.map((e) => [e.id, e])) as Record<string, EventDef>;

/** Player id → name recording. By id, never by position. A player without one: the line plays alone. */
export const NAME_CLIPS: Record<string, string> = {
  gui: 'name_gui', zeca: 'name_zeca', lomba: 'name_lomba', miguel: 'name_miguel', camelo: 'name_camelo',
  afonso: 'name_afonso', marques: 'name_marques', lagrifa: 'name_lagrifa', marcelo: 'name_marcelo', drpaulo: 'name_drpaulo', fantasma: 'name_fantasma',
};
/** Recordings installed but not tied to any moment. */
export const UNASSIGNED: string[] = ['tournament_start', 'result_draw_01']; // owner 09/12: dropped from the opening; MATCH_DRAW replaces RESULT_DRAW

// ───────── announcements: what is due between two states ─────────
export interface Cue {
  /** unique per tournament moment: never said twice */ key: string;
  cue: string; prio: Prio; at: number;
  /** the player whose name is said first (or at the line's '@name') */ player?: string;
  /** a second player, said at the line's '@other' (the loser of a match won, the other side of a draw) */ other?: string;
  /** said instead when this key was already said (a second 1–1 in the same stage: a game won, not sudden death) */ fallback?: Cue;
  /** a second announcement said right after, as part of the same one (booster direction) */ then?: string;
  /** still worth saying? checked again just before it plays (pick timeout: cancelled if the player picked) */
  check?: { pack: number; pick: number; player: string };
}

const winnerOf = (m: { a: string; b: string; score?: { a: number; b: number } | null; winner?: string | null }) =>
  ('winner' in m && m.winner) ? m.winner : m.score ? (m.score.a > m.score.b ? m.a : m.score.b > m.score.a ? m.b : null) : null;

/** Was the champion the favourite: first in the league table, or seed 1 of the bracket. */
function favourite(s: EventState, champ: string): boolean {
  if (s.league) { const r = rankRows(s).find((x) => x.id === champ); if (r) return r.rank === 1; }
  const f = s.ko?.final;
  if (f) return (f.a === champ ? f.seedA : f.seedB) === 1;
  return true;
}
/** Players still in an elimination bracket: the entrants minus those whose loss put them out. */
function alive(s: EventState): number {
  const k = s.ko; if (!k) return 0;
  const n = (k.de?.seeds ?? k.el?.seeds ?? []).filter(Boolean).length;
  return n - koAll(k).filter((m) => m.status === 'completed' && winnerOf(m) && koLoserOut(s, m)).length;
}
/** How late (past the pick timer) the second call to a single slow player comes: PICK_TIMEOUT at 3 s, this 15 s later. */
export const OVERTIME_MS = 18000;
type AnyMatch = { games?: { winner: string; by: string }[]; status?: string; score?: unknown; id?: string; key?: string };
const allMatches = (s: EventState): AnyMatch[] => [...(s.league?.matches ?? []), ...koAll(s.ko)] as AnyMatch[];
const matchKey = (m: AnyMatch) => String(m.id ?? m.key);
/** Log lines added between two states (the log keeps the last six, newest first). */
function newLog(prev: EventState, next: EventState): string[] {
  if (!prev.log.length) return next.log;
  const i = next.log.indexOf(prev.log[0]);
  return i < 0 ? next.log : next.log.slice(0, i);
}
const dir = (pack: number) => (passDirection(pack) === 'left' ? 'PASS_LEFT' : 'PASS_RIGHT');

/**
 * Announcements due when the TV goes from `prev` to `next`. `prev` null = the TV just linked: nothing from the
 * backlog, only SYSTEM_ONLINE. Time-based ones (pick timer) are keyed so they fire once; the caller keeps the keys.
 */
export function cuesFor(prev: EventState | null, next: EventState, now: number): Cue[] {
  const out: Cue[] = [];
  const add = (key: string, cue: string, extra: Partial<Cue> = {}) => out.push({ key, cue, prio: EVENT[cue].prio, at: now, ...extra });
  if (!prev) { add(`online:${next.id}`, 'SYSTEM_ONLINE'); return out; }
  if (prev.id !== next.id || next.phase === 'cancelled') return out;
  const ph = (p: string) => prev.phase !== p && next.phase === p;
  // a match won: the winner's name, then the loser's where the line addresses them; a loser without a name
  // recording (a bot) gets the ordinary "Results registered…" (no name: never half a sentence)
  const matchWon = (key: string, w: string, loser: string) => (NAME_CLIPS[loser] ? add(key, 'MATCH_WIN', { player: w, other: loser }) : add(key, 'RESULT'));

  // lobby: the 3rd player joins
  if (next.phase === 'lobby' && prev.phase === 'lobby' && prev.players.length <= 2 && next.players.length > 2) add('welcome', 'LOBBY_WELCOME');
  // election
  if (ph('vote')) add('open', 'PROTOCOL_OPEN');
  const v = next.vote, pv = prev.vote;
  if (v && next.phase === 'vote') {
    const same = pv && pv.kind === v.kind && pv.round === v.round;
    if (v.round > 1 && v.phase === 'open' && !(same && pv!.phase === 'open')) add(`vote:${v.kind}:runoff`, 'VOTE_RUNOFF');
    if (v.phase === 'decide' && !(same && pv!.phase === 'decide')) add(`vote:${v.kind}:decide`, 'CUBE_DECIDES');
    if (v.kind === 'cube' && v.phase === 'done' && v.by === 'subjects' && !(same && pv!.phase === 'done')) add(`vote:${v.kind}:done`, 'VOTE_DONE');
  }
  if (!prev.format && next.format) add('format', 'FORMAT_SET');
  if (ph('seating')) add('seating', 'SEATING');

  // draft
  const d = next.draft, pd = prev.draft;
  if (ph('draft') && d) add('pack:1', 'DRAFT_START');
  if (next.phase === 'draft' && d && pd && d.pos.pack > pd.pos.pack) add(`pack:${d.pos.pack}`, d.pos.pack >= 3 ? 'BOOSTER_3' : 'BOOSTER_2');
  // the operator forced a player's pick: "An automatic selection has been made on your behalf"
  const logNew = newLog(prev, next);
  const forced = logNew.map((l) => /^OPERATOR OVERRIDE — (.+) INPUT FORCED$/.exec(l)?.[1]).filter(Boolean)
    .map((nm) => next.players.find((p) => nameOf(p) === nm)).filter(Boolean) as string[];
  if (next.phase === 'draft' && pd) for (const p of forced) add(`forced:${pd.pos.pack}:${pd.pos.pick}:${p}`, 'TIMEOUT', { player: p });
  // a pick is complete: the packs move (transfer starts), or the TV already sees the next pick
  if (pd && prev.phase === 'draft' && d && !pd.transferUntil && (d.transferUntil || d.pos.pack !== pd.pos.pack || d.pos.pick !== pd.pos.pick)) {
    if (pd.pos.pick === 1) add(`pass:${pd.pos.pack}`, dir(pd.pos.pack)); // the first pass of a booster
    else if (now - pd.deadline >= 3000 && !forced.length) add(`all:${pd.pos.pack}`, 'ALL_SELECTIONS'); // late, but done without help
  }
  if (next.phase === 'draft' && d && !d.transferUntil && now >= d.deadline) {
    const pending = next.players.filter((p) => !d.confirmed[p]);
    const late = now - d.deadline;
    if (pending.length === 1 && late >= 3000) add(`late:${d.pos.pack}:${pending[0]}`, 'PICK_TIMEOUT', { player: pending[0], check: { pack: d.pos.pack, pick: d.pos.pick, player: pending[0] } });
    if (pending.length === 1 && late >= OVERTIME_MS) add(`over:${d.pos.pack}:${pending[0]}`, 'DRAFT_OVERTIME', { player: pending[0], check: { pack: d.pos.pack, pick: d.pos.pick, player: pending[0] } });
    else if (pending.length >= 2 && pending.length * 2 >= next.players.length && late >= 5000) add(`slow:${d.pos.pack}`, 'GROUP_SLOW');
  }
  // the packs went round the table: everyone holds the pack they opened again (pick N+1)
  const back = next.players.length + 1;
  if (next.phase === 'draft' && d && pd && d.pos.pack === pd.pos.pack && d.pos.pick === back && pd.pos.pick < back) add(`return:${d.pos.pack}`, 'PACK_RETURN');
  if (ph('deckbuilding')) add('deck', 'DRAFT_COMPLETE');
  if (prev.phase === 'deckbuilding' && (next.phase === 'league' || next.phase === 'ko')) add('play', 'PLAY_START');
  // Swiss only: Champions League and Groups roll (owner, 09/12): no round starts all at once, the round's end speaks instead
  if (next.phase === 'league' && next.league?.kind === 'swiss' && prev.league && next.league.round > prev.league.round) add(`round:${next.league.round + 1}`, 'ROUND_START');
  // the first START of a league round
  if (next.phase === 'league' && next.league) {
    const r = next.league.round + 1;
    if (next.league.kind !== 'swiss' && r > 1) { /* rolling: only the league's first START */ } else {
    const started = (s: EventState) => (s.league?.matches ?? []).some((m) => m.round === r && m.startedAt);
    if (started(next) && !started(prev)) add(`mstart:${r}`, 'MATCH_START');
    }
  }

  // knockout
  const k = next.ko;
  if (k && !k.el && !k.de) {
    if (k.po && !prev.ko?.po) add('tiebreak', 'TIEBREAK');
    const semis = !!(k.sf1 || k.sf2);
    if (semis && !(prev.ko?.sf1 || prev.ko?.sf2)) add('cut', 'CUT');
  }
  if (k) {
    const sfStarted = (s: EventState) => !!(s.ko?.sf1?.startedAt || s.ko?.sf2?.startedAt);
    if (sfStarted(next) && !sfStarted(prev)) add('sfstart', 'SEMIFINAL_START');
    if (k.final?.startedAt && !prev.ko?.final?.startedAt) add('fstart', 'FINAL_START');
  }
  // elimination brackets (single / double): each round speaks at its first START, and when four are left
  if (k && (k.el || k.de)) {
    const stage = (key: string) => key.replace(/_\d+$/, '');
    const startedStages = (s: EventState) => new Set(Object.values(s.ko?.em ?? {}).filter((m) => m.startedAt).map((m) => stage(m.key)));
    const before = startedStages(prev), nowS = startedStages(next);
    for (const st of nowS) {
      if (before.has(st) || st === 'gf2' || (k.de && st.startsWith('l'))) continue; // double: the upper rounds speak, the lower ones run under them
      const semis = !!k.el && st === `e${k.el.rounds - 1}`;
      if (semis) add('sfstart', 'SEMIFINAL_START');
      else if (!before.size) add('mstart:ko', 'MATCH_START');
      else add(`bstart:${st}`, 'BRACKET_ROUND');
    }
    if (k.de && alive(next) <= 4 && alive(prev) > 4) add('few', 'FEW_REMAINING');
  }

  // game 1 won at the table and the match goes on (game 2 at 1–1 in a best-of-3: see 'sd' below). The game that
  // ends a match is never a game win: the match speaks when it is confirmed (MATCH_WIN / MATCH_DRAW).
  const prevGames = new Map(allMatches(prev).map((m) => [matchKey(m), (m.games ?? []).length]));
  for (const m of allMatches(next)) {
    const g = m.games ?? [];
    if (g.length !== 1 || (prevGames.get(matchKey(m)) ?? 0) !== 0 || m.status === 'completed' || m.score) continue;
    if (g[0].by === 'manual' || !g[0].winner) continue;
    add(`g1:${matchKey(m)}`, 'GAME_WIN', { player: g[0].winner });
  }
  const gameWin2 = (km: KoMatch): Cue | null => {
    const g = km.games ?? [];
    if (g.length !== 2 || g[1].by === 'manual' || !g[1].winner) return null;
    return { key: `g2:${km.key}`, cue: 'GAME_WIN', prio: EVENT.GAME_WIN.prio, at: now, player: g[1].winner };
  };

  // confirmed results, from the commentary (only what is confirmed)
  const seen = new Set(commentary(prev).map((l) => l.key));
  const fresh = commentary(next).filter((l) => !seen.has(l.key)).sort((a, b) => a.at - b.at);
  const leagueById = new Map((next.league?.matches ?? []).map((m) => [m.id, m]));
  const koByKey = new Map(koAll(next.ko).map((m) => [m.key as string, m]));
  for (const l of fresh) {
    const [kind, ref] = [l.key.slice(0, l.key.indexOf(':') < 0 ? l.key.length : l.key.indexOf(':')), l.key.slice(l.key.indexOf(':') + 1)];
    if (kind === 'm') {
      const lm = leagueById.get(ref);
      if (lm) {
        // one line per match: drawn → MATCH_DRAW; won → a special line when there is one (upset > comeback > edge), else MATCH_WIN
        const w = winnerOf(lm);
        if (!w) { add(l.key, 'MATCH_DRAW', { player: lm.a, other: lm.b }); continue; }
        const c = /^UPSET/.test(l.text) ? 'RESULT_UPSET' : /^COMEBACK/.test(l.text) ? 'RESULT_COMEBACK' : /^ON THE EDGE/.test(l.text) ? 'RESULT_EDGE' : null;
        if (c) add(l.key, c, { player: w });
        else matchWon(l.key, w, w === lm.a ? lm.b : lm.a);
        continue;
      }
      const km: KoMatch | undefined = koByKey.get(ref);
      if (!km || isLastMatch(next, km)) continue; // the final: CHAMPION speaks
      const w = winnerOf(km);
      if (!w) continue;
      const loser = w === km.a ? km.b : km.a;
      if (koLoserOut(next, km) || km.key.startsWith('po')) add(l.key, 'KO_ELIMINATED', { player: loser });
      else matchWon(l.key, w, loser); // the loser goes on (upper bracket of the double): the match is won, nobody is out
    } else if (kind === 'r') add(l.key, 'ROUND_COMPLETE');
    else if (kind === 'in') add(l.key, 'QUALIFIED', { player: ref });
    else if (kind === 'out') add(l.key, 'ELIMINATED_MATH', { player: ref });
    else if (kind === 'sd') {
      // game 3 where the loser is out, said once per stage of the bracket (one recording: never a row of them).
      // Not when the match is already over in the same update (bots resolve at once): its result speaks instead.
      const km = koByKey.get(ref);
      if (!km || km.status === 'completed') continue;
      const decisive = km.key === 'final' || km.key === 'gf2' || (next.ko?.de ? deLoserOut(km.key) : !km.key.startsWith('po'));
      const g2 = gameWin2(km); // game 2 made it 1–1: a game won, the match goes on
      // the grand final and its reset: once; a second 1–1 in the same stage is just a game won
      if (decisive) add(km.key === 'gf2' ? 'sd:final' : `sd:${km.key.replace(/_?\d+$/, '') || km.key}`, 'SUDDEN_DEATH', g2 ? { fallback: g2 } : {});
      else if (g2) out.push(g2);
    }
    else if (l.key === 'champ' && next.champion) {
      add('champ', favourite(next, next.champion) ? 'CHAMPION' : 'CHAMPION_UPSET', { player: next.champion });
      add('end', 'PROTOCOL_END');
    }
  }
  return out;
}

/** Is an announcement still true just before it plays? (a late player who has picked since is not announced) */
export function stillDue(c: { check?: Cue['check'] }, s: EventState | null): boolean {
  if (!c.check) return true;
  const d = s?.draft;
  if (!s || s.phase !== 'draft' || !d) return false;
  return d.pos.pack === c.check.pack && d.pos.pick === c.check.pick && !d.confirmed[c.check.player];
}

// ───────── choosing the recordings ─────────
export interface Spoken {
  key: string; cue: string; prio: Prio; at: number;
  /** recordings to play, in order */ clips: string[];
  /** what the TV shows: the words of the whole announcement */ caption: string;
  /** subtitles in step with the voice: one part per recording, a name joined to the line that follows it */
  parts: { clips: string[]; text: string }[];
  check?: Cue['check'];
}
/** The words of a sequence of recordings, a name joined to the line after it ("Miguel. Your hesitation…"), or to the
 * line before it when that one stops where the name goes ("Game to Miguel."). */
export function subtitles(clips: string[]): { clips: string[]; text: string }[] {
  const out: { clips: string[]; text: string }[] = [];
  const txt = (id: string) => CLIP[id]?.text ?? '';
  const isName = (id: string) => CLIP[id]?.set === 'name';
  // a recording that continues the sentence before it: its text starts lowercase or with punctuation ("and", ", neither…")
  const cont = (id: string) => /^[a-z,.;:]/.test(txt(id));
  const open = (t: string) => !/[.!?…]$/.test(t);
  let carry: { clips: string[]; text: string } | null = null;
  const join = (a: string, b: string) => (!a ? b : /^[,.;:]/.test(b) ? a + b : `${a} ${b}`);
  clips.forEach((id, i) => {
    const next = clips[i + 1];
    let t = txt(id);
    if (isName(id) && next && cont(next)) t = t.replace(/\.$/, ''); // mid-sentence: "Zeca and Gui", "Lomba, thank you…"
    const last = out[out.length - 1];
    if (carry) { carry.clips.push(id); carry.text = join(carry.text, t); if (!isName(id)) { out.push(carry); carry = null; } return; }
    if (last && (open(last.text) || cont(id))) { last.clips.push(id); last.text = join(last.text, t); return; }
    if (isName(id)) { carry = { clips: [id], text: t }; return; }
    out.push({ clips: [id], text: t });
  });
  if (carry) out.push(carry);
  return out;
}
/** history: event id → variant indexes already used (no repeat until every variant was said) */
export type History = Record<string, number[]>;

function pickVariant(id: string, rng: () => number, h: History, named = true, other = true): number {
  const vs = EVENT[id].variants, n = vs.length, used = (h[id] ?? []).filter((i) => i < n);
  // a player without a name recording: only the lines that make sense without that name
  const fits = (v: string[]) => (named || !v.includes(NAME_SLOT)) && (other || !v.includes(OTHER_SLOT));
  const ok = (i: number) => fits(vs[i]) || !vs.some(fits);
  const all = [...Array(n).keys()].filter(ok);
  const free = all.filter((i) => !used.includes(i));
  const pool = free.length ? free : n > 1 ? all.filter((i) => i !== used[used.length - 1]) : all;
  const i = pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))];
  h[id] = (free.length ? used : []).concat(i);
  return i;
}
/** The recordings for an announcement: the player's name where the line has its slot, otherwise first (if they have
 * a name recording), then the line. Mutates `h`. */
export function render(c: Cue, rng: () => number, h: History): Spoken {
  const clips: string[] = [];
  const name = c.player ? NAME_CLIPS[c.player] : undefined;
  const other = c.other ? NAME_CLIPS[c.other] : undefined;
  let placed = false;
  for (const id of [c.cue, c.then].filter(Boolean) as string[]) {
    const v = EVENT[id].variants[pickVariant(id, rng, h, !!name, !!other)];
    if (v.includes(NAME_SLOT)) placed = true;
    clips.push(...v.flatMap((x) => (x === NAME_SLOT ? (name ? [name] : []) : x === OTHER_SLOT ? (other ? [other] : []) : [x])));
  }
  if (name && !placed && !EVENT[c.cue].bare) clips.unshift(name);
  const parts = subtitles(clips);
  return { key: c.key, cue: c.cue, prio: c.prio, at: c.at, clips, caption: parts.map((p) => p.text).join(' '), parts, check: c.check };
}
/** How long the recordings of an announcement last, in ms. */
export const lengthMs = (clips: string[]) => clips.reduce((t, id) => t + (CLIP[id]?.s ?? 0) * 1000, 0);

// ───────── the queue: one voice at a time, the narrator speaks little ─────────
/** How long a waiting announcement stays worth saying, by priority. */
export const TTL: Record<Prio, number> = { 1: 10000, 2: 30000, 3: 120000, 4: 300000 };
/** Pause after an announcement before the next. A low-priority one also needs this much silence since the last one. */
export const GAP_MS = 2500, LOW_QUIET_MS = 20000;
/** Next announcement to play (highest priority, then oldest), dropping stale ones. */
export function nextFrom(queue: Spoken[], now: number, lastEnd: number): { line: Spoken | null; rest: Spoken[] } {
  const live = queue.filter((x) => now - x.at <= TTL[x.prio]);
  // a line the server is timing (a pick or the deckbuilding clock starts after it) never waits for the pause
  const timed = live.filter((x) => TIMED_CUES.includes(x.cue)).sort((a, b) => a.at - b.at)[0];
  if (timed) return { line: timed, rest: live.filter((x) => x !== timed) };
  if (now - lastEnd < GAP_MS) return { line: null, rest: live };
  const ok = live.filter((x) => x.prio > 1 || now - lastEnd >= LOW_QUIET_MS)
    .sort((a, b) => b.prio - a.prio || a.at - b.at);
  if (!ok.length) return { line: null, rest: live };
  return { line: ok[0], rest: live.filter((x) => x !== ok[0]) };
}
