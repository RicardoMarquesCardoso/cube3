import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { seeded } from './helpers';
import { fullEvent } from './fullevent';
import type { EventState } from '../src/shared/engine';
import { EVENTS, EVENT, NAME_CLIPS, UNASSIGNED, cuesFor, render, nextFrom, stillDue, lengthMs, History, Spoken, Cue } from '../src/shared/narrator';
import { CLIPS, CLIP } from '../src/shared/voice';
import { ROSTER } from '../src/domain/profiles';

/** What the TV would queue, state after state. */
function watch(states: EventState[]): Cue[] {
  const out: Cue[] = [], said = new Set<string>();
  let prev: EventState | null = null;
  for (const s of states) {
    for (const c of cuesFor(prev, s, s.createdAt)) if (!said.has(c.key)) { said.add(c.key); out.push(c); }
    prev = s;
  }
  return out;
}

test('voice files: exactly the 100 recordings are installed, nothing else, all in the catalog', () => {
  const files = readdirSync('public/voice').filter((f) => f.endsWith('.mp3')).map((f) => f.slice(0, -4)).sort();
  assert.equal(files.length, 100);
  assert.deepEqual(files, CLIPS.map((c) => c.id).sort(), 'no old recording left, none missing');
  assert.equal(CLIPS.filter((c) => c.set === 'original').length, 70);
  assert.equal(CLIPS.filter((c) => c.set === 'new').length, 20);
  assert.equal(CLIPS.filter((c) => c.set === 'name').length, 10);
  assert.deepEqual(readdirSync('public/voice').filter((f) => !f.endsWith('.mp3')), [], 'no other files in the voice folder');
});

test('voice catalog: every announcement plays only installed recordings; every recording but the unassigned ones has a moment', () => {
  const used = new Set<string>();
  for (const e of EVENTS) for (const v of e.variants) for (const id of v) { assert.ok(CLIP[id], `${e.id}: ${id} is installed`); used.add(id); }
  for (const id of Object.values(NAME_CLIPS)) { assert.ok(CLIP[id], id); used.add(id); }
  const unused = CLIPS.map((c) => c.id).filter((id) => !used.has(id));
  assert.deepEqual(unused.sort(), [...UNASSIGNED].sort());
  // the 20 new event lines are each on the moment they were made for
  const where: Record<string, string> = {
    vote_runoff_01: 'VOTE_RUNOFF', cube_decides_01: 'CUBE_DECIDES', vote_done_01: 'VOTE_DONE', format_set_01: 'FORMAT_SET', seating_01: 'SEATING',
    booster_2_01: 'BOOSTER_2', booster_3_01: 'BOOSTER_3', pick_timeout_01: 'PICK_TIMEOUT', pick_timeout_02: 'PICK_TIMEOUT', pick_timeout_03: 'PICK_TIMEOUT',
    result_upset_01: 'RESULT_UPSET', result_comeback_01: 'RESULT_COMEBACK', result_edge_01: 'RESULT_EDGE', result_draw_01: 'RESULT_DRAW',
    qualified_01: 'QUALIFIED', eliminated_math_01: 'ELIMINATED_MATH', tiebreak_01: 'TIEBREAK', sudden_death_01: 'SUDDEN_DEATH',
    ko_eliminated_01: 'KO_ELIMINATED', champion_upset_01: 'CHAMPION_UPSET',
  };
  for (const [id, ev] of Object.entries(where)) assert.ok(EVENT[ev].variants.some((v) => v.includes(id)), `${id} → ${ev}`);
  // every player of the roster has a name recording, by id
  for (const p of ROSTER) assert.equal(NAME_CLIPS[p.id], `name_${p.id}`);
});

