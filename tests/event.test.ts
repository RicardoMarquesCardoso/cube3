import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim, seeded } from './helpers';
import { handle } from '../server/handler';
import { ROSTER } from '../src/domain/profiles';
import { advance, hasDue, EventState, koAll, rankRows, seededRng, TRANSFER_MS, aheadMatch, canStart, playable, playingNow, freeMatchFor } from '../src/shared/engine';
import { totalPicks } from '../src/domain/draft';
import { standings } from '../src/domain/league';

const players = (n: number) => ROSTER.slice(0, n).map((p) => p.id);

async function lobby(sim: Sim, n: number) {
  const ps = players(n);
  for (const p of ps) { const r = await sim.enter(p); assert.ok(r.ok, `enter ${p}: ${!r.ok && r.error}`); }
  return ps;
}
async function votes(sim: Sim, ps: string[], choose: (p: string, i: number, s: EventState) => string) {
  let s = await sim.state();
  for (const [i, p] of ps.entries()) s = await sim.must(p, { type: 'castVote', choice: choose(p, i, s) });
  return s;
}
/** every human votes for format f (runoffs/ties resolved by waiting); bots vote by themselves */
async function chooseFormat(sim: Sim, f: string) {
  let s = await sim.state();
  for (let i = 0; i < 8 && s.vote!.phase !== 'done'; i++) {
    if (s.vote!.phase === 'open') {
      for (const p of s.players) if (!p.startsWith('bot') && !s.vote!.cast[p]) s = await sim.must(p, { type: 'castVote', choice: s.vote!.options.includes(f) ? f : s.vote!.options[0] });
    } else { sim.wait(4000); s = await sim.must(s.players.find((p) => !p.startsWith('bot'))!, { type: 'tick' }); }
  }
  assert.equal(s.vote!.phase, 'done');
  return s;
}
async function draft(sim: Sim, ps: string[]) {
  let picks = 0;
  for (;;) {
    let s = await sim.state();
    if (s.phase !== 'draft') break;
    const d = s.draft!;
    if (d.transferUntil) { sim.t = Math.max(sim.t, d.transferUntil); await sim.must(ps[0], { type: 'tick' }); continue; }
    if (sim.t < d.startedAt) sim.t = d.startedAt;
    for (const p of ps) if (!d.confirmed[p]) s = await sim.must(p, { type: 'confirmPick' });
    picks++;
    sim.wait(1);
  }
  await buildDecks(sim);
  return picks;
}
/** deckbuilding: every human taps READY (bots are ready already) */
async function buildDecks(sim: Sim, wait = 600_000) {
  let s = await sim.state();
  if (s.phase !== 'deckbuilding') return s;
  sim.wait(wait);
  for (const p of s.players) if (s.phase === 'deckbuilding' && s.deck!.ready[p] === undefined) s = await sim.must(p, { type: 'deckReady', ready: true });
  return s;
}
async function league(sim: Sim, ps: string[]) {
  for (;;) {
    const s = await sim.state();
    if (s.phase !== 'league') return;
    const L = s.league!;
    for (const m of L.matches.filter((x) => x.round === L.round + 1 && x.status === 'ready')) {
      await sim.must(m.a, { type: 'matchStart', id: m.id });
      sim.wait(60_000);
      const r = sim.rng(), [a, b] = r < 0.4 ? [2, 0] : r < 0.6 ? [1, 1] : [0, 2];
      await sim.must(m.b, { type: 'matchReport', id: m.id, a, b });
      await sim.must(m.a, { type: 'matchConfirm', id: m.id });
    }
    await sim.must(ps[ps.length - 1], { type: 'nextRound' });
  }
}
/** plays games until the match is decided, winners in order, then both confirm */
async function playGames(sim: Sim, id: string, a: string, b: string, winners: string[]) {
  for (const w of winners) await sim.must(a, { type: 'gameEnd', id, loser: w === a ? b : a });
  return sim.must(b, { type: 'matchConfirm', id });
}
async function ko(sim: Sim) {
  for (let guard = 0; guard < 20; guard++) {
    const s = await sim.state();
    if (s.phase !== 'ko') return;
    for (const key of ['sf1', 'sf2', 'final'] as const) {
      const m = s.ko![key];
      if (!m || m.status === 'completed') continue;
      if (m.status === 'ready') { await sim.must(m.a, { type: 'matchStart', id: key }); break; }
      // first semi goes to game 3 to exercise the path
      await playGames(sim, key, m.a, m.b, key === 'sf1' ? [m.a, m.b, m.b] : [m.a, m.a]); break;
    }
  }
}

for (const n of [4, 5, 8, 10]) {
  test(`full event with ${n} players`, async () => {
    const sim = new Sim();
    const ps = await lobby(sim, n);
    let s = await sim.state();
    assert.equal(s.players.length, n); assert.equal(s.host, ps[0]);
    s = await sim.must(ps[0], { type: 'startVote' });
    assert.equal(s.phase, 'vote');
    s = await votes(sim, ps, () => 'VINTAGE');
    assert.equal(s.cube, 'VINTAGE');
    s = await sim.must(ps[1], { type: 'toFormatVote' });
    assert.deepEqual(s.vote!.options, ['champions', 'swiss_top4', 'swiss', ...(n >= 6 ? ['groups'] : []), 'single_elim', ...(n <= 8 ? ['double_elim'] : [])]);
    s = await chooseFormat(sim, 'champions');
    assert.equal(s.format, 'champions'); assert.equal(s.vote!.by, 'subjects');
    s = await sim.must(ps[2], { type: 'toSeating' });
    assert.deepEqual([...s.seats].sort(), [...ps].sort());
    await sim.must(ps[0], { type: 'beginDraft' });
    const picks = await draft(sim, ps);
    assert.equal(picks, totalPicks());
    s = await sim.state();
    assert.equal(s.phase, 'league');
    assert.equal(s.league!.schedule.length, n % 2 === 0 ? n - 1 : n);
    await league(sim, ps);
    s = await sim.state();
    assert.equal(s.phase, 'ko');
    if (n >= 6) assert.ok(s.ko!.sf1 && s.ko!.sf2); else assert.ok(!s.ko!.sf1 && s.ko!.final);
    const top = standings(s.players, s.league!.matches).map((x) => x.id);
    if (n < 6) assert.deepEqual([s.ko!.final!.a, s.ko!.final!.b], top.slice(0, 2));
    else assert.deepEqual([s.ko!.sf1!.a, s.ko!.sf1!.b, s.ko!.sf2!.a, s.ko!.sf2!.b], [top[0], top[3], top[1], top[2]]);
    await ko(sim);
    s = await sim.state();
    assert.equal(s.phase, 'champion');
    assert.ok(s.champion && ps.includes(s.champion));
    const row = await sim.store.load(sim.eventId);
    assert.equal(sim.store.rows.get(sim.eventId)!.active, false, 'finished event no longer active');
    const types = new Set(sim.store.telemetry.map((t) => t.type));
    for (const t of ['player_joined', 'event_created', 'vote_cast', 'vote_resolved', 'seating_assigned', 'pick_started', 'pick_confirmed', 'pick_completed', 'draft_completed', 'match_started', 'match_reported', 'match_confirmed', 'match_completed', 'game_ended', 'game_started', 'league_completed', 'event_completed'])
      assert.ok(types.has(t), `telemetry ${t}`);
    assert.ok(sim.store.telemetry.filter((t) => t.type === 'pick_confirmed').every((t) => (t.data.ms as number) >= 0), 'no negative pick times');
    assert.ok(row);
  });
}

test('a new protocol opens after the champion', async () => {
  const sim = new Sim();
  await lobby(sim, 4);
  const first = sim.eventId;
  sim.store.rows.get(first)!.active = false;
  const r = await sim.enter('gui');
  assert.ok(r.ok); assert.notEqual(r.eventId, first); assert.equal(r.state!.host, 'gui');
});

test('identity, operator and participant checks', async () => {
  const sim = new Sim();
  const ps = await lobby(sim, 4);
  // same profile from another device is refused; same device is welcome back
  let r = await sim.enter('zeca', 'tok_other_device_xxxxxxxxxxxx');
  assert.equal(!r.ok && r.error, 'IDENTITY_IN_USE');
  r = await sim.enter('zeca'); assert.ok(r.ok);
  // one device, one identity
  r = await sim.enter('marques', sim.tok('zeca')); assert.equal(!r.ok && r.error, 'DEVICE_HAS_IDENTITY');
  // only the operator starts the vote
  r = await sim.act('zeca', { type: 'startVote' }); assert.equal(!r.ok && r.error, 'OPERATOR_ONLY');
  // outsiders cannot act
  r = await sim.act('nobody', { type: 'tick' }, 'tok_stranger_xxxxxxxxxxxxxxxx'); assert.ok(r.ok); // tick is harmless
  r = await sim.act('nobody', { type: 'castVote', choice: 'VINTAGE' }, 'tok_stranger_xxxxxxxxxxxxxxxx'); assert.equal(!r.ok && r.error, 'NOT_A_PARTICIPANT');
  await sim.must('gui', { type: 'startVote' });
  r = await sim.act('nobody', { type: 'castVote', choice: 'VINTAGE' }, 'tok_stranger_xxxxxxxxxxxxxxxx'); assert.equal(!r.ok && r.error, 'NOT_A_PARTICIPANT');
  // joining a running protocol is refused
  r = await sim.enter('lagrifa'); assert.equal(!r.ok && r.error, 'WRONG_PHASE');
  // release + reclaim from a new phone
  await sim.must('gui', { type: 'hostRelease', player: 'lomba' });
  r = await sim.enter('lomba', 'tok_new_phone_xxxxxxxxxxxxxxx'); assert.ok(r.ok, String(!r.ok && r.error));
  r = await sim.act('lomba', { type: 'castVote', choice: 'MODERN' }); assert.equal(!r.ok && r.error, 'NOT_A_PARTICIPANT');
  r = await sim.act('lomba', { type: 'castVote', choice: 'MODERN' }, 'tok_new_phone_xxxxxxxxxxxxxxx'); assert.ok(r.ok);
  // invalid choice
  r = await sim.act('gui', { type: 'castVote', choice: 'LEGACY' }); assert.equal(!r.ok && r.error, 'INVALID_CHOICE');
  assert.deepEqual(ps.length, 4);
});

