import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { seeded, Sim } from './helpers';
import { fullEvent } from './fullevent';
import type { EventState } from '../src/shared/engine';
import { EVENTS, EVENT, NAME_CLIPS, NAME_SLOT, OTHER_SLOT, subtitles, UNASSIGNED, OVERTIME_MS, cuesFor, render, nextFrom, stillDue, lengthMs, History, Spoken, Cue } from '../src/shared/narrator';
import { CLIPS, CLIP } from '../src/shared/voice';
import { ROSTER } from '../src/domain/profiles';

/** What the TV would queue, state after state. */
function watch(states: EventState[]): Cue[] {
  const out: Cue[] = [], said = new Set<string>();
  let prev: EventState | null = null;
  for (const s of states) {
    for (const c0 of cuesFor(prev, s, s.createdAt)) {
      const c = said.has(c0.key) && c0.fallback ? c0.fallback : c0; // as the TV does (src/ui/Narrator.tsx)
      if (!said.has(c.key)) { said.add(c.key); out.push(c); }
    }
    prev = s;
  }
  return out;
}

test('voice files: exactly the 140 recordings are installed, nothing else, all in the catalog', () => {
  const files = readdirSync('public/voice').filter((f) => f.endsWith('.mp3')).map((f) => f.slice(0, -4)).sort();
  assert.equal(files.length, 140);
  assert.deepEqual(files, CLIPS.map((c) => c.id).sort(), 'no old recording left, none missing');
  assert.equal(CLIPS.filter((c) => c.set === 'original').length, 70);
  assert.equal(CLIPS.filter((c) => c.set === 'new').length, 20);
  assert.equal(CLIPS.filter((c) => c.set === 'name').length, 10);
  assert.equal(CLIPS.filter((c) => c.set === 'more').length, 40);
  assert.deepEqual(readdirSync('public/voice').filter((f) => !f.endsWith('.mp3')), [], 'no other files in the voice folder');
});

test('voice catalog: every announcement plays only installed recordings; every recording but the unassigned ones has a moment', () => {
  const used = new Set<string>();
  for (const e of EVENTS) for (const v of e.variants) for (const id of v) {
    if (id === NAME_SLOT || id === OTHER_SLOT) { assert.ok(e.name, `${e.id}: a name slot only in a line about a player`); continue; }
    assert.ok(CLIP[id], `${e.id}: ${id} is installed`); used.add(id);
  }
  // a line cut for the name: _a, the name, _b — always together, in that order
  for (const e of EVENTS) for (const v of e.variants) if (v.includes(NAME_SLOT) && /_a$/.test(v[v.indexOf(NAME_SLOT) - 1] ?? '')) {
    const i = v.indexOf(NAME_SLOT);
    assert.equal(v[i + 1], v[i - 1].replace(/_a$/, '_b'));
    if (v.includes(OTHER_SLOT)) assert.equal(v[v.indexOf(OTHER_SLOT) + 1], v[i - 1].replace(/_a$/, '_c'));
  }
  for (const id of Object.values(NAME_CLIPS)) { assert.ok(CLIP[id], id); used.add(id); }
  const unused = CLIPS.map((c) => c.id).filter((id) => !used.has(id));
  assert.deepEqual(unused.sort(), [...UNASSIGNED].sort());
  // the 20 new event lines are each on the moment they were made for
  const where: Record<string, string> = {
    vote_runoff_01: 'VOTE_RUNOFF', cube_decides_01: 'CUBE_DECIDES', vote_done_01: 'VOTE_DONE', format_set_01: 'FORMAT_SET', seating_01: 'SEATING',
    booster_2_01: 'BOOSTER_2', booster_3_01: 'BOOSTER_3', pick_timeout_01: 'PICK_TIMEOUT', pick_timeout_02: 'PICK_TIMEOUT', pick_timeout_03: 'PICK_TIMEOUT',
    result_upset_01: 'RESULT_UPSET', result_comeback_01: 'RESULT_COMEBACK', result_edge_01: 'RESULT_EDGE',
    qualified_01: 'QUALIFIED', eliminated_math_01: 'ELIMINATED_MATH', tiebreak_01: 'TIEBREAK', sudden_death_01: 'SUDDEN_DEATH',
    ko_eliminated_01: 'KO_ELIMINATED', champion_upset_01: 'CHAMPION_UPSET',
  };
  for (const [id, ev] of Object.entries(where)) assert.ok(EVENT[ev].variants.some((v) => v.includes(id)), `${id} → ${ev}`);
  // every player of the roster has a name recording, by id — except profiles whose recording is still to be made
  // (the narrator then plays the line alone); remove an id from this list when its recording is installed
  const NO_NAME_YET = ['drpaulo'];
  for (const p of ROSTER) assert.equal(NAME_CLIPS[p.id], NO_NAME_YET.includes(p.id) ? undefined : `name_${p.id}`);
});

