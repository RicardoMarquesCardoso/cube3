import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newCounter, adjust, setManual, undo, reset, recentDelta, woundState } from '../src/domain/life';

test('starts at 20/20', () => assert.deepEqual(newCounter().life, [20, 20]));
test('taps on the same side within 1.5 s are one undo step', () => {
  let c = newCounter();
  c = adjust(c, 0, -1, 0); c = adjust(c, 0, -5, 500); c = adjust(c, 0, -1, 1000);
  assert.deepEqual(c.life, [13, 20]); assert.equal(c.history.length, 1);
  assert.equal(recentDelta(c, 0, 1200), -7);
  c = adjust(c, 0, -1, 4000); assert.equal(c.history.length, 2);
  c = undo(c); c = undo(c); assert.deepEqual(c.life, [20, 20]);
});
test('sides do not merge', () => {
  let c = adjust(newCounter(), 0, -1, 0); c = adjust(c, 1, -1, 100);
  assert.equal(c.history.length, 2);
});
test('manual value, limits, reset', () => {
  let c = setManual(newCounter(), 1, 13, 0); assert.deepEqual(c.life, [20, 13]);
  c = setManual(c, 1, 5000, 0); assert.equal(c.life[1], 999);
  c = adjust(c, 0, -500, 0); assert.equal(c.life[0], -99);
  assert.deepEqual(reset().life, [20, 20]);
  assert.equal(setManual(c, 0, NaN, 0), c);
});
test('wound thresholds', () => {
  const cases: [number, string][] = [[25, 'normal'], [20, 'normal'], [16, 'normal'], [15, 'ferido'], [11, 'ferido'], [10, 'muito_ferido'], [1, 'muito_ferido'], [0, 'muito_ferido'], [-7, 'muito_ferido']];
  for (const [l, w] of cases) assert.equal(woundState(l), w, String(l));
});
