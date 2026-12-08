import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seeded } from './helpers';
import { fullEvent } from './fullevent';
import type { EventState } from '../src/shared/engine';
import { CUES, CUE, cuesFor, render, nextFrom, clipList, lineText, History, Spoken, Cue } from '../src/shared/narrator';

/** What the TV narrator would queue, state after state. */
function watch(states: EventState[]): Cue[] {
  const out: Cue[] = [], said = new Set<string>();
  let prev: EventState | null = null;
  for (const s of states) {
    for (const c of cuesFor(prev, s, s.createdAt)) if (!said.has(c.key)) { said.add(c.key); out.push(c); }
    prev = s;
  }
  return out;
}

test('narrator: a whole 8-player event gives each moment once, in order', async () => {
  const states = await fullEvent(8);
  const cues = watch(states), ids = cues.map((c) => c.cue);
  if (process.env.PEEK) { const h: History = {}, r = seeded(5); for (const c of cues) console.log(`${c.cue.padEnd(16)} ${render(c, r, h).text}`); }
  assert.equal(ids[0], 'SYSTEM_ONLINE');
  for (const c of ['PROTOCOL_OPEN', 'VOTE_RUNOFF', 'VOTE_DONE', 'FORMAT_SET', 'SEATING', 'DRAFT_START', 'BOOSTER_2', 'BOOSTER_3', 'DRAFT_COMPLETE', 'PLAY_START', 'ROUND_START', 'CUT', 'SUDDEN_DEATH', 'KO_ELIMINATED', 'FINAL_SET', 'PROTOCOL_END'])
    assert.ok(ids.includes(c), `cue ${c} — got ${ids.join(' ')}`);
  assert.ok(ids.includes('CHAMPION') || ids.includes('CHAMPION_UPSET'));
  assert.ok(ids.some((c) => c.startsWith('RESULT')));
  const once = (c: string) => ids.filter((x) => x === c).length;
  for (const c of ['PROTOCOL_OPEN', 'SEATING', 'DRAFT_START', 'BOOSTER_2', 'BOOSTER_3', 'DRAFT_COMPLETE', 'PLAY_START', 'CUT', 'FINAL_SET', 'PROTOCOL_END']) assert.equal(once(c), 1, c);
  // the draft speaks at the start of each booster, never on every pass (45 picks)
  assert.equal(ids.filter((c) => c === 'DRAFT_START' || c.startsWith('BOOSTER_')).length, 3);
  assert.deepEqual(cues.filter((c) => c.then).map((c) => c.then), ['PASS_LEFT', 'PASS_RIGHT', 'PASS_LEFT']);
  const order = ['PROTOCOL_OPEN', 'SEATING', 'DRAFT_START', 'DRAFT_COMPLETE', 'PLAY_START', 'CUT', 'FINAL_SET', 'PROTOCOL_END'].map((c) => ids.indexOf(c));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  // the knockout loser is named; the champion is named
  const ko = cues.filter((c) => c.cue === 'KO_ELIMINATED');
  assert.ok(ko.length >= 2, 'each semifinal (and tiebreak) loser; the final loser gets the champion line instead');
  assert.ok(ko.every((c) => c.player));
});

test('narrator: the TV linking mid-event says nothing from the backlog', async () => {
  const states = await fullEvent(4);
  const mid = states.findIndex((s) => s.phase === 'league');
  const cues = watch(states.slice(mid));
  assert.equal(cues[0].cue, 'SYSTEM_ONLINE');
  assert.ok(!cues.some((c) => ['PROTOCOL_OPEN', 'DRAFT_START', 'DRAFT_COMPLETE'].includes(c.cue)));
});

test('narrator: pick timer — one subject late is named once per booster; half the table late is the group line', () => {
  const T = 1_765_000_000_000;
  const base: EventState = {
    v: 1, id: 'e', code: 'E', createdAt: T, phase: 'draft', host: 'gui', players: ['gui', 'zeca', 'lomba', 'miguel'], cube: 'VINTAGE', format: 'champions',
    vote: null, seats: ['gui', 'zeca', 'lomba', 'miguel'], league: null, ko: null, champion: null, log: [], fx: [], fxSeq: 0, announce: null,
    draft: { pos: { pack: 1, pick: 3 }, confirmed: { gui: true, zeca: true, lomba: true }, startedAt: T, deadline: T + 130000, durationMs: 130000, transferUntil: 0, alarmed: false },
  };
  assert.deepEqual(cuesFor(base, base, T + 131000), [], 'not yet: 3 s of grace');
  const late = cuesFor(base, base, T + 134000);
  assert.equal(late.length, 1); assert.equal(late[0].cue, 'PICK_TIMEOUT'); assert.equal(late[0].player, 'miguel'); assert.equal(late[0].key, 'late:1:miguel');
  const slow = { ...base, draft: { ...base.draft!, confirmed: { gui: true } } };
  assert.equal(cuesFor(slow, slow, T + 136000)[0].cue, 'GROUP_SLOW');
  assert.equal(cuesFor(slow, slow, T + 136000)[0].key, 'slow:1');
  const fine = { ...base, draft: { ...base.draft!, confirmed: { gui: true, zeca: true, lomba: true, miguel: true } } };
  assert.deepEqual(cuesFor(fine, fine, T + 200000), []);
});