test('voice: a whole 8-player event announces each moment once, in order', async () => {
  const states = await fullEvent(8);
  const cues = watch(states), ids = cues.map((c) => c.cue);
  assert.equal(ids[0], 'SYSTEM_ONLINE');
  for (const c of ['LOBBY_WELCOME', 'PROTOCOL_OPEN', 'VOTE_RUNOFF', 'VOTE_DONE', 'FORMAT_SET', 'SEATING', 'DRAFT_START', 'BOOSTER_2', 'BOOSTER_3', 'DRAFT_COMPLETE', 'PLAY_START',
    'MATCH_START', 'ROUND_COMPLETE', 'CUT', 'SEMIFINAL_START', 'FINAL_START', 'SUDDEN_DEATH', 'KO_ELIMINATED', 'PROTOCOL_END'])
    assert.ok(ids.includes(c), `cue ${c} — got ${ids.join(' ')}`);
  assert.ok(ids.includes('CHAMPION') || ids.includes('CHAMPION_UPSET'));
  assert.ok(!ids.includes('ROUND_START'), 'Champions League rolls: no "new round" line');
  assert.equal(ids.filter((c) => c === 'ROUND_COMPLETE').length, 7, 'one "round complete" per round, at its last result');
  assert.ok(ids.some((c) => c.startsWith('RESULT')));
  const once = (c: string) => ids.filter((x) => x === c).length;
  assert.ok(ids.indexOf('LOBBY_WELCOME') < ids.indexOf('PROTOCOL_OPEN'), 'welcome in the lobby, before the election');
  for (const c of ['LOBBY_WELCOME', 'PROTOCOL_OPEN', 'SEATING', 'DRAFT_START', 'BOOSTER_2', 'BOOSTER_3', 'DRAFT_COMPLETE', 'PLAY_START', 'CUT', 'SEMIFINAL_START', 'FINAL_START', 'PROTOCOL_END']) assert.equal(once(c), 1, c);
  // the draft speaks at the start of each booster (with the direction), never on every pass
  assert.deepEqual(ids.filter((c) => c.startsWith('PASS_')), ['PASS_LEFT', 'PASS_RIGHT', 'PASS_LEFT']);
  // the pass line comes after its booster opens (on the first pass), never before
  const passes = ids.flatMap((c, i) => (c.startsWith('PASS_') ? [i] : []));
  assert.ok(ids.indexOf('DRAFT_START') < passes[0] && passes[0] < ids.indexOf('BOOSTER_2') && ids.indexOf('BOOSTER_2') < passes[1] && passes[1] < ids.indexOf('BOOSTER_3') && ids.indexOf('BOOSTER_3') < passes[2]);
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
  const m = render({ ...c, player: 'marques' }, seeded(2), h);
  assert.equal(m.clips[0], 'name_marques'); assert.match(m.clips[1], /^(ko_eliminated_01|elimination_0[1-5])$/); assert.equal(m.clips.length, 2);
  assert.equal(m.parts.length, 1, 'name and line: one subtitle'); assert.match(m.caption, /^Marquês\. /);
  const b = render({ ...c, key: 'k2', player: 'bot2' }, seeded(2), h).clips;
  assert.equal(b.length, 1); assert.match(b[0], /^(ko_eliminated_01|elimination_0[1-5])$/, 'no recording: not blocked');
  const res = render({ key: 'd', cue: 'RESULT', prio: 2, at: 0 }, seeded(2), h);
  assert.match(res.clips.join(), /^result_0[123]$/, 'no name when the line is not about one player');
});

