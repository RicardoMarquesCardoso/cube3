// CUBE³ shared event engine.
// Pure: no React, no network, no clock, no Math.random — `now` and `rng` are injected.
// The server runs `apply` to validate and commit every intention; clients run `advance`
// on the last committed state to display time-based transitions before they are committed.
import { DEFAULT_DRAFT as D, Pos, cardsLeft, pickDurationMs, pickIndex, nextPosition, totalPicks, dirLabel } from '../domain/draft';
import { Match, Round, GameRec, Score, Standing, roundRobin, standings } from '../domain/league';
import { swissStandings, swissPair, Byes } from '../domain/swiss';
import { Elim, drawElim, elimAdvance, roundName, seatSeeds, bracketSize } from '../domain/bracket';
import { Double, deView, deLabel, deLoserOut } from '../domain/double';
import { KoUndo, canon, koChanges } from '../domain/reopen';
import { drawGroups, groupSchedule, groupTables, groupCut, bestSecond, rankWinners, groupSemis, GROUP_NAMES } from '../domain/groups';
import { BestOf, wins, gameNo, isOver, validManual } from '../domain/play';
import { KoKey, KoMatch, Playoff, finalFrom, playoffRound, playoffAdvance, bracketFor } from '../domain/knockout';
import { tally, resolveRound } from '../domain/vote';
import { FORMATS, CUBES, formatValidFor, formatName, cutSize, cutFor, swissRounds, validN, MAX_PLAYERS, MIN_PLAYERS, FormatId } from '../domain/event';
import { isProfile, isBot, nameOf } from '../domain/profiles';
import { DRAFT_INTRO_MS, boosterMs, PASS_MS, DECK_INTRO_MS, VOICE_MARGIN_MS } from './voicetime';

export const OVERLAY_MS = 1900;
export const TRANSFER_MS = 5000; // the TRANSFER beat between picks (owner: 5 s)
export const REVEAL_MS = 3200;
export const DECIDE_MS = 3400;
export const STALE_MS = 12 * 3600 * 1000;
/** A request to take over the operator role lapses after this long. */
export const CLAIM_MS = 10 * 60 * 1000;
/** With nobody else able to second it, the request can be completed by its author after this long. */
export const CLAIM_ALONE_MS = 2 * 60 * 1000;

export type Phase = 'lobby' | 'vote' | 'seating' | 'draft' | 'deckbuilding' | 'league' | 'ko' | 'champion' | 'cancelled';
/** Deckbuilding has no time limit: the clock only counts up. It ends when everyone is ready (or the operator starts play). */
export interface DeckState { startedAt: number; ready: Record<string, number>; /** when play started */ endedAt?: number; forced?: boolean }
export interface Fx { id: number; f: number; d: number; type: string }
export interface Announce { seq: number; text: string; until: number }
export interface VoteState {
  kind: 'cube' | 'format'; round: number; options: string[]; cast: Record<string, boolean>;
  phase: 'open' | 'reveal' | 'decide' | 'done'; tied: string[]; counts?: Record<string, number>;
  winner?: string; by?: 'subjects' | 'cube' | 'only'; until: number;
}
export interface DraftState {
  pos: Pos; confirmed: Record<string, boolean>; startedAt: number; deadline: number;
  durationMs: number; transferUntil: number; alarmed: boolean;
}
export interface LeagueState {
  schedule: Round[]; round: number; matches: Match[];
  /** 'rr' = everyone plays everyone (schedule fixed); 'swiss' = paired round by round; 'groups' = a round robin per group */ kind?: 'rr' | 'swiss' | 'groups';
  /** groups: the players of each group (A, B, C) */ groups?: string[][];
  /** number of rounds (swiss: fixed in advance; rr: schedule.length) */ total?: number;
  /** swiss byes: round → player (counts as a 2–0 win) */ byes?: Byes;
}
export interface KoState {
  sf1?: KoMatch | null; sf2?: KoMatch | null; final: KoMatch | null;
  /** tiebreak playoff when a shared place crosses the cut */ po?: Playoff; tb?: Record<string, KoMatch>;
  /** single elimination bracket; its matches (all but the final) live in `em`, keyed e{round}_{i} */ el?: Elim; em?: Record<string, KoMatch>;
  /** double elimination: size and seeds; matches in `em` (w{r}_{i}, l{r}_{i}, gf2), the grand final in `final` */ de?: Double;
  /** groups: qualifiers of each group once known (1st, 2nd), the best 2nd of three groups, labels 1A/2B for the semis */
  gc?: GroupCut;
}
export interface GroupCut { groups: string[][]; q: (string[] | null)[]; best2?: string | null; tag?: Record<string, string> }
/** A knockout match key that lives in `em` (single/double elimination). */
const EM_KEY = /^(e|w|l)\d|^gf2$/;
/** TV link code: 6 characters, no look-alikes (no 0/O, 1/I/L) */
export const CENTRAL_CODE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/;
export const totalRounds = (L: LeagueState) => L.total ?? L.schedule.length;
// ───────── rolling rounds (owner, 09/12) ─────────
// Champions League and Groups: every pairing is known from the start, so a player's next match can start as soon as
// both players have finished their earlier matches; nobody waits for the slowest table. Swiss keeps whole rounds
// (its pairings come from the previous round's results). `round` stays the first round not yet complete.
export const rolling = (L: LeagueState) => L.kind !== 'swiss';
/** Can this league match be started now (both players have finished every earlier match)? */
export function playable(L: LeagueState, m: Match): boolean {
  if (m.status !== 'ready') return false;
  if (!rolling(L)) return m.round === L.round + 1;
  return L.matches.every((x) => x.round >= m.round || (x.a !== m.a && x.b !== m.a && x.a !== m.b && x.b !== m.b) || x.status === 'completed');
}
/** Players in a match on a table now (started, not yet confirmed). */
export function playingNow(L: LeagueState): Set<string> {
  const s = new Set<string>();
  for (const m of L.matches) if (m.status === 'in_progress' || m.status === 'awaiting_confirmation') { s.add(m.a); s.add(m.b); }
  return s;
}
/**
 * Can this match start now? Normally: calendar order (`playable`) and both players free.
 * Also "play ahead" (owner 12/12): a later match whose two players are free and whose earlier matches are all stuck
 * waiting for opponents who are still playing — so nobody sits idle while others finish.
 */
export function canStart(L: LeagueState, m: Match, away: readonly string[] = []): boolean {
  if (m.status !== 'ready') return false;
  if (!rolling(L)) return playable(L, m);
  const busy = playingNow(L);
  for (const p of away) busy.add(p); // away players can't start a match, and count as "busy" for the players waiting on them
  if (busy.has(m.a) || busy.has(m.b)) return false;
  if (playable(L, m)) return true;
  return [m.a, m.b].every((p) => L.matches.every((x) => x.round >= m.round || x.status === 'completed' || (x.a !== p && x.b !== p) || busy.has(x.a === p ? x.b : x.a)));
}
/** Rolling leagues: a match I could play right now while my next scheduled one waits for its opponent (lowest round first), or null. */
export function aheadMatch(L: LeagueState, p: string, away: readonly string[] = []): Match | null {
  if (!rolling(L) || playingNow(L).has(p) || away.includes(p)) return null;
  const next = nextMatchOf(L, p);
  if (!next || next.status !== 'ready' || canStart(L, next, away)) return null;
  return L.matches.filter((m) => (m.a === p || m.b === p) && canStart(L, m, away)).sort((a, b) => a.round - b.round)[0] ?? null;
}
/** The matches on the tables now: started and not confirmed, or ready to start. Swiss: the round's matches. */
export function activeMatches(L: LeagueState): Match[] {
  if (!rolling(L)) return L.matches.filter((m) => m.round === L.round + 1);
  return L.matches.filter((m) => (m.status !== 'ready' && m.status !== 'completed') || playable(L, m))
    .sort((a, b) => a.round - b.round || a.table - b.table);
}
/** What the screens list: the active matches; when none is left (league over), the last round's matches. */
export function boardMatches(L: LeagueState): Match[] {
  const act = activeMatches(L);
  return act.length || !rolling(L) ? act : L.matches.filter((m) => m.round === L.round + 1);
}
/** A player's next match not yet confirmed (rolling leagues), or null. */
export const nextMatchOf = (L: LeagueState, p: string): Match | null =>
  L.matches.filter((m) => (m.a === p || m.b === p) && m.status !== 'completed').sort((a, b) => a.round - b.round)[0] ?? null;
/** Standings with the tiebreak rules of the event's format. */
export function rankRows(s: EventState, nameFn: (id: string) => string = nameOf): Standing[] {
  const L = s.league;
  if (L?.kind === 'swiss') return swissStandings(s.players, L.matches, L.byes ?? {}, nameFn);
  return standings(s.players, L?.matches ?? [], nameFn);
}
/** A knockout match by key: sf1 | sf2 | final | po{r}_{i} (tiebreak) | e{r}_{i} (single elimination). */
export function koMatch(k: KoState | null, key: string): KoMatch | null {
  if (!k) return null;
  if (key.startsWith('po')) return k.tb?.[key] ?? null;
  if (EM_KEY.test(key)) return k.em?.[key] ?? null;
  return (k as unknown as Record<string, KoMatch | null | undefined>)[key] ?? null;
}
export const koAll = (k: KoState | null): KoMatch[] =>
  k ? [...Object.values(k.tb ?? {}), ...Object.values(k.em ?? {}), k.sf1, k.sf2, k.final].filter(Boolean) as KoMatch[] : [];