test('sealed votes: ballots never reach the public state; runoff then the Cube decides', async () => {
  const sim = new Sim();
  const ps = await lobby(sim, 4);
  await sim.must('gui', { type: 'startVote' });
  let s = await votes(sim, ps, (_p, i) => (i % 2 ? 'MODERN' : 'VINTAGE'));
  assert.ok(!JSON.stringify(s).includes('"gui":"VINTAGE"'));
  assert.equal(s.vote!.phase, 'reveal');
  assert.ok(hasDue(s, sim.t + 4000));
  sim.wait(4000);
  s = await sim.must('gui', { type: 'tick' });
  assert.equal(s.vote!.round, 2); assert.equal(s.vote!.phase, 'open');
  s = await votes(sim, ps, (_p, i) => (i % 2 ? 'MODERN' : 'VINTAGE'));
  assert.equal(s.vote!.phase, 'decide');
  // the client sees the decision as soon as time passes, before anyone commits it
  const view = advance(s, sim.t + 3500);
  assert.equal(view.vote!.phase, 'done'); assert.ok(view.cube);
  sim.wait(3500);
  s = await sim.must('zeca', { type: 'toFormatVote' }); // commits the pending decision first
  assert.equal(s.cube, view.cube); assert.equal(s.vote!.kind, 'format');
  // whoami returns my own sealed ballot only
  const w = await sim.act('zeca', { type: 'whoami' });
  assert.ok(w.ok);
});

test('draft: no confirming before the pick starts, retract, operator force, never auto-advances', async () => {
  const sim = new Sim();
  const ps = await lobby(sim, 4);
  await sim.must('gui', { type: 'startVote' });
  await votes(sim, ps, () => 'MODERN');
  await sim.must('gui', { type: 'toFormatVote' });
  await chooseFormat(sim, 'champions');
  await sim.must('gui', { type: 'toSeating' });
  let s = await sim.must('gui', { type: 'beginDraft' });
  let r = await sim.act('zeca', { type: 'confirmPick' }); assert.equal(!r.ok && r.error, 'PICK_NOT_STARTED');
  sim.t = s.draft!.startedAt;
  await sim.must('zeca', { type: 'confirmPick' });
  r = await sim.act('zeca', { type: 'confirmPick' }); assert.equal(!r.ok && r.error, 'ALREADY_CONFIRMED');
  s = await sim.must('zeca', { type: 'retract' }); assert.equal(s.draft!.confirmed.zeca, false);
  // timer runs out: alarm, but nothing moves
  sim.wait(10 * 60_000);
  s = await sim.must('gui', { type: 'tick' });
  assert.equal(s.draft!.alarmed, true); assert.equal(s.draft!.pos.pick, 1); assert.equal(s.draft!.transferUntil, 0);
  for (const p of ['gui', 'zeca', 'lomba']) await sim.must(p, { type: 'confirmPick' });
  r = await sim.act('zeca', { type: 'hostForceConfirm', player: 'miguel' }); assert.equal(!r.ok && r.error, 'OPERATOR_ONLY');
  s = await sim.must('gui', { type: 'hostForceConfirm', player: 'miguel' });
  assert.ok(s.draft!.transferUntil > 0);
  r = await sim.act('gui', { type: 'retract' }); assert.equal(!r.ok && r.error, 'TRANSFER_IN_PROGRESS');
  sim.wait(TRANSFER_MS + 300);
  s = await sim.must('lomba', { type: 'tick' });
  assert.equal(s.draft!.pos.pick, 2);
  assert.ok(sim.store.telemetry.some((t) => t.type === 'pick_confirmed' && t.data.forced));
});

test('one confirmation closes a match; dispute; operator correction; knockout', async () => {
  const sim = new Sim();
  const ps = await lobby(sim, 4);
  await sim.must('gui', { type: 'startVote' });
  await votes(sim, ps, () => 'MODERN');
  await sim.must('gui', { type: 'toFormatVote' });
  await chooseFormat(sim, 'champions');
  await sim.must('gui', { type: 'toSeating' });
  await sim.must('gui', { type: 'beginDraft' });
  await draft(sim, ps);
  let s = await sim.state();
  const m = s.league!.matches[0], other = ps.find((p) => p !== m.a && p !== m.b)!;
  let r = await sim.act(m.a, { type: 'matchReport', id: m.id, a: 2, b: 0 }); assert.equal(!r.ok && r.error, 'MATCH_NOT_RUNNING');
  r = await sim.act(other, { type: 'matchStart', id: m.id }); assert.equal(!r.ok && r.error, 'NOT_YOUR_MATCH');
  await sim.must(m.a, { type: 'matchStart', id: m.id });
  r = await sim.act(m.a, { type: 'matchReport', id: m.id, a: 3, b: 0 }); assert.equal(!r.ok && r.error, 'INVALID_SCORE');
  await sim.must(m.a, { type: 'matchReport', id: m.id, a: 2, b: 0 });
  r = await sim.act(other, { type: 'matchConfirm', id: m.id }); assert.equal(!r.ok && r.error, 'NOT_YOUR_MATCH');
  s = await sim.must(m.b, { type: 'matchDispute', id: m.id });
  assert.equal(s.league!.matches[0].status, 'in_progress');
  s = await sim.must(ps[3], { type: 'nextRound' }); assert.equal(s.league!.round, 0, 'rolling league: nextRound never skips an unfinished round');
  await sim.must(m.b, { type: 'matchReport', id: m.id, a: 0, b: 2 });
  await sim.must(m.a, { type: 'matchConfirm', id: m.id });
  s = await sim.must(ps[0], { type: 'hostSetMatch', id: m.id, a: 1, b: 1 });
  assert.deepEqual(s.league!.matches[0].score, { a: 1, b: 1 });
  await league(sim, ps);
  s = await sim.state();
  const f = s.ko!.final!;
  await sim.must(f.a, { type: 'matchStart', id: 'final' });
  await sim.must(f.a, { type: 'gameEnd', id: 'final', loser: f.b });
  s = await sim.must(f.b, { type: 'gameEnd', id: 'final', loser: f.b });
  assert.equal(s.ko!.final!.status, 'awaiting_confirmation'); assert.equal(s.phase, 'ko');
  assert.deepEqual(s.ko!.final!.score, { a: 2, b: 0 });
  s = await sim.must(f.b, { type: 'matchDispute', id: 'final' });
  assert.equal(s.ko!.final!.status, 'in_progress'); assert.equal(s.ko!.final!.games!.length, 1, 'last game reopened');
  s = await sim.must(f.b, { type: 'gameEnd', id: 'final', loser: f.a });
  assert.equal(s.ko!.final!.status, 'in_progress', '1–1 → game 3');
  s = await sim.must(ps.includes(s.host) ? s.host : ps[0], { type: 'hostSetKo', key: 'final', winner: f.b });
  assert.equal(s.phase, 'champion'); assert.equal(s.champion, f.b);
  assert.equal(s.ko!.final!.scoreLabel, '1\u20132');
  r = await sim.act(ps[0], { type: 'hostCancel' }); assert.equal(!r.ok && r.error, 'ALREADY_RESOLVED');
});

test('concurrent actions: optimistic retries keep every confirmation', async () => {
  const sim = new Sim();
  const ps = await lobby(sim, 8);
  await sim.must('gui', { type: 'startVote' });
  // all 8 vote at the same instant
  const rs = await Promise.all(ps.map((p) => sim.act(p, { type: 'castVote', choice: 'VINTAGE' })));
  assert.ok(rs.every((r) => r.ok), JSON.stringify(rs.filter((r) => !r.ok)));
  const s = await sim.state();
  assert.equal(s.vote!.phase, 'done'); assert.equal(s.cube, 'VINTAGE');
  assert.equal(sim.store.telemetry.filter((t) => t.type === 'vote_cast').length, 8);
});

test('stale protocol is closed and a new one opens', async () => {
  const sim = new Sim();
  await lobby(sim, 4);
  const old = sim.eventId;
  sim.wait(13 * 3600_000);
  const r = await sim.enter('marcelo');
  assert.ok(r.ok); assert.notEqual(r.eventId, old); assert.equal(r.state!.host, 'marcelo');
  assert.equal(sim.store.rows.get(old)!.state.phase, 'cancelled');
});

test('lobby: leave, kick, full, transfer', async () => {
  const sim = new Sim();
  const ps = await lobby(sim, 9);
  let s = await sim.must('zeca', { type: 'leave' }); assert.ok(!s.players.includes('zeca'));
  let r = await sim.enter('fantasma'); assert.ok(r.ok);
  s = await sim.must('gui', { type: 'hostKick', player: 'fantasma' }); assert.ok(!s.players.includes('fantasma'));
  s = await sim.must('gui', { type: 'hostTransfer', player: 'lomba' }); assert.equal(s.host, 'lomba');
  r = await sim.act('gui', { type: 'startVote' }); assert.equal(!r.ok && r.error, 'OPERATOR_ONLY');
  s = await sim.must('lomba', { type: 'leave' }); assert.equal(s.host, s.players[0]);
  assert.equal(ps.length, 9);
});

test('a protocol holds at most 10 subjects', async () => {
  const { apply, createEvent } = await import('../src/shared/engine');
  let { state, secret } = createEvent('evt-x', 'EVT-X', 'gui', 'h'.repeat(20), 0);
  state = { ...state, players: ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'a9', 'gui'] };
  const r = apply(state, secret, { type: 'join', player: 'zeca', tokenHash: 'z'.repeat(20) }, { now: 1, rng: Math.random, actor: null });
  assert.equal(!r.ok && r.error, 'PROTOCOL_FULL');
});

