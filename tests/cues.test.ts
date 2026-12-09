import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fullEvent } from './fullevent';
import type { EventState } from '../src/shared/engine';
import { koAll } from '../src/shared/engine';
import {
  eventCues, timeCues, countdownBeats, beatGap, pickRunning, isChampionConfirmed, stillValid, decide, POLICY, VOICE_GUARD_MS, Cue, CueKind,
} from '../src/shared/cues';
import { pickStage, warnAtMs, critAtMs } from '../src/domain/draft';

/** What the TV hears of a recorded event: cues between consecutive states, each key once (as useSfx does). */
function listen(states: EventState[]): Cue[] {
  const out: Cue[] = [], said = new Set<string>();
  for (let i = 1; i < states.length; i++) for (const c of eventCues(states[i - 1], states[i])) if (!said.has(c.key)) { said.add(c.key); out.push(c); }
  return out;
}
const draftOf = (s: EventState, over: Partial<NonNullable<EventState['draft']>> = {}): EventState =>
  ({ ...s, draft: { ...s.draft!, ...over } });

test('cues: a whole 8-player event — inputs, transfers, results, the 1–1, the eliminations, one champion', async () => {
  const states = await fullEvent(8);
  const cues = listen(states);
  const by = (k: CueKind) => cues.filter((c) => c.kind === k);
  assert.equal(by('transfer').length, 45, 'one transfer per pick (3 × 15)');
  assert.equal(by('pick_in').length, 45 * 7, 'every input but the one that completes the round (that one is the transfer)');
  const last = states[states.length - 1];
  const decided = last.league!.matches.filter((m) => m.status === 'completed').length;
  assert.equal(cues.filter((c) => c.kind === 'match' && c.key.startsWith('mc:r')).length, decided, 'one sound per league match confirmed');
  assert.equal(by('sudden').length, 1, 'sf1 goes to game 3');
  assert.ok(by('out').length >= 2, 'both semifinal losers');
  assert.ok(!cues.some((c) => c.key === 'mc:final'), 'the final is the champion, not a "match won"');
  assert.ok(by('game').length >= 3, 'knockout games end with a sound');
  for (const g of by('game')) assert.ok(g.by === 'life' || g.by === 'concede');
  assert.equal(by('champion').length, 1);
  assert.equal(by('champion')[0].who, last.champion);
  assert.equal(new Set(cues.map((c) => c.key)).size, cues.length, 'unique keys');
});

test('cues: pick inputs climb one by one and the last one becomes the transfer', async () => {
  const states = await fullEvent(4);
  const first = states.findIndex((s) => s.phase === 'draft' && s.draft!.startedAt <= s.createdAt + 1e12);
  const i = states.findIndex((s, k) => k > first && s.phase === 'draft' && Object.values(s.draft!.confirmed).some(Boolean));
  const seq: Cue[] = [];
  for (let k = i; k < states.length && states[k].draft?.pos.pick === states[i].draft!.pos.pick && states[k].draft?.pos.pack === states[i].draft!.pos.pack; k++) seq.push(...eventCues(states[k - 1], states[k]));
  assert.deepEqual(seq.map((c) => c.kind), ['pick_in', 'pick_in', 'pick_in', 'transfer'], '4 players: 3 inputs then the transfer');
  assert.deepEqual(seq.filter((c) => c.kind === 'pick_in').map((c) => c.n), [1, 2, 3]);
});

test('cues: no sound from the backlog or from another event, and the same state twice is silent', async () => {
  const states = await fullEvent(4);
  for (const s of states) { assert.deepEqual(eventCues(null, s), []); assert.deepEqual(eventCues(s, s), []); }
  const a = states[10], b = { ...states[states.length - 1], id: 'other' };
  assert.deepEqual(eventCues(a, b), [], 'a different event only sets the baseline');
  const mid = states.findIndex((s) => s.phase === 'ko');
  assert.ok(!listen(states.slice(mid)).some((c) => c.kind === 'pick_in' || c.kind === 'transfer'), 'linking mid-event: nothing before');
});

