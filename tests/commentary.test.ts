import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { EventState } from '../src/shared/engine';
import type { KoMatch } from '../src/domain/knockout';
import type { GameRec, Match } from '../src/domain/league';
import { roundRobin, standings } from '../src/domain/league';
import { commentary, recap } from '../src/shared/commentary';
import { qrMatrix } from '../src/domain/qr';

const T0 = 1_765_000_000_000, MIN = 60000;
const g = (n: number, winner: string, t: number, by: GameRec['by'] = 'life', life?: [number, number]): GameRec => ({ n, winner, by, startedAt: t, endedAt: t + 10 * MIN, ...(life ? { life } : {}) });
const base = (over: Partial<EventState>): EventState => ({
  v: 1, id: 'evt-test', code: 'EVT-TEST', createdAt: T0, phase: 'ko', host: 'gui', players: [], cube: 'VINTAGE', format: 'champions',
  vote: null, seats: [], draft: null, league: null, ko: null, champion: null, log: [], fx: [], fxSeq: 0, announce: null, ...over,
});
function ko(key: string, a: string, b: string, sa: number, sb: number, games: GameRec[], t: number): KoMatch {
  const wa = games.filter((x) => x.winner === a).length, wb = games.length - wa;
  return { key: key as KoMatch['key'], a, b, seedA: sa, seedB: sb, status: 'completed', winner: wa > wb ? a : b, score: { a: wa, b: wb }, scoreLabel: `${wa}–${wb}`, games, startedAt: t, reportedAt: t + games.length * 10 * MIN };
}

test('commentary: comeback, upset, clean sweep, sudden death, the edge, the final and the champion', () => {
  const sf1 = ko('sf1', 'gui', 'zeca', 1, 4, [g(1, 'gui', T0), g(2, 'zeca', T0 + 10 * MIN), g(3, 'zeca', T0 + 20 * MIN)], T0);
  const sf2 = ko('sf2', 'lomba', 'miguel', 2, 3, [g(1, 'lomba', T0, 'life', [14, 0]), g(2, 'lomba', T0 + 10 * MIN, 'life', [9, -2])], T0);
  const fin = ko('final', 'zeca', 'lomba', 4, 2, [g(1, 'zeca', T0 + 40 * MIN), g(2, 'lomba', T0 + 50 * MIN), g(3, 'zeca', T0 + 60 * MIN, 'life', [2, 0])], T0 + 40 * MIN);
  const s = base({ phase: 'champion', players: ['gui', 'zeca', 'lomba', 'miguel'], ko: { sf1, sf2, final: fin }, champion: 'zeca' });
  const L = commentary(s), by = (k: string) => L.find((l) => l.key === k);
  assert.match(by('m:sf1')!.text, /^COMEBACK \/\/ ZECA DROPS GAME 1/);
  assert.match(by('m:sf2')!.text, /^CLEAN SWEEP \/\/ LOMBA 2–0 MIGUEL/);
  assert.match(by('m:final')!.text, /^ON THE EDGE \/\/ ZECA SURVIVES ON 2 LIFE/);
  assert.ok(by('sd:final')?.voice, 'sudden death in the final is spoken');
  assert.ok(by('final')?.voice && by('champ')?.voice);
  assert.equal(L[0].key, 'champ', 'newest first');
  const r = recap(s);
  assert.deepEqual(r.order.map((o) => o.id).slice(0, 2), ['zeca', 'lomba']);
  assert.equal(r.order[0].note, 'CHAMPION'); assert.equal(r.order[1].note, 'FINALIST');
  assert.deepEqual(r.route.map((x) => `${x.label} ${x.score}`), ['SEMIFINAL 1 2–1', 'FINAL 2–1']);
  assert.match(r.moment!.text, /^COMEBACK/, 'the most remarkable line is the moment of the night');
  assert.ok(r.stats.some((x) => x.k === 'GAMES' && x.v.startsWith('8 ·')));
  // an operator correction rewrites the commentary: the final now 2–0 to lomba
  const fixed = { ...s, champion: 'lomba', ko: { ...s.ko!, final: ko('final', 'zeca', 'lomba', 4, 2, [g(1, 'lomba', T0 + 40 * MIN, 'manual'), g(2, 'lomba', T0 + 50 * MIN, 'manual')], T0 + 40 * MIN) } };
  const L2 = commentary(fixed);
  assert.ok(!L2.some((l) => l.key === 'sd:final'));
  assert.match(L2.find((l) => l.key === 'champ')!.text, /^LOMBA IS THE CHAMPION/);
});

test('commentary: rounds close with the leader; an upset is called against the points table', () => {
  const ps = ['gui', 'zeca', 'lomba', 'miguel'], sched = roundRobin(ps), matches: Match[] = [];
  sched.forEach((r, i) => r.pairs.forEach(([a, b], t) => {
    const before = standings(ps, matches), pa = before.find((x) => x.id === a)!.points, pb = before.find((x) => x.id === b)!.points;
    const last = i === sched.length - 1, aWins = last ? pa < pb || (pa === pb && a < b) : pa > pb || (pa === pb && a < b);
    const at = T0 + i * 60 * MIN;
    matches.push({ id: `r${i + 1}t${t + 1}`, round: i + 1, table: t + 1, a, b, status: 'completed', score: aWins ? { a: 2, b: 0 } : { a: 0, b: 2 }, startedAt: at, reportedAt: at + 30 * MIN });
  }));
  const s = base({ phase: 'league', players: ps, league: { kind: 'rr', schedule: sched, round: sched.length - 1, matches } });
  const L = commentary(s);
  assert.ok(L.some((l) => l.key === 'r:1' && /LEADS ON 3 PTS|SHARE THE LEAD ON 3 PTS/.test(l.text)));
  assert.ok(L.some((l) => /^UPSET \/\//.test(l.text)), L.map((l) => l.text).join('\n'));
  assert.ok(L.some((l) => /THROUGH TO THE TOP 2|NO LONGER MAKE THE TOP 2/.test(l.text)));
});

test('QR: version grows with the text; finder patterns in three corners', () => {
  assert.equal(qrMatrix('HELLO').length, 21);
  const m = qrMatrix('https://ricardomarquescardoso.github.io/cube3/');
  assert.equal(m.length, 33);
  const finder = (x: number, y: number) => [0, 6].every((d) => m[y][x + d] && m[y + d][x]) && !m[y + 1][x + 1] && m[y + 3][x + 3];
  assert.ok(finder(0, 0) && finder(m.length - 7, 0) && finder(0, m.length - 7));
  assert.deepEqual(qrMatrix('same'), qrMatrix('same'));
});