async function toLeague(sim: Sim, n: number) {
  const ps = await lobby(sim, n);
  await sim.must(ps[0], { type: 'startVote' });
  await votes(sim, ps, () => 'MODERN');
  await sim.must(ps[0], { type: 'toFormatVote' });
  await chooseFormat(sim, 'champions');
  await sim.must(ps[0], { type: 'toSeating' });
  await sim.must(ps[0], { type: 'beginDraft' });
  await draft(sim, ps);
  return ps;
}
async function playLeague(sim: Sim, ps: string[], score: (m: { a: string; b: string }) => [number, number]) {
  for (;;) {
    const s = await sim.state();
    if (s.phase !== 'league') return;
    const L = s.league!;
    for (const m of L.matches.filter((x) => x.round === L.round + 1 && x.status === 'ready')) {
      const [a, b] = score(m);
      await sim.must(m.a, { type: 'matchStart', id: m.id });
      await sim.must(m.a, { type: 'matchReport', id: m.id, a, b });
      await sim.must(m.b, { type: 'matchConfirm', id: m.id });
    }
    await sim.must(ps[0], { type: 'nextRound' });
  }
}
async function playKo(sim: Sim, pick: (m: { a: string; b: string }) => string) {
  for (let g = 0; g < 40; g++) {
    const s = await sim.state();
    if (s.phase !== 'ko') return;
    const all = [...Object.values(s.ko!.tb ?? {}), s.ko!.sf1, s.ko!.sf2, s.ko!.final].filter(Boolean) as any[];
    const m = all.find((x) => x.status !== 'completed');
    if (!m) throw new Error('stuck');
    if (m.status === 'ready') { await sim.must(m.a, { type: 'matchStart', id: m.key }); continue; }
    const w = pick(m);
    await playGames(sim, m.key, m.a, m.b, [w, w]);
  }
}

test('standings: head-to-head before game difference; shared places', async () => {
  const { standings } = await import('../src/domain/league');
  const M = (id: string, a: string, b: string, sa: number, sb: number) => ({ id, round: 1, table: 1, a, b, status: 'completed' as const, score: { a: sa, b: sb } });
  // A and B on 3 points; B beat A, A has better game difference → B first
  const rows = standings(['A', 'B', 'C'], [M('1', 'A', 'C', 2, 0), M('2', 'B', 'A', 1, 1), M('3', 'B', 'C', 0, 2), M('4', 'A', 'B', 0, 2)]);
  assert.equal(rows[0].id, 'B');
  const flat = standings(['A', 'B', 'C', 'D'], [M('1', 'A', 'B', 1, 1), M('2', 'C', 'D', 1, 1)]);
  assert.ok(flat.every((r) => r.rank === 1 && r.shared));
});

test('shared place across the cut: 4 tied for 2 slots → tiebreak → final → champion', async () => {
  const sim = new Sim();
  const ps = await toLeague(sim, 4);
  await playLeague(sim, ps, () => [1, 1]);
  let s = await sim.state();
  assert.equal(s.phase, 'ko'); assert.ok(s.ko!.po); assert.equal(s.ko!.po!.spots, 2);
  assert.equal(Object.keys(s.ko!.tb!).length, 2); assert.equal(s.ko!.final, null);
  await playKo(sim, (m) => m.a);
  s = await sim.state();
  assert.equal(s.phase, 'champion'); assert.ok(s.ko!.po!.done);
  assert.ok(sim.store.telemetry.some((t) => t.type === 'tiebreak_resolved'));
});

test('tiebreak with 3 tied for 1 slot uses a bye and a second round (8 players)', async () => {
  const sim = new Sim();
  const ps = await toLeague(sim, 8);
  // three strong players (gui, zeca, lomba) beat everyone else and draw among themselves → 3 level at the top… we need a tie at the cut:
  // make gui, zeca, lomba, miguel strong; miguel beats nobody among the strong; tie gui/zeca/lomba for places 1–3 and
  // camelo/afonso/marques for 4th by drawing everything else.
  const strong = ['gui', 'zeca', 'lomba'], mid = ['camelo', 'afonso', 'marques'];
  await playLeague(sim, ps, (m) => {
    const sa = strong.includes(m.a), sb = strong.includes(m.b);
    if (sa && !sb) return [2, 0]; if (sb && !sa) return [0, 2];
    const ma = mid.includes(m.a), mb = mid.includes(m.b);
    if (ma && !mb) return [2, 0]; if (mb && !ma) return [0, 2];
    return [1, 1];
  });
  let s = await sim.state();
  assert.ok(s.ko!.po, 'tiebreak expected');
  assert.equal(s.ko!.po!.spots, 1); assert.equal(s.ko!.po!.alive.length, 3);
  assert.equal(s.ko!.po!.byes.length, 1); assert.equal(s.ko!.po!.cur.length, 1);
  await playKo(sim, (m) => m.b);
  s = await sim.state();
  assert.equal(s.phase, 'champion'); assert.equal(s.ko!.po!.round, 2);
  const sf = [s.ko!.sf1!.a, s.ko!.sf1!.b, s.ko!.sf2!.a, s.ko!.sf2!.b];
  for (const p of strong) assert.ok(sf.includes(p));
});

