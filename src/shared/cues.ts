// Sound cues of the TV (owner, 09/12): what happens in the event that deserves a sound, as pure functions of the state,
// like the narrator's cues and the TV moments. Nothing here plays anything: src/ui/useSfx.ts feeds these cues to the
// synth (src/ui/sfx.ts). Rules: only committed facts (a champion only once the final is confirmed), each cue keyed so
// it sounds once, nothing from the backlog when the TV links mid-event, and the voice of THE CURATOR always wins
// (see `decide`).
import type { EventState, DraftState } from './engine';
import { koAll, koLoserOut, isLastMatch } from './engine';
import { isBot } from '../domain/profiles';
import { critAtMs, warnAtMs } from '../domain/draft';

export type CueKind = 'pick_in' | 'transfer' | 'go' | 'tick' | 'overtime' | 'game' | 'match' | 'sudden' | 'out' | 'champion';
export interface Cue {
  key: string; kind: CueKind;
  /** pick_in: how many inputs are in (the pitch climbs with each one) */ n?: number;
  /** game: how it ended */ by?: 'life' | 'concede';
  /** tick: 0..1, how tense the pick is */ level?: number;
  /** champion: who */ who?: string;
}

// ───────── events: what changed between two committed states ─────────
type Pm = { status: string; games?: { by?: string }[] };
export function eventCues(prev: EventState | null, next: EventState): Cue[] {
  if (!prev || prev.id !== next.id) return []; // the first state seen only sets the baseline: never the backlog
  const out: Cue[] = [];

  // draft: inputs and the transfer (same pick only; a skipped state is not guessed at)
  const pd = prev.draft, nd = next.draft;
  if (prev.phase === 'draft' && next.phase === 'draft' && pd && nd && pd.pos.pack === nd.pos.pack && pd.pos.pick === nd.pos.pick) {
    const tag = `${nd.pos.pack}.${nd.pos.pick}`;
    const count = (d: DraftState) => next.players.filter((p) => d.confirmed[p]).length;
    const fresh = next.players.filter((p) => nd.confirmed[p] && !pd.confirmed[p] && !isBot(p));
    let n = count(pd);
    for (const p of fresh) { n += 1; out.push({ key: `pi:${tag}:${p}`, kind: 'pick_in', n }); }
    if (!pd.transferUntil && nd.transferUntil > 0) {
      // the input that completes the round is the transfer's sound: one sound, not two
      if (fresh.length) out.pop();
      out.push({ key: `tr:${tag}`, kind: 'transfer' });
    }
  }

  // games and results: league matches and every knockout match
  const was = new Map<string, Pm>();
  for (const m of prev.league?.matches ?? []) was.set(`l:${m.id}`, m);
  for (const m of koAll(prev.ko)) was.set(`k:${m.key}`, m);
  for (const m of next.league?.matches ?? []) {
    const p = was.get(`l:${m.id}`); if (!p) continue;
    const g = m.games ?? [];
    if (g.length > (p.games?.length ?? 0)) out.push({ key: `ge:${m.id}:${g.length}`, kind: 'game', by: g[g.length - 1].by === 'life' ? 'life' : 'concede' });
    if (m.status === 'completed' && p.status !== 'completed') out.push({ key: `mc:${m.id}`, kind: 'match' });
  }
  for (const m of koAll(next.ko)) {
    const p = was.get(`k:${m.key}`); if (!p) continue;
    const g = m.games ?? [], pg = p.games?.length ?? 0;
    if (g.length > pg) {
      const wa = g.filter((x) => x.winner === m.a).length;
      // 1–1 in a best of 3: game 3 is sudden death (same test as the TV moment)
      if (g.length === 2 && pg < 2 && wa === 1 && m.status !== 'completed') out.push({ key: `sd:${m.key}`, kind: 'sudden' });
      else out.push({ key: `ge:${m.key}:${g.length}`, kind: 'game', by: g[g.length - 1].by === 'life' ? 'life' : 'concede' });
    }
    if (m.status === 'completed' && p.status !== 'completed' && !isLastMatch(next, m)) {
      out.push({ key: `mc:${m.key}`, kind: koLoserOut(next, m) || m.key.startsWith('po') ? 'out' : 'match' });
    }
  }

  // the champion, only once the title is settled
  if (next.phase === 'champion' && prev.phase !== 'champion' && isChampionConfirmed(next)) out.push({ key: `ch:${next.champion}`, kind: 'champion', who: next.champion! });
  return out;
}

/** The title is settled: the event is in its champion phase, a champion is named and no match is still being played,
 * waiting for a confirmation or open to a correction. */
export function isChampionConfirmed(s: EventState): boolean {
  if (s.phase !== 'champion' || !s.champion) return false;
  const open = (m: { status: string }) => m.status === 'in_progress' || m.status === 'awaiting_confirmation';
  return !(s.league?.matches ?? []).some(open) && !koAll(s.ko).some(open);
}
/** A queued cue is checked again right before it sounds: a champion that is no longer the champion stays silent. */
export function stillValid(c: Cue, latest: EventState | null): boolean {
  if (!latest) return false;
  if (c.kind === 'champion') return isChampionConfirmed(latest) && latest.champion === c.who;
  if (c.kind === 'transfer' || c.kind === 'pick_in' || c.kind === 'go' || c.kind === 'tick' || c.kind === 'overtime') return latest.phase === 'draft' || latest.phase === 'deckbuilding';
  return true;
}

