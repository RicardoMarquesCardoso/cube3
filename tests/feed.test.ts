import test from 'node:test';
import assert from 'node:assert/strict';
import { feedOf, FeedMatch } from '../src/ui/feed';

const name = (id: string) => id.toUpperCase();
const T0 = 1_000_000;

test('feed: swings, edge, games and the final, newest first; The Cube rarely', () => {
  const m: FeedMatch = {
    id: 'r1t1', tag: 'T1', a: 'gui', b: 'zeca', status: 'completed', startedAt: T0, reportedAt: T0 + 900_000, score: { a: 2, b: 0 },
    games: [
      { n: 1, winner: 'gui', by: 'life', startedAt: T0, endedAt: T0 + 400_000, life: [12, 0], curve: [[0, 20, 20], [30, 20, 14], [60, 18, 4], [90, 12, 0]] },
      { n: 2, winner: 'gui', by: 'life', startedAt: T0 + 400_000, endedAt: T0 + 900_000, life: [9, -2], curve: [[0, 20, 20], [40, 9, 20], [80, 9, -2]] },
    ],
  };
  const f = feedOf([m], {}, name, 50);
  const texts = f.map((x) => x.text);
  assert.ok(texts.includes('ZECA 20 → 14 · −6 IN ONE SWING'));
  assert.ok(texts.includes('ZECA 14 → 4 · −10 IN ONE SWING · ON THE EDGE'));
  assert.ok(texts.includes('GAME 1 → GUI · ZECA AT 0'));
  assert.ok(texts.includes('FINAL · GUI 2–0 ZECA · CLEAN SWEEP'));
  assert.equal(f[0].tone, 'tx'); // the verdict comes right after the final
  for (let i = 1; i < f.length; i++) assert.ok(f[i - 1].at >= f[i].at, 'newest first');
  const cube = f.filter((x) => x.tone === 'tx').map((x) => x.at).sort((a, b) => a - b);
  for (let i = 1; i < cube.length; i++) assert.ok(cube[i] - cube[i - 1] >= 60000, 'The Cube waits a minute between lines');
});

test('feed: a game in progress reads the live curve; concessions and small changes', () => {
  const m: FeedMatch = { id: 'sf1', tag: 'SF1', a: 'camelo', b: 'lomba', status: 'in_progress', startedAt: T0, gameStartedAt: T0 + 300_000,
    games: [{ n: 1, winner: 'lomba', by: 'concede', startedAt: T0, endedAt: T0 + 300_000, life: [9, 17] }] };
  const f = feedOf([m], { sf1: { game: 2, life: [3, 20], curve: [[0, 20, 20], [20, 18, 20], [40, 8, 20], [60, 3, 20], [80, 3, 26]] } }, name, 50);
  const texts = f.map((x) => x.text);
  assert.ok(texts.includes('GAME 1 → LOMBA · CAMELO CONCEDED AT 9'));
  assert.ok(texts.includes('CAMELO 18 → 8 · −10 IN ONE SWING'));
  assert.ok(texts.includes('CAMELO 8 → 3 · −5 IN ONE SWING · ON THE EDGE'));
  assert.ok(texts.includes('LOMBA RECOVERS +6 · 20 → 26'));
  assert.ok(!texts.some((t) => t.includes('20 → 18')), 'small changes stay out');
  assert.equal(f.find((x) => x.text === 'CAMELO 18 → 8 · −10 IN ONE SWING')!.at, T0 + 300_000 + 40_000);
});