test('odds: exact sums to the cut; IN/OUT only when certain', async () => {
  const { advanceOdds, oddsLabel } = await import('../src/domain/odds');
  const { roundRobin } = await import('../src/domain/league');
  const ps = ['a', 'b', 'c', 'd', 'e'];
  const sch = roundRobin(ps);
  const o = advanceOdds(ps, sch, [], 2);
  assert.equal(o.exact, true);
  const sum = [...o.by.values()].reduce((x, y) => x + y.p, 0);
  assert.ok(Math.abs(sum - 2) < 1e-9);
  for (const v of o.by.values()) assert.ok(Math.abs(v.p - 0.4) < 1e-9);
  const big = roundRobin(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']);
  const o2 = advanceOdds(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'], big, [], 4);
  assert.equal(o2.exact, false); assert.equal(o2.sims, 20000);
  assert.equal(oddsLabel({ p: 1, sure: true }), 'IN'); assert.equal(oddsLabel({ p: 0.004, sure: false }), '<1%');
});

test('operator can skip a pick, a pack, or the whole draft (tests)', async () => {
  const sim = new Sim();
  const ps = await lobby(sim, 4);
  await sim.must('gui', { type: 'startVote' });
  await votes(sim, ps, () => 'MODERN');
  await sim.must('gui', { type: 'toFormatVote' });
  await chooseFormat(sim, 'champions');
  await sim.must('gui', { type: 'toSeating' });
  await sim.must('gui', { type: 'beginDraft' });
  let r = await sim.act('zeca', { type: 'hostSkipDraft', scope: 'pick' }); assert.equal(!r.ok && r.error, 'OPERATOR_ONLY');
  let s = await sim.must('gui', { type: 'hostSkipDraft', scope: 'pick' });
  assert.ok(s.draft!.transferUntil > 0);
  sim.wait(TRANSFER_MS + 300); s = await sim.must('gui', { type: 'tick' });
  assert.deepEqual(s.draft!.pos, { pack: 1, pick: 2 });
  s = await sim.must('gui', { type: 'hostSkipDraft', scope: 'pack' });
  sim.wait(500); s = await sim.must('gui', { type: 'tick' });
  assert.deepEqual(s.draft!.pos, { pack: 2, pick: 1 });
  s = await sim.must('gui', { type: 'hostSkipDraft', scope: 'draft' });
  assert.equal(s.phase, 'deckbuilding');
  // deckbuilding: no time limit, ready can be undone, the operator can start play
  sim.wait(3 * 3600 * 1000);
  s = await sim.must('gui', { type: 'tick' });
  assert.equal(s.phase, 'deckbuilding', 'never times out');
  s = await sim.must('zeca', { type: 'deckReady', ready: true });
  assert.ok(s.deck!.ready.zeca);
  s = await sim.must('zeca', { type: 'deckReady', ready: false });
  assert.equal(s.deck!.ready.zeca, undefined);
  r = await sim.act('zeca', { type: 'hostStartPlay' }); assert.equal(!r.ok && r.error, 'OPERATOR_ONLY');
  s = await sim.must('gui', { type: 'hostStartPlay' });
  assert.equal(s.phase, 'league');
  assert.ok(sim.store.telemetry.some((t) => t.type === 'deckbuilding_completed' && t.data.forced === true && (t.data.ms as number) >= 3 * 3600 * 1000));
  assert.equal(sim.store.telemetry.filter((t) => t.type === 'draft_skipped').length, 3);
});

test('bots: 1 human + 7 bots play a whole event; bots vote, pick, counter-sign and play each other', async () => {
  const sim = new Sim();
  await sim.enter('gui');
  let r = await sim.act('gui', { type: 'hostAddBot' }); assert.ok(r.ok);
  for (let i = 0; i < 6; i++) await sim.must('gui', { type: 'hostAddBot' });
  let s = await sim.state();
  assert.equal(s.players.length, 8); assert.ok(s.players.includes('bot7'));
  r = await sim.enter('zeca'); assert.ok(r.ok);
  s = await sim.must('gui', { type: 'hostKick', player: 'bot7' });
  assert.equal(s.players.length, 8);
  r = await sim.act('gui', { type: 'hostTransfer', player: 'bot1' }); assert.equal(!r.ok && r.error, 'INVALID_PLAYER');
  s = await sim.must('gui', { type: 'startVote' });
  assert.equal(Object.keys(s.vote!.cast).length, 6, 'bots voted at once');
  s = await sim.must('gui', { type: 'castVote', choice: 'VINTAGE' });
  s = await sim.must('zeca', { type: 'castVote', choice: 'VINTAGE' });
  for (let i = 0; i < 4 && s.vote!.phase !== 'done'; i++) {
    sim.wait(4000); s = await sim.must('gui', { type: 'tick' });
    if (s.vote!.phase === 'open') { await sim.must('gui', { type: 'castVote', choice: s.vote!.options[0] }); s = await sim.must('zeca', { type: 'castVote', choice: s.vote!.options[0] }); }
  }
  assert.equal(s.vote!.phase, 'done');
  await sim.must('gui', { type: 'toFormatVote' });
  await chooseFormat(sim, 'champions');
  await sim.must('gui', { type: 'toSeating' });
  s = await sim.must('gui', { type: 'beginDraft' });
  assert.equal(Object.keys(s.draft!.confirmed).length, 0, 'bots wait for the pick to start');
  // humans pick; bots join in when the pick starts
  for (let guard = 0; guard < 400; guard++) {
    s = await sim.state();
    if (s.phase !== 'draft') break;
    const d = s.draft!;
    if (d.transferUntil) { sim.t = Math.max(sim.t, d.transferUntil); await sim.must('gui', { type: 'tick' }); continue; }
    if (sim.t < d.startedAt) sim.t = d.startedAt;
    for (const p of ['gui', 'zeca']) if (!d.confirmed[p]) await sim.must(p, { type: 'confirmPick' });
    s = await sim.state();
    if (!s.draft!.transferUntil) { s = await sim.must('gui', { type: 'tick' }); }
  }
  s = await sim.state();
  assert.equal(s.phase, 'deckbuilding');
  assert.equal(Object.keys(s.deck!.ready).length, 6, 'bots are ready at once');
  s = await buildDecks(sim);
  assert.equal(s.phase, 'league');
  // league: bot-vs-bot matches already played; humans report, bots counter-sign
  for (let guard = 0; guard < 20 && s.phase === 'league'; guard++) {
    const L = s.league!;
    for (const m of L.matches.filter((x) => x.round === L.round + 1 && x.status !== 'completed')) {
      const h = ['gui', 'zeca'].includes(m.a) ? m.a : m.b;
      if (m.status === 'ready') await sim.must(h, { type: 'matchStart', id: m.id });
      const cur = (await sim.state()).league!.matches.find((x) => x.id === m.id)!;
      if (cur.status === 'in_progress') await sim.must(h, { type: 'matchReport', id: m.id, a: h === m.a ? 2 : 0, b: h === m.b ? 2 : 0 });
      const after = (await sim.state()).league!.matches.find((x) => x.id === m.id)!;
      if (after.status === 'awaiting_confirmation') await sim.must(h === m.a ? m.b : m.a, { type: 'matchConfirm', id: m.id });
    }
    s = await sim.must('gui', { type: 'nextRound' });
  }
  assert.equal(s.phase, 'ko');
  for (let guard = 0; guard < 30 && s.phase === 'ko'; guard++) {
    const all = [...Object.values(s.ko!.tb ?? {}), s.ko!.sf1, s.ko!.sf2, s.ko!.final].filter(Boolean) as any[];
    const m = all.find((x) => x.status !== 'completed');
    if (!m) break;
    const h = ['gui', 'zeca'].find((p) => p === m.a || p === m.b)!;
    assert.ok(h, 'only matches with humans are left');
    if (m.status === 'ready') { s = await sim.must(h, { type: 'matchStart', id: m.key }); continue; }
    const other = h === m.a ? m.b : m.a;
    await sim.must(h, { type: 'gameEnd', id: m.key, loser: other });
    s = await sim.must(h, { type: 'gameEnd', id: m.key, loser: other });
    // a bot opponent confirms by itself; otherwise one tap from the human closes it
    const k = [...Object.values(s.ko?.tb ?? {}), s.ko?.sf1, s.ko?.sf2, s.ko?.final].find((x) => x && x.key === m.key);
    if (s.phase === 'ko' && k && k.status === 'awaiting_confirmation') s = await sim.must(h, { type: 'matchConfirm', id: m.key });
  }
  assert.equal(s.phase, 'champion');
  assert.ok(sim.store.telemetry.some((t) => t.type === 'pick_confirmed' && t.data.bot));
});

test('match console: games, running score, one confirmation, undo, synced life', async () => {
  const sim = new Sim();
  const ps = await lobby(sim, 4);
  await sim.must('gui', { type: 'startVote' });
  await votes(sim, ps, () => 'MODERN');
  await sim.must('gui', { type: 'toFormatVote' });
  await chooseFormat(sim, 'champions');
  await sim.must('gui', { type: 'toSeating' });
  await sim.must('gui', { type: 'beginDraft' });
  await draft(sim, ps);
  let s = await sim.state();
  const m = s.league!.matches[0], other = ps.find((p) => p !== m.a && p !== m.b)!;
  // lives refused before the match runs
  let r = await sim.life(m.a, m.id, 1, [{ side: 1, d: -3 }]); assert.equal(!r.ok && r.error, 'MATCH_NOT_RUNNING');
  await sim.must(m.a, { type: 'matchStart', id: m.id });
  r = await sim.life(other, m.id, 1, [{ side: 1, d: -3 }]); assert.equal(!r.ok && r.error, 'NOT_YOUR_MATCH');
  r = await sim.life(m.a, m.id, 2, [{ side: 1, d: -3 }]); assert.equal(!r.ok && r.error, 'STALE_GAME');
  // both phones tap at the same time: deltas merge
  const [x, y] = await Promise.all([sim.life(m.a, m.id, 1, [{ side: 1, d: -3 }]), sim.life(m.b, m.id, 1, [{ side: 0, d: -5 }])]);
  assert.ok(x.ok && y.ok);
  sim.wait(10_000);
  r = await sim.life(m.b, m.id, 1, [{ side: 1, d: -17 }]);
  assert.ok(r.ok); assert.deepEqual(r.life!.life, [15, 0]); assert.ok(r.life!.curve.length >= 2);
  // game 1 to A by life; record keeps life and curve
  s = await sim.must(m.b, { type: 'gameEnd', id: m.id, loser: m.b, game: 1 });
  let cur = s.league!.matches[0];
  assert.equal(cur.games![0].by, 'life'); assert.deepEqual(cur.games![0].life, [15, 0]); assert.equal(cur.status, 'in_progress');
  // stale double tap of the same game end is refused
  r = await sim.act(m.a, { type: 'gameEnd', id: m.id, loser: m.b, game: 1 }); assert.equal(!r.ok && r.error, 'STALE_GAME');
  // game 2: new game starts at 20; B concedes nothing, A concedes
  r = await sim.life(m.a, m.id, 2, [{ side: 0, d: -1 }]); assert.deepEqual(r.ok && r.life!.life, [19, 20]);
  s = await sim.must(m.a, { type: 'gameEnd', id: m.id, loser: m.a });
  cur = s.league!.matches[0];
  assert.equal(cur.games![1].by, 'concede');
  assert.equal(cur.status, 'awaiting_confirmation', 'league: 2 games → 1–1 draw');
  assert.deepEqual(cur.score, { a: 1, b: 1 });
  // undo last game → play continues
  s = await sim.must(m.b, { type: 'gameUndo', id: m.id });
  assert.equal(s.league!.matches[0].status, 'in_progress'); assert.equal(s.league!.matches[0].games!.length, 1);
  s = await sim.must(m.a, { type: 'gameEnd', id: m.id, loser: m.b });
  assert.deepEqual(s.league!.matches[0].score, { a: 2, b: 0 });
  r = await sim.act(other, { type: 'matchConfirm', id: m.id }); assert.equal(!r.ok && r.error, 'NOT_YOUR_MATCH');
  s = await sim.must(m.b, { type: 'matchConfirm', id: m.id });
  assert.equal(s.league!.matches[0].status, 'completed', 'one tap on one phone is enough');
  r = await sim.act(m.a, { type: 'matchDispute', id: m.id }); assert.equal(!r.ok && r.error, 'NOTHING_TO_CONFIRM', 'after confirmation only the operator corrects');
  r = await sim.life(m.a, m.id, 3, [{ side: 0, d: -1 }]); assert.equal(!r.ok && r.error, 'MATCH_NOT_RUNNING');
  assert.ok(sim.store.telemetry.some((t) => t.type === 'game_ended' && t.data.by === 'life'));
});

test('the operator can run any match from their phone', async () => {
  const sim = new Sim();
  const ps = await lobby(sim, 4);
  await sim.must('gui', { type: 'startVote' });
  await votes(sim, ps, () => 'MODERN');
  await sim.must('gui', { type: 'toFormatVote' });
  await chooseFormat(sim, 'champions');
  await sim.must('gui', { type: 'toSeating' });
  await sim.must('gui', { type: 'beginDraft' });
  await draft(sim, ps);
  let s = await sim.state();
  const m = s.league!.matches.find((x) => x.a !== s.host && x.b !== s.host)!;
  const nobody = ps.find((p) => p !== s.host && p !== m.a && p !== m.b)!;
  let r = await sim.act(nobody, { type: 'matchStart', id: m.id }); assert.equal(!r.ok && r.error, 'NOT_YOUR_MATCH');
  await sim.must(s.host, { type: 'matchStart', id: m.id });
  r = await sim.life(s.host, m.id, 1, [{ side: 0, d: -20 }]); assert.ok(r.ok);
  await sim.must(s.host, { type: 'gameEnd', id: m.id, loser: m.a });
  await sim.must(s.host, { type: 'gameEnd', id: m.id, loser: m.b });
  s = await sim.must(s.host, { type: 'matchConfirm', id: m.id });
  const done = s.league!.matches.find((x) => x.id === m.id)!;
  assert.equal(done.status, 'completed'); assert.deepEqual(done.score, { a: 1, b: 1 }); assert.equal(done.games![0].by, 'life');
});

// ───────── formats: swiss, swiss + top 4, single elimination ─────────
async function toFormat(sim: Sim, n: number, f: string) {
  const ps = await lobby(sim, n);
  await sim.must(ps[0], { type: 'startVote' });
  await votes(sim, ps, () => 'MODERN');
  await sim.must(ps[0], { type: 'toFormatVote' });
  const s = await chooseFormat(sim, f);
  assert.equal(s.format, f);
  await sim.must(ps[0], { type: 'toSeating' });
  await sim.must(ps[0], { type: 'beginDraft' });
  await draft(sim, ps);
  return ps;
}
/** plays the current league round: random results through the match console actions */
async function playRound(sim: Sim) {
  const s = await sim.state(), L = s.league!;
  for (const m of L.matches.filter((x) => x.round === L.round + 1 && x.status !== 'completed')) {
    if (m.status === 'ready') await sim.must(m.a, { type: 'matchStart', id: m.id });
    for (let g = 0; g < 2; g++) await sim.must(m.a, { type: 'gameEnd', id: m.id, loser: sim.rng() < 0.5 ? m.a : m.b });
    await sim.must(m.b, { type: 'matchConfirm', id: m.id });
  }
}
async function playAllKo(sim: Sim) {
  for (let guard = 0; guard < 60; guard++) {
    const s = await sim.state();
    if (s.phase !== 'ko') return s;
    const m = koAll(s.ko).find((x) => x.status !== 'completed');
    if (!m) throw new Error('knockout stuck');
    if (m.status === 'ready') { await sim.must(m.a, { type: 'matchStart', id: m.key }); continue; }
    const w = sim.rng() < 0.5 ? m.a : m.b, l = w === m.a ? m.b : m.a;
    await sim.must(m.a, { type: 'gameEnd', id: m.key, loser: l });
    await sim.must(m.a, { type: 'gameEnd', id: m.key, loser: l });
    await sim.must(m.b, { type: 'matchConfirm', id: m.key });
  }
  return sim.state();
}

test('swiss pairing: no rematches, one bye per player at most, lowest-placed gets the bye', async () => {
  const { swissPair, swissStandings } = await import('../src/domain/swiss');
  const { seeded } = await import('./helpers');
  for (const n of [4, 5, 6, 7, 8, 9, 10]) {
    for (let seed = 1; seed <= 20; seed++) {
      const rng = seeded(seed), ps = ROSTER.slice(0, n).map((p) => p.id);
      const matches: any[] = [], byes: Record<string, string> = {};
      const rounds = Math.max(2, Math.ceil(Math.log2(n)));
      for (let r = 1; r <= rounds; r++) {
        const before = swissStandings(ps, matches, byes);
        const rd = swissPair(ps, matches, byes, rng);
        const seen = new Set(matches.map((m) => [m.a, m.b].sort().join('|')));
        for (const [a, b] of rd.pairs) assert.ok(!seen.has([a, b].sort().join('|')), `n=${n} seed=${seed} r=${r}: rematch ${a}-${b}`);
        const inRound = rd.pairs.flat().concat(rd.bye ? [rd.bye] : []);
        assert.equal(new Set(inRound).size, n, 'everyone exactly once');
        if (rd.bye) {
          assert.ok(!Object.values(byes).includes(rd.bye), 'second bye');
          const without = before.filter((x) => !Object.values(byes).includes(x.id));
          const minPts = Math.min(...without.map((x) => x.points));
          assert.equal(before.find((x) => x.id === rd.bye)!.points, minPts, `n=${n} seed=${seed} r=${r}: bye must go to the lowest score without a bye`);
          byes[String(r)] = rd.bye;
        }
        rd.pairs.forEach(([a, b], i) => { const x = rng(); matches.push({ id: `r${r}t${i}`, round: r, table: i, a, b, status: 'completed', score: x < 0.4 ? { a: 2, b: 0 } : x < 0.6 ? { a: 1, b: 1 } : { a: 0, b: 2 } }); });
      }
    }
  }
});

test('swiss standings: points, then Buchholz, then game difference — explicit example', async () => {
  const { swissStandings } = await import('../src/domain/swiss');
  const M = (id: string, a: string, b: string, sa: number, sb: number) => ({ id, round: 1, table: 1, a, b, status: 'completed' as const, score: { a: sa, b: sb } });
  // A beat C, B beat D (round 1); A lost to D... build: A and B both on 3 points.
  const ms = [M('1', 'A', 'C', 2, 0), M('2', 'B', 'D', 2, 0), M('3', 'A', 'B', 1, 1), M('4', 'C', 'D', 2, 0)];
  // points: A 4, B 4, C 3, D 0. Buchholz: A = B(4)+C(3)=7 ; B = D(0)+A(4)=4 → A above B
  const rows = swissStandings(['A', 'B', 'C', 'D'], ms, {});
  assert.deepEqual(rows.map((r) => r.id), ['A', 'B', 'C', 'D']);
  assert.equal(rows[0].bh, 7); assert.equal(rows[1].bh, 4);
  // a bye is a 2–0 win and adds nothing to anyone's Buchholz
  const withBye = swissStandings(['A', 'B', 'C'], [M('1', 'A', 'B', 2, 0)], { '2': 'C' });
  const c = withBye.find((r) => r.id === 'C')!;
  assert.equal(c.points, 3); assert.equal(c.gameDiff, 2); assert.equal(c.bh, 0);
  // still level on everything → shared place
  const tie = swissStandings(['A', 'B'], [M('1', 'A', 'B', 1, 1)], {});
  assert.ok(tie[0].shared && tie[1].shared && tie[0].rank === 1 && tie[1].rank === 1);
});

for (const n of [4, 5, 7, 8, 10]) {
  test(`swiss with ${n} players: ${Math.max(2, Math.ceil(Math.log2(n)))} rounds, then the best record is champion`, async () => {
    const sim = new Sim();
    await toFormat(sim, n, 'swiss');
    let s = await sim.state();
    assert.equal(s.league!.kind, 'swiss'); assert.equal(s.league!.total, Math.max(2, Math.ceil(Math.log2(n))));
    // the phone's preview of the first round equals the server's (deterministic draw)
    for (let r = 0; r < 12 && s.phase === 'league'; r++) {
      await playRound(sim);
      s = await sim.must(s.players[0], { type: 'nextRound' });
    }
    if (s.phase === 'ko') s = await playAllKo(sim); // shared 1st → title tiebreak
    assert.equal(s.phase, 'champion');
    const pairs = s.league!.matches.map((m) => [m.a, m.b].sort().join('|'));
    assert.equal(new Set(pairs).size, pairs.length, 'no rematches');
    if (n % 2) assert.equal(Object.keys(s.league!.byes!).length, s.league!.total, 'one bye per round');
    const rows = rankRows(s);
    if (!rows[1] || rows[1].rank !== rows[0].rank) assert.equal(s.champion, rows[0].id);
  });
}

test('swiss: shared first place goes to a title tiebreak (best of 3)', async () => {
  const sim = new Sim();
  await toFormat(sim, 4, 'swiss');
  let s = await sim.state();
  // round 1 and 2: every match 1–1 → all level on points, Buchholz and game difference
  for (let r = 0; r < 2; r++) {
    const L = s.league!;
    for (const m of L.matches.filter((x) => x.round === L.round + 1)) {
      await sim.must(m.a, { type: 'matchStart', id: m.id });
      await sim.must(m.a, { type: 'gameEnd', id: m.id, loser: m.a });
      await sim.must(m.a, { type: 'gameEnd', id: m.id, loser: m.b });
      await sim.must(m.a, { type: 'matchConfirm', id: m.id });
    }
    s = await sim.must(s.players[0], { type: 'nextRound' });
  }
  assert.equal(s.phase, 'ko'); assert.equal(s.ko!.po!.cut, 1); assert.equal(s.ko!.po!.spots, 1);
  s = await playAllKo(sim);
  assert.equal(s.phase, 'champion'); assert.ok(s.champion);
});

for (const n of [6, 9]) {
  test(`swiss + top 4 with ${n} players: swiss rounds, then semifinals and final`, async () => {
    const sim = new Sim();
    await toFormat(sim, n, 'swiss_top4');
    let s = await sim.state();
    for (let r = 0; r < 12 && s.phase === 'league'; r++) { await playRound(sim); s = await sim.must(s.players[0], { type: 'nextRound' }); }
    assert.equal(s.phase, 'ko');
    if (!s.ko!.po) {
      const top = rankRows(s).slice(0, 4).map((r) => r.id);
      assert.deepEqual([s.ko!.sf1!.a, s.ko!.sf1!.b, s.ko!.sf2!.a, s.ko!.sf2!.b], [top[0], top[3], top[1], top[2]]);
    }
    s = await playAllKo(sim);
    assert.equal(s.phase, 'champion');
  });
}

for (const n of [4, 5, 6, 7, 8, 9, 10]) {
  test(`single elimination with ${n} players: random draw, byes, best of 3, one champion`, async () => {
    const sim = new Sim();
    await toFormat(sim, n, 'single_elim');
    let s = await sim.state();
    assert.equal(s.phase, 'ko'); assert.ok(s.ko!.el);
    const size = s.ko!.el!.size;
    assert.equal(size, n <= 4 ? 4 : n <= 8 ? 8 : 16);
    assert.deepEqual([...s.ko!.el!.seeds].sort(), [...s.players].sort());
    // every player appears in round 1 exactly once (a match or a bye)
    const r1 = Object.values(s.ko!.em ?? {}).filter((m) => m.key.startsWith('e1_')).flatMap((m) => [m.a, m.b]);
    const byes = s.ko!.el!.adv[1].filter((x) => x);
    if (size === 4) assert.equal(r1.length, 4);
    else assert.equal(new Set([...r1, ...byes]).size, n);
    s = await playAllKo(sim);
    assert.equal(s.phase, 'champion');
    // champion won log2(size) rounds minus a bye at most; nobody lost and played again
    const all = koAll(s.ko);
    const losers = all.map((m) => (m.winner === m.a ? m.b : m.a));
    assert.equal(new Set(losers).size, n - 1, 'everyone but the champion lost exactly once');
    assert.ok(!losers.includes(s.champion!));
    assert.equal(all.length, n - 1, 'n-1 matches');
  });
}

test('the elimination draw and swiss round 1 are the same on phone and server', async () => {
  const sim = new Sim();
  const ps = await lobby(sim, 7);
  await sim.must(ps[0], { type: 'startVote' });
  await votes(sim, ps, () => 'MODERN');
  await sim.must(ps[0], { type: 'toFormatVote' });
  await chooseFormat(sim, 'swiss');
  await sim.must(ps[0], { type: 'toSeating' });
  await sim.must(ps[0], { type: 'beginDraft' });
  // play to the last pick, then let the phone predict the transition
  await sim.must(ps[0], { type: 'hostSkipDraft', scope: 'draft' });
  const s = await buildDecks(sim);
  assert.equal(s.phase, 'league');
  const again = seededRng(`${s.id}:${s.createdAt}:swiss:1`);
  const { swissPair } = await import('../src/domain/swiss');
  assert.deepEqual(swissPair(s.players, [], {}, again), s.league!.schedule[0]);
});

test('live ADV: matches in progress use their score and life totals', async () => {
  const { gameChance, matchOutcome, advanceOdds } = await import('../src/domain/odds');
  assert.equal(gameChance([20, 20]), 0.5);
  assert.ok(gameChance([20, 5]) > 0.85 && gameChance([20, 5]) <= 0.95);
  assert.equal(gameChance([0, 7]), 0.05);
  const base = { id: 'r1t1', round: 1, table: 1, a: 'A', b: 'B' };
  assert.deepEqual(matchOutcome({ ...base, status: 'ready' } as any), [0.25, 0.5, 0.25]);
  // A won game 1, game 2 level → 50 % 2–0, 50 % 1–1, never 0–2
  const g1 = [{ n: 1, winner: 'A', by: 'life', startedAt: 0, endedAt: 1 }];
  assert.deepEqual(matchOutcome({ ...base, status: 'in_progress', games: g1 } as any), [0.5, 0.5, 0]);
  // ... and B nearly dead in game 2 → 2–0 very likely
  const o = matchOutcome({ ...base, status: 'in_progress', games: g1 } as any, { game: 2, life: [18, 2] });
  assert.ok(o[0] > 0.9 && o[2] === 0);
  // life totals of an older game are ignored
  assert.deepEqual(matchOutcome({ ...base, status: 'in_progress', games: g1 } as any, { game: 1, life: [18, 2] }), [0.5, 0.5, 0]);
  // whole table: 4 players, last round, A–B in progress with A 1–0 up and B at 2 life
  const sched = [{ pairs: [['A', 'B'], ['C', 'D']] as [string, string][], bye: null }];
  const ms: any[] = [{ ...base, status: 'in_progress', games: g1 }, { id: 'r1t2', round: 1, table: 2, a: 'C', b: 'D', status: 'ready' }];
  const flat = advanceOdds(['A', 'B', 'C', 'D'], sched, ms, 2);
  const live = advanceOdds(['A', 'B', 'C', 'D'], sched, ms, 2, { r1t1: { game: 2, life: [18, 2] } });
  assert.ok(live.by.get('A')!.p >= flat.by.get('A')!.p, 'A up 1–0 with B at 2 life should not be worse off');
  assert.ok(live.by.get('B')!.p < flat.by.get('B')!.p + 1e-9);
});

test('TV central: the operator links a code shown on the TV; only the operator can', async () => {
  const sim = new Sim();
  await lobby(sim, 4);
  let r = await sim.act('zeca', { type: 'hostLinkCentral', code: 'K7Q4MX' }); assert.equal(!r.ok && r.error, 'OPERATOR_ONLY');
  r = await sim.act('gui', { type: 'hostLinkCentral', code: 'K0Q' }); assert.equal(!r.ok && r.error, 'BAD_CODE');
  let s = await sim.must('gui', { type: 'hostLinkCentral', code: 'k7q-4mx' });
  assert.deepEqual(s.centrals, ['K7Q4MX']);
  s = await sim.must('gui', { type: 'hostUnlinkCentral', code: 'K7Q4MX' });
  assert.deepEqual(s.centrals, []);
});

// ───────── double elimination and groups (decided 09/12) ─────────
const lossesOf = (ms: { a: string; b: string; winner?: string; status: string }[]) => {
  const l = new Map<string, number>();
  for (const m of ms) if (m.status === 'completed' && m.winner) { const x = m.winner === m.a ? m.b : m.a; l.set(x, (l.get(x) ?? 0) + 1); }
  return l;
};
for (const n of [4, 5, 6, 7, 8]) {
  test(`double elimination with ${n} players: two lives, grand final, one champion`, async () => {
    const sim = new Sim();
    await toFormat(sim, n, 'double_elim');
    let s = await sim.state();
    assert.equal(s.phase, 'ko'); assert.ok(s.ko!.de);
    assert.equal(s.ko!.de!.size, n <= 4 ? 4 : 8);
    assert.deepEqual([...s.ko!.de!.seeds].sort(), [...s.players].sort());
    s = await playAllKo(sim);
    assert.equal(s.phase, 'champion');
    const all = koAll(s.ko), losses = lossesOf(all);
    for (const p of s.players) {
      if (p === s.champion) assert.ok((losses.get(p) ?? 0) <= 1, 'the champion lost at most once');
      else assert.equal(losses.get(p), 2, `${p} is out after exactly two losses`);
    }
    // nobody plays after their second loss
    const order = sim.store.telemetry.filter((t) => t.type === 'match_completed').map((t) => koAll(s.ko).find((m) => m.key === t.data.match)!);
    assert.equal(order.length, all.length);
    const seen = new Map<string, number>();
    for (const m of order) {
      for (const p of [m.a, m.b]) assert.ok((seen.get(p) ?? 0) < 2, `${p} played after being eliminated`);
      const l = m.winner === m.a ? m.b : m.a; seen.set(l, (seen.get(l) ?? 0) + 1);
    }
    assert.equal(all.length, 2 * n - 2 + (s.ko!.em?.gf2 ? 1 : 0));
  });
}
test('double elimination: the lower champion wins the grand final → grand final 2', async () => {
  const sim = new Sim();
  await toFormat(sim, 4, 'double_elim');
  let s = await sim.state();
  for (let guard = 0; guard < 30 && s.phase === 'ko'; guard++) {
    const m = koAll(s.ko).find((x) => x.status !== 'completed')!;
    if (m.status === 'ready') { s = await sim.must(m.a, { type: 'matchStart', id: m.key }); continue; }
    // the lower-bracket player (b) wins the grand final; elsewhere a wins
    const w = m.key === 'final' ? m.b : m.a, l = w === m.a ? m.b : m.a;
    await sim.must(m.a, { type: 'gameEnd', id: m.key, loser: l });
    await sim.must(m.a, { type: 'gameEnd', id: m.key, loser: l });
    s = await sim.must(m.b, { type: 'matchConfirm', id: m.key });
    if (m.key === 'final') {
      assert.equal(s.phase, 'ko', 'no champion after the first grand final');
      assert.ok(s.ko!.em!.gf2); assert.deepEqual([s.ko!.em!.gf2.a, s.ko!.em!.gf2.b], [m.a, m.b]);
    }
  }
  assert.equal(s.phase, 'champion');
  assert.equal(s.champion, s.ko!.em!.gf2.winner);
});
test('elimination round 1 follows the draft table: seat k plays seat k + 4 (8 players)', async () => {
  for (const f of ['single_elim', 'double_elim']) {
    const sim = new Sim();
    await toFormat(sim, 8, f);
    const s = await sim.state(), seats = s.seats;
    const r1 = Object.values(s.ko!.em ?? {}).filter((m) => /^[ew]1_/.test(m.key)).map((m) => [m.a, m.b].sort().join('|')).sort();
    const across = [0, 1, 2, 3].map((k) => [seats[k], seats[k + 4]].sort().join('|')).sort();
    assert.deepEqual(r1, across, f);
  }
});
test('elimination round 1 with byes: byes drawn, the others meet across the remaining table (6 players)', async () => {
  const { seatSeeds, seedOrder } = await import('../src/domain/bracket');
  const seats = ['A', 'B', 'C', 'D', 'E', 'F'];
  const seeds = seatSeeds(seats, seats, 8, seeded(5));
  assert.deepEqual([...seeds].sort(), seats);
  const byes = seeds.slice(0, 2), rest = seats.filter((p) => !byes.includes(p));
  const so = seedOrder(8), pairs: string[] = [];
  for (let i = 0; i < 8; i += 2) { const a = seeds[so[i] - 1], b = seeds[so[i + 1] - 1]; if (a && b) pairs.push([a, b].sort().join('|')); }
  assert.deepEqual(pairs.sort(), [0, 1].map((k) => [rest[k], rest[k + 2]].sort().join('|')).sort());
});
test('double elimination is only offered with 4–8 players; groups from 6', async () => {
  const { formatValidFor } = await import('../src/domain/event');
  for (let n = 4; n <= 10; n++) {
    assert.equal(formatValidFor('double_elim', n), n <= 8);
    assert.equal(formatValidFor('groups', n), n >= 6);
  }
});
for (const n of [6, 7, 8, 9, 10]) {
  test(`groups with ${n} players: group round robins, then crossed semifinals and final`, async () => {
    const { groupSizes, groupTables } = await import('../src/domain/groups');
    const sim = new Sim();
    await toFormat(sim, n, 'groups');
    let s = await sim.state();
    const L = s.league!;
    assert.equal(L.kind, 'groups');
    assert.deepEqual(L.groups!.map((g) => g.length), groupSizes(n));
    assert.deepEqual(L.groups!.flat().sort(), [...s.players].sort());
    for (let r = 0; r < 12 && s.phase === 'league'; r++) { await playRound(sim); s = await sim.must(s.players[0], { type: 'nextRound' }); }
    assert.equal(s.phase, 'ko');
    const groups = s.league!.groups!;
    // every match inside a group; everyone met everyone of their group once
    for (const m of s.league!.matches) assert.ok(groups.some((g) => g.includes(m.a) && g.includes(m.b)), 'no match across groups');
    assert.equal(s.league!.matches.length, groups.reduce((t, g) => t + (g.length * (g.length - 1)) / 2, 0));
    s = await playAllKo(sim);
    assert.equal(s.phase, 'champion');
    const sf = [s.ko!.sf1!, s.ko!.sf2!];
    const gOf = (p: string) => groups.findIndex((g) => g.includes(p));
    for (const m of sf) assert.notEqual(gOf(m.a), gOf(m.b), 'semifinals never inside one group');
    const q = sf.flatMap((m) => [m.a, m.b]);
    const tables = groupTables(groups, s.league!.matches);
    if (!s.ko!.po) {
      // without tiebreaks: the group winners are through, and (2 groups) the 2nds too
      for (const t of tables) assert.ok(q.includes(t[0].id));
      if (groups.length === 2) for (const t of tables) assert.ok(q.includes(t[1].id));
    }
    assert.ok(s.ko!.gc!.tag);
  });
}
test('groups: a shared 2nd place goes to a tiebreak inside the group', async () => {
  const sim = new Sim();
  await toFormat(sim, 6, 'groups');
  let s = await sim.state();
  // every match 1–1: in each group of 3 all are level → 3 tied for 2 slots
  for (let r = 0; r < 6 && s.phase === 'league'; r++) {
    const L = s.league!;
    for (const m of L.matches.filter((x) => x.round === L.round + 1)) {
      await sim.must(m.a, { type: 'matchStart', id: m.id });
      await sim.must(m.a, { type: 'gameEnd', id: m.id, loser: m.a });
      await sim.must(m.a, { type: 'gameEnd', id: m.id, loser: m.b });
      await sim.must(m.a, { type: 'matchConfirm', id: m.id });
    }
    s = await sim.must(s.players[0], { type: 'nextRound' });
  }
  assert.equal(s.phase, 'ko'); assert.ok(s.ko!.po); assert.equal(s.ko!.po!.grp, 0); assert.equal(s.ko!.po!.spots, 2);
  assert.ok(!s.ko!.sf1, 'no semifinals before the tiebreaks');
  s = await playAllKo(sim);
  assert.equal(s.phase, 'champion');
  const groups = s.league!.groups!;
  for (const g of groups) assert.equal([s.ko!.sf1!, s.ko!.sf2!].flatMap((m) => [m.a, m.b]).filter((p) => g.includes(p)).length, 2, 'two from each group');
});
test('groups: the best 2nd of three groups — points, game difference, then a tiebreak', async () => {
  const { bestSecond, groupSemis, rankWinners } = await import('../src/domain/groups');
  const row = (id: string, points: number, gameDiff: number) => ({ id, played: 2, won: 0, drawn: 0, lost: 0, points, gameDiff, h2h: 0, rank: 2, shared: false });
  assert.deepEqual(bestSecond([row('a', 3, 0), row('b', 4, -1), row('c', 3, 2)]), { best: 'b', tied: [] });
  assert.deepEqual(bestSecond([row('a', 3, 1), row('b', 3, 1), row('c', 3, 0)]), { best: null, tied: ['a', 'b'] });
  assert.deepEqual(rankWinners([row('A1', 4, 1), row('B1', 6, 0), row('C1', 4, 2)]), ['B1', 'C1', 'A1']);
  const groups = [['A1', 'A2', 'A3'], ['B1', 'B2', 'B3'], ['C1', 'C2', 'C3']], q = [['A1', 'A2'], ['B1', 'B2'], ['C1', 'C2']];
  // best 2nd from the best winner's group → best winner plays the 3rd winner
  assert.deepEqual(groupSemis(groups, q, 'B2', ['B1', 'C1', 'A1']).pairs, [['B1', 'A1'], ['C1', 'B2']]);
  assert.deepEqual(groupSemis(groups, q, 'A2', ['B1', 'C1', 'A1']).pairs, [['B1', 'A2'], ['C1', 'A1']]);
});

test('rolling rounds (Champions League, Groups): a match starts when both players are free; the round closes by itself', async () => {
  const sim = new Sim(); const ps = await lobby(sim, 6);
  await sim.must(ps[0], { type: 'startVote' });
  await votes(sim, ps, () => 'MODERN');
  await sim.must(ps[0], { type: 'toFormatVote' });
  await chooseFormat(sim, 'champions');
  await sim.must(ps[0], { type: 'toSeating' });
  await sim.must(ps[0], { type: 'beginDraft' });
  await draft(sim, ps);
  let s = await sim.state();
  const L = s.league!;
  assert.equal(L.matches.length, 15, 'every pairing exists from the start');
  const [m1] = L.matches.filter((m) => m.round === 1);
  // m1's players play round 2 against others: those matches wait until m1 and the others' round-1 matches are done
  const nxt = L.matches.find((m) => m.round === 2 && (m.a === m1.a || m.b === m1.a))!;
  let r = await sim.act(nxt.a, { type: 'matchStart', id: nxt.id }); assert.equal(!r.ok && r.error, 'PLAYERS_BUSY');
  const r1 = L.matches.filter((m) => m.round === 1);
  for (const m of r1) await sim.must(m.a, { type: 'matchStart', id: m.id });
  // finish only the round-1 matches of nxt's two players
  const needed = r1.filter((m) => [m.a, m.b].some((p) => p === nxt.a || p === nxt.b));
  for (const m of needed) { await sim.must(m.a, { type: 'matchReport', id: m.id, a: 2, b: 0 }); s = await sim.must(m.b, { type: 'matchConfirm', id: m.id }); }
  const left = r1.filter((m) => !needed.includes(m));
  assert.ok(left.length >= 1, 'a round-1 match is still being played');
  assert.equal(s.league!.round, 0, 'round 1 not closed yet');
  s = await sim.must(nxt.a, { type: 'matchStart', id: nxt.id });
  const started = s.league!.matches.find((m) => m.id === nxt.id)!;
  assert.equal(started.status, 'in_progress', 'round 2 starts while round 1 is still on');
  const busyTables = s.league!.matches.filter((m) => m.status === 'in_progress').map((m) => m.table);
  assert.equal(new Set(busyTables).size, busyTables.length, 'no two running matches share a table');
  for (const m of left) { await sim.must(m.a, { type: 'matchReport', id: m.id, a: 1, b: 1 }); s = await sim.must(m.b, { type: 'matchConfirm', id: m.id }); }
  assert.equal(s.league!.round, 1, 'the last round-1 result closes round 1');
  assert.ok(s.log.some((l) => /^ROUND 1\/5 CLOSED/.test(l)), s.log.join(' | '));
});

test('play ahead: free players whose next matches wait for busy opponents get a match to play meanwhile', async () => {
  const sim = new Sim(); const ps = await lobby(sim, 6);
  await sim.must(ps[0], { type: 'startVote' });
  await votes(sim, ps, () => 'MODERN');
  await sim.must(ps[0], { type: 'toFormatVote' });
  await chooseFormat(sim, 'champions');
  await sim.must(ps[0], { type: 'toSeating' });
  await sim.must(ps[0], { type: 'beginDraft' });
  await draft(sim, ps);
  let s = await sim.state();
  const r1 = s.league!.matches.filter((m) => m.round === 1);
  for (const m of r1) assert.equal(aheadMatch(s.league!, m.a), null, 'nobody is idle before the first match starts');
  for (const m of r1) await sim.must(m.a, { type: 'matchStart', id: m.id });
  const finish = async (m: { id: string; a: string; b: string }) => { await sim.must(m.a, { type: 'matchReport', id: m.id, a: 2, b: 0 }); s = await sim.must(m.b, { type: 'matchConfirm', id: m.id }); };
  await finish(r1[0]); await finish(r1[1]);
  // table 3 is still playing; play every match that is playable in calendar order, then see who is left idle
  for (let guard = 0; guard < 6; guard++) {
    const L = s.league!, run = L.matches.find((m) => m.status === 'ready' && canStart(L, m) && playable(L, m));
    if (!run) break;
    s = await sim.must(run.a, { type: 'matchStart', id: run.id });
    await finish(run);
  }
  const L = s.league!, busy = playingNow(L);
  const idle = ps.filter((p) => !busy.has(p));
  const sug = idle.map((p) => aheadMatch(L, p)).filter(Boolean);
  for (const m of sug) { assert.ok(canStart(L, m!)); assert.ok(!busy.has(m!.a) && !busy.has(m!.b)); }
  assert.ok(sug.length > 0, 'idle players get a suggestion: ' + idle.join(','));
  const m = sug[0]!;
  assert.ok(!playable(L, m), 'it is ahead of the calendar order');
  s = await sim.must(m.a, { type: 'matchStart', id: m.id });
  assert.equal(s.league!.matches.find((x) => x.id === m.id)!.status, 'in_progress');
  assert.equal(aheadMatch(s.league!, m.a), null, 'once playing, no more suggestions');
  assert.ok(m.round > s.league!.round + 1, 'a later round than the first unfinished one');
  const lr = await sim.life(m.a, m.id, 1, [{ side: 1, d: -3 }]);
  assert.ok(lr.ok, 'life taps work in a match of a later round: ' + (!lr.ok && lr.error));
});

test('away: a player who stepped away does not hold the others up; he can mark himself, the host can mark anyone', async () => {
  const sim = new Sim(); const ps = await lobby(sim, 6);
  await sim.must(ps[0], { type: 'startVote' });
  await votes(sim, ps, () => 'MODERN');
  await sim.must(ps[0], { type: 'toFormatVote' });
  await chooseFormat(sim, 'champions');
  await sim.must(ps[0], { type: 'toSeating' });
  await sim.must(ps[0], { type: 'beginDraft' });
  await draft(sim, ps);
  let s = await sim.state();
  const r1 = s.league!.matches.filter((m) => m.round === 1);
  const away = r1[0].a, other = r1[0].b;
  // only the player himself or the host may mark him
  const stranger = ps.find((p) => p !== away && p !== s.host)!;
  let r = await sim.act(stranger, { type: 'setAway', player: away, away: true }); assert.equal(!r.ok && r.error, 'OPERATOR_ONLY');
  s = await sim.must(away, { type: 'setAway', player: away, away: true });
  assert.deepEqual(s.away, [away]);
  r = await sim.act(away, { type: 'matchStart', id: r1[0].id }); assert.equal(!r.ok && r.error, 'PLAYERS_BUSY', 'an away player cannot start');
  // everyone else plays round 1; the away player's opponent is left free but blocked: with no away rule he'd get no ahead match
  for (const m of r1.slice(1)) await sim.must(m.a, { type: 'matchStart', id: m.id });
  for (const m of r1.slice(1)) { await sim.must(m.a, { type: 'matchReport', id: m.id, a: 2, b: 0 }); await sim.must(m.b, { type: 'matchConfirm', id: m.id }); }
  s = await sim.state();
  assert.equal(aheadMatch(s.league!, away, s.away), null, 'an away player gets no suggestion');
  const sug = aheadMatch(s.league!, other, s.away);
  assert.ok(sug, 'the away player\'s opponent is not left waiting: he gets a match to play');
  assert.ok(sug!.a !== away && sug!.b !== away, 'never a match against the away player');
  assert.ok(!aheadMatch(s.league!, other), 'without the away mark he would be told to wait (the dinner case)');
  s = await sim.must(s.host, { type: 'setAway', player: away, away: false });
  assert.deepEqual(s.away, []);
  s = await sim.must(away, { type: 'matchStart', id: r1[0].id });
  assert.equal(s.league!.matches.find((m) => m.id === r1[0].id)!.status, 'in_progress');
});

// ───────── C3-01: the operator's results close rounds too ─────────
for (const format of ['champions', 'groups'] as const) {
  test(`operator sets every ${format} result: rounds close and the league can be locked`, async () => {
    const sim = new Sim();
    const ps = await lobby(sim, format === 'groups' ? 6 : 4);
    await sim.must(ps[0], { type: 'startVote' });
    await votes(sim, ps, (_p, _i, s) => s.vote!.options[0]);
    await sim.must(ps[0], { type: 'toFormatVote' });
    await chooseFormat(sim, format);
    await sim.must(ps[0], { type: 'toSeating' });
    await sim.must(ps[0], { type: 'beginDraft' });
    await sim.must(ps[0], { type: 'hostSkipDraft', scope: 'draft' });
    await sim.must(ps[0], { type: 'hostStartPlay' });
    for (const m of (await sim.state()).league!.matches) await sim.must(ps[0], { type: 'hostSetMatch', id: m.id, a: 2, b: 0 });
    let s = await sim.state();
    assert.equal(s.league!.round, s.league!.schedule.length - 1);
    s = await sim.must(ps[0], { type: 'nextRound' });
    assert.equal(s.phase, 'ko');
  });
}

// ───────── C3-02: the operator role can be taken over ─────────
test('take over: a request plus a second player; the new operator releases the old identity', async () => {
  const sim = new Sim(); const ps = await lobby(sim, 4);
  await sim.must(ps[1], { type: 'takeOver' });
  assert.equal((await sim.act(ps[1], { type: 'takeOver' })).ok, false);
  const s = await sim.must(ps[2], { type: 'takeOver' });
  assert.equal(s.host, ps[1]);
  await sim.must(ps[1], { type: 'hostRelease', player: ps[0] });
  assert.ok((await sim.enter(ps[0], 'new_phone_' + 'y'.repeat(24))).ok);
});
test('take over: the operator keeps the role; requests lapse; alone it needs a wait', async () => {
  const sim = new Sim(); const ps = await lobby(sim, 3);
  await sim.must(ps[1], { type: 'takeOver' });
  assert.equal((await sim.must(ps[0], { type: 'dropTakeOver' })).claim, null);
  await sim.must(ps[1], { type: 'takeOver' });
  sim.wait(11 * 60_000);
  assert.equal((await sim.must(ps[2], { type: 'takeOver' })).host, ps[0]); // lapsed: a new request, not a confirmation
  const two = new Sim(); const qs = await lobby(two, 2);
  await two.must(qs[1], { type: 'takeOver' });
  assert.equal((await two.act(qs[1], { type: 'takeOver' })).ok, false);
  two.wait(2 * 60_000);
  assert.equal((await two.must(qs[1], { type: 'takeOver' })).host, qs[1]);
});

// ───────── C3-03: confirmed knockout results can be re-opened ─────────
async function toBracket(sim: Sim, n: number, format: string) {
  const ps = await lobby(sim, n);
  await sim.must(ps[0], { type: 'startVote' });
  await votes(sim, ps, (_p, _i, s) => s.vote!.options[0]);
  await sim.must(ps[0], { type: 'toFormatVote' });
  await chooseFormat(sim, format);
  await sim.must(ps[0], { type: 'toSeating' });
  await sim.must(ps[0], { type: 'beginDraft' });
  await sim.must(ps[0], { type: 'hostSkipDraft', scope: 'draft' });
  await sim.must(ps[0], { type: 'hostStartPlay' });
  return ps;
}
const open = (s: EventState) => koAll(s.ko).filter((m) => m.status !== 'completed');
const bracket = (s: EventState) => JSON.stringify(koAll(s.ko).map((m) => [m.key, m.a, m.b, m.status, m.winner ?? null]).sort());
for (const [format, n] of [['single_elim', 4], ['single_elim', 6], ['single_elim', 8], ['double_elim', 4], ['double_elim', 6], ['double_elim', 8]] as const) {
  test(`re-open ${format} ${n}: every result can be re-opened and replayed, through to the champion`, async () => {
    const sim = new Sim(); const ps = await toBracket(sim, n, format);
    let s = await sim.state(), guard = 0;
    while (s.phase === 'ko' && guard++ < 40) {
      const m = open(s)[0];
      const before = bracket(s);
      s = await sim.must(ps[0], { type: 'hostSetKo', key: m.key, winner: m.a });
      s = await sim.must(ps[0], { type: 'hostReopenKo', key: m.key });
      assert.equal(bracket(s), before, `re-open ${m.key}`);
      assert.equal(s.champion, null);
      s = await sim.must(ps[0], { type: 'hostSetKo', key: m.key, winner: m.a });
    }
    assert.equal(s.phase, 'champion');
  });
}
test('re-open: refused once a following match has started; an earlier semifinal removes the unstarted final', async () => {
  const sim = new Sim(); const ps = await toBracket(sim, 4, 'single_elim');
  let s = await sim.state();
  const [sf1, sf2] = open(s);
  await sim.must(ps[0], { type: 'hostSetKo', key: sf1.key, winner: sf1.a });
  s = await sim.must(ps[0], { type: 'hostSetKo', key: sf2.key, winner: sf2.a });
  assert.ok(s.ko!.final);
  s = await sim.must(ps[0], { type: 'hostReopenKo', key: sf1.key });
  assert.equal(s.ko!.final, null);
  s = await sim.must(ps[0], { type: 'hostSetKo', key: sf1.key, winner: sf1.b });
  assert.deepEqual([s.ko!.final!.a, s.ko!.final!.b].sort(), [sf1.b, sf2.a].sort());
  await sim.must(ps[0], { type: 'matchStart', id: 'final' });
  const r = await sim.act(ps[0], { type: 'hostReopenKo', key: sf1.key });
  assert.equal(!r.ok && r.error, 'NEXT_MATCH_STARTED');
  const other = ps.find((p) => p !== ps[0])!;
  assert.equal((await sim.act(other, { type: 'hostReopenKo', key: sf2.key })).ok, false);
});
test('re-open a tiebreak result after a shared cut; postgres key order does not matter', async () => {
  const sim = new Sim(); const ps = await toBracket(sim, 4, 'champions');
  for (const m of (await sim.state()).league!.matches) await sim.must(ps[0], { type: 'hostSetMatch', id: m.id, a: 1, b: 1 });
  let s = await sim.must(ps[0], { type: 'nextRound' });
  assert.ok(s.ko!.po);
  const before = bracket(s), m = open(s)[0];
  await sim.must(ps[0], { type: 'hostSetKo', key: m.key, winner: m.a });
  // jsonb hands objects back with their keys in another order
  const flip = (v: unknown): unknown => Array.isArray(v) ? v.map(flip) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, flip(x)])) : v;
  const row = sim.store.rows.get(sim.eventId)!; row.state = flip(row.state) as typeof row.state;
  s = await sim.must(ps[0], { type: 'hostReopenKo', key: m.key });
  assert.equal(bracket(s), before);
});