// ───────── time: the pick timer, read from the server clock ─────────
/** The pick is running and not everyone is in: the only time the countdown may sound. */
export function pickRunning(s: EventState, now: number): boolean {
  const d = s.draft;
  return s.phase === 'draft' && !!d && now >= d.startedAt && !d.transferUntil && !d.alarmed && !s.players.every((p) => d.confirmed[p]);
}
const BEAT_FIRST_MS = 2500, BEAT_CALM_MS = 1000, BEAT_FAST_MS = 140;
/** Gap to the next beat when `left` ms remain: nothing until the warning zone, then slow (2.5 s) and quickening to 1 s
 * at the critical zone, then accelerating to 140 ms at zero (the bomb-timer feel, with a sound of our own). */
export function beatGap(left: number, durationMs: number): number | null {
  const warn = warnAtMs(durationMs), crit = critAtMs(durationMs);
  if (left > warn || left <= 0) return null;
  if (left > crit) return BEAT_FIRST_MS - (BEAT_FIRST_MS - BEAT_CALM_MS) * ((warn - left) / Math.max(1, warn - crit));
  return BEAT_FAST_MS + (BEAT_CALM_MS - BEAT_FAST_MS) * Math.pow(left / Math.max(1, crit), 1.4);
}
/** 0..1: how tense the pick is, from a whisper at the warning to full at the deadline. */
export const beatLevel = (left: number, durationMs: number): number => {
  const warn = warnAtMs(durationMs);
  return 0.15 + 0.85 * Math.pow(Math.max(0, Math.min(1, 1 - left / warn)), 1.2);
};
export interface Beat { k: number; at: number; left: number; level: number }
/** The countdown beats of a pick that fall in [from, to) (server time). Deterministic from the deadline alone, so every
 * call agrees on the beats and the TV can schedule them ahead on the audio clock. */
export function countdownBeats(d: Pick<DraftState, 'deadline' | 'startedAt' | 'durationMs'>, from: number, to: number): Beat[] {
  const dur = Math.max(1000, d.durationMs ?? d.deadline - d.startedAt);
  const out: Beat[] = [];
  let at = d.deadline - warnAtMs(dur);
  for (let k = 0; at < d.deadline && k < 200; k++) {
    const left = d.deadline - at, gap = beatGap(left, dur);
    if (at >= to) break;
    if (at >= from) out.push({ k, at, left, level: beatLevel(left, dur) });
    if (gap == null) break;
    at += gap;
  }
  return out;
}
/** Cues the clock makes due: the first pick of a pack starts (after the voice), and the pick runs out of time. Both are
 * reported only briefly after the instant, so a TV that links late does not replay them. */
export function timeCues(s: EventState, now: number): Cue[] {
  const d = s.draft, out: Cue[] = [];
  if (s.phase !== 'draft' || !d) return out;
  const tag = `${d.pos.pack}.${d.pos.pick}`;
  if (d.pos.pick === 1 && !d.transferUntil && now >= d.startedAt && now - d.startedAt < 1500) out.push({ key: `go:${tag}`, kind: 'go' });
  if (!d.transferUntil && now >= d.deadline && now - d.deadline < 1500 && !s.players.every((p) => d.confirmed[p])) out.push({ key: `ot:${tag}`, kind: 'overtime' });
  return out;
}

// ───────── the voice always wins ─────────
/** How a cue behaves around THE CURATOR's voice: `settle` = ms it waits first (the narrator reacts to the same state a
 * moment later and may start speaking); `wait` = how long it may then wait for the voice to finish (0 = dropped if the
 * voice is speaking). Countdown beats and input clicks are never worth waiting for. */
export const POLICY: Record<CueKind, { settle: number; wait: number }> = {
  tick: { settle: 0, wait: 0 }, pick_in: { settle: 0, wait: 0 }, go: { settle: 0, wait: 0 },
  transfer: { settle: 350, wait: 0 }, overtime: { settle: 400, wait: 6000 },
  game: { settle: 350, wait: 3000 }, match: { settle: 400, wait: 5000 }, sudden: { settle: 400, wait: 5000 }, out: { settle: 400, wait: 6000 },
  champion: { settle: 600, wait: 15000 },
};
export const VOICE_GUARD_MS = 250; // quiet needed after the voice stops before an effect may sound
export type Verdict = 'play' | 'wait' | 'drop';
/** `age` ms since the cue was raised; `speaking` the voice is on; `quietFor` ms since it last stopped. */
export function decide(kind: CueKind, age: number, speaking: boolean, quietFor: number): Verdict {
  const p = POLICY[kind];
  if (age < p.settle) return 'wait';
  if (!speaking && quietFor >= VOICE_GUARD_MS) return 'play';
  return age >= p.settle + p.wait ? 'drop' : 'wait';
}