test('cues: champion only when the title is settled', async () => {
  const states = await fullEvent(8);
  const i = states.findIndex((s) => s.phase === 'champion');
  assert.ok(i > 0);
  const champ = states[i];
  assert.ok(isChampionConfirmed(champ));
  assert.deepEqual(eventCues(states[i - 1], champ).filter((c) => c.kind === 'champion').map((c) => c.who), [champ.champion]);
  // the final reported but not confirmed yet: still the ko phase, no champion sound
  const pending = states.slice(0, i).filter((s) => koAll(s.ko).some((m) => m.key === 'final' && m.status === 'awaiting_confirmation'));
  assert.ok(pending.length, 'the final waits for its confirmation in the recording');
  for (const s of pending) { assert.ok(!isChampionConfirmed(s)); assert.deepEqual(eventCues(states[0], s).filter((c) => c.kind === 'champion'), []); }
  // a champion phase with a match still open is not settled
  const open = { ...champ, ko: { ...champ.ko!, final: { ...champ.ko!.final!, status: 'awaiting_confirmation' as const } } } as EventState;
  assert.ok(!isChampionConfirmed(open));
  assert.deepEqual(eventCues(states[i - 1], open).filter((c) => c.kind === 'champion'), []);
  assert.ok(!isChampionConfirmed({ ...champ, champion: null }));
  // checked again right before it sounds
  const cue = eventCues(states[i - 1], champ).find((c) => c.kind === 'champion')!;
  assert.ok(stillValid(cue, champ));
  assert.ok(!stillValid(cue, { ...champ, champion: states[0].players[0] === champ.champion ? states[0].players[1] : states[0].players[0] }), 'a different champion');
  assert.ok(!stillValid(cue, open));
  assert.ok(!stillValid(cue, null));
});

test('cues: overtime sounds once, at the deadline, and only if someone is still missing', async () => {
  const s = (await fullEvent(4)).find((x) => x.phase === 'draft' && x.draft!.pos.pick === 3 && !Object.values(x.draft!.confirmed).some(Boolean))!;
  const d = s.draft!;
  const kinds = (st: EventState, now: number) => timeCues(st, now).map((c) => c.kind);
  assert.ok(!kinds(s, d.deadline - 1).includes('overtime'), 'before the deadline');
  assert.ok(kinds(s, d.deadline + 10).includes('overtime'));
  assert.deepEqual(timeCues(s, d.deadline + 10)[0].key, timeCues(s, d.deadline + 400)[0].key, 'same key: said once');
  assert.ok(!kinds(s, d.deadline + 1600).includes('overtime'), 'a TV that links later does not replay it');
  const all = draftOf(s, { confirmed: Object.fromEntries(s.players.map((p) => [p, true])) });
  assert.ok(!kinds(all, d.deadline + 10).includes('overtime'), 'everyone is in');
  assert.ok(!kinds(draftOf(s, { transferUntil: d.deadline + 5000 }), d.deadline + 10).includes('overtime'), 'in transfer');
});

test('cues: the pick-start tone is for the first pick of a pack, after the voice', async () => {
  const states = await fullEvent(4);
  const first = states.find((x) => x.phase === 'draft' && x.draft!.pos.pick === 1)!;
  const later = states.find((x) => x.phase === 'draft' && x.draft!.pos.pick === 4)!;
  assert.deepEqual(timeCues(first, first.draft!.startedAt - 1).map((c) => c.kind), [], 'not while the voice still speaks');
  assert.deepEqual(timeCues(first, first.draft!.startedAt + 20).map((c) => c.kind), ['go']);
  assert.deepEqual(timeCues(later, later.draft!.startedAt + 20).map((c) => c.kind), [], 'no tone on every pick');
});

test('countdown: silent until the warning zone, then slower beats that quicken toward the deadline', () => {
  for (const dur of [150000, 60000, 20000, 10000]) {
    const d = { startedAt: 1_000_000, deadline: 1_000_000 + dur, durationMs: dur };
    const beats = countdownBeats(d, d.startedAt, d.deadline + 5000);
    assert.ok(beats.length >= 4 && beats.length <= 60, `${dur}: ${beats.length} beats`);
    assert.ok(beats[0].at >= d.deadline - warnAtMs(dur) - 1, 'nothing before the warning zone');
    assert.ok(beats.every((b) => b.at < d.deadline), 'nothing at or after the deadline');
    const gaps = beats.slice(1).map((b, i) => b.at - beats[i].at);
    for (let i = 1; i < gaps.length; i++) assert.ok(gaps[i] <= gaps[i - 1] + 1e-6, `${dur}: gaps never grow (${gaps[i - 1]} → ${gaps[i]})`);
    assert.ok(gaps[gaps.length - 1] < 400, 'the last beats are fast');
    assert.ok(gaps[0] > 1000, 'the first beat gaps are slow');
    for (let i = 1; i < beats.length; i++) assert.ok(beats[i].level >= beats[i - 1].level, 'tension only rises');
    assert.ok(beats[0].level < 0.3 && beats[beats.length - 1].level > 0.8);
    // the quiet half: no beat before the warning zone, i.e. none in the first half of the pick
    assert.ok(!beats.some((b) => b.at < d.startedAt + dur * 0.5 - 1), 'no ticking through the calm of the draft');
  }
});