// ───────── C3-04: a re-sent batch of taps counts once ─────────
test('life: the same batch sent twice is applied once, also after other taps; a bad id is refused', async () => {
  const sim = new Sim(); await toBracket(sim, 4, 'champions');
  const m = (await sim.state()).league!.matches[0];
  await sim.must(m.a, { type: 'matchStart', id: m.id });
  const send = async (bid: string | undefined, d: number) => handle({ op: 'life', eventId: sim.eventId, token: sim.tok(m.a), id: m.id, game: 1, ops: [{ side: 0, d }], bid }, sim.store, sim.env);
  const life = async (bid: string | undefined, d: number) => { const r = await send(bid, d); assert.ok(r.ok); return r.ok ? r.life!.life[0] : 0; };
  assert.equal(await life('batch-0001', -5), 15);
  assert.equal(await life('batch-0002', -1), 14);
  assert.equal(await life('batch-0001', -5), 14);
  assert.equal(await life(undefined, -1), 13); // phones with the previous app keep working
  assert.equal((await send('x', -1)).ok, false);
});

// ───────── C3-05: group code ─────────
test('group code: asked only when the server has one; case and dashes do not matter', async () => {
  const sim = new Sim(); const env = { ...sim.env, groupCode: 'Mox-Pearl-77' };
  const enter = (code?: string) => handle({ op: 'enter', player: 'gui', token: 'device_' + 'z'.repeat(30), code }, sim.store, env);
  const a = await enter();
  assert.equal(!a.ok && a.error, 'NEED_GROUP_CODE');
  const b = await enter('black lotus');
  assert.equal(!b.ok && b.error, 'WRONG_GROUP_CODE');
  assert.equal(sim.store.rows.size, 0);
  assert.ok((await enter('mox pearl 77')).ok);
});

