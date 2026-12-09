// The TV preview's sample states (tests/tv-fixtures.ts) are played through the real engine; this keeps them complete.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tvFixtures } from './tv-fixtures';
import { FORMATS } from '../src/domain/event';

test('tv fixtures: every phase and every format, unique keys, consistent lives', async () => {
  const fx = await tvFixtures();
  assert.equal(new Set(fx.map((f) => f.key)).size, fx.length, 'unique keys');
  const phases = new Set(fx.map((f) => f.state?.phase ?? 'link'));
  for (const p of ['link', 'lobby', 'vote', 'seating', 'draft', 'deckbuilding', 'league', 'ko', 'champion', 'cancelled']) assert.ok(phases.has(p), `phase ${p}`);
  const formats = new Set(fx.map((f) => f.state?.format).filter(Boolean));
  for (const f of FORMATS) assert.ok(formats.has(f.id), `format ${f.id}`);
  // lives shown on the TV belong to a running match of that state
  for (const f of fx) for (const id of Object.keys(f.lives)) {
    const s = f.state!, all = [...(s.league?.matches ?? []).map((m) => m.id), ...Object.keys(s.ko ?? {}), ...Object.keys(s.ko?.em ?? {})];
    assert.ok(all.includes(id) || id === 'final', `${f.key}: lives for ${id}`);
  }
});