test('voice: a whole 8-player event announces each moment once, in order', async () => {
  const states = await fullEvent(8);
  const cues = watch(states), ids = cues.map((c) => c.cue);
  assert.equal(ids[0], 'SYSTEM_ONLINE');
  for (const c of ['PROTOCOL_OPEN', 'VOTE_RUNOFF', 'VOTE_DONE', 'FORMAT_SET', 'SEATING', 'DRAFT_START', 'BOOSTER_2', 'BOOSTER_3', 'DRAFT_COMPLETE', 'PLAY_START',
    'ROUND_START', 'MATCH_START', 'ROUND_COMPLETE', 'CUT', 'SEMIFINAL_START', 'FINAL_START', 'SUDDEN_DEATH', 'KO_ELIMINATED', 'PROTOCOL_END'])
    assert.ok(ids.includes(c), `cue ${c} — got ${ids.join(' ')}`);
  assert.ok(ids.includes('CHAMPION') || ids.includes('CHAMPION_UPSET'));
  assert.ok(ids.some((c) => c.startsWith('RESULT')));
  const once = (c: string) => ids.filter((x) => x === c).length;
  for (const c of ['PROTOCOL_OPEN', 'SEATING', 'DRAFT_START', 'BOOSTER_2', 'BOOSTER_3', 'DRAFT_COMPLETE', 'PLAY_START', 'CUT', 'SEMIFINAL_START', 'FINAL_START', 'PROTOCOL_END']) assert.equal(once(c), 1, c);
  // the draft speaks at the start of each booster (with the direction), never on every pass
  assert.deepEqual(cues.filter((c) => c.then).map((c) => c.then), ['PASS_LEFT', 'PASS_RIGHT', 'PASS_LEFT']);
  const order = ['PROTOCOL_OPEN', 'SEATING', 'DRAFT_START', 'DRAFT_COMPLETE', 'PLAY_START', 'CUT', 'SEMIFINAL_START', 'FINAL_START', 'PROTOCOL_END'].map((c) => ids.indexOf(c));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  // only one line per league result: never an ordinary result and a special one for the same match
  const perMatch = new Map<string, number>();
  for (const c of cues.filter((x) => x.cue.startsWith('RESULT') && x.key.startsWith('m:'))) perMatch.set(c.key, (perMatch.get(c.key) ?? 0) + 1);
  for (const n of perMatch.values()) assert.equal(n, 1);
  assert.ok(cues.filter((c) => c.cue === 'KO_ELIMINATED').every((c) => c.player));
});

test('voice: the TV linking mid-event announces nothing from the backlog', async () => {
  const states = await fullEvent(4);
  const mid = states.findIndex((s) => s.phase === 'league');
  const cues = watch(states.slice(mid));
  assert.equal(cues[0].cue, 'SYSTEM_ONLINE');
  assert.ok(!cues.some((c) => ['PROTOCOL_OPEN', 'DRAFT_START', 'DRAFT_COMPLETE'].includes(c.cue)));
});

const T = 1_765_000_000_000;
const draftState = (confirmed: Record<string, boolean>, pick = 3): EventState => ({
  v: 1, id: 'e', code: 'E', createdAt: T, phase: 'draft', host: 'gui', players: ['gui', 'zeca', 'lomba', 'miguel'], cube: 'VINTAGE', format: 'champions',
  vote: null, seats: ['gui', 'zeca', 'lomba', 'miguel'], league: null, ko: null, champion: null, log: [], fx: [], fxSeq: 0, announce: null,
  draft: { pos: { pack: 1, pick }, confirmed, startedAt: T, deadline: T + 130000, durationMs: 130000, transferUntil: 0, alarmed: false },
} as EventState);

test('pick timeout: one player late — 3 s, then name + line, once per booster; cancelled if they pick; several late — no timeout', () => {
  const base = draftState({ gui: true, zeca: true, lomba: true });
  assert.deepEqual(cuesFor(base, base, T + 131000), [], 'not before 3 s');
  const late = cuesFor(base, base, T + 134000);
  assert.equal(late.length, 1); assert.equal(late[0].cue, 'PICK_TIMEOUT'); assert.equal(late[0].player, 'miguel'); assert.equal(late[0].key, 'late:1:miguel');
  const h: History = {};
  const sp = render(late[0], seeded(1), h);
  assert.equal(sp.clips[0], 'name_miguel', 'the name first');
  assert.match(sp.clips[1], /^pick_timeout_0[123]$/, 'then one of the three timeout lines');
  assert.equal(sp.clips.length, 2);
  assert.ok(stillDue(sp, base), 'still late: plays');
  assert.ok(!stillDue(sp, draftState({ gui: true, zeca: true, lomba: true, miguel: true })), 'picked meanwhile: cancelled');
  assert.ok(!stillDue(sp, draftState({}, 4)), 'the pick moved on: cancelled');
  // two late: no timeout announcement (half the table late is the slow-table line, a different moment)
  const two = draftState({ gui: true, zeca: true });
  assert.ok(!cuesFor(two, two, T + 140000).some((c) => c.cue === 'PICK_TIMEOUT'));
  const three = draftState({ gui: true });
  assert.deepEqual(cuesFor(three, three, T + 136000).map((c) => c.cue), ['GROUP_SLOW']);
  // the late pick finally completes
  const done = draftState({}, 4); done.draft!.deadline = T + 260000; // the next pick has its own timer
  assert.deepEqual(cuesFor(base, done, T + 140000).map((c) => c.cue), ['ALL_SELECTIONS']);
  assert.deepEqual(cuesFor(base, done, T + 129000).map((c) => c.cue), [], 'a pick done in time is not announced');
});

