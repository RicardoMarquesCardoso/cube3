// A whole simulated event, recording every committed state as the TV would see them.
import assert from 'node:assert/strict';
import { Sim, seeded } from './helpers';
import { MemoryStore } from '../server/handler';
import { ROSTER } from '../src/domain/profiles';
import { koAll, type EventState } from '../src/shared/engine';

/** A store that keeps every committed state, as the TV would see them one by one. */
class Recorder extends MemoryStore {
  seen: EventState[] = [];
  async create(...a: Parameters<MemoryStore['create']>) { const r = await super.create(...a); if (r) this.seen.push(JSON.parse(JSON.stringify(a[2]))); return r; }
  async commit(...a: Parameters<MemoryStore['commit']>) { const r = await super.commit(...a); if (r) this.seen.push(JSON.parse(JSON.stringify(a[2]))); return r; }
}

export async function fullEvent(n: number, format = 'champions', sd = false) {
  const sim = new Sim(); const rec = new Recorder(); sim.store = rec;
  const ps = ROSTER.slice(0, n).map((p) => p.id);
  for (const p of ps) assert.ok((await sim.enter(p)).ok);
  await sim.must(ps[0], { type: 'startVote' });
  let s = await sim.state();
  // tie the cube vote on purpose (runoff), then agree
  for (const [i, p] of ps.entries()) s = await sim.must(p, { type: 'castVote', choice: i % 2 ? 'MODERN' : 'VINTAGE' });
  for (let i = 0; i < 6 && s.vote!.phase !== 'done'; i++) {
    if (s.vote!.phase === 'open') for (const p of ps) { if (!s.vote!.cast[p]) s = await sim.must(p, { type: 'castVote', choice: 'VINTAGE' }); }
    else { sim.wait(4000); s = await sim.must(ps[0], { type: 'tick' }); }
  }
  await sim.must(ps[1], { type: 'toFormatVote' });
  s = await sim.state();
  for (const p of ps) if (s.vote!.phase === 'open' && !s.vote!.cast[p]) s = await sim.must(p, { type: 'castVote', choice: format });
  await sim.must(ps[2], { type: 'toSeating' });
  await sim.must(ps[0], { type: 'beginDraft' });
  for (;;) {
    s = await sim.state();
    if (s.phase !== 'draft') break;
    const d = s.draft!;
    if (d.transferUntil) { sim.t = Math.max(sim.t, d.transferUntil); await sim.must(ps[0], { type: 'tick' }); continue; }
    if (sim.t < d.startedAt) sim.t = d.startedAt;
    for (const p of ps) if (!d.confirmed[p]) s = await sim.must(p, { type: 'confirmPick' });
    sim.wait(1);
  }
  sim.wait(600_000);
  for (const p of ps) { s = await sim.state(); if (s.phase === 'deckbuilding') await sim.must(p, { type: 'deckReady', ready: true }); }
  const rng = seeded(3);
  for (;;) {
    s = await sim.state();
    if (s.phase !== 'league') break;
    const L = s.league!;
    for (const m of L.matches.filter((x) => x.round === L.round + 1 && x.status === 'ready')) {
      await sim.must(m.a, { type: 'matchStart', id: m.id });
      sim.wait(60_000);
      const r = rng(), [a, b] = r < 0.45 ? [2, 0] : r < 0.6 ? [1, 1] : [0, 2];
      await sim.must(m.b, { type: 'matchReport', id: m.id, a, b });
      await sim.must(m.a, { type: 'matchConfirm', id: m.id });
    }
    await sim.must(ps[0], { type: 'nextRound' });
  }
  for (let g = 0; g < 200; g++) {
    s = await sim.state();
    if (s.phase !== 'ko') break;
    const k = s.ko!;
    const m = koAll(k).find((x) => x && x.a && x.b && x.status !== 'completed' && x.status !== 'pending');
    if (!m) break;
    if (m.status === 'ready') { await sim.must(m.a, { type: 'matchStart', id: m.key }); continue; }
    for (const w of sd || m.key === 'sf1' ? [m.a, m.b, m.b] : [m.a, m.a]) await sim.must(m.a, { type: 'gameEnd', id: m.key, loser: w === m.a ? m.b : m.a });
    await sim.must(m.b, { type: 'matchConfirm', id: m.key });
  }
  return rec.seen;
}

