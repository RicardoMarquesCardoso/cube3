import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from './helpers';
import { fullEvent } from './fullevent';
import { ROSTER } from '../src/domain/profiles';
import { completed } from '../src/shared/commentary';
import { history, registryOrder, gamePct, isEdition, streak } from '../src/shared/history';
import type { EventState } from '../src/shared/engine';

const ids = ROSTER.map((p) => p.id);
const last = (xs: EventState[]) => xs[xs.length - 1];

test('only the operator marks an edition official; it can be undone, not on a cancelled protocol', async () => {
  const sim = new Sim();
  for (const p of ['gui', 'zeca', 'lomba', 'miguel']) assert.ok((await sim.enter(p)).ok);
  let r = await sim.act('zeca', { type: 'hostSetOfficial', official: true }); assert.equal(!r.ok && r.error, 'OPERATOR_ONLY');
  let s = await sim.must('gui', { type: 'hostSetOfficial', official: true }); assert.equal(s.official, true);
  s = await sim.must('gui', { type: 'hostSetOfficial', official: false }); assert.equal(s.official, false);
  await sim.must('gui', { type: 'hostCancel' });
  r = await sim.act('gui', { type: 'hostSetOfficial', official: true }); assert.equal(r.ok, false);
});

test('history counts official finished editions only, in date order', async () => {
  const a = last(await fullEvent(6, 'champions'));
  const b = last(await fullEvent(4, 'swiss'));
  assert.equal(a.phase, 'champion'); assert.equal(b.phase, 'champion');
  const offA = { ...a, official: true, createdAt: 1000 }, offB = { ...b, official: true, id: 'evt-b', createdAt: 2000 };
  assert.equal(isEdition(a), false);
  assert.equal(history([a, b], ids).editions.length, 0);
  const cancelled = { ...offA, id: 'evt-c', phase: 'cancelled' } as EventState;
  const h = history([offB, cancelled, offA], ids);
  assert.deepEqual(h.editions.map((e) => [e.n, e.id]), [[1, offA.id], [2, 'evt-b']]);
  // the champion of each edition has the title and first place
  for (const e of h.editions) {
    const p = h.profiles[e.champion];
    assert.ok(p.titleEds.includes(e.n));
    assert.equal(p.finishes.find((f) => f.n === e.n)!.place, 1);
  }
  // matches and games add up on both sides
  const all = [offA, offB].flatMap((s) => completed(s));
  const tot = Object.values(h.profiles).reduce((t, p) => ({ w: t.w + p.w, d: t.d + p.d, l: t.l + p.l, gw: t.gw + p.gw, gl: t.gl + p.gl }), { w: 0, d: 0, l: 0, gw: 0, gl: 0 });
  assert.equal(tot.w, tot.l); assert.equal(tot.gw, tot.gl);
  assert.equal(tot.w + tot.d / 2, all.length);
  // rivalries mirror each other
  for (const p of Object.values(h.profiles)) for (const r of p.rivals) {
    const o = h.profiles[r.id].rivals.find((x) => x.id === p.id)!;
    assert.deepEqual([o.w, o.d, o.l], [r.l, r.d, r.w]);
    assert.ok(r.streak && r.streak.n >= 1);
  }
  // played both: two editions; newest finish first
  const both = h.editions[0].players.filter((x) => h.editions[1].players.includes(x));
  for (const x of both) { assert.equal(h.profiles[x].editions, 2); assert.equal(h.profiles[x].finishes[0].n, 2); }
  // nobody else is invented
  assert.equal(h.profiles.fantasma.editions, 0); assert.equal(gamePct(h.profiles.fantasma), null);
  const order = registryOrder(h, ROSTER);
  assert.equal(order.length, ROSTER.length);
  assert.ok(h.profiles[order[0]].titles >= 1);
});

test('a head-to-head streak counts the latest run of equal results', () => {
  assert.deepEqual(streak(['L', 'W', 'W', 'W']), { r: 'W', n: 3 });
  assert.deepEqual(streak(['W', 'W', 'D']), { r: 'D', n: 1 });
  assert.deepEqual(streak(['L']), { r: 'L', n: 1 });
  assert.equal(streak([]), null);
});