test('countdown: windows agree — scheduling in slices gives the same beats as asking for all of them', () => {
  const d = { startedAt: 0, deadline: 150000, durationMs: 150000 };
  const whole = countdownBeats(d, 0, 200000).map((b) => b.k);
  const sliced: number[] = [];
  for (let t = 0; t < 200000; t += 250) for (const b of countdownBeats(d, t, t + 250)) sliced.push(b.k);
  assert.deepEqual(sliced, whole);
  const lookahead = new Set<number>();
  for (let t = 0; t < 200000; t += 250) for (const b of countdownBeats(d, t - 90, t + 320)) lookahead.add(b.k);
  assert.deepEqual([...lookahead].sort((a, b) => a - b), whole, 'the overlapping windows of the TV miss none and (once deduplicated) repeat none');
});

test('countdown: beatGap — no beat outside the zone; 2.5 s at the warning, 1 s at the critical mark, 140 ms at zero', () => {
  const dur = 150000;
  assert.equal(beatGap(warnAtMs(dur) + 1, dur), null);
  assert.equal(beatGap(0, dur), null);
  assert.ok(Math.abs(beatGap(warnAtMs(dur), dur)! - 2500) < 1);
  assert.ok(Math.abs(beatGap(critAtMs(dur), dur)! - 1000) < 1);
  assert.ok(beatGap(1, dur)! < 145);
});

test('countdown: only while a pick is running and someone is missing', async () => {
  const s = (await fullEvent(4)).find((x) => x.phase === 'draft' && x.draft!.pos.pick === 3 && !Object.values(x.draft!.confirmed).some(Boolean))!;
  const d = s.draft!;
  assert.ok(pickRunning(s, d.startedAt + 1000));
  assert.ok(!pickRunning(s, d.startedAt - 1), 'waiting for the voice');
  assert.ok(!pickRunning(draftOf(s, { transferUntil: d.startedAt + 9999 }), d.startedAt + 1000), 'transfer');
  assert.ok(!pickRunning(draftOf(s, { confirmed: Object.fromEntries(s.players.map((p) => [p, true])) }), d.startedAt + 1000), 'everyone in');
  assert.ok(!pickRunning(draftOf(s, { alarmed: true }), d.deadline + 1), 'overtime');
  assert.ok(!pickRunning({ ...s, phase: 'league' }, d.startedAt + 1000));
});

test('draft stage thresholds (shared by the timer screen and the countdown) are the same as before', () => {
  // the expression that lived in tv/Draft.tsx before the extraction
  const old = (left: number, dur: number) => left <= 0 ? 'exp' : left <= Math.min(10000, dur * 0.25) ? 'crit' : left <= Math.min(30000, dur * 0.5) ? 'warn' : 'calm';
  for (const dur of [10000, 20000, 60000, 90000, 150000]) for (let left = -2000; left <= dur + 1000; left += 250) assert.equal(pickStage(left, dur), old(left, dur), `${left}/${dur}`);
});

test('the voice always wins: no effect plays while the voice speaks or just after it', () => {
  const kinds = Object.keys(POLICY) as CueKind[];
  for (const k of kinds) {
    for (const age of [0, 100, 400, 1000, 3000, 10000, 20000]) {
      assert.notEqual(decide(k, age, true, 0), 'play', `${k} while speaking (age ${age})`);
      assert.notEqual(decide(k, age, false, VOICE_GUARD_MS - 1), 'play', `${k} right after the voice (age ${age})`);
    }
    assert.equal(decide(k, 0, false, Infinity) === 'play' || POLICY[k].settle > 0, true, `${k}: settle then play when quiet`);
    assert.equal(decide(k, POLICY[k].settle, false, Infinity), 'play', `${k} plays once settled and quiet`);
  }
});

test('the voice always wins: beats and clicks are dropped, results wait their turn, the champion waits longest', () => {
  assert.equal(decide('tick', 0, true, 0), 'drop');
  assert.equal(decide('pick_in', 0, true, 0), 'drop');
  assert.equal(decide('transfer', 100, false, Infinity), 'wait', 'settles first, so the narrator can start');
  assert.equal(decide('transfer', 400, true, 0), 'drop', 'the voice began: dropped, not stacked');
  assert.equal(decide('overtime', 1000, true, 0), 'wait');
  assert.equal(decide('overtime', 1000, false, 300), 'play', 'quiet again: it sounds');
  assert.equal(decide('overtime', 7000, true, 0), 'drop', 'too late to be worth it');
  assert.equal(decide('champion', 8000, true, 0), 'wait');
  assert.equal(decide('champion', 16000, true, 0), 'drop');
});