/** The match this player can start right now (their table is free and so is the opponent), or null. */
export function freeMatchFor(s: EventState, p: string): { id: string; opp: string } | null {
  const mine = (m: { a: string; b: string }) => m.a === p || m.b === p;
  let list: { id: string; a: string; b: string; status: string }[] = [], can: (m: { id: string }) => boolean = () => true;
  if (s.phase === 'league' && s.league) {
    const L = s.league;
    list = [...L.matches].sort((x, y) => x.round - y.round);
    can = (m) => canStart(L, m as Match, s.away);
  } else if (s.phase === 'ko' && s.ko) list = koAll(s.ko).map((m) => ({ ...m, id: m.key }));
  if (s.away?.includes(p) || list.some((m) => mine(m) && (m.status === 'in_progress' || m.status === 'awaiting_confirmation'))) return null;
  const m = list.find((x) => mine(x) && x.status === 'ready' && can(x));
  return m ? { id: m.id, opp: m.a === p ? m.b : m.a } : null;
}
/** Deterministic random numbers from a text seed (so phones and server draw the same pairings). */
export function seededRng(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  let a = h >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export interface EventState {
  v: 1; id: string; code: string; createdAt: number; phase: Phase; host: string; players: string[];
  cube: string | null; format: string | null; vote: VoteState | null; seats: string[];
  draft: DraftState | null; deck?: DeckState | null;
  /** TV centrals linked by the operator (codes shown on the TV); read-only screens */ centrals?: string[]; league: LeagueState | null; ko: KoState | null; champion: string | null;
  log: string[]; fx: Fx[]; fxSeq: number; announce: Announce | null;
  /** Marked by the operator: only official editions count for profiles, history and achievements. */ official?: boolean;
  /** Players who stepped away (dinner, phone call): the league treats them as unavailable, like players on a table. */ away?: string[];
  /** A player asking to take the operator role because the operator can't act (lost phone, dead battery). */ claim?: { by: string; at: number } | null;
}
/** Never sent to clients: device-token hashes and sealed ballots. */
export interface Secret { tokens: Record<string, string | null>; ballots: Record<string, Record<string, string>>; /** what each knockout result changed, to re-open it */ undo?: Record<string, KoUndo> }
export interface Tel { type: string; actor?: string | null; data: Record<string, unknown> }

export type Action =
  | { type: 'join'; player: string; tokenHash: string }
  | { type: 'leave' } | { type: 'tick' } | { type: 'whoami' }
  | { type: 'startVote' } | { type: 'castVote'; choice: string } | { type: 'toFormatVote' }
  | { type: 'toSeating' } | { type: 'beginDraft' } | { type: 'confirmPick'; pick?: string } | { type: 'retract'; pick?: string }
  | { type: 'matchStart'; id: string } | { type: 'matchReport'; id: string; a: number; b: number }
  | { type: 'matchConfirm'; id: string } | { type: 'matchDispute'; id: string } | { type: 'nextRound' }
  | { type: 'gameEnd'; id: string; loser: string; game?: number } | { type: 'gameUndo'; id: string }
  | { type: 'hostKick'; player: string } | { type: 'hostRelease'; player: string } | { type: 'hostTransfer'; player: string }
  | { type: 'hostForceConfirm'; player: string } | { type: 'hostSetMatch'; id: string; a: number; b: number }
  | { type: 'hostSetKo'; key: KoKey; a?: number; b?: number; winner?: string } | { type: 'hostCancel' }
  | { type: 'hostSkipDraft'; scope: 'pick' | 'pack' | 'draft' } | { type: 'hostAddBot' }
  | { type: 'deckReady'; ready: boolean } | { type: 'hostStartPlay' }
  | { type: 'hostLinkCentral'; code: string } | { type: 'hostUnlinkCentral'; code: string }
  | { type: 'hostSetOfficial'; official: boolean }
  | { type: 'setAway'; player: string; away: boolean }
  | { type: 'takeOver' } | { type: 'dropTakeOver' } | { type: 'hostReopenKo'; key: KoKey };

export const ACTION_TYPES = [
  'join', 'leave', 'tick', 'whoami', 'startVote', 'castVote', 'toFormatVote', 'toSeating', 'beginDraft', 'confirmPick', 'retract',
  'matchStart', 'matchReport', 'matchConfirm', 'matchDispute', 'nextRound', 'gameEnd', 'gameUndo',
  'hostKick', 'hostRelease', 'hostTransfer', 'hostForceConfirm', 'hostSetMatch', 'hostSetKo', 'hostCancel', 'hostSkipDraft', 'hostAddBot', 'deckReady', 'hostStartPlay', 'hostLinkCentral', 'hostUnlinkCentral', 'hostSetOfficial', 'setAway', 'takeOver', 'dropTakeOver', 'hostReopenKo',
] as const;

export interface Ctx { now: number; rng: () => number; actor: string | null; life?: GameLife | null }
export type Result =
  | { ok: true; state: EventState; secret: Secret; tel: Tel[]; changed: boolean; reply?: unknown }
  | { ok: false; error: string };

// ───────── helpers (mutating a private clone) ─────────
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const N2 = (n: number) => String(n).padStart(2, '0');
function log(s: EventState, line: string) { s.log = [line, ...s.log].slice(0, 6); }
function beep(s: EventState, f: number, d: number, type = 'square') {
  s.fxSeq += 1; s.fx = [...s.fx, { id: s.fxSeq, f, d, type }].slice(-8);
}
function announce(s: EventState, text: string, now: number, ms = OVERLAY_MS) {
  s.announce = { seq: (s.announce?.seq ?? 0) + 1, text, until: now + ms };
}
function shuffle<T>(xs: T[], rng: () => number): T[] {
  const a = xs.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const choiceName = (v: VoteState, id: string) => (v.kind === 'cube' ? id : formatName(id));
const voteData = (v: VoteState, id: string, extra: Record<string, unknown>) =>
  v.kind === 'cube' ? { election: 'cube', cube: id, ...extra } : { election: 'format', format: id, ...extra };
const ballotKey = (v: VoteState) => `${v.kind}${v.round}`;
const validScore = (a: number, b: number) => Number.isInteger(a) && Number.isInteger(b) && a >= 0 && b >= 0 && a + b === 2;

class Refuse extends Error {}
const refuse = (code: string): never => { throw new Refuse(code); };

// ───────── creation ─────────
export function createEvent(id: string, code: string, host: string, tokenHash: string, now: number): { state: EventState; secret: Secret; tel: Tel[] } {
  const state: EventState = {
    v: 1, id, code, createdAt: now, phase: 'lobby', host, players: [host], cube: null, format: null, vote: null, seats: [],
    draft: null, league: null, ko: null, champion: null, log: [], fx: [], fxSeq: 0, announce: null,
  };
  log(state, `${nameOf(host)} — OPERATOR OF ${code}. PROTOCOL OPEN.`);
  log(state, `SUBJECT 01 // ${nameOf(host)} — ROUTED TO LOBBY`);
  return { state, secret: { tokens: { [host]: tokenHash }, ballots: {} }, tel: [{ type: 'lobby_opened', actor: host, data: { player: host, code } }, { type: 'player_joined', actor: host, data: { player: host } }] };
}

// ───────── time-based transitions ─────────
/** With a TV linked, THE CUBE speaks before some picks: the timer starts only after the voice (owner, 09/12). */
const voiced = (s: EventState) => (s.centrals ?? []).length > 0;
const afterVoice = (s: EventState, from: number, ms: number) => (voiced(s) ? from + ms + VOICE_MARGIN_MS : 0);
function newPick(pos: Pos, startAt: number): DraftState {
  const durationMs = pickDurationMs(pos);
  return { pos, confirmed: {}, startedAt: startAt, deadline: startAt + durationMs, durationMs, transferUntil: 0, alarmed: false };
}
function openVote(kind: 'cube' | 'format', round: number, options: string[]): VoteState {
  return { kind, round, options, cast: {}, phase: 'open', tied: [], until: 0 };
}
function setChoice(s: EventState, v: VoteState, id: string) { if (v.kind === 'cube') s.cube = id; else s.format = id; }

/** After the draft: build decks, no time limit. Bots are ready at once. */
function startDeckbuilding(s: EventState, now: number, tel: Tel[]) {
  s.phase = 'deckbuilding';
  // with a TV linked the clock starts once THE CUBE has said "Draft complete… deckbuilding available" (owner, 09/12)
  const at = Math.max(now, afterVoice(s, now, DECK_INTRO_MS));
  s.deck = { startedAt: at, ready: Object.fromEntries(s.players.filter(isBot).map((p) => [p, at])) };
  announce(s, 'DRAFT COMPLETE. BUILD YOUR DECK.', now);
  log(s, 'DECKBUILDING // NO TIME LIMIT. TAP READY WHEN YOUR DECK IS SLEEVED.');
  tel.push({ type: 'deckbuilding_started', data: { players: s.players.length } });
}
function endDeckbuilding(s: EventState, at: number, tel: Tel[], forced: boolean) {
  const dk = s.deck!;
  const now = Math.max(at, dk.startedAt); // never before the clock started (THE CUBE still speaking)
  s.deck = { ...dk, endedAt: now, forced };
  tel.push({ type: 'deckbuilding_completed', data: { ms: now - dk.startedAt, forced, ready: Object.keys(dk.ready).length } });
  log(s, forced ? `OPERATOR OVERRIDE \u2014 PLAY STARTS // DECKBUILDING ${mmss(now - dk.startedAt)}` : `ALL DECKS LOCKED // DECKBUILDING ${mmss(now - dk.startedAt)}`);
  startLeague(s, at, tel);
}
const mmss = (ms: number) => { const t = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
/** After deckbuilding: the league (round robin or swiss) or the single elimination draw. */
function startLeague(s: EventState, now: number, tel: Tel[]) {
  if (s.format === 'single_elim') { startElim(s, now, tel); return; }
  if (s.format === 'double_elim') { startDouble(s, now, tel); return; }
  if (s.format === 'groups') {
    const groups = drawGroups(s.players, seededRng(`${s.id}:${s.createdAt}:groups`)), schedule = groupSchedule(groups);
    s.league = { kind: 'groups', groups, schedule, round: 0, matches: schedule.flatMap((_, r) => roundMatches(schedule, r)) };
    s.phase = 'league';
    announce(s, 'GROUP STAGE ACTIVE.', now);
    groups.forEach((g, i) => log(s, `GROUP ${GROUP_NAMES[i]} // ${g.map(nameOf).join(' · ')}`));
    log(s, `GROUP ROUND 1/${schedule.length} — PAIRINGS LOCKED`);
    tel.push({ type: 'groups_drawn', data: { groups: groups.map((g) => g.join('|')).join(' / ') } });
    tel.push({ type: 'round_started', data: { round: 1 } });
    return;
  }
  if (s.format === 'swiss' || s.format === 'swiss_top4') {
    const first = swissPair(s.players, [], {}, seededRng(`${s.id}:${s.createdAt}:swiss:1`));
    const total = swissRounds(s.players.length);
    s.league = { kind: 'swiss', total, schedule: [first], round: 0, matches: roundMatches([first], 0), byes: first.bye ? { '1': first.bye } : {} };
    s.phase = 'league';
    announce(s, 'SWISS PROTOCOL ACTIVE.', now);
    log(s, `SWISS ROUND 1/${total} — RANDOM PAIRINGS LOCKED`);
    if (first.bye) log(s, `BYE // ${nameOf(first.bye)} — 2–0 WIN AWARDED`);
    tel.push({ type: 'round_started', data: { round: 1, bye: first.bye } });
    return;
  }
  const schedule = roundRobin(s.players);
  s.league = { kind: 'rr', schedule, round: 0, matches: schedule.flatMap((_, r) => roundMatches(schedule, r)) };
  s.phase = 'league';
  announce(s, 'TOURNAMENT PROTOCOL ACTIVE.', now);
  log(s, `LEAGUE ROUND 1/${schedule.length} — PAIRINGS LOCKED`);
  tel.push({ type: 'round_started', data: { round: 1 } });
}
function startElim(s: EventState, now: number, tel: Tel[]) {
  const { el, matches } = drawElim(s.players, seededRng(`${s.id}:${s.createdAt}:elim`), s.seats);
  const final = matches.find((m) => m.key === 'final') ?? null;
  s.ko = { final, el, em: Object.fromEntries(matches.filter((m) => m.key !== 'final').map((m) => [m.key, m])) };
  s.phase = 'ko';
  announce(s, 'ELIMINATION DRAW COMPLETE. LOSE ONCE AND YOU ARE OUT.', now);
  log(s, `DRAW // ${el.seeds.map((p, i) => `${i + 1}.${nameOf(p)}`).join(' ')}`);
  const byes = el.adv[1].filter((x) => x).length;
  if (byes) log(s, `${byes} BYE${byes > 1 ? 'S' : ''} // STRAIGHT TO THE ${roundName(el.size, 2)}`);
  tel.push({ type: 'bracket_drawn', data: { seeds: el.seeds.join('|'), size: el.size } });
}
/** Double elimination (decided 09/12): the same draw as single elimination (byes at random, across the table). */
function startDouble(s: EventState, now: number, tel: Tel[]) {
  const size = bracketSize(s.players.length);
  const de: Double = { size, seeds: seatSeeds(s.players, s.seats, size, seededRng(`${s.id}:${s.createdAt}:double`)) };
  const v = deView(de, {});
  s.ko = { final: null, de, em: Object.fromEntries(v.open.map((m) => [m.key, m])) };
  s.phase = 'ko';
  announce(s, 'DOUBLE ELIMINATION DRAW COMPLETE. YOU HAVE TWO LIVES.', now);
  log(s, `DRAW // ${de.seeds.map((p, i) => `${i + 1}.${nameOf(p)}`).join(' ')}`);
  const byes = size - s.players.length;
  if (byes) log(s, `${byes} BYE${byes > 1 ? 'S' : ''} // STRAIGHT TO ${deLabel(size, 'w2_1').replace(/ · \d+$/, '')}`);
  tel.push({ type: 'bracket_drawn', data: { seeds: de.seeds.join('|'), size, double: true } });
}
function roundMatches(schedule: Round[], r: number): Match[] {
  return schedule[r].pairs.map(([a, b], i) => ({ id: `r${r + 1}t${i + 1}`, round: r + 1, table: i + 1, a, b, status: 'ready' }));
}

/** Applies every transition whose time has come. Safe to run on clients (tel is discarded there). */
export function advanceMut(s: EventState, now: number, tel: Tel[] = []): void {
  for (let guard = 0; guard < 8; guard++) {
    let changed = false;
    const v = s.vote;
    if (s.phase === 'vote' && v) {
      if (v.phase === 'reveal' && now >= v.until) {
        s.vote = openVote(v.kind, 2, v.tied);
        announce(s, `RUNOFF ELECTION // ${v.tied.length} ${v.kind === 'cube' ? 'CUBES' : 'PROTOCOLS'}`, now);
        log(s, v.kind === 'cube' ? 'RUNOFF OPEN. ONLY TIED CUBES REMAIN.' : 'RUNOFF OPEN. ONLY TIED PROTOCOLS REMAIN.');
        changed = true;
      } else if (v.phase === 'decide' && now >= v.until && v.winner) {
        s.vote = { ...v, phase: 'done' };
        setChoice(s, v, v.winner);
        tel.push({ type: 'vote_resolved', data: voteData(v, v.winner, { by: 'cube', round: 2 }) });
        log(s, 'THE CUBE HAS DECIDED: ' + choiceName(v, v.winner));
        beep(s, 330, 0.6, 'sawtooth');
        changed = true;
      }
    }
    const d = s.draft;
    if (s.phase === 'draft' && d) {
      if (d.transferUntil) {
        if (now >= d.transferUntil) {
          const next = nextPosition(d.pos);
          if (!next) {
            tel.push({ type: 'draft_completed', data: { picks: totalPicks() } });
            s.draft = { ...d, transferUntil: 0 };
            startDeckbuilding(s, d.transferUntil, tel);
          } else if (next.pick === 1) {
            s.draft = newPick(next, Math.max(d.transferUntil + OVERLAY_MS, afterVoice(s, d.transferUntil, boosterMs(next.pack))));
            announce(s, `PACK ${next.pack} // PASS ${dirLabel(next.pack)}`, d.transferUntil);
            log(s, `PACK ${next.pack} OPENED. TRANSFER DIRECTION ${dirLabel(next.pack)}`);
            tel.push({ type: 'pick_started', data: { pack: next.pack, pick: next.pick, cards: cardsLeft(next) } });
          } else {
            // pick 2: the pass line started when the packs moved (transferUntil - TRANSFER_MS)
            s.draft = newPick(next, next.pick === 2 ? Math.max(d.transferUntil, afterVoice(s, d.transferUntil - TRANSFER_MS, PASS_MS)) : d.transferUntil);
            tel.push({ type: 'pick_started', data: { pack: next.pack, pick: next.pick, cards: cardsLeft(next) } });
          }
          changed = true;
        }
      } else if (now >= d.startedAt && s.players.some((p) => isBot(p) && !d.confirmed[p])) {
        const conf = { ...d.confirmed };
        for (const p of s.players) if (isBot(p) && !conf[p]) {
          conf[p] = true;
          tel.push({ type: 'pick_confirmed', actor: p, data: { player: p, pack: d.pos.pack, pick: d.pos.pick, ms: now - d.startedAt, bot: true } });
        }
        s.draft = { ...d, confirmed: conf };
        if (s.players.every((p) => conf[p])) {
          s.draft = { ...s.draft, transferUntil: now + TRANSFER_MS };
          tel.push({ type: 'pick_completed', data: { pack: d.pos.pack, pick: d.pos.pick, ms: now - d.startedAt } });
          log(s, `ALL INPUTS RECEIVED. TRANSFER ${dirLabel(d.pos.pack)}`);
          beep(s, 523, 0.25, 'triangle');
        }
        changed = true;
      } else if (!d.alarmed && now >= d.deadline && !s.players.every((p) => d.confirmed[p])) {
        const missing = s.players.filter((p) => !d.confirmed[p]).length;
        s.draft = { ...d, alarmed: true };
        tel.push({ type: 'timer_expired', data: { pack: d.pos.pack, pick: d.pos.pick, missing } });
        log(s, `COMPLIANCE REQUIRED — ${missing} SUBJECT${missing > 1 ? 'S' : ''} UNRESPONSIVE`);
        beep(s, 180, 0.5, 'sawtooth');
        changed = true;
      }
    }
    if (!changed) return;
  }
}
/** Client view: the committed state with due transitions applied (no telemetry). */
export function advance(state: EventState, now: number): EventState {
  const s = clone(state); advanceMut(s, now); return s;
}
/** True when `advance` would change something: clients then send a `tick` to commit it. */
export function hasDue(s: EventState, now: number): boolean {
  const v = s.vote, d = s.draft;
  if (s.phase === 'vote' && v && ((v.phase === 'reveal' || v.phase === 'decide') && now >= v.until)) return true;
  if (s.phase === 'draft' && d) {
    if (d.transferUntil) return now >= d.transferUntil;
    if (now >= d.startedAt && s.players.some((p) => isBot(p) && !d.confirmed[p])) return true;
    return !d.alarmed && now >= d.deadline && !s.players.every((p) => d.confirmed[p]);
  }
  return false;
}

// ───────── votes ─────────
function resolveVote(s: EventState, sec: Secret, ctx: Ctx, tel: Tel[]) {
  const v = s.vote!;
  const ballots = sec.ballots[ballotKey(v)] ?? {};
  const t = tally(ballots, v.options);
  const r = resolveRound(v.round, t, ctx.rng);
  const base: VoteState = { ...v, counts: t.counts, tied: t.tied };
  if (r.kind === 'winner') {
    s.vote = { ...base, phase: 'done', winner: r.choice, by: 'subjects' };
    setChoice(s, v, r.choice);
    tel.push({ type: 'vote_resolved', data: voteData(v, r.choice, { by: 'subjects', round: v.round }) });
    log(s, (v.kind === 'cube' ? 'ELECTION SEALED. CUBE SELECTED: ' : 'ELECTION SEALED. PROTOCOL SELECTED: ') + choiceName(v, r.choice));
    beep(s, 392, 0.4, 'triangle');
  } else if (r.kind === 'runoff') {
    s.vote = { ...base, phase: 'reveal', until: ctx.now + REVEAL_MS };
    log(s, `DEADLOCK DETECTED — ${t.tied.length} ${v.kind === 'cube' ? 'CUBES' : 'PROTOCOLS'} TIED. RUNOFF REQUIRED.`);
    beep(s, 200, 0.5, 'sawtooth');
  } else {
    s.vote = { ...base, phase: 'decide', winner: r.choice, by: 'cube', until: ctx.now + DECIDE_MS };
    log(s, 'DEADLOCK PERSISTS. THE CUBE WILL DECIDE.');
    beep(s, 200, 0.5, 'sawtooth');
  }
}

// ───────── draft ─────────
/** A tap that arrives after the table moved on must not count for the next pick. */
function samePick(s: EventState, pick: string | undefined) {
  if (pick !== undefined && pick !== pickKey(s.draft!.pos)) refuse('STALE_PICK');
}
export const pickKey = (p: { pack: number; pick: number }) => `${p.pack}.${p.pick}`;
function confirmFor(s: EventState, player: string, ctx: Ctx, tel: Tel[], forced: boolean) {
  const d = s.draft!;
  if (d.confirmed[player]) refuse('ALREADY_CONFIRMED');
  if (d.transferUntil) refuse('TRANSFER_IN_PROGRESS');
  if (ctx.now < d.startedAt) refuse('PICK_NOT_STARTED');
  s.draft = { ...d, confirmed: { ...d.confirmed, [player]: true } };
  tel.push({ type: 'pick_confirmed', data: { player, pack: d.pos.pack, pick: d.pos.pick, ms: ctx.now - d.startedAt, ...(forced ? { forced: true } : {}) } });
  log(s, forced ? `OPERATOR OVERRIDE — ${nameOf(player)} INPUT FORCED` : `${nameOf(player)} — INPUT RECEIVED`);
  beep(s, 880, 0.12, 'sine');
  const nd = s.draft;
  if (s.players.every((p) => nd.confirmed[p])) {
    s.draft = { ...nd, transferUntil: ctx.now + TRANSFER_MS };
    tel.push({ type: 'pick_completed', data: { pack: nd.pos.pack, pick: nd.pos.pick, ms: ctx.now - nd.startedAt } });
    log(s, `ALL INPUTS RECEIVED. TRANSFER ${dirLabel(nd.pos.pack)}`);
    beep(s, 523, 0.25, 'triangle');
  }
}

// ───────── league & knockout: one match model made of games ─────────
function putMatch(s: EventState, m: Match) { s.league = { ...s.league!, matches: s.league!.matches.map((x) => (x.id === m.id ? m : x)) }; }
const inMatch = (m: { a: string; b: string }, p: string | null) => p === m.a || p === m.b;

function lockTop(s: EventState, ctx: Ctx, tel: Tel[]) {
  const rows = rankRows(s);
  const cut = cutFor(s.format ?? 'champions', s.players.length);
  if (cut === 1 && !(rows[1] && rows[1].rank === rows[0].rank)) {
    // swiss without knockout: the best record is champion
    s.ko = { final: null };
    tel.push({ type: 'league_completed', data: { top: rows[0].id } });
    crown(s, rows[0].id, ctx, tel);
    return;
  }
  s.phase = 'ko';
  beep(s, 196, 0.6, 'sawtooth');
  if (rows[cut] && rows[cut].rank === rows[cut - 1].rank) {
    const seed = rows[cut - 1].rank;
    const tied = rows.filter((r) => r.rank === seed).map((r) => r.id), above = rows.filter((r) => r.rank < seed).map((r) => r.id);
    const r = playoffRound({ cut, seed, above, alive: tied, spots: cut - above.length, round: 0, keys: [], cur: [], byes: [] }, ctx.rng);
    s.ko = { final: null, po: r.po, tb: Object.fromEntries(r.matches.map((m) => [m.key, m])) };
    tel.push({ type: 'league_completed', data: { top: above.join('|'), tiebreak: tied.join('|'), spots: r.po.spots } });
    announce(s, cut === 1 ? 'SHARED FIRST PLACE. TIEBREAK FOR THE TITLE.' : 'SHARED POSITION AT THE CUT. TIEBREAK REQUIRED.', ctx.now);
    log(s, `TIEBREAK // ${tied.map(nameOf).join(' · ')}`);
    log(s, `${tied.length} SUBJECTS FOR ${r.po.spots} SLOT${r.po.spots > 1 ? 'S' : ''}. THE CUBE HAS PAIRED THEM.`);
    return;
  }
  const order = rows.map((x) => x.id);
  tel.push({ type: 'league_completed', data: { top: order.slice(0, cut).join('|') } });
  s.ko = bracketFor(order, cut);
  announce(s, cut === 2 ? 'TOP 2 LOCKED. ONE PLAYER WILL REMAIN.' : 'TOP 4 LOCKED. ONE PLAYER WILL REMAIN.', ctx.now);
  log(s, cut === 2 ? 'LEAGUE RESOLVED. FINAL PROTOCOL ENGAGED.' : 'LEAGUE RESOLVED. ELIMINATION PROTOCOL ENGAGED.');
}
// ───────── groups: the cut (decided 09/12) ─────────
function lockGroups(s: EventState, ctx: Ctx, tel: Tel[]) {
  const L = s.league!, groups = L.groups!, tables = groupTables(groups, L.matches, nameOf);
  s.phase = 'ko';
  beep(s, 196, 0.6, 'sawtooth');
  s.ko = { final: null, gc: { groups, q: tables.map((rows) => { const c = groupCut(rows); return c.tied.length ? null : c.above; }) } };
  tel.push({ type: 'league_completed', data: { groups: tables.map((rows) => rows.map((r) => r.id).join('|')).join(' / ') } });
  log(s, 'GROUP STAGE RESOLVED.');
  continueGroups(s, ctx, tel);
}
/** Next step of the group cut: a tiebreak for a shared 2nd place, the best 2nd, or the semifinals. */
function continueGroups(s: EventState, ctx: Ctx, tel: Tel[]) {
  const ko = s.ko!, gc = ko.gc!, L = s.league!, tables = groupTables(gc.groups, L.matches, nameOf);
  const playoff = (grp: number, seed: number, above: string[], alive: string[], spots: number, text: string) => {
    const cur = s.ko!;
    const r = playoffRound({ cut: 2, seed, above, alive, spots, round: cur.po?.round ?? 0, keys: cur.po?.keys ?? [], cur: [], byes: [], grp }, ctx.rng);
    s.ko = { ...cur, po: r.po, tb: { ...(cur.tb ?? {}), ...Object.fromEntries(r.matches.map((m) => [m.key, { ...m, grp }])) } };
    announce(s, text, ctx.now);
    log(s, `TIEBREAK // ${alive.map(nameOf).join(' · ')} — ${spots} SLOT${spots > 1 ? 'S' : ''}. THE CUBE HAS PAIRED THEM.`);
    tel.push({ type: 'tiebreak_started', data: { group: grp < 0 ? 'best2' : GROUP_NAMES[grp], tied: alive.join('|'), spots } });
  };
  const g = gc.q.findIndex((x) => x === null);
  if (g >= 0) {
    const rows = tables[g], c = groupCut(rows);
    playoff(g, rows[1].rank, c.above, c.tied, c.spots, `GROUP ${GROUP_NAMES[g]} // SHARED 2ND PLACE. TIEBREAK REQUIRED.`);
    return;
  }
  const q = gc.q as string[][];
  const rowOf = (p: string) => tables.flat().find((r) => r.id === p)!;
  let order: string[] | undefined;
  if (q.length === 3) {
    if (gc.best2 === undefined) {
      const b = bestSecond(q.map((x) => rowOf(x[1])));
      if (!b.best) { s.ko = { ...ko, gc: { ...gc, best2: null } }; return playoff(-1, 2, [], b.tied, 1, 'BEST 2ND IS SHARED. TIEBREAK REQUIRED.'); }
      gc.best2 = b.best;
    }
    order = rankWinners(q.map((x) => rowOf(x[0])));
  }
  const best2 = gc.best2 ?? undefined;
  const { pairs, tag } = groupSemis(gc.groups, q, best2, order);
  const seeds = q.length === 3 ? [...order!, best2!] : [q[0][0], q[1][0], q[0][1], q[1][1]];
  const sd = (p: string) => seeds.indexOf(p) + 1;
  const mk = (key: 'sf1' | 'sf2', [a, b]: [string, string]): KoMatch => ({ key, a, b, seedA: sd(a), seedB: sd(b), status: 'ready' });
  s.ko = { ...s.ko!, gc: { ...gc, tag }, sf1: mk('sf1', pairs[0]), sf2: mk('sf2', pairs[1]) };
  tel.push({ type: 'groups_qualified', data: { top: seeds.join('|') } });
  announce(s, 'TOP 4 LOCKED. ONE PLAYER WILL REMAIN.', ctx.now);
  log(s, `SEMIFINALS // ${tag[pairs[0][0]]} ${nameOf(pairs[0][0])} VS ${tag[pairs[0][1]]} ${nameOf(pairs[0][1])} · ${tag[pairs[1][0]]} ${nameOf(pairs[1][0])} VS ${tag[pairs[1][1]]} ${nameOf(pairs[1][1])}`);
}
const KO_KEY = /^(sf1|sf2|final|gf2|po\d{1,2}_\d{1,2}|[ewl]\d_\d{1,2})$/;
function koGet(s: EventState, key: KoKey): KoMatch {
  if (s.phase !== 'ko' || !s.ko) refuse('NOT_IN_ELIMINATION');
  if (typeof key !== 'string' || !KO_KEY.test(key)) refuse('NO_SUCH_MATCH');
  const m = koMatch(s.ko, key);
  if (!m) refuse('NO_SUCH_MATCH');
  return m!;
}
function koPut(s: EventState, m: KoMatch, ctx: Ctx, tel: Tel[], line: string | null) {
  let ko: KoState = m.key.startsWith('po') ? { ...s.ko!, tb: { ...s.ko!.tb, [m.key]: m } }
    : EM_KEY.test(m.key) ? { ...s.ko!, em: { ...s.ko!.em, [m.key]: m } } : { ...s.ko!, [m.key]: m };
  if (line) log(s, line);
  if (ko.de) {
    if (m.status !== 'completed') { s.ko = ko; return; }
    const v = deView(ko.de, { ...(ko.em ?? {}), ...(ko.final ? { final: ko.final } : {}) });
    for (const x of v.open) {
      if (x.key === 'final') ko = { ...ko, final: x }; else ko = { ...ko, em: { ...ko.em, [x.key]: x } };
      log(s, `${deLabel(ko.de!.size, x.key)} CONFIGURED: ${nameOf(x.a)} VS ${nameOf(x.b)}`);
      if (x.key === 'gf2') announce(s, 'ONE LOSS EACH. GRAND FINAL 2.', ctx.now);
    }
    s.ko = ko;
    if (v.champion) crown(s, v.champion, ctx, tel);
    return;
  }
  if (ko.el && m.status === 'completed' && m.key !== 'final' && /^e\d/.test(m.key)) {
    const r = elimAdvance(ko.el, m, { ...(ko.em ?? {}), ...(ko.final ? { final: ko.final } : {}) });
    const fin = r.matches.find((x) => x.key === 'final');
    ko = { ...ko, el: r.el, em: { ...ko.em, ...Object.fromEntries(r.matches.filter((x) => x.key !== 'final').map((x) => [x.key, x])) }, ...(fin ? { final: fin } : {}) };
    for (const x of r.matches) log(s, `${x.key === 'final' ? 'FINAL' : roundName(ko.el!.size, Number(x.key.slice(1).split('_')[0]))} CONFIGURED: ${nameOf(x.a)} VS ${nameOf(x.b)}`);
  }
  if (ko.po && !ko.po.done && m.key.startsWith('po')) {
    const r = playoffAdvance(ko.po, ko.tb ?? {}, ctx.rng);
    ko = { ...ko, po: r.po, tb: { ...ko.tb, ...Object.fromEntries(r.newMatches.map((x) => [x.key, ko.gc ? { ...x, grp: r.po.grp } : x])) }, ...(ko.gc ? {} : r.bracket ?? {}) };
    if (r.msg) log(s, ko.gc && r.bracket ? 'TIEBREAK RESOLVED.' : r.msg);
    if (r.bracket) tel.push({ type: 'tiebreak_resolved', data: { qualified: r.po.alive.join('|') } });
    if (r.bracket && ko.gc) {
      const grp = r.po.grp ?? 0, q = ko.gc.q.slice();
      if (grp >= 0) q[grp] = [...r.po.above, ...r.po.alive];
      ko = { ...ko, gc: { ...ko.gc, q, ...(grp < 0 ? { best2: r.po.alive[0] } : {}) } };
      s.ko = ko;
      continueGroups(s, ctx, tel);
      ko = s.ko;
    }
  }
  s.ko = ko;
  if (!ko.final && ko.sf1 && ko.sf2) {
    const f = finalFrom(ko.sf1, ko.sf2);
    if (f) { s.ko = { ...ko, final: f }; log(s, `FINAL CONFIGURED: ${nameOf(f.a)} VS ${nameOf(f.b)}`); }
  } else if (ko.final && ko.final.status === 'completed') {
    crown(s, ko.final.winner!, ctx, tel);
  } else if (ko.po?.done && ko.po.cut === 1 && s.phase === 'ko') {
    crown(s, ko.po.alive[0], ctx, tel); // swiss: a tiebreak for 1st decided the title
  }
}
/** Is the loser of this completed knockout match out of the event? Tiebreak losers and the final's loser are not
 *  "eliminated" in the commentary (the final is the end). Double elimination: only lower-bracket losers, the lower
 *  champion beaten in the grand final, and the loser of the second grand final. */
export function koLoserOut(s: EventState, m: KoMatch): boolean {
  if (m.key.startsWith('po')) return false;
  if (s.ko?.de) return deLoserOut(m.key) || (m.key === 'final' && m.winner === m.a);
  return m.key !== 'final';
}
/** The last match of the event (its loser is the runner-up): the final, or the second grand final. */
export const isLastMatch = (s: EventState, m: KoMatch) => m.key === 'gf2' || (m.key === 'final' && (!s.ko?.de || m.winner === m.a));
function crown(s: EventState, who: string, ctx: Ctx, tel: Tel[]) {
  s.champion = who;
  s.phase = 'champion';
  tel.push({ type: 'event_completed', data: { champion: who } });
  announce(s, 'THE CUBE HAS CHOSEN ITS CHAMPION.', ctx.now, 2600);
  log(s, 'SYSTEM STABILIZING. INTEGRITY RESTORED.');
  beep(s, 392, 0.9, 'sine');
}

type AnyMatch = Match | KoMatch;
interface Ref { m: AnyMatch; bestOf: BestOf; id: string; label: string }
/** Finds a playable match by id: a league id of the current round (r2t1) or a knockout key (sf1, final, po1_1). */
function findMatch(s: EventState, id: string): Ref {
  if (typeof id !== 'string') refuse('NO_SUCH_MATCH');
  if (s.phase === 'league' && s.league) {
    const L = s.league, m = L.matches.find((x) => x.id === id);
    // rolling leagues: any match of the schedule (starting one checks both players are free: PLAYERS_BUSY)
    if (!m || (!rolling(L) && m.round !== L.round + 1)) refuse('NO_SUCH_MATCH');
    return { m: m!, bestOf: 2, id, label: `T${m!.table}` };
  }
  if (s.phase === 'ko') {
    const m = koGet(s, id);
    return { m, bestOf: 3, id, label: koLabel(s, m.key) };
  }
  return refuse('NO_SUCH_MATCH');
}
export function koLabel(s: EventState, key: string): string {
  if (key.startsWith('po')) return 'TIEBREAK';
  if (s.ko?.de) return deLabel(s.ko.de.size, key);
  if (key === 'final') return 'FINAL';
  const el = s.ko?.el, e = /^e(\d+)_(\d+)$/.exec(key);
  if (el && e) return `${roundName(el.size, Number(e[1]))} ${e[2]}`;
  return key === 'sf1' ? 'SEMIFINAL 1' : key === 'sf2' ? 'SEMIFINAL 2' : key.toUpperCase();
}
/** Saves a match; a completed knockout match moves the bracket forward. */
function saveMatch(s: EventState, ref: Ref, m: AnyMatch, ctx: Ctx, tel: Tel[], line: string | null) {
  if ('key' in m) koPut(s, m as KoMatch, ctx, tel, line);
  else { putMatch(s, m as Match); if (line) log(s, line); }
}
/** Both players confirmed (or the operator imposed it): the result becomes official. */
/** Rolling leagues: the round counter moves on by itself when the last match of the round is confirmed. */
function rollRounds(s: EventState, tel: Tel[]) {
  const L = s.league; if (!L || !rolling(L)) return;
  let r = L.round;
  while (r < totalRounds(L) - 1 && L.matches.filter((m) => m.round === r + 1).every((m) => m.status === 'completed')) {
    r++;
    tel.push({ type: 'round_started', data: { round: r + 1 } });
    log(s, `${L.kind === 'groups' ? 'GROUP ' : ''}ROUND ${r}/${totalRounds(L)} CLOSED`);
  }
  if (r !== L.round) s.league = { ...L, round: r };
}
/** The lowest table number no other running league match is using. */
function freeTable(L: LeagueState, m: Match): number {
  const used = new Set(L.matches.filter((x) => x !== m && x.status !== 'ready' && x.status !== 'completed').map((x) => x.table));
  let t = 1; while (used.has(t)) t++;
  return t;
}
function finalize(s: EventState, ref: Ref, m: AnyMatch, score: Score, ctx: Ctx, tel: Tel[], how: string) {
  const done = { ...m, status: 'completed' as const, score, conf: { a: true, b: true } };
  if ('key' in m) {
    const winner = score.a > score.b ? m.a : m.b, loser = winner === m.a ? m.b : m.a;
    const k: KoMatch = { ...(done as KoMatch), winner, scoreLabel: `${score.a}–${score.b}`, pending: undefined, reportedBy: undefined, resumeTo: undefined };
    tel.push({ type: 'match_completed', data: { match: m.key, a: score.a, b: score.b, how, ms: m.startedAt ? ctx.now - m.startedAt : null, games: (m.games ?? []).length, byLife: (m.games ?? []).filter((g) => g.by === 'life').length, manual: !!m.manual, a_id: m.a, b_id: m.b } });
    const fate = m.key.startsWith('po') ? 'OUT OF THE TIEBREAK' : !s.ko?.de || koLoserOut(s, k) ? 'DECOMMISSIONED'
      : m.key === 'final' ? 'TAKES A FIRST LOSS' : 'DROPS TO THE LOWER BRACKET';
    koPut(s, k, ctx, tel, `${ref.label} // ${nameOf(m.a)} ${score.a}–${score.b} ${nameOf(m.b)} — ${how}. SUBJECT ${nameOf(loser)} ${fate}`);
  } else {
    tel.push({ type: 'match_completed', data: { match: (m as Match).id, a: score.a, b: score.b, how, ms: m.startedAt ? ctx.now - m.startedAt : null, games: (m.games ?? []).length, byLife: (m.games ?? []).filter((g) => g.by === 'life').length, manual: !!m.manual, a_id: m.a, b_id: m.b } });
    putMatch(s, done as Match);
    log(s, `${ref.label} // ${nameOf(m.a)} ${score.a}–${score.b} ${nameOf(m.b)} — ${how}`);
    rollRounds(s, tel);
  }
  beep(s, 523, 0.15, 'triangle');
}
/** Life record of the game being closed, passed in by the server (kept in cube3_lives). */
export interface GameLife { id: string; game: number; life: [number, number]; curve: [number, number, number][] }

// ───────── re-opening a knockout result ─────────
/** After an action: remember what each newly confirmed knockout result changed. */
function recordResults(before: KoState | null, s: EventState, sec: Secret) {
  if (!s.ko) return;
  const done = koAll(before).filter((m) => m.status === 'completed').map((m) => m.key);
  const fresh = koAll(s.ko).filter((m) => m.status === 'completed' && !done.includes(m.key));
  if (!before || fresh.length !== 1) return;
  sec.undo = { ...(sec.undo ?? {}), [fresh[0].key]: { changes: koChanges(before, s.ko), done } };
}
function reopenKo(s: EventState, sec: Secret, key: KoKey, tel: Tel[]) {
  if ((s.phase !== 'ko' && s.phase !== 'champion') || !s.ko) refuse('NOT_IN_ELIMINATION');
  if (typeof key !== 'string' || !KO_KEY.test(key)) refuse('NO_SUCH_MATCH');
  const m = koMatch(s.ko, key), rec = sec.undo?.[key];
  if (!m || m.status !== 'completed' || !rec) refuse('NOTHING_TO_REOPEN');
  const match = m!, players = [match.a, match.b];
  // in a knockout a player has one match at a time: anything else of theirs not decided before this one follows from it
  const later = koAll(s.ko).filter((x) => x.key !== key && !rec!.done.includes(x.key) && (players.includes(x.a) || players.includes(x.b)));
  if (later.some((x) => x.status !== 'ready')) refuse('NEXT_MATCH_STARTED');
  if (key.startsWith('po') && [s.ko!.sf1, s.ko!.sf2, s.ko!.final].some((x) => x && x.status !== 'ready')) refuse('NEXT_MATCH_STARTED');
  const gone = new Set(later.map((x) => x.key));
  const ko = clone(s.ko) as unknown as Record<string, unknown>;
  for (const c of rec!.changes) {
    const last = c.path[c.path.length - 1];
    if (gone.has(last)) continue;
    let box: Record<string, unknown> | undefined = ko;
    for (const k of c.path.slice(0, -1)) box = box?.[k] as Record<string, unknown> | undefined;
    const cur = canon(box?.[last]);
    if (cur === canon(c.before)) continue; // already back (another re-open removed it)
    if (!box || cur !== c.after) refuse('NEXT_MATCH_STARTED');
    if (c.before !== undefined) box![last] = clone(c.before);
    else if (last === 'final') box![last] = null;
    else delete box![last];
  }
  for (const x of later) {
    if (x.key.startsWith('po')) delete (ko.tb as Record<string, unknown>)[x.key];
    else if (EM_KEY.test(x.key)) delete (ko.em as Record<string, unknown>)[x.key];
    else ko[x.key] = null;
  }
  s.ko = ko as unknown as KoState;
  tel.push({ type: 'ko_reopened', data: { match: key, champion: s.champion, removed: [...gone].join('|') } });
  s.phase = 'ko'; s.champion = null;
  delete sec.undo![key];
  log(s, `OPERATOR OVERRIDE — ${koLabel(s, key)} RE-OPENED`);
}

// ───────── test bots ─────────
// Bots vote at once, confirm picks as soon as a pick starts (in advanceMut), confirm results of their
// matches, and play bot-vs-bot matches by themselves (random games).
function botGames(m: AnyMatch, bestOf: BestOf, ctx: Ctx): GameRec[] {
  const g: GameRec[] = [];
  while (!isOver({ ...m, games: g }, bestOf)) {
    const w = ctx.rng() < 0.5 ? m.a : m.b;
    g.push({ n: g.length + 1, winner: w, by: 'manual', startedAt: ctx.now, endedAt: ctx.now });
  }
  return g;
}
function botsAct(s: EventState, sec: Secret, ctx: Ctx, tel: Tel[]) {
  if (!s.players.some(isBot)) return;
  for (let guard = 0; guard < 30; guard++) {
    let changed = false;
    const v = s.vote;
    if (s.phase === 'vote' && v && v.phase === 'open') {
      const k = ballotKey(v);
      for (const p of s.players) if (isBot(p) && !v.cast[p]) {
        const choice = v.options[Math.floor(ctx.rng() * v.options.length)];
        sec.ballots[k] = { ...(sec.ballots[k] ?? {}), [p]: choice };
        s.vote = { ...s.vote!, cast: { ...s.vote!.cast, [p]: true } };
        tel.push({ type: 'vote_cast', actor: p, data: voteData(v, choice, { player: p, round: v.round, bot: true }) });
        changed = true;
      }
      if (changed && s.players.every((x) => s.vote!.cast[x])) resolveVote(s, sec, ctx, tel);
    }
    const live: Ref[] = [];
    if (s.phase === 'league' && s.league) {
      const L = s.league;
      for (const m of activeMatches(L)) live.push({ m, bestOf: 2, id: m.id, label: `T${m.table}` });
    }
    if (s.phase === 'ko' && s.ko) {
      for (const m of koAll(s.ko)) live.push({ m, bestOf: 3, id: m.key, label: koLabel(s, m.key) });
    }
    for (const ref of live) {
      const m = ref.m;
      if (m.status === 'completed') continue;
      if (isBot(m.a) && isBot(m.b) && (m.status === 'ready' || m.status === 'in_progress')) {
        const games = botGames(m, ref.bestOf, ctx), w = wins({ ...m, games });
        finalize(s, ref, { ...m, startedAt: m.startedAt ?? ctx.now, games, reportedAt: ctx.now } as AnyMatch, w, ctx, tel, 'SIMULATED');
        changed = true; break;
      }
      if (m.status === 'awaiting_confirmation' && m.score && (isBot(m.a) || isBot(m.b))) {
        finalize(s, ref, m, m.score, ctx, tel, 'CONFIRMED');
        changed = true; break;
      }
    }
    if (!changed) return;
  }
}

// ───────── the reducer ─────────
export function apply(state: EventState, secret: Secret, action: Action, ctx: Ctx): Result {
  const s = clone(state), sec = clone(secret), tel: Tel[] = [];
  const before = JSON.stringify(state) + JSON.stringify(secret);
  const me = ctx.actor;
  let reply: unknown;
  const need = () => { if (!me || !s.players.includes(me)) refuse('NOT_A_PARTICIPANT'); return me!; };
  // an operator who acts is evidently there: any pending take-over request is dropped
  const host = () => { if (!me || me !== s.host) refuse('OPERATOR_ONLY'); if (s.claim) s.claim = null; return me!; };
  const phase = (...ps: Phase[]) => { if (!ps.includes(s.phase)) refuse('WRONG_PHASE'); };
  try {
    if (s.phase === 'cancelled' && action.type !== 'whoami' && action.type !== 'tick') refuse('PROTOCOL_CANCELLED');
    advanceMut(s, ctx.now, tel);
    switch (action.type) {
      case 'tick': break;
      case 'whoami': {
        const v = s.vote;
        reply = { me, host: s.host === me, myVote: v && me ? sec.ballots[ballotKey(v)]?.[me] ?? null : null };
        break;
      }
      case 'join': {
        const p = action.player;
        if (!isProfile(p)) refuse('UNKNOWN_PROFILE');
        if (typeof action.tokenHash !== 'string' || action.tokenHash.length < 16) refuse('BAD_TOKEN');
        if (s.players.includes(p)) {
          const held = sec.tokens[p];
          if (held && held !== action.tokenHash) refuse('IDENTITY_IN_USE');
          if (held === action.tokenHash) break; // same device coming back
          // a released identity: this device takes it over
          for (const [k, t] of Object.entries(sec.tokens)) if (t === action.tokenHash && k !== p) refuse('DEVICE_HAS_IDENTITY');
          sec.tokens[p] = action.tokenHash;
          tel.push({ type: 'identity_reclaimed', data: { player: p } });
          log(s, `${nameOf(p)} — LINK RE-ESTABLISHED`);
          break;
        }
        phase('lobby');
        if (s.players.length >= MAX_PLAYERS) refuse('PROTOCOL_FULL');
        for (const t of Object.values(sec.tokens)) if (t === action.tokenHash) refuse('DEVICE_HAS_IDENTITY');
        s.players = [...s.players, p];
        sec.tokens[p] = action.tokenHash;
        tel.push({ type: 'player_joined', data: { player: p } });
        log(s, `SUBJECT ${N2(s.players.length)} // ${nameOf(p)} — ROUTED TO LOBBY`);
        beep(s, 660, 0.06);
        if (s.players.length === MIN_PLAYERS) log(s, 'MINIMUM QUORUM REACHED. OPERATOR MAY INITIATE.');
        break;
      }
      case 'leave': {
        const p = need(); phase('lobby');
        s.players = s.players.filter((x) => x !== p); delete sec.tokens[p];
        tel.push({ type: 'player_left', data: { player: p } });
        log(s, `${nameOf(p)} — DISCONNECTED FROM LOBBY`);
        if (!s.players.length) { s.phase = 'cancelled'; tel.push({ type: 'event_cancelled', data: { reason: 'empty' } }); }
        else if (s.host === p) { s.host = s.players[0]; log(s, `OPERATOR ROLE TRANSFERRED TO ${nameOf(s.host)}`); }
        break;
      }
      case 'startVote': {
        host(); phase('lobby');
        if (!validN(s.players.length)) refuse('NEED_4_TO_10');
        tel.push({ type: 'event_created', data: { players: s.players.length, participants: s.players.join('|') } });
        s.phase = 'vote'; s.cube = null; s.format = null;
        s.vote = openVote('cube', 1, CUBES.map((c) => c.id));
        announce(s, `${s.players.length} PLAYERS DETECTED. CHOOSE YOUR CUBE.`, ctx.now);
        log(s, 'PARTICIPANT LIST LOCKED. CUBE ELECTION OPEN.');
        beep(s, 330, 0.4, 'triangle');
        break;
      }
      case 'castVote': {
        const p = need(); phase('vote');
        const v = s.vote!;
        if (v.phase !== 'open') refuse('VOTE_CLOSED');
        if (!v.options.includes(action.choice)) refuse('INVALID_CHOICE');
        const k = ballotKey(v);
        sec.ballots[k] = { ...(sec.ballots[k] ?? {}), [p]: action.choice };
        const first = !v.cast[p];
        s.vote = { ...v, cast: { ...v.cast, [p]: true } };
        tel.push({ type: 'vote_cast', data: voteData(v, action.choice, { player: p, round: v.round, ...(first ? {} : { changed: true }) }) });
        if (first) { log(s, `VOTE SEALED // ${nameOf(p)}`); beep(s, 700, 0.06, 'sine'); }
        if (s.players.every((x) => s.vote!.cast[x])) resolveVote(s, sec, ctx, tel);
        reply = { myVote: action.choice };
        break;
      }
      case 'toFormatVote': {
        need(); phase('vote');
        const v = s.vote!;
        if (v.kind !== 'cube' || v.phase !== 'done' || !s.cube) refuse('CUBE_NOT_DECIDED');
        const opts = FORMATS.filter((f) => f.available && formatValidFor(f.id, s.players.length)).map((f) => f.id);
        if (opts.length === 1) {
          s.vote = { kind: 'format', round: 1, options: opts, cast: {}, phase: 'done', tied: [], winner: opts[0], by: 'only', until: 0 };
          s.format = opts[0];
          tel.push({ type: 'vote_resolved', data: { election: 'format', format: opts[0], by: 'only', round: 1 } });
          announce(s, `CUBE LOCKED // ${s.cube}. PROTOCOL: ${formatName(opts[0])}.`, ctx.now);
          log(s, `ONLY ONE PROTOCOL OPERATIONAL: ${formatName(opts[0])}`);
        } else {
          s.vote = openVote('format', 1, opts);
          announce(s, `CUBE LOCKED // ${s.cube}. CHOOSE YOUR PROTOCOL.`, ctx.now);
          log(s, 'FORMAT ELECTION OPEN.');
        }
        beep(s, 330, 0.4, 'triangle');
        break;
      }
      case 'toSeating': {
        need(); phase('vote');
        const v = s.vote!;
        if (v.kind !== 'format' || v.phase !== 'done' || !s.format || !s.cube) refuse('FORMAT_NOT_DECIDED');
        s.seats = shuffle(s.players, ctx.rng);
        s.phase = 'seating';
        tel.push({ type: 'seating_assigned', data: { seats: s.seats.join('|'), format: s.format as FormatId, cube: s.cube } });
        log(s, 'ASSIGNING NODES... SEATING IS FINAL.');
        beep(s, 330, 0.3, 'triangle');
        break;
      }
      case 'beginDraft': {
        need(); phase('seating');
        const pos = { pack: 1, pick: 1 };
        s.draft = newPick(pos, Math.max(ctx.now + OVERLAY_MS, afterVoice(s, ctx.now, DRAFT_INTRO_MS)));
        s.phase = 'draft';
        announce(s, 'DRAFT SEQUENCE INITIATED.', ctx.now);
        log(s, `PACK 1 OPENED. TRANSFER DIRECTION ${dirLabel(1)}`);
        tel.push({ type: 'pick_started', data: { pack: 1, pick: 1, cards: cardsLeft(pos) } });
        beep(s, 262, 0.5, 'sawtooth');
        break;
      }
      case 'confirmPick': { const p = need(); phase('draft'); samePick(s, action.pick); confirmFor(s, p, ctx, tel, false); break; }
      case 'retract': {
        const p = need(); phase('draft'); samePick(s, action.pick);
        const d = s.draft!;
        if (!d.confirmed[p]) refuse('NOT_CONFIRMED');
        if (d.transferUntil) refuse('TRANSFER_IN_PROGRESS');
        s.draft = { ...d, confirmed: { ...d.confirmed, [p]: false } };
        tel.push({ type: 'pick_retracted', data: { player: p, pack: d.pos.pack, pick: d.pos.pick } });
        log(s, `${nameOf(p)} — TRANSMISSION RETRACTED`);
        break;
      }
      case 'matchStart': {
        const p = need(); const ref = findMatch(s, action.id), m = ref.m;
        if (!inMatch(m, p) && p !== s.host) refuse('NOT_YOUR_MATCH');
        if (m.status !== 'ready') refuse('MATCH_NOT_READY');
        let table: number | undefined;
        if (!('key' in m) && s.league && rolling(s.league)) {
          if (!canStart(s.league, m as Match, s.away)) refuse('PLAYERS_BUSY');
          table = freeTable(s.league, m as Match); ref.label = `T${table}`;
        }
        saveMatch(s, ref, { ...m, ...(table ? { table } : {}), status: 'in_progress', startedAt: ctx.now, games: [], gameStartedAt: ctx.now, conf: {} } as AnyMatch, ctx, tel,
          `${ref.label} // ${nameOf(m.a)} VS ${nameOf(m.b)} — GAME 1 RUNNING`);
        tel.push({ type: 'match_started', data: { match: ref.id, player: p } });
        tel.push({ type: 'game_started', data: { match: ref.id, game: 1 } });
        beep(s, 494, 0.15, 'triangle');
        break;
      }
      case 'gameEnd': {
        // either player (or the operator) closes the current game naming who lost it.
        const p = need(); const ref = findMatch(s, action.id), m = ref.m;
        if (!inMatch(m, p) && p !== s.host) refuse('NOT_YOUR_MATCH');
        if (m.status !== 'in_progress') refuse('MATCH_NOT_RUNNING');
        if (!inMatch(m, action.loser)) refuse('INVALID_PLAYER');
        const n = gameNo(m);
        if (action.game !== undefined && action.game !== n) refuse('STALE_GAME');
        const winner = action.loser === m.a ? m.b : m.a;
        const gl = ctx.life && ctx.life.id === ref.id && ctx.life.game === n ? ctx.life : null;
        const lossSide = action.loser === m.a ? 0 : 1;
        const by: GameRec['by'] = gl && gl.life[lossSide] <= 0 ? 'life' : 'concede';
        const rec: GameRec = { n, winner, by, startedAt: m.gameStartedAt ?? m.startedAt ?? ctx.now, endedAt: ctx.now, ...(gl ? { life: gl.life, curve: gl.curve } : {}) };
        const games = [...(m.games ?? []), rec];
        const next = { ...m, games, manual: false } as AnyMatch;
        const w = wins(next);
        tel.push({ type: 'game_ended', data: { match: ref.id, game: n, winner, by, lifeA: gl?.life[0] ?? null, lifeB: gl?.life[1] ?? null, ms: rec.endedAt - rec.startedAt, player: p } });
        if (isOver(next, ref.bestOf)) {
          saveMatch(s, ref, { ...next, status: 'awaiting_confirmation', score: w, reportedAt: ctx.now, reportedBy: p, conf: {} } as AnyMatch, ctx, tel,
            `${ref.label} // GAME ${n} → ${nameOf(winner)} · FINAL ${w.a}–${w.b} — AWAITING CONFIRMATION`);
          tel.push({ type: 'match_reported', data: { match: ref.id, a: w.a, b: w.b, player: p, by: 'games' } });
        } else {
          saveMatch(s, ref, { ...next, gameStartedAt: ctx.now } as AnyMatch, ctx, tel,
            `${ref.label} // GAME ${n} → ${nameOf(winner)}${by === 'concede' ? ' (CONCEDED)' : ''} · ${w.a}–${w.b}${n === 2 && ref.bestOf === 3 ? ' · GAME 3 // SUDDEN DEATH' : ''}`);
          tel.push({ type: 'game_started', data: { match: ref.id, game: n + 1 } });
        }
        beep(s, by === 'life' ? 300 : 440, 0.25, 'sawtooth');
        break;
      }
      case 'gameUndo': {
        const p = need(); const ref = findMatch(s, action.id), m = ref.m;
        if (!inMatch(m, p) && p !== s.host) refuse('NOT_YOUR_MATCH');
        if (m.status !== 'in_progress' && m.status !== 'awaiting_confirmation') refuse('MATCH_NOT_RUNNING');
        const games = m.games ?? [];
        if (!games.length) refuse('NO_GAME_TO_UNDO');
        const last = games[games.length - 1];
        saveMatch(s, ref, { ...m, status: 'in_progress', games: games.slice(0, -1), score: undefined, conf: {}, reportedBy: undefined, gameStartedAt: last.startedAt, manual: false } as AnyMatch, ctx, tel,
          `${ref.label} // GAME ${last.n} UNDONE — PLAY CONTINUES`);
        tel.push({ type: 'game_undone', data: { match: ref.id, game: last.n, player: p } });
        beep(s, 200, 0.3, 'sawtooth');
        break;
      }
      case 'matchReport': {
        // manual fallback: the final score typed in; one confirmation tap still follows
        const p = need(); const ref = findMatch(s, action.id), m = ref.m;
        if (!inMatch(m, p) && p !== s.host) refuse('NOT_YOUR_MATCH');
        if (m.status !== 'in_progress') refuse('MATCH_NOT_RUNNING');
        if (!validManual(action.a, action.b, ref.bestOf)) refuse('INVALID_SCORE');
        saveMatch(s, ref, { ...m, status: 'awaiting_confirmation', score: { a: action.a, b: action.b }, manual: true, reportedAt: ctx.now, reportedBy: p, conf: {} } as AnyMatch, ctx, tel,
          `${ref.label} // OUTCOME LOGGED ${action.a}–${action.b} — AWAITING CONFIRMATION`);
        tel.push({ type: 'match_reported', data: { match: ref.id, a: action.a, b: action.b, player: p, by: 'manual' } });
        beep(s, 660, 0.1, 'sine');
        break;
      }
      case 'matchConfirm': {
        // one tap confirms for both players (one phone per table is enough)
        const p = need(); const ref = findMatch(s, action.id), m = ref.m;
        if (m.status !== 'awaiting_confirmation' || !m.score) refuse('NOTHING_TO_CONFIRM');
        if (!inMatch(m, p) && p !== s.host) refuse('NOT_YOUR_MATCH');
        tel.push({ type: 'match_confirmed', data: { match: ref.id, player: p } });
        finalize(s, ref, m, m.score!, ctx, tel, 'CONFIRMED');
        break;
      }
      case 'matchDispute': {
        // a player disagrees with the final result: back to play (the last game reopens, or the typed score is cleared)
        const p = need(); const ref = findMatch(s, action.id), m = ref.m;
        if (m.status !== 'awaiting_confirmation') refuse('NOTHING_TO_CONFIRM');
        if (!inMatch(m, p) && p !== s.host) refuse('NOT_YOUR_MATCH');
        const games = m.games ?? [];
        const reopen = !m.manual && games.length ? games.slice(0, -1) : games;
        const last = !m.manual && games.length ? games[games.length - 1] : null;
        saveMatch(s, ref, { ...m, status: 'in_progress', score: undefined, conf: {}, manual: false, reportedBy: undefined, games: reopen, gameStartedAt: last ? last.startedAt : m.gameStartedAt } as AnyMatch, ctx, tel,
          `${ref.label} // OUTCOME DISPUTED BY ${nameOf(p)} — ${last ? `GAME ${last.n} REOPENED` : 'REPORT AGAIN'}`);
        tel.push({ type: 'match_disputed', data: { match: ref.id, player: p } });
        beep(s, 200, 0.3, 'sawtooth');
        break;
      }
      case 'nextRound': {
        need(); phase('league');
        const L = s.league!;
        const cur = L.matches.filter((m) => m.round === L.round + 1);
        // rolling leagues: rounds move on by themselves (rollRounds); this only closes the league once all is played
        if (rolling(L) && (L.round < totalRounds(L) - 1 || !cur.every((m) => m.status === 'completed'))) break;
        if (!cur.every((m) => m.status === 'completed')) refuse('ROUND_IN_PROGRESS');
        if (L.round >= totalRounds(L) - 1) { if (L.kind === 'groups') lockGroups(s, ctx, tel); else lockTop(s, ctx, tel); break; }
        if (L.kind === 'swiss') {
          const r = L.round + 2, next = swissPair(s.players, L.matches, L.byes ?? {}, seededRng(`${s.id}:${s.createdAt}:swiss:${r}`));
          const schedule = [...L.schedule, next];
          s.league = { ...L, schedule, round: L.round + 1, matches: [...L.matches, ...roundMatches(schedule, L.round + 1)], byes: next.bye ? { ...(L.byes ?? {}), [String(r)]: next.bye } : L.byes };
          tel.push({ type: 'round_started', data: { round: r, bye: next.bye } });
          log(s, `SWISS ROUND ${r}/${totalRounds(L)} — PAIRED BY RECORD`);
          if (next.bye) log(s, `BYE // ${nameOf(next.bye)} — 2–0 WIN AWARDED`);
          beep(s, 494, 0.15, 'triangle');
          break;
        }
        s.league = { ...L, round: L.round + 1, matches: [...L.matches, ...roundMatches(L.schedule, L.round + 1)] };
        tel.push({ type: 'round_started', data: { round: L.round + 2 } });
        log(s, `${L.kind === 'groups' ? 'GROUP ' : ''}ROUND ${L.round + 2}/${L.schedule.length} — PAIRINGS LOCKED`);
        beep(s, 494, 0.15, 'triangle');
        break;
      }
      case 'hostKick': {
        host(); phase('lobby');
        const t = action.player;
        if (t === s.host || !s.players.includes(t)) refuse('INVALID_PLAYER');
        s.players = s.players.filter((x) => x !== t); delete sec.tokens[t];
        tel.push({ type: 'player_removed', data: { player: t } });
        log(s, `OPERATOR REMOVED ${nameOf(t)} FROM LOBBY`);
        break;
      }
      case 'hostRelease': {
        host();
        const t = action.player;
        if (!s.players.includes(t) || t === s.host) refuse('INVALID_PLAYER');
        sec.tokens[t] = null;
        tel.push({ type: 'identity_released', data: { player: t } });
        log(s, `IDENTITY ${nameOf(t)} RELEASED — ANY DEVICE MAY RECLAIM IT`);
        break;
      }
      case 'hostTransfer': {
        host();
        const t = action.player;
        if (!s.players.includes(t) || t === s.host || isBot(t)) refuse('INVALID_PLAYER');
        s.host = t; s.claim = null;
        tel.push({ type: 'operator_transferred', data: { player: t } });
        log(s, `OPERATOR ROLE TRANSFERRED TO ${nameOf(t)}`);
        break;
      }
      case 'hostForceConfirm': {
        host(); phase('draft');
        if (!s.players.includes(action.player)) refuse('INVALID_PLAYER');
        confirmFor(s, action.player, ctx, tel, true);
        break;
      }
      case 'hostSetMatch': {
        host(); phase('league');
        const L = s.league!;
        const m = L.matches.find((x) => x.id === action.id);
        if (!m) refuse('NO_SUCH_MATCH');
        if (!validScore(action.a, action.b)) refuse('INVALID_SCORE');
        putMatch(s, { ...m!, status: 'completed', score: { a: action.a, b: action.b }, reportedAt: m!.reportedAt ?? ctx.now, reportedBy: m!.reportedBy });
        tel.push({ type: 'match_corrected', data: { match: m!.id, a: action.a, b: action.b, previous: m!.score ? `${m!.score.a}-${m!.score.b}` : null } });
        log(s, `OPERATOR OVERRIDE — T${m!.table} R${m!.round} SET ${action.a}–${action.b}`);
        rollRounds(s, tel); // the correction may have closed the round (without this the league could never end)
        beep(s, 300, 0.2, 'sawtooth');
        break;
      }
      case 'hostSetKo': {
        host(); const m = koGet(s, action.key);
        if (m.status === 'completed') refuse('ALREADY_RESOLVED');
        let score: Score;
        if (action.winner !== undefined) {
          if (!inMatch(m, action.winner)) refuse('INVALID_WINNER');
          const w = wins(m);
          score = action.winner === m.a ? { a: 2, b: Math.min(1, w.b) } : { a: Math.min(1, w.a), b: 2 };
        } else {
          if (!validManual(action.a ?? -1, action.b ?? -1, 3)) refuse('INVALID_SCORE');
          score = { a: action.a!, b: action.b! };
        }
        tel.push({ type: 'ko_corrected', data: { match: m.key, a: score.a, b: score.b } });
        finalize(s, { m, bestOf: 3, id: m.key, label: koLabel(s, m.key) }, { ...m, reportedAt: m.reportedAt ?? ctx.now }, score, ctx, tel, 'OPERATOR OVERRIDE');
        break;
      }
      case 'hostReopenKo': { host(); reopenKo(s, sec, action.key, tel); break; }
      case 'hostSkipDraft': {
        // testing / rescue: jump the draft forward. Never moves on its own; always an operator decision.
        host(); phase('draft');
        const d = s.draft!, sc = action.scope;
        if (sc !== 'pick' && sc !== 'pack' && sc !== 'draft') refuse('BAD_REQUEST');
        tel.push({ type: 'draft_skipped', data: { scope: sc, pack: d.pos.pack, pick: d.pos.pick } });
        const all = Object.fromEntries(s.players.map((p) => [p, true]));
        if (sc === 'draft') {
          log(s, 'OPERATOR OVERRIDE \u2014 DRAFT SEQUENCE SKIPPED');
          tel.push({ type: 'draft_completed', data: { picks: totalPicks(), skipped: true } });
          s.draft = { ...d, confirmed: all, transferUntil: 0 };
          startDeckbuilding(s, ctx.now, tel);
        } else {
          if (d.transferUntil) refuse('TRANSFER_IN_PROGRESS');
          const pos = sc === 'pack' ? { pack: d.pos.pack, pick: D.cardsPerPack } : d.pos;
          s.draft = { ...newPick(pos, Math.min(ctx.now, d.startedAt)), confirmed: all, transferUntil: ctx.now + (sc === 'pack' ? 300 : TRANSFER_MS) };
          log(s, sc === 'pack' ? `OPERATOR OVERRIDE \u2014 PACK ${d.pos.pack} SKIPPED` : 'OPERATOR OVERRIDE \u2014 PICK SKIPPED');
        }
        beep(s, 300, 0.2, 'sawtooth');
        break;
      }
      case 'deckReady': {
        const p = need(); phase('deckbuilding');
        const dk = s.deck!, was = dk.ready[p] !== undefined;
        if (action.ready === was) break;
        const ready = { ...dk.ready };
        const at = Math.max(ctx.now, dk.startedAt); // ready while THE CUBE still speaks: counts as 00:00
        if (action.ready) ready[p] = at; else delete ready[p];
        s.deck = { ...dk, ready };
        tel.push({ type: action.ready ? 'deck_ready' : 'deck_unready', data: { player: p, ms: at - dk.startedAt } });
        log(s, action.ready ? `${nameOf(p)} \u2014 DECK LOCKED (${mmss(at - dk.startedAt)})` : `${nameOf(p)} \u2014 BACK TO BUILDING`);
        beep(s, action.ready ? 660 : 300, 0.1, 'sine');
        if (s.players.every((x) => ready[x] !== undefined)) endDeckbuilding(s, ctx.now, tel, false);
        break;
      }
      case 'hostStartPlay': {
        host(); phase('deckbuilding');
        endDeckbuilding(s, ctx.now, tel, true);
        break;
      }
      case 'hostLinkCentral': {
        host();
        const code = typeof action.code === 'string' ? action.code.toUpperCase().replace(/[^A-Z0-9]/g, '') : '';
        if (!CENTRAL_CODE.test(code)) refuse('BAD_CODE');
        const cur = s.centrals ?? [];
        if (cur.includes(code)) break;
        s.centrals = [...cur, code].slice(-3);
        tel.push({ type: 'central_linked', data: { code } });
        log(s, `CENTRAL ${code.slice(0, 3)}-${code.slice(3)} LINKED // BROADCAST ONLINE`);
        beep(s, 660, 0.2, 'triangle');
        break;
      }
      case 'hostUnlinkCentral': {
        host();
        s.centrals = (s.centrals ?? []).filter((c) => c !== action.code);
        tel.push({ type: 'central_unlinked', data: { code: action.code } });
        log(s, 'CENTRAL UNLINKED');
        break;
      }
      case 'hostAddBot': {
        host(); phase('lobby');
        if (s.players.length >= MAX_PLAYERS) refuse('PROTOCOL_FULL');
        const id = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `bot${n}`).find((b) => !s.players.includes(b));
        if (!id) refuse('PROTOCOL_FULL');
        s.players = [...s.players, id!];
        tel.push({ type: 'player_joined', data: { player: id, bot: true } });
        log(s, `SUBJECT ${N2(s.players.length)} // ${nameOf(id)} \u2014 SYNTHETIC SUBJECT INJECTED`);
        beep(s, 660, 0.06);
        if (s.players.length === MIN_PLAYERS) log(s, 'MINIMUM QUORUM REACHED. OPERATOR MAY INITIATE.');
        break;
      }
      case 'hostSetOfficial': {
        host();
        if (s.phase === 'cancelled') refuse('CANCELLED');
        if (typeof action.official !== 'boolean') refuse('BAD_REQUEST');
        if (!!s.official === action.official) break;
        s.official = action.official;
        tel.push({ type: 'official_set', data: { official: action.official } });
        log(s, action.official ? 'EDITION MARKED OFFICIAL // IT WILL BE REMEMBERED' : 'OFFICIAL MARK REMOVED // OFF THE RECORD');
        break;
      }
      case 'setAway': {
        const p = need(); phase('league', 'ko');
        if (typeof action.away !== 'boolean' || typeof action.player !== 'string' || !s.players.includes(action.player)) refuse('BAD_REQUEST');
        if (action.player !== p && p !== s.host) refuse('OPERATOR_ONLY');
        const cur = s.away ?? [];
        if (cur.includes(action.player) === action.away) break;
        s.away = action.away ? [...cur, action.player] : cur.filter((x) => x !== action.player);
        tel.push({ type: 'player_away', actor: p, data: { player: action.player, away: action.away } });
        log(s, `${nameOf(action.player)} — ${action.away ? 'AWAY FROM THE TABLES' : 'BACK AT THE TABLES'}`);
        break;
      }
      case 'takeOver': {
        const p = need();
        if (p === s.host || isBot(p)) refuse('INVALID_PLAYER');
        const c = s.claim && ctx.now - s.claim.at < CLAIM_MS && s.players.includes(s.claim.by) && s.claim.by !== s.host ? s.claim : null;
        if (!c) {
          s.claim = { by: p, at: ctx.now };
          tel.push({ type: 'takeover_requested', data: { player: p, operator: s.host } });
          log(s, `${nameOf(p)} ASKS FOR THE OPERATOR ROLE`);
          break;
        }
        if (c.by === p) {
          // nobody else can second it (only the operator and this player are human): allow it after a wait
          if (s.players.some((x) => x !== p && x !== s.host && !isBot(x))) refuse('NEEDS_ANOTHER_PLAYER');
          if (ctx.now - c.at < CLAIM_ALONE_MS) refuse('WAIT_BEFORE_TAKEOVER');
        }
        tel.push({ type: 'operator_transferred', data: { player: c.by, previous: s.host, secondedBy: p, takeover: true } });
        s.host = c.by; s.claim = null;
        log(s, `OPERATOR ROLE TAKEN OVER BY ${nameOf(c.by)}`);
        break;
      }
      case 'dropTakeOver': {
        const p = need();
        if (!s.claim) break;
        if (p !== s.host && p !== s.claim.by) refuse('OPERATOR_ONLY');
        s.claim = null;
        log(s, p === s.host ? `OPERATOR ${nameOf(p)} KEEPS THE ROLE` : `${nameOf(p)} WITHDRAWS THE REQUEST`);
        break;
      }
      case 'hostCancel': {
        host();
        if (s.phase === 'champion') refuse('ALREADY_RESOLVED');
        s.phase = 'cancelled';
        tel.push({ type: 'event_cancelled', data: { reason: 'operator' } });
        log(s, 'PROTOCOL TERMINATED BY OPERATOR.');
        beep(s, 150, 0.8, 'sawtooth');
        break;
      }
      default: refuse('UNKNOWN_ACTION');
    }
    recordResults(state.ko, s, sec);
    if (action.type !== 'hostReopenKo') botsAct(s, sec, ctx, tel); // bots would confirm the re-opened result again
  } catch (e) {
    if (e instanceof Refuse) return { ok: false, error: e.message };
    throw e;
  }
  for (const t of tel) if (t.actor === undefined) t.actor = me;
  const changed = JSON.stringify(s) + JSON.stringify(sec) !== before;
  return { ok: true, state: s, secret: sec, tel, changed, reply };
}

export const isActivePhase = (p: Phase) => p !== 'champion' && p !== 'cancelled';
export { pickIndex, totalPicks, cardsLeft };
