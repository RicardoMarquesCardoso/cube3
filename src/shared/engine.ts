// CUBE³ shared event engine.
// Pure: no React, no network, no clock, no Math.random — `now` and `rng` are injected.
// The server runs `apply` to validate and commit every intention; clients run `advance`
// on the last committed state to display time-based transitions before they are committed.
import { DEFAULT_DRAFT as D, Pos, cardsLeft, pickDurationMs, pickIndex, nextPosition, totalPicks, dirLabel } from '../domain/draft';
import { Match, Round, roundRobin, standings } from '../domain/league';
import { KoKey, KoMatch, Playoff, reportKo, resolveGame3, finalFrom, playoffRound, playoffAdvance, bracketFor } from '../domain/knockout';
import { tally, resolveRound } from '../domain/vote';
import { FORMATS, CUBES, formatValidFor, formatName, cutSize, validN, MAX_PLAYERS, MIN_PLAYERS, FormatId } from '../domain/event';
import { isProfile, isBot, nameOf } from '../domain/profiles';

export const OVERLAY_MS = 1900;
export const TRANSFER_MS = 1700;
export const REVEAL_MS = 3200;
export const DECIDE_MS = 3400;
export const STALE_MS = 12 * 3600 * 1000;

export type Phase = 'lobby' | 'vote' | 'seating' | 'draft' | 'league' | 'ko' | 'champion' | 'cancelled';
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
export interface LeagueState { schedule: Round[]; round: number; matches: Match[] }
export interface KoState {
  sf1?: KoMatch | null; sf2?: KoMatch | null; final: KoMatch | null;
  /** tiebreak playoff when a shared place crosses the cut */ po?: Playoff; tb?: Record<string, KoMatch>;
}
export interface EventState {
  v: 1; id: string; code: string; createdAt: number; phase: Phase; host: string; players: string[];
  cube: string | null; format: string | null; vote: VoteState | null; seats: string[];
  draft: DraftState | null; league: LeagueState | null; ko: KoState | null; champion: string | null;
  log: string[]; fx: Fx[]; fxSeq: number; announce: Announce | null;
}
/** Never sent to clients: device-token hashes and sealed ballots. */
export interface Secret { tokens: Record<string, string | null>; ballots: Record<string, Record<string, string>> }
export interface Tel { type: string; actor?: string | null; data: Record<string, unknown> }

export type Action =
  | { type: 'join'; player: string; tokenHash: string }
  | { type: 'leave' } | { type: 'tick' } | { type: 'whoami' }
  | { type: 'startVote' } | { type: 'castVote'; choice: string } | { type: 'toFormatVote' }
  | { type: 'toSeating' } | { type: 'beginDraft' } | { type: 'confirmPick' } | { type: 'retract' }
  | { type: 'matchStart'; id: string } | { type: 'matchReport'; id: string; a: number; b: number }
  | { type: 'matchConfirm'; id: string } | { type: 'matchDispute'; id: string } | { type: 'nextRound' }
  | { type: 'koStart'; key: KoKey } | { type: 'koReport'; key: KoKey; a: number; b: number }
  | { type: 'koGame3'; key: KoKey; winner: string } | { type: 'koConfirm'; key: KoKey } | { type: 'koDispute'; key: KoKey }
  | { type: 'hostKick'; player: string } | { type: 'hostRelease'; player: string } | { type: 'hostTransfer'; player: string }
  | { type: 'hostForceConfirm'; player: string } | { type: 'hostSetMatch'; id: string; a: number; b: number }
  | { type: 'hostSetKo'; key: KoKey; a?: number; b?: number; winner?: string } | { type: 'hostCancel' }
  | { type: 'hostSkipDraft'; scope: 'pick' | 'pack' | 'draft' } | { type: 'hostAddBot' };

export const ACTION_TYPES = [
  'join', 'leave', 'tick', 'whoami', 'startVote', 'castVote', 'toFormatVote', 'toSeating', 'beginDraft', 'confirmPick', 'retract',
  'matchStart', 'matchReport', 'matchConfirm', 'matchDispute', 'nextRound', 'koStart', 'koReport', 'koGame3', 'koConfirm', 'koDispute',
  'hostKick', 'hostRelease', 'hostTransfer', 'hostForceConfirm', 'hostSetMatch', 'hostSetKo', 'hostCancel', 'hostSkipDraft', 'hostAddBot',
] as const;

