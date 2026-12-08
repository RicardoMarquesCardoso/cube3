import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fullEvent } from './fullevent';
import type { EventState } from '../src/shared/engine';
import { momentsFor, nextMoment, woundOf, Moment, MATCH_GAP_MS, MOMENT_TTL_MS } from '../src/shared/moments';

function watch(states: EventState[]): Moment[] {
  const out: Moment[] = [], seen = new Set<string>();
  let prev: EventState | null = null;
  for (const s of states) {
    for (const m of momentsFor(prev, s, s.createdAt)) if (!seen.has(m.key)) { seen.add(m.key); out.push(m); }
    prev = s;
  }
  return out;
}

test('moments: a whole 8-player event — every decided league match, the 1–1 face-off, the knockout losers; not the final', async () => {
  const states = await fullEvent(8);
  const ms = watch(states);
  const last = states[states.length - 1];
  const decided = last.league!.matches.filter((m) => m.score && m.score.a !== m.score.b).length;
  const match = ms.filter((m) => m.kind === 'match');
  assert.equal(match.length, decided, 'one per league match with a winner (draws have none)');
  for (const m of match) {
    if (m.kind !== 'match') continue;
    assert.notEqual(m.winner, m.loser);
    assert.match(m.score, /^2–[01]$/);
    assert.equal(m.sweep, m.score === '2–0');
    assert.ok(Number(m.points.after) >= Number(m.points.before) + 3, 'a win is worth 3 points');
    assert.ok(m.adv, 'Champions League: ADV before → after');
  }
  const games = ms.filter((m) => m.kind === 'game');
  const koMatches = 1 + 2; // two semifinals and the final
  assert.ok(games.length >= koMatches, 'a first game won in every knockout match (league results here are reported without games)');
  for (const g of games) if (g.kind === 'game') assert.notEqual(g.winner, g.loser);
  const sudden = ms.filter((m) => m.kind === 'sudden');
  assert.equal(sudden.length, 1, 'sf1 goes to game 3 in the simulation');
  const out = ms.filter((m) => m.kind === 'out');
  assert.ok(out.length >= 2, 'both semifinal losers');
  assert.ok(!out.some((m) => m.kind === 'out' && m.label === 'final'), 'the final loser goes to the champion screen');
  for (const m of out) if (m.kind === 'out') { assert.match(m.score, /^2–[01]$/, 'winner first'); assert.ok(m.record, 'league record of the loser'); }
});

test('moments: nothing from the backlog when the TV links mid-event', async () => {
  const states = await fullEvent(4);
  const mid = states.findIndex((s) => s.phase === 'ko');
  const ms = watch(states.slice(mid));
  assert.ok(!ms.some((m) => m.kind === 'match'));
});

test('moments: the TV may skip states — deckbuilding straight to a league with results', async () => {
  const states = await fullEvent(4);
  const deck = states.find((s) => s.phase === 'deckbuilding')!;
  const later = [...states].reverse().find((s) => s.phase === 'league' && s.league!.matches.some((m) => m.status === 'completed'))!;
  const ms = momentsFor(deck, later, 0);
  assert.ok(ms.some((m) => m.kind === 'match'));
  for (const m of ms) if (m.kind === 'match') assert.equal(m.adv, undefined, 'no ADV before → after without a previous league');
});

test('moments: queue — knockout first, one league result a minute, stale dropped', () => {
  const mk = (key: string, kind: Moment['kind'], at: number) => ({ kind, key, at } as unknown as Moment);
  const q = [mk('a', 'match', 0), mk('b', 'out', 10)];
  assert.equal(nextMoment(q, 100, -1e12).m?.key, 'b');
  assert.equal(nextMoment([mk('a', 'match', 0)], 100, -1e12).m?.key, 'a');
  const blocked = nextMoment([mk('a', 'match', 0)], 100, 50);
  assert.equal(blocked.m, null); assert.deepEqual(blocked.rest, [], 'a result that cannot take the screen now is dropped');
  assert.equal(nextMoment([mk('a', 'match', 0)], MATCH_GAP_MS + 60, 50).m?.key, 'a');
  assert.equal(nextMoment([mk('c', 'out', 0)], MOMENT_TTL_MS + 1, 0).m, null, 'stale');
  assert.equal(nextMoment([mk('g', 'game', 0), mk('a', 'match', 5)], 100, -1e12).m?.key, 'a', 'a game won waits behind a match won');
  assert.equal(nextMoment([mk('g', 'game', 0)], 9000, -1e12).m, null, 'a game won is only worth showing right away');
});

test('moments: wound state follows the life counter', () => {
  assert.deepEqual([20, 16, 15, 11, 10, 0, -3, null].map(woundOf), [0, 0, 1, 1, 2, 2, 2, 0]);
});
