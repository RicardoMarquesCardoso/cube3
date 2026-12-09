import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as sfx from '../src/ui/sfx';

// A minimal AudioContext: records what is created and the peak gains asked for, never makes a sound.
interface Rec { osc: number; src: number; peaks: number[]; masterRamps: number[]; state: string; throwOn?: string }
let rec: Rec;
const param = (value = 0, r?: Rec, master = false) => ({
  value,
  setValueAtTime() {}, cancelScheduledValues() {},
  exponentialRampToValueAtTime(v: number) { r?.peaks.push(v); },
  linearRampToValueAtTime(v: number) { if (master) r?.masterRamps.push(v); },
});
class FakeCtx {
  currentTime = 0; sampleRate = 8000; destination = {};
  get state() { return rec.state; }
  resume() { rec.state = 'running'; return Promise.resolve(); }
  private node(extra: object = {}) { return { connect() {}, ...extra }; }
  createGain() { const master = rec.osc === 0 && rec.src === 0 && !this.madeMaster; this.madeMaster = true; return this.node({ gain: param(1, rec, master) }); }
  private madeMaster = false;
  createDynamicsCompressor() { return this.node(); }
  createBiquadFilter() { return this.node({ type: '', frequency: param(0), Q: param(0) }); }
  createOscillator() { if (rec.throwOn === 'osc') throw new Error('boom'); rec.osc++; return this.node({ type: '', frequency: param(0), start() {}, stop() {} }); }
  createBufferSource() { rec.src++; return this.node({ buffer: null, start() {}, stop() {} }); }
  createBuffer(_c: number, n: number) { return { getChannelData: () => new Float32Array(n) }; }
}
const g = globalThis as unknown as Record<string, unknown>;
const store = new Map<string, string>();
beforeEach(() => {
  rec = { osc: 0, src: 0, peaks: [], masterRamps: [], state: 'running' };
  g.window = { AudioContext: FakeCtx };
  g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
  store.clear();
  sfx.reset();
});

test('sfx: without Web Audio nothing throws and nothing plays', () => {
  g.window = {};
  sfx.reset();
  assert.equal(sfx.play('match'), false);
  assert.doesNotThrow(() => { sfx.unlock(); sfx.duck(true); sfx.duck(false); });
  delete g.window;
  sfx.reset();
  assert.equal(sfx.play('match'), false, 'not even a window');
});

test('sfx: a context the browser has not unlocked yet plays nothing and queues nothing', () => {
  rec.state = 'suspended';
  assert.equal(sfx.play('match'), false);
  assert.equal(rec.osc, 0);
  assert.equal(sfx.play('match'), true, 'once the context runs (resume() was asked for) it sounds; the first one was not kept');
});

test('sfx: a failing audio node never takes the TV down', () => {
  sfx.play('tick', { level: 1 }); // creates the context
  rec.throwOn = 'osc';
  assert.equal(sfx.play('tick', { level: 1 }), false);
});

test('sfx: every sound is playable and builds nodes', () => {
  for (const k of ['pick_in', 'transfer', 'go', 'tick', 'overtime', 'game', 'match', 'sudden', 'out', 'champion'] as const) {
    sfx.reset();
    assert.equal(sfx.play(k, { n: 3, level: 0.9, by: 'life' }), true, k);
  }
  assert.ok(rec.osc > 0 && rec.src > 0);
});

test('sfx: rate limits — a busy evening does not rattle (same kind too close is dropped)', () => {
  assert.equal(sfx.play('game', { by: 'life' }), true);
  assert.equal(sfx.play('game', { by: 'life' }), false);
  assert.equal(sfx.play('match'), true);
  assert.equal(sfx.play('match'), false);
});

test('sfx: at most 6 sounds at once', () => {
  for (let i = 0; i < 6; i++) assert.equal(sfx.play('tick', { level: 1 }), true, `tick ${i}`);
  assert.equal(sfx.play('tick', { level: 1 }), false, 'the 7th');
  assert.equal(sfx.voices(), 6);
});

test('sfx: effects low — volume ×0.4, and the clicks, the start tone and the quiet countdown are left out', () => {
  sfx.play('match'); const full = Math.max(...rec.peaks);
  sfx.reset(); rec.peaks = [];
  sfx.setLow(true);
  sfx.play('match'); const low = Math.max(...rec.peaks);
  assert.ok(low < full * 0.45 && low > full * 0.35, `low ${low} vs full ${full}`);
  assert.equal(sfx.play('pick_in', { n: 2 }), false);
  assert.equal(sfx.play('go'), false);
  assert.equal(sfx.play('tick', { level: 0.2 }), false, 'the whisper of the warning zone');
  assert.equal(sfx.play('tick', { level: 0.9 }), true, 'the critical zone still counts down');
  assert.equal(sfx.play('overtime'), true, 'overtime still reported (quietly)');
});

test('sfx: the low switch is remembered', () => {
  sfx.setLow(true);
  assert.equal(store.get('cube3.sfx.low'), '1');
  sfx.reset();
  assert.equal(sfx.isLow(), true);
  sfx.setLow(false);
  assert.equal(store.get('cube3.sfx.low'), '0');
});

test('sfx: effects are quiet — no sound is louder than 0.14 of full scale before the master bus', () => {
  for (const k of ['pick_in', 'transfer', 'go', 'tick', 'overtime', 'game', 'match', 'sudden', 'out', 'champion'] as const) {
    sfx.reset(); rec.peaks = [];
    sfx.play(k, { n: 12, level: 1, by: 'life' });
    assert.ok(Math.max(...rec.peaks) <= 0.14 + 1e-9, `${k}: ${Math.max(...rec.peaks)}`);
  }
});

test('sfx: the effects bus ducks under the voice and comes back', () => {
  sfx.play('tick', { level: 1 }); // creates the context
  rec.masterRamps = [];
  sfx.duck(true); sfx.duck(false);
  assert.equal(rec.masterRamps.length, 2);
  assert.ok(rec.masterRamps[0] < 0.2, 'down to a whisper');
  assert.equal(rec.masterRamps[1], 1, 'back to full');
});