export interface Ctx { now: number; rng: () => number; actor: string | null }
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
function newPick(pos: Pos, startAt: number): DraftState {
  const durationMs = pickDurationMs(pos);
  return { pos, confirmed: {}, startedAt: startAt, deadline: startAt + durationMs, durationMs, transferUntil: 0, alarmed: false };
}
function openVote(kind: 'cube' | 'format', round: number, options: string[]): VoteState {
  return { kind, round, options, cast: {}, phase: 'open', tied: [], until: 0 };
}
function setChoice(s: EventState, v: VoteState, id: string) { if (v.kind === 'cube') s.cube = id; else s.format = id; }

function startLeague(s: EventState, now: number, tel: Tel[]) {
  const schedule = roundRobin(s.players);
  s.league = { schedule, round: 0, matches: roundMatches(schedule, 0) };
  s.phase = 'league';
  announce(s, 'TOURNAMENT PROTOCOL ACTIVE.', now);
  log(s, `LEAGUE ROUND 1/${schedule.length} — PAIRINGS LOCKED`);
  tel.push({ type: 'round_started', data: { round: 1 } });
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
            startLeague(s, d.transferUntil, tel);
          } else if (next.pick === 1) {
            s.draft = newPick(next, d.transferUntil + OVERLAY_MS);
            announce(s, `PACK ${next.pack} // PASS ${dirLabel(next.pack)}`, d.transferUntil);
            log(s, `PACK ${next.pack} OPENED. TRANSFER DIRECTION ${dirLabel(next.pack)}`);
            tel.push({ type: 'pick_started', data: { pack: next.pack, pick: next.pick, cards: cardsLeft(next) } });
          } else {
            s.draft = newPick(next, d.transferUntil);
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

// ───────── league & knockout ─────────
function currentMatch(s: EventState, id: string): Match {
  const L = s.league; if (!L || s.phase !== 'league') refuse('NOT_IN_LEAGUE');
  const m = L!.matches.find((x) => x.id === id);
  if (!m || m.round !== L!.round + 1) refuse('NO_SUCH_MATCH');
  return m!;
}
function putMatch(s: EventState, m: Match) { s.league = { ...s.league!, matches: s.league!.matches.map((x) => (x.id === m.id ? m : x)) }; }
const inMatch = (m: { a: string; b: string }, p: string | null) => p === m.a || p === m.b;

function lockTop(s: EventState, ctx: Ctx, tel: Tel[]) {
  const rows = standings(s.players, s.league!.matches, nameOf);
  const cut = cutSize(s.players.length);
  s.phase = 'ko';
  beep(s, 196, 0.6, 'sawtooth');
  if (rows[cut] && rows[cut].rank === rows[cut - 1].rank) {
    const seed = rows[cut - 1].rank;
    const tied = rows.filter((r) => r.rank === seed).map((r) => r.id), above = rows.filter((r) => r.rank < seed).map((r) => r.id);
    const r = playoffRound({ cut, seed, above, alive: tied, spots: cut - above.length, round: 0, keys: [], cur: [], byes: [] }, ctx.rng);
    s.ko = { final: null, po: r.po, tb: Object.fromEntries(r.matches.map((m) => [m.key, m])) };
    tel.push({ type: 'league_completed', data: { top: above.join('|'), tiebreak: tied.join('|'), spots: r.po.spots } });
    announce(s, 'SHARED POSITION AT THE CUT. TIEBREAK REQUIRED.', ctx.now);
    log(s, `TIEBREAK // ${tied.map(nameOf).join(' \u00B7 ')}`);
    log(s, `${tied.length} SUBJECTS FOR ${r.po.spots} SLOT${r.po.spots > 1 ? 'S' : ''}. THE CUBE HAS PAIRED THEM.`);
    return;
  }
  const order = rows.map((x) => x.id);
  tel.push({ type: 'league_completed', data: { top: order.slice(0, cut).join('|') } });
  s.ko = bracketFor(order, cut);
  announce(s, cut === 2 ? 'TOP 2 LOCKED. ONE PLAYER WILL REMAIN.' : 'TOP 4 LOCKED. ONE PLAYER WILL REMAIN.', ctx.now);
  log(s, cut === 2 ? 'LEAGUE RESOLVED. FINAL PROTOCOL ENGAGED.' : 'LEAGUE RESOLVED. ELIMINATION PROTOCOL ENGAGED.');
}
const KO_KEY = /^(sf1|sf2|final|po\d{1,2}_\d{1,2})$/;
function koGet(s: EventState, key: KoKey): KoMatch {
  if (s.phase !== 'ko' || !s.ko) refuse('NOT_IN_ELIMINATION');
  if (typeof key !== 'string' || !KO_KEY.test(key)) refuse('NO_SUCH_MATCH');
  const k = s.ko!;
  const m = key.startsWith('po') ? k.tb?.[key] : (k as unknown as Record<string, KoMatch | null | undefined>)[key];
  if (!m) refuse('NO_SUCH_MATCH');
  return m!;
}
function koPut(s: EventState, m: KoMatch, ctx: Ctx, tel: Tel[], line: string) {
  let ko: KoState = m.key.startsWith('po') ? { ...s.ko!, tb: { ...s.ko!.tb, [m.key]: m } } : { ...s.ko!, [m.key]: m };
  log(s, line);
  if (ko.po && !ko.po.done && m.key.startsWith('po')) {
    const r = playoffAdvance(ko.po, ko.tb ?? {}, ctx.rng);
    ko = { ...ko, po: r.po, tb: { ...ko.tb, ...Object.fromEntries(r.newMatches.map((x) => [x.key, x])) }, ...(r.bracket ?? {}) };
    if (r.msg) log(s, r.msg);
    if (r.bracket) tel.push({ type: 'tiebreak_resolved', data: { qualified: r.po.alive.join('|') } });
  }
  s.ko = ko;
  if (!ko.final && ko.sf1 && ko.sf2) {
    const f = finalFrom(ko.sf1, ko.sf2);
    if (f) { s.ko = { ...ko, final: f }; log(s, `FINAL CONFIGURED: ${nameOf(f.a)} VS ${nameOf(f.b)}`); }
  } else if (ko.final && ko.final.status === 'completed') {
    s.champion = ko.final.winner!;
    s.phase = 'champion';
    tel.push({ type: 'event_completed', data: { champion: s.champion } });
    announce(s, 'THE CUBE HAS CHOSEN ITS CHAMPION.', ctx.now, 2600);
    log(s, 'SYSTEM STABILIZING. INTEGRITY RESTORED.');
    beep(s, 392, 0.9, 'sine');
  }
}
/** Applies a counter-signed (or operator-imposed) knockout outcome. */
function koApply(s: EventState, m: KoMatch, p: NonNullable<KoMatch['pending']>, ctx: Ctx, tel: Tel[]) {
  const base: KoMatch = { ...m, pending: undefined, reportedBy: undefined, resumeTo: undefined };
  if (p.kind === 'score') {
    const r = reportKo(base, p.a, p.b);
    if (r.status === 'game3') { koPut(s, r, ctx, tel, 'DEADLOCK 1–1. GAME 3 REQUIRED.'); beep(s, 220, 0.4, 'sawtooth'); return; }
    koPut(s, r, ctx, tel, `SUBJECT ${nameOf(r.winner === r.a ? r.b : r.a)} — DECOMMISSIONED`);
  } else {
    const r = resolveGame3(base, p.winner);
    koPut(s, r, ctx, tel, `SUDDEN DEATH RESOLVED. ${nameOf(p.winner === r.a ? r.b : r.a)} — DECOMMISSIONED`);
  }
}

// ───────── test bots ─────────
// Bots vote at once, confirm picks as soon as a pick starts (in advanceMut), counter-sign results
// reported against them, and play bot-vs-bot matches by themselves (random 2–0 / 1–1 / 0–2).
function randScore(rng: () => number): [number, number] { const r = rng(); return r < 0.4 ? [2, 0] : r < 0.6 ? [1, 1] : [0, 2]; }
function botsAct(s: EventState, sec: Secret, ctx: Ctx, tel: Tel[]) {
  if (!s.players.some(isBot)) return;
  for (let guard = 0; guard < 20; guard++) {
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
    if (s.phase === 'league' && s.league) {
      const L = s.league;
      for (const m of L.matches.filter((x) => x.round === L.round + 1)) {
        if (m.status === 'ready' && isBot(m.a) && isBot(m.b)) {
          const [a, b] = randScore(ctx.rng);
          putMatch(s, { ...m, status: 'completed', startedAt: ctx.now, reportedAt: ctx.now, score: { a, b }, reportedBy: m.a });
          tel.push({ type: 'match_confirmed', actor: m.a, data: { match: m.id, a, b, bot: true } });
          log(s, `T${m.table} // ${nameOf(m.a)} ${a}\u2013${b} ${nameOf(m.b)} \u2014 SIMULATED`);
          changed = true;
        } else if (m.status === 'awaiting_confirmation' && m.reportedBy) {
          const opp = m.reportedBy === m.a ? m.b : m.a;
          if (isBot(opp)) {
            putMatch(s, { ...m, status: 'completed' });
            tel.push({ type: 'match_confirmed', actor: opp, data: { match: m.id, player: opp, bot: true } });
            log(s, `T${m.table} // ${nameOf(m.a)} ${m.score!.a}\u2013${m.score!.b} ${nameOf(m.b)} \u2014 COUNTER-SIGNED`);
            changed = true;
          }
        }
      }
    }
    if (s.phase === 'ko' && s.ko) {
      const all = [...Object.values(s.ko.tb ?? {}), s.ko.sf1, s.ko.sf2, s.ko.final].filter(Boolean) as KoMatch[];
      for (const m of all) {
        if (s.phase !== 'ko') break;
        if (m.status !== 'completed' && m.status !== 'awaiting_confirmation' && isBot(m.a) && isBot(m.b)) {
          const w = ctx.rng() < 0.5 ? m.a : m.b;
          tel.push({ type: 'ko_confirmed', actor: w, data: { match: m.key, winner: w, bot: true } });
          koApply(s, { ...m, status: 'in_progress', startedAt: m.startedAt ?? ctx.now }, { kind: 'score', a: w === m.a ? 2 : 0, b: w === m.b ? 2 : 0 }, ctx, tel);
          changed = true; break;
        }
        if (m.status === 'awaiting_confirmation' && m.pending && m.reportedBy) {
          const opp = m.reportedBy === m.a ? m.b : m.a;
          if (isBot(opp)) {
            tel.push({ type: 'ko_confirmed', actor: opp, data: { match: m.key, player: opp, bot: true, ...m.pending } });
            koApply(s, m, m.pending, ctx, tel);
            changed = true; break;
          }
        }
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
  const host = () => { if (!me || me !== s.host) refuse('OPERATOR_ONLY'); return me!; };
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
        s.draft = newPick(pos, ctx.now + OVERLAY_MS);
        s.phase = 'draft';
        announce(s, 'DRAFT SEQUENCE INITIATED.', ctx.now);
        log(s, `PACK 1 OPENED. TRANSFER DIRECTION ${dirLabel(1)}`);
        tel.push({ type: 'pick_started', data: { pack: 1, pick: 1, cards: cardsLeft(pos) } });
        beep(s, 262, 0.5, 'sawtooth');
        break;
      }
      case 'confirmPick': { const p = need(); phase('draft'); confirmFor(s, p, ctx, tel, false); break; }
      case 'retract': {
        const p = need(); phase('draft');
        const d = s.draft!;
        if (!d.confirmed[p]) refuse('NOT_CONFIRMED');
        if (d.transferUntil) refuse('TRANSFER_IN_PROGRESS');
        s.draft = { ...d, confirmed: { ...d.confirmed, [p]: false } };
        tel.push({ type: 'pick_retracted', data: { player: p, pack: d.pos.pack, pick: d.pos.pick } });
        log(s, `${nameOf(p)} — TRANSMISSION RETRACTED`);
        break;
      }
      case 'matchStart': {
        const p = need(); const m = currentMatch(s, action.id);
        if (!inMatch(m, p) && p !== s.host) refuse('NOT_YOUR_MATCH');
        if (m.status !== 'ready') refuse('MATCH_NOT_READY');
        putMatch(s, { ...m, status: 'in_progress', startedAt: ctx.now });
        tel.push({ type: 'match_started', data: { match: m.id, player: p } });
        log(s, `T${m.table} // ${nameOf(m.a)} VS ${nameOf(m.b)} — MATCH CLOCK RUNNING`);
        beep(s, 494, 0.15, 'triangle');
        break;
      }
      case 'matchReport': {
        const p = need(); const m = currentMatch(s, action.id);
        if (!inMatch(m, p)) refuse('NOT_YOUR_MATCH');
        if (m.status !== 'in_progress') refuse('MATCH_NOT_RUNNING');
        if (!validScore(action.a, action.b)) refuse('INVALID_SCORE');
        putMatch(s, { ...m, status: 'awaiting_confirmation', score: { a: action.a, b: action.b }, reportedAt: ctx.now, reportedBy: p });
        tel.push({ type: 'match_reported', data: { match: m.id, a: action.a, b: action.b, player: p } });
        log(s, `T${m.table} // OUTCOME LOGGED ${action.a}–${action.b} — AWAITING COUNTER-SIGNATURE`);
        beep(s, 660, 0.1, 'sine');
        break;
      }
      case 'matchConfirm': {
        const p = need(); const m = currentMatch(s, action.id);
        if (m.status !== 'awaiting_confirmation') refuse('NOTHING_TO_CONFIRM');
        if (!inMatch(m, p) || p === m.reportedBy) refuse('OPPONENT_MUST_CONFIRM');
        putMatch(s, { ...m, status: 'completed' });
        tel.push({ type: 'match_confirmed', data: { match: m.id, player: p } });
        log(s, `T${m.table} // ${nameOf(m.a)} ${m.score!.a}–${m.score!.b} ${nameOf(m.b)} — COUNTER-SIGNED`);
        beep(s, 523, 0.15, 'triangle');
        break;
      }
      case 'matchDispute': {
        const p = need(); const m = currentMatch(s, action.id);
        if (m.status !== 'awaiting_confirmation') refuse('NOTHING_TO_CONFIRM');
        if (!inMatch(m, p)) refuse('NOT_YOUR_MATCH');
        putMatch(s, { ...m, status: 'in_progress', score: undefined, reportedAt: undefined, reportedBy: undefined });
        tel.push({ type: 'match_disputed', data: { match: m.id, player: p } });
        log(s, `T${m.table} // OUTCOME ${p === m.reportedBy ? 'WITHDRAWN' : 'DISPUTED'} — REPORT AGAIN`);
        beep(s, 200, 0.3, 'sawtooth');
        break;
      }
      case 'nextRound': {
        need(); phase('league');
        const L = s.league!;
        const cur = L.matches.filter((m) => m.round === L.round + 1);
        if (!cur.every((m) => m.status === 'completed')) refuse('ROUND_IN_PROGRESS');
        if (L.round >= L.schedule.length - 1) { lockTop(s, ctx, tel); break; }
        s.league = { ...L, round: L.round + 1, matches: [...L.matches, ...roundMatches(L.schedule, L.round + 1)] };
        tel.push({ type: 'round_started', data: { round: L.round + 2 } });
        log(s, `ROUND ${L.round + 2}/${L.schedule.length} — PAIRINGS LOCKED`);
        beep(s, 494, 0.15, 'triangle');
        break;
      }
      case 'koStart': {
        const p = need(); const m = koGet(s, action.key);
        if (!inMatch(m, p) && p !== s.host) refuse('NOT_YOUR_MATCH');
        if (m.status !== 'ready') refuse('MATCH_NOT_READY');
        koPut(s, { ...m, status: 'in_progress', startedAt: ctx.now }, ctx, tel, `${nameOf(m.a)} VS ${nameOf(m.b)} — MATCH CLOCK RUNNING.`);
        tel.push({ type: 'ko_started', data: { match: m.key, player: p } });
        beep(s, 494, 0.15, 'triangle');
        break;
      }
      case 'koReport': case 'koGame3': {
        const p = need(); const m = koGet(s, action.key);
        if (!inMatch(m, p)) refuse('NOT_YOUR_MATCH');
        let pending: NonNullable<KoMatch['pending']>;
        if (action.type === 'koReport') {
          if (m.status !== 'in_progress') refuse('MATCH_NOT_RUNNING');
          if (!validScore(action.a, action.b)) refuse('INVALID_SCORE');
          pending = { kind: 'score', a: action.a, b: action.b };
        } else {
          if (m.status !== 'game3') refuse('NO_GAME_3');
          if (!inMatch(m, action.winner)) refuse('INVALID_WINNER');
          pending = { kind: 'g3', winner: action.winner };
        }
        koPut(s, { ...m, status: 'awaiting_confirmation', pending, reportedBy: p, resumeTo: m.status as 'in_progress' | 'game3' }, ctx, tel,
          pending.kind === 'score' ? `OUTCOME LOGGED ${pending.a}–${pending.b} — AWAITING COUNTER-SIGNATURE` : `GAME 3: ${nameOf(pending.winner)} CLAIMS VICTORY — AWAITING COUNTER-SIGNATURE`);
        tel.push({ type: 'ko_reported', data: { match: m.key, player: p, ...pending } });
        beep(s, 660, 0.1, 'sine');
        break;
      }
      case 'koConfirm': {
        const p = need(); const m = koGet(s, action.key);
        if (m.status !== 'awaiting_confirmation' || !m.pending) refuse('NOTHING_TO_CONFIRM');
        if (!inMatch(m, p) || p === m.reportedBy) refuse('OPPONENT_MUST_CONFIRM');
        tel.push({ type: 'ko_confirmed', data: { match: m.key, player: p, ...m.pending } });
        koApply(s, m, m.pending!, ctx, tel);
        break;
      }
      case 'koDispute': {
        const p = need(); const m = koGet(s, action.key);
        if (m.status !== 'awaiting_confirmation') refuse('NOTHING_TO_CONFIRM');
        if (!inMatch(m, p)) refuse('NOT_YOUR_MATCH');
        koPut(s, { ...m, status: m.resumeTo ?? 'in_progress', pending: undefined, reportedBy: undefined, resumeTo: undefined }, ctx, tel,
          `OUTCOME ${p === m.reportedBy ? 'WITHDRAWN' : 'DISPUTED'} — REPORT AGAIN`);
        tel.push({ type: 'ko_disputed', data: { match: m.key, player: p } });
        beep(s, 200, 0.3, 'sawtooth');
        break;
      }
      // ───── operator powers ─────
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
        s.host = t;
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
        beep(s, 300, 0.2, 'sawtooth');
        break;
      }
      case 'hostSetKo': {
        host(); const m = koGet(s, action.key);
        if (m.status === 'completed') refuse('ALREADY_RESOLVED');
        let pending: NonNullable<KoMatch['pending']>;
        if (action.winner !== undefined) {
          if (!inMatch(m, action.winner)) refuse('INVALID_WINNER');
          pending = (m.status === 'game3' || m.resumeTo === 'game3') ? { kind: 'g3', winner: action.winner } : { kind: 'score', a: action.winner === m.a ? 2 : 0, b: action.winner === m.b ? 2 : 0 };
        } else {
          if (!validScore(action.a ?? -1, action.b ?? -1)) refuse('INVALID_SCORE');
          pending = { kind: 'score', a: action.a!, b: action.b! };
        }
        tel.push({ type: 'ko_corrected', data: { match: m.key, ...pending } });
        log(s, 'OPERATOR OVERRIDE — ELIMINATION OUTCOME IMPOSED');
        koApply(s, { ...m, status: m.status === 'awaiting_confirmation' ? (m.resumeTo ?? 'in_progress') : m.status }, pending, ctx, tel);
        break;
      }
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
          startLeague(s, ctx.now, tel);
        } else {
          if (d.transferUntil) refuse('TRANSFER_IN_PROGRESS');
          const pos = sc === 'pack' ? { pack: d.pos.pack, pick: D.cardsPerPack } : d.pos;
          s.draft = { ...newPick(pos, Math.min(ctx.now, d.startedAt)), confirmed: all, transferUntil: ctx.now + (sc === 'pack' ? 300 : TRANSFER_MS) };
          log(s, sc === 'pack' ? `OPERATOR OVERRIDE \u2014 PACK ${d.pos.pack} SKIPPED` : 'OPERATOR OVERRIDE \u2014 PICK SKIPPED');
        }
        beep(s, 300, 0.2, 'sawtooth');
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
    botsAct(s, sec, ctx, tel);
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