test('narrator: no variant repeats until all were said; names are their own clip', () => {
  const h: History = {}, rng = seeded(9), n = CUE.SEATING.lines.length, said: string[] = [];
  for (let i = 0; i < n; i++) said.push(render({ key: `k${i}`, cue: 'SEATING', prio: 2, at: 0 }, rng, h).segments[0].clip);
  assert.equal(new Set(said).size, n);
  const next = render({ key: 'x', cue: 'SEATING', prio: 2, at: 0 }, rng, h).segments[0].clip;
  assert.notEqual(next, said[n - 1], 'never the same line twice in a row');
  const r = render({ key: 'y', cue: 'KO_ELIMINATED', prio: 3, at: 0, player: 'marques' }, rng, h);
  assert.deepEqual(r.segments[0], { clip: 'name_marques', text: 'Marquês.' });
  assert.match(r.text, /^Marquês\. /);
  const b = render({ key: 'z', cue: 'BOOSTER_2', prio: 3, at: 0, then: 'PASS_RIGHT' }, rng, h);
  assert.equal(b.segments.length, 2); assert.match(b.segments[1].clip, /^pass_right_0\d$/);
});

test('narrator: recorded lines are preferred; the opening is four recorded clips in a row', () => {
  const have = new Set(['system_online', 'all_players_ready', 'tournament_welcome', 'tournament_purpose', 'tournament_start', 'draft_start']);
  const h: History = {}, rng = seeded(4);
  for (let i = 0; i < 3; i++) assert.deepEqual(render({ key: `o${i}`, cue: 'SYSTEM_ONLINE', prio: 2, at: 0 }, rng, h, have).segments.map((x) => x.clip), ['system_online']);
  const open = render({ key: 'p', cue: 'PROTOCOL_OPEN', prio: 3, at: 0 }, rng, h, have);
  assert.deepEqual(open.segments.map((x) => x.clip), ['all_players_ready', 'tournament_welcome', 'tournament_purpose', 'tournament_start']);
  assert.match(open.text, /^Excellent\. All specimens are accounted for\. We may proceed\. Welcome, contestants\./);
  const d = render({ key: 'd', cue: 'DRAFT_START', prio: 3, at: 0, then: 'PASS_LEFT' }, rng, h, have);
  assert.equal(d.segments[0].clip, 'draft_start'); assert.match(d.segments[1].clip, /^pass_left_0\d$/, 'the direction is still said (browser voice until recorded)');
  // without recordings every variant is in the pool
  const seen = new Set<string>(); const h2: History = {};
  for (let i = 0; i < 10; i++) seen.add(render({ key: `s${i}`, cue: 'SYSTEM_ONLINE', prio: 2, at: 0 }, rng, h2).segments[0].clip);
  assert.equal(seen.size, CUE.SYSTEM_ONLINE.lines.length);
});

test('narrator queue: one at a time, priority first, low lines only after a long silence, stale lines dropped', () => {
  const line = (key: string, prio: Spoken['prio'], at: number): Spoken => ({ key, cue: 'X', prio, at, segments: [], text: key });
  const q = [line('low', 1, 0), line('high', 3, 100), line('norm', 2, 50)];
  const never = -1e9;
  assert.equal(nextFrom(q, 1000, never).line?.key, 'high');
  assert.equal(nextFrom(q, 1000, never).rest.length, 2);
  assert.equal(nextFrom(q, 1000, 900).line, null, 'pause after the last line');
  assert.equal(nextFrom(q, 5000, 900).line?.key, 'high', 'after the pause');
  assert.equal(nextFrom([line('low', 1, 9000)], 10000, 0).line, null, 'a low line needs 20 s of silence');
  assert.equal(nextFrom([line('low', 1, 25000)], 30000, 0).line?.key, 'low');
  assert.deepEqual(nextFrom([line('low', 1, 0)], 30000, never).rest, [], 'stale low line dropped');
});

test('narrator lines follow the voice rules', () => {
  for (const c of CUES) for (const t of c.lines.map((_, i) => lineText(c.id, i))) {
    assert.ok(!/!/.test(t), `no exclamation: ${t}`);
    assert.ok(/[.]$/.test(t), `ends with a full stop: ${t}`);
    assert.ok(!/\b[A-Z]{2,}\b/.test(t), `no shouting: ${t}`);
    if (c.lines.length && typeof c.lines[0] === 'string') assert.ok(t.length <= 110 || /contestants|specimens|selection/.test(t), `short: ${t}`);
    assert.ok(!/\bcard|\bcards\b|mana|creature|spell/i.test(t), `never talks about cards: ${t}`);
  }
  const ids = clipList().map((r) => r.clip);
  assert.equal(new Set(ids).size, ids.length);
  for (const c of CUES) assert.ok(c.lines.length >= 3, c.id);
});
