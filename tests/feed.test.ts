import test from 'node:test';
import assert from 'node:assert/strict';
import { feedOf, FeedMatch } from '../src/ui/feed';

const name = (id: string) => id.toUpperCase();
const T0 = 1_000_000;

test('feed: short lines for swings, games and the final, newest first; no Cube lines', () => {
  const m: FeedMatch = {
    id: 'r1t1', tag: 'T1', a: 'gui', b: 'zeca', status: 'completed', startedAt: T0, reportedAt: T0 + 900_000, score: { a: 2, b: 0 },
    games: [
      { n: 1, winner: 'gui', by: 'life', startedAt: T0, endedAt: T0 + 400_000, life: [12, 0], curve: [[0, 20, 20], [30, 20, 14], [60, 18, 4], [90, 12, 0]] },
      { n: 2, winner: 'gui', by: 'life', startedAt: T0 + 400_000, endedAt: T0 + 900_000, life: [9, -2], curve: [[0, 20, 20], [40, 9, 20], [80, 9, -2]] },
    ],
  };
  const f = feedOf([m], {}, name, 50);
  const texts = f.map((x) => x.text);
  assert.ok(texts.includes('ZECA −6 → 14'));
  assert.ok(texts.includes('ZECA −10 → 4'));
  assert.ok(texts.includes('G1 GUI'));
  assert.ok(texts.includes('GUI VS ZECA'));
  assert.equal(f[0].text, 'GUI 2–0 ZECA · SWEEP');
  for (let i = 1; i < f.length; i++) assert.ok(f[i - 1].at >= f[i].at, 'newest first');
  assert.ok(!f.some((x) => x.tone === 'tx'), 'THE CUBE speaks in its bubble, not in the feed');
  for (const t of texts) assert.ok(t.length <= 24, `short: ${t}`);
});

test('feed: a game in progress reads the live curve; concessions and small changes', () => {
  const m: FeedMatch = { id: 'sf1', tag: 'SF1', a: 'camelo', b: 'lomba', status: 'in_progress', startedAt: T0, gameStartedAt: T0 + 300_000,
    games: [{ n: 1, winner: 'lomba', by: 'concede', startedAt: T0, endedAt: T0 + 300_000, life: [9, 17] }] };
  const f = feedOf([m], { sf1: { game: 2, life: [3, 20], curve: [[0, 20, 20], [20, 18, 20], [40, 8, 20], [60, 3, 20], [80, 3, 26]] } }, name, 50);
  const texts = f.map((x) => x.text);
  assert.ok(texts.includes('G1 LOMBA · CONCEDED'));
  assert.ok(texts.includes('CAMELO −10 → 8'));
  assert.ok(texts.includes('CAMELO −5 → 3'));
  assert.ok(texts.includes('LOMBA +6 → 26'));
  assert.ok(!texts.some((t) => t.includes('→ 18')), 'small changes stay out');
  assert.equal(f.find((x) => x.text === 'CAMELO −10 → 8')!.at, T0 + 300_000 + 40_000);
});