// ───────── C3-08: a late tap does not count for the next pick ─────────
test('pick: a confirmation or retraction carrying an older pick is refused', async () => {
  const sim = new Sim(); const ps = await lobby(sim, 4);
  await sim.must(ps[0], { type: 'startVote' });
  await votes(sim, ps, (_p, _i, s) => s.vote!.options[0]);
  await sim.must(ps[0], { type: 'toFormatVote' });
  await chooseFormat(sim, 'champions');
  await sim.must(ps[0], { type: 'toSeating' });
  let s = await sim.must(ps[0], { type: 'beginDraft' });
  sim.wait(Math.max(0, s.draft!.startedAt - sim.t) + 100);
  for (const p of ps) s = await sim.must(p, { type: 'confirmPick', pick: '1.1' });
  sim.wait(20_000);
  s = await sim.must(ps[0], { type: 'tick' });
  sim.wait(Math.max(0, s.draft!.startedAt - sim.t) + 100);
  assert.equal(`${s.draft!.pos.pack}.${s.draft!.pos.pick}`, '1.2');
  for (const type of ['confirmPick', 'retract'] as const) {
    const r = await sim.act(ps[1], { type, pick: '1.1' });
    assert.equal(!r.ok && r.error, 'STALE_PICK');
  }
  await sim.must(ps[1], { type: 'confirmPick', pick: '1.2' });
});

// ───────── C3-12: who can sit down now ─────────
test('free table: league pairs who can start; nothing while playing or away; knockout ready matches', async () => {
  const sim = new Sim(); const ps = await toBracket(sim, 4, 'champions');
  let s = await sim.state();
  const m = s.league!.matches.find((x) => x.round === 1)!;
  assert.deepEqual(freeMatchFor(s, m.a), { id: m.id, opp: m.b });
  s = await sim.must(m.a, { type: 'matchStart', id: m.id });
  assert.equal(freeMatchFor(s, m.a), null);
  const other = s.league!.matches.find((x) => x.round === 1 && x.id !== m.id)!;
  assert.equal(freeMatchFor(s, other.a)!.id, other.id);
  s = await sim.must(ps[0], { type: 'setAway', player: other.a, away: true });
  assert.equal(freeMatchFor(s, other.a), null);
  assert.equal(freeMatchFor(s, other.b), null);
  const ko = new Sim(); await toBracket(ko, 4, 'single_elim');
  const k = await ko.state();
  assert.equal(freeMatchFor(k, open(k)[0].a)!.id, open(k)[0].key);
});