test('sequences: opening, draft intro, booster change; subtitles are the recordings\' words', () => {
  const h: History = {}, r = seeded(3);
  const o = render({ key: 'o', cue: 'PROTOCOL_OPEN', prio: 3, at: 0 }, r, h);
  assert.deepEqual(o.clips, ['all_players_ready']);
  assert.equal(o.parts[0].text, 'Excellent. All specimens are accounted for. We may proceed.');
  const w = render({ key: 'w', cue: 'LOBBY_WELCOME', prio: 3, at: 0 }, r, h);
  assert.deepEqual(w.clips, ['tournament_welcome', 'tournament_purpose']); assert.equal(w.parts.length, 2);
  assert.deepEqual(render({ key: 'd', cue: 'DRAFT_START', prio: 3, at: 0 }, r, h).clips, ['draft_format', 'draft_rules', 'draft_start']);
  const b = render({ key: 'b', cue: 'BOOSTER_2', prio: 3, at: 0 }, r, h).clips;
  assert.match(b[0], /^pack_complete_0[123]$/); assert.equal(b[1], 'booster_2_01');
  for (const c of CLIPS) assert.ok(c.text.length > 2, c.id);
  assert.equal(CLIP.pass_left_01.text.includes('to the left'), true);
  assert.equal(CLIP.pass_right_01.text.includes('to the right'), true);
});

test('draft: the pass line on the first pass of each booster; a forced pick is an automatic selection, name first', () => {
  const p1 = { ...draftState({ gui: true, zeca: true, lomba: true }, 1) };
  const moved = { ...draftState({ gui: true, zeca: true, lomba: true, miguel: true }, 1) }; moved.draft = { ...moved.draft!, transferUntil: T + 5000 };
  assert.deepEqual(cuesFor(p1, moved, T + 60000).map((c) => c.cue), ['PASS_LEFT']);
  const p2 = draftState({ gui: true, zeca: true, lomba: true }, 2), m2 = draftState({ gui: true, zeca: true, lomba: true, miguel: true }, 2); m2.draft = { ...m2.draft!, transferUntil: T + 5000 };
  assert.deepEqual(cuesFor(p2, m2, T + 60000).map((c) => c.cue), [], 'later passes are silent');
  // the operator forces miguel's late pick
  const f = draftState({ gui: true, zeca: true, lomba: true, miguel: true }, 2); f.draft = { ...f.draft!, transferUntil: T + 140000 };
  f.log = ['ALL INPUTS RECEIVED. TRANSFER LEFT', 'OPERATOR OVERRIDE — MIGUEL INPUT FORCED'];
  const cs = cuesFor(p2, f, T + 140000);
  assert.deepEqual(cs.map((c) => c.cue), ['TIMEOUT'], 'no "all selections" line after a forced pick');
  const sp = render(cs[0], seeded(4), {});
  assert.equal(sp.clips[0], 'name_miguel'); assert.match(sp.clips[1], /^timeout_0[123]$/);
  assert.match(sp.caption, /^Miguel\. /);
});