test('names: by player id; a player without a recording gets the line alone', () => {
  const h: History = {};
  const c = { key: 'k', cue: 'KO_ELIMINATED', prio: 3 as const, at: 0 };
  assert.deepEqual(render({ ...c, player: 'marques' }, seeded(2), h).clips, ['name_marques', 'ko_eliminated_01']);
  assert.deepEqual(render({ ...c, key: 'k2', player: 'bot2' }, seeded(2), h).clips, ['ko_eliminated_01'], 'no recording: not blocked');
  const draw = render({ key: 'd', cue: 'RESULT_DRAW', prio: 1, at: 0 }, seeded(2), h);
  assert.deepEqual(draw.clips, ['result_draw_01'], 'no name when the line is not about one player');
});

test('sequences: opening, draft intro + direction, booster change + direction', () => {
  const h: History = {}, r = seeded(3);
  assert.deepEqual(render({ key: 'o', cue: 'PROTOCOL_OPEN', prio: 3, at: 0 }, r, h).clips, ['all_players_ready', 'tournament_start', 'tournament_welcome', 'tournament_purpose']);
  const d = render({ key: 'd', cue: 'DRAFT_START', prio: 3, at: 0, then: 'PASS_LEFT' }, r, h).clips;
  assert.deepEqual(d.slice(0, 3), ['draft_format', 'draft_rules', 'draft_start']); assert.match(d[3], /^pass_left_0[1-4]$/);
  const b = render({ key: 'b', cue: 'BOOSTER_2', prio: 3, at: 0, then: 'PASS_RIGHT' }, r, h).clips;
  assert.match(b[0], /^pack_complete_0[123]$/); assert.equal(b[1], 'booster_2_01'); assert.match(b[2], /^pass_right_0[1-4]$/);
  assert.ok(lengthMs(b) > 10000);
});

test('variants: no repeat until every variant was said', () => {
  const h: History = {}, r = seeded(9), n = EVENT.GROUP_SLOW.variants.length, got: string[] = [];
  for (let i = 0; i < n; i++) got.push(render({ key: `k${i}`, cue: 'GROUP_SLOW', prio: 1, at: 0 }, r, h).clips[0]);
  assert.equal(new Set(got).size, n);
  assert.notEqual(render({ key: 'x', cue: 'GROUP_SLOW', prio: 1, at: 0 }, r, h).clips[0], got[n - 1]);
});

test('queue: one at a time, priority first, low ones only after a long silence, stale dropped', () => {
  const line = (key: string, prio: Spoken['prio'], at: number): Spoken => ({ key, cue: 'X', prio, at, clips: [], caption: key });
  const q = [line('low', 1, 0), line('high', 3, 100), line('norm', 2, 50)];
  const never = -1e9;
  assert.equal(nextFrom(q, 1000, never).line?.key, 'high');
  assert.equal(nextFrom(q, 1000, 900).line, null, 'pause after the last one');
  assert.equal(nextFrom([line('low', 1, 9000)], 10000, 0).line, null, 'a low one needs 20 s of silence');
  assert.equal(nextFrom([line('low', 1, 25000)], 30000, 0).line?.key, 'low');
  assert.deepEqual(nextFrom([line('low', 1, 0)], 30000, never).rest, [], 'stale dropped');
});

test('sudden death: only where the loser is out, once per stage of the bracket — never a row of the same recording', async () => {
  for (const f of ['double_elim', 'single_elim']) {
    const cues = watch(await fullEvent(6, f, true));
    const sd = cues.filter((c) => c.cue === 'SUDDEN_DEATH').map((c) => c.key);
    assert.equal(new Set(sd).size, sd.length);
    assert.ok(sd.length <= 6, `${f}: ${sd.join(' ')}`);
    if (f === 'double_elim') assert.ok(!sd.some((k) => /^sd:w/.test(k)), 'an upper-bracket loser is not out: no sudden death');
    // never the same recording twice in a row
    const ids = cues.map((c) => c.cue);
    for (let i = 1; i < ids.length; i++) assert.ok(!(ids[i] === 'SUDDEN_DEATH' && ids[i - 1] === 'SUDDEN_DEATH'), `${f}: ${ids.join(' ')}`);
    assert.ok(ids.includes('CHAMPION') || ids.includes('CHAMPION_UPSET'));
  }
});