test('elimination brackets: round starts, semifinals with four left, final; varied eliminations', async () => {
  for (const [f, n] of [['single_elim', 8], ['double_elim', 6], ['double_elim', 8]] as const) {
    const cues = watch(await fullEvent(n, f, true)), ids = cues.map((c) => c.cue);
    const at = (c: string) => ids.indexOf(c);
    assert.ok(at('MATCH_START') > at('PLAY_START'), `${f}: ${ids.join(' ')}`);
    assert.ok(at('FINAL_START') > at('MATCH_START'));
    assert.ok(ids.includes('CHAMPION') || ids.includes('CHAMPION_UPSET'));
    if (f === 'single_elim') { assert.ok(at('SEMIFINAL_START') > at('MATCH_START') && at('SEMIFINAL_START') < at('FINAL_START'), ids.join(' ')); assert.ok(!ids.includes('FEW_REMAINING')); }
    else { assert.equal(ids.filter((c) => c === 'FEW_REMAINING').length, n > 4 ? 1 : 0, ids.join(' ')); assert.ok(!ids.includes('SEMIFINAL_START')); }
    assert.ok(!ids.includes('CUT'));
    assert.equal(ids.filter((c) => c === 'KO_ELIMINATED').length, n - 2, 'everyone out but the finalists, once each');
    const h: History = {};
    const lines = cues.filter((c) => c.cue === 'KO_ELIMINATED').map((c) => render(c, seeded(5), h).clips[1]);
    assert.equal(new Set(lines).size, Math.min(lines.length, 6), 'a different line for each elimination');
  }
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

test('timers start after THE CUBE has spoken (with a TV linked): draft intro, booster change, first pass, deckbuilding', async () => {
  const { DRAFT_INTRO_MS, boosterMs, PASS_MS, DECK_INTRO_MS, VOICE_MARGIN_MS } = await import('../src/shared/voicetime');
  const { OVERLAY_MS, TRANSFER_MS } = await import('../src/shared/engine');
  // the waits cover the longest recording of each moment
  const longest = (id: string) => Math.max(...EVENT[id].variants.map((v) => lengthMs(v)));
  assert.ok(DRAFT_INTRO_MS >= longest('DRAFT_START'));
  assert.ok(boosterMs(2) >= longest('BOOSTER_2') && boosterMs(3) >= longest('BOOSTER_3'));
  assert.ok(PASS_MS >= Math.max(longest('PASS_LEFT'), longest('PASS_RIGHT')));
  for (const tv of [true, false]) {
    const sim = new Sim(); const ps = ['gui', 'zeca', 'lomba', 'miguel'];
    for (const p of ps) await sim.enter(p);
    if (tv) await sim.must('gui', { type: 'hostLinkCentral', code: 'K7Q4MX' });
    await sim.must('gui', { type: 'startVote' });
    let s = await sim.state();
    for (const p of ps) s = await sim.must(p, { type: 'castVote', choice: 'VINTAGE' });
    await sim.must('zeca', { type: 'toFormatVote' });
    for (const p of ps) { s = await sim.state(); if (s.vote?.phase === 'open' && !s.vote.cast[p]) await sim.must(p, { type: 'castVote', choice: 'champions' }); }
    await sim.must('lomba', { type: 'toSeating' });
    const t0 = sim.t;
    s = await sim.must('gui', { type: 'beginDraft' });
    assert.equal(s.draft!.startedAt - t0, tv ? DRAFT_INTRO_MS + VOICE_MARGIN_MS : OVERLAY_MS);
    // pick 1 done: the packs move, the pass line plays, then pick 2's timer
    sim.t = s.draft!.startedAt;
    for (const p of ps) s = await sim.must(p, { type: 'confirmPick' });
    const moved = s.draft!.transferUntil - TRANSFER_MS;
    sim.t = s.draft!.transferUntil; s = await sim.must('gui', { type: 'tick' });
    assert.equal(s.draft!.pos.pick, 2);
    assert.equal(s.draft!.startedAt, tv ? Math.max(moved + TRANSFER_MS, moved + PASS_MS + VOICE_MARGIN_MS) : moved + TRANSFER_MS);
    // the draft ends: the deckbuilding clock waits for "Draft complete… deckbuilding available"
    const t1 = sim.t;
    s = await sim.must('gui', { type: 'hostSkipDraft', scope: 'draft' });
    assert.equal(s.phase, 'deckbuilding');
    assert.equal(s.deck!.startedAt - t1, tv ? DECK_INTRO_MS + VOICE_MARGIN_MS : 0);
    s = await sim.must('zeca', { type: 'deckReady', ready: true });   // ready while THE CUBE speaks: 00:00, never negative
    assert.equal(s.deck!.ready.zeca, s.deck!.startedAt);
  }
});

test('timed lines (the server waits for them) skip the queue and the pause', () => {
  const sp = (cue: string, prio: 1 | 2 | 3 | 4, at: number): Spoken => ({ key: cue, cue, prio, at, clips: [], caption: '', parts: [] });
  const q = [sp('SEATING', 2, 0), sp('MATCH_START', 3, 1), sp('PASS_LEFT', 3, 2)];
  const r = nextFrom(q, 3000, 2900);   // 100 ms after the last line: inside the pause
  assert.equal(r.line?.cue, 'PASS_LEFT'); assert.equal(r.rest.length, 2);
  assert.equal(nextFrom(r.rest, 3000, 2900).line, null, 'the others still wait for the pause');
});

test('more lines (09/12): pack returns, still deciding, game won, eliminations; the name where the line was cut', () => {
  // the packs go round a table of 4: pick 5 holds the pack each player opened — once per booster, no name
  const p4 = draftState({}, 4), p5 = draftState({}, 5);
  const ret = cuesFor(p4, p5, T + 1000);
  assert.deepEqual(ret.map((c) => [c.cue, c.key, c.player]), [['PACK_RETURN', 'return:1', undefined]]);
  assert.deepEqual(cuesFor(p5, p5, T + 1000).filter((c) => c.cue === 'PACK_RETURN'), []);
  assert.match(render(ret[0], seeded(1), {}).clips.join(), /^pack_return_0[123]$/);
  // one player still not picked 15 s after the timeout line: a second call, name in its place
  const late = draftState({ gui: true, zeca: true, lomba: true });
  assert.ok(!cuesFor(late, late, T + 130000 + OVERTIME_MS - 1000).some((c) => c.cue === 'DRAFT_OVERTIME'));
  const ov = cuesFor(late, late, T + 130000 + OVERTIME_MS).filter((c) => c.cue === 'DRAFT_OVERTIME');
  assert.deepEqual(ov.map((c) => [c.key, c.player]), [['over:1:miguel', 'miguel']]);
  const h: History = {}, said = new Set<string>();
  for (let i = 0; i < 3; i++) {
    const sp = render({ ...ov[0], key: `o${i}` }, seeded(i + 1), h);
    said.add(sp.clips.join(' '));
    if (sp.clips.includes('draft_overtime_01_a')) {
      assert.deepEqual(sp.clips, ['draft_overtime_01_a', 'name_miguel', 'draft_overtime_01_b']);
      assert.deepEqual(sp.parts.map((p) => p.text), ['Still deciding, Miguel.', 'Fascinating.'], 'the name ends the cut sentence');
    } else if (sp.clips.includes('draft_overtime_02')) assert.deepEqual(sp.clips, ['name_miguel', 'draft_overtime_02']);
    assert.ok(!stillDue(sp, draftState({ gui: true, zeca: true, lomba: true, miguel: true })), 'picked meanwhile: cancelled');
  }
  assert.equal(said.size, 3, 'three different lines');
  // a player without a name recording never gets half a sentence
  for (let i = 0; i < 6; i++) assert.ok(!render({ key: `b${i}`, cue: 'GAME_WIN', prio: 1, at: 0, player: 'bot1' }, seeded(i), h).clips.some((x) => /_[ab]$/.test(x)));
  // eliminations: the new lines are variants of the existing moments
  assert.ok(EVENT.ELIMINATED_MATH.variants.length === 6 && EVENT.KO_ELIMINATED.variants.some((v) => v[0] === 'player_eliminated_06'));
  const out = render({ key: 'x', cue: 'ELIMINATED_MATH', prio: 2, at: 0, player: 'zeca' }, () => 0.6, {});
  assert.deepEqual(out.clips, ['player_eliminated_03_a', 'name_zeca', 'player_eliminated_03_b']);
  assert.equal(out.caption, 'The experiment is over for Zeca. Your results will be preserved.');
});

test('game won: game 1 of a match at the table, never the deciding game, never a manual score', async () => {
  const states = await fullEvent(6);
  const cues = watch(states), wins = cues.filter((c) => c.cue === 'GAME_WIN');
  assert.ok(wins.length > 0, 'the bots play games: some are announced');
  assert.ok(wins.every((c) => c.player && c.key.startsWith('g1:')));
  assert.equal(new Set(wins.map((c) => c.key)).size, wins.length, 'once per match');
});

test('results (09/12): game won, match won, match drawn — one line per event, the right names', async () => {
  const h: History = {};
  // match won: winner, then the loser where the script addressed the opponent
  const w = render({ key: 'm:1', cue: 'MATCH_WIN', prio: 2, at: 0, player: 'zeca', other: 'lomba' }, seeded(1), h);
  assert.deepEqual(w.clips.slice(0, 2), ['name_zeca', 'name_lomba']); assert.match(w.clips[2], /^match_win_0[1-5]$/);
  assert.match(w.caption, /^Zeca\. Lomba, /);
  // drawn: both names inside the line, or a line without names
  const seen = new Set<string>();
  for (let i = 0; i < 5; i++) {
    const d = render({ key: `d${i}`, cue: 'MATCH_DRAW', prio: 2, at: 0, player: 'gui', other: 'miguel' }, seeded(i + 1), h);
    seen.add(d.clips.find((x) => x.startsWith('match_draw'))!.slice(0, 13));
    if (d.clips[0].endsWith('_a')) {
      assert.deepEqual(d.clips.filter((x) => x.startsWith('name_')), ['name_gui', 'name_miguel']);
      assert.equal(d.parts.length, 1, 'one sentence');
      assert.match(d.caption, / Gui and Miguel[,.]/);
    } else assert.equal(d.clips.length, 1);
  }
  assert.equal(seen.size, 5, 'all five drawn lines, no repeat');
  assert.equal(subtitles(['match_draw_01_a', 'name_gui', 'match_draw_01_b', 'name_miguel', 'match_draw_01_c'])[0].text,
    'An inconclusive result between Gui and Miguel, neither of you managed to prevail.');
  // a bot on the other side: never half a sentence
  for (let i = 0; i < 5; i++) assert.deepEqual(render({ key: `b${i}`, cue: 'MATCH_DRAW', prio: 2, at: 0, player: 'gui', other: 'bot1' }, seeded(i), h).clips.filter((x) => /_[abc]$/.test(x)), []);

  // whole events: game wins never for the game that ends a match; one result line per match
  for (const [f, n] of [['champions', 6], ['swiss', 6], ['single_elim', 8], ['double_elim', 6]] as const) {
    const states = await fullEvent(n, f, true);
    const cues = watch(states);
    const all = new Map<string, { games?: { winner: string }[] }>();
    for (const s of states) for (const m of [...(s.league?.matches ?? []), ...Object.values(s.ko?.em ?? {}), s.ko?.sf1, s.ko?.sf2, s.ko?.final].filter(Boolean) as { id?: string; key?: string }[]) all.set(String(m.id ?? m.key), m as never);
    for (const c of cues.filter((x) => x.cue === 'GAME_WIN')) {
      const [kind, id] = [c.key.slice(0, 2), c.key.slice(3)];
      const m = all.get(id)!, games = m.games ?? [];
      assert.ok(kind === 'g1' || kind === 'g2', c.key);
      const n2 = kind === 'g1' ? 1 : 2;
      assert.ok(games.length > n2, `${f}: ${c.key} — a game win is never the last game of its match`);
    }
    const perMatch = new Map<string, string[]>();
    for (const c of cues.filter((x) => /^(MATCH_WIN|MATCH_DRAW|RESULT|RESULT_UPSET|RESULT_COMEBACK|RESULT_EDGE|KO_ELIMINATED)$/.test(x.cue))) perMatch.set(c.key, [...(perMatch.get(c.key) ?? []), c.cue]);
    for (const [k, v] of perMatch) assert.equal(v.length, 1, `${f}: ${k} → ${v.join(' + ')}`);
    for (const c of cues.filter((x) => x.cue === 'MATCH_WIN')) assert.ok(c.player && c.other && c.player !== c.other);
    for (const c of cues.filter((x) => x.cue === 'MATCH_DRAW')) assert.ok(c.player && c.other);
    if (f === 'single_elim') assert.ok(!cues.some((c) => c.cue === 'MATCH_WIN' || c.cue === 'MATCH_DRAW'), 'knockout: the loser is out, KO_ELIMINATED speaks');
  }
});
