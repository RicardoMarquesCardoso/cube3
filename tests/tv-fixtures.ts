// Sample states for the TV preview (scripts/tv-preview.mjs): every phase and every format, produced by playing
// real events through the server code (the same Sim as the tests), so they are always valid states of the engine.
// Each fixture is a moment of an event as the TV would see it: the state, the server time and the live lives.
import { Sim } from './helpers';
import { ROSTER } from '../src/domain/profiles';
import { koAll, type EventState } from '../src/shared/engine';
import { momentsFor, type Moment } from '../src/shared/moments';

export type Lives = Record<string, { game: number; life: [number, number]; curve?: [number, number, number][] }>;
export interface TvFixture {
  key: string; title: string; group: string;
  state: EventState | null; now: number; lives: Lives;
  /** THE CUBE's strip, as useNarrator would give it */ narr?: { caption: string; speaking: boolean } | null;
  /** a big moment on top of the tournament screen, `t` ms after it started */ moment?: { m: Moment; t: number } | null;
  banner?: string | null;
}

const ids = (n: number) => ROSTER.slice(0, n).map((p) => p.id);
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

class Driver {
  sim = new Sim(); ps: string[];
  constructor(n: number) { this.ps = ids(n); }
  get host() { return this.ps[0]; }
  st() { return this.sim.state(); }
  async lobby(k = this.ps.length) { for (const p of this.ps.slice(0, k)) await this.sim.enter(p); }
  async must(p: string, a: Parameters<Sim['must']>[1]) { return this.sim.must(p, a); }
  async tick() { return this.sim.must(this.host, { type: 'tick' }); }
  /** every phone casts the same choice; the vote seals */
  async vote(choice: string) {
    let s = await this.st();
    for (let i = 0; i < 8 && s.vote!.phase !== 'done'; i++) {
      if (s.vote!.phase === 'open') { for (const p of this.ps) if (s.vote!.phase === 'open' && !s.vote!.cast[p]) s = await this.must(p, { type: 'castVote', choice: s.vote!.options.includes(choice) ? choice : s.vote!.options[0] }); }
      else { this.sim.wait(4000); s = await this.tick(); }
    }
    return s;
  }
  async toDraft(format: string) {
    await this.lobby(); await this.must(this.host, { type: 'startVote' });
    await this.vote('VINTAGE'); await this.must(this.host, { type: 'toFormatVote' });
    await this.vote(format); await this.must(this.host, { type: 'toSeating' });
    await this.must(this.host, { type: 'beginDraft' });
  }
  async skipDraft() { await this.must(this.host, { type: 'hostSkipDraft', scope: 'draft' }); }
  async toPlay(format: string) {
    await this.toDraft(format); await this.skipDraft();
    this.sim.wait(25 * 60_000);
    for (const p of this.ps) { const s = await this.st(); if (s.phase === 'deckbuilding') await this.must(p, { type: 'deckReady', ready: true }); }
    return this.st();
  }
  /** set a running match's life totals (as the table's console would), so the TV shows them live */
  async life(id: string, life: [number, number]) {
    const s = await this.st(), m = s.league?.matches.find((x) => x.id === id) ?? koAll(s.ko).find((x) => x.key === id)!;
    const game = (m.games?.length ?? 0) + 1;
    const r = await this.sim.life(m.a, id, game, [{ side: 0, set: life[0] }, { side: 1, set: life[1] }]);
    if (!r.ok) throw new Error(`life ${id}: ${r.error}`);
  }
  lives(): Lives {
    const out: Lives = {}, pre = `${this.sim.eventId}:`;
    for (const [k, v] of this.sim.store.lives) if (k.startsWith(pre)) out[k.slice(pre.length)] = { game: v.row.game, life: v.row.life, curve: v.row.curve };
    return out;
  }
  /** play a league match to the end: games won by `wins` (a/b per game), confirmed */
  async league(id: string, wins: ('a' | 'b')[], confirm = true) {
    let s = await this.st(); const m = s.league!.matches.find((x) => x.id === id)!;
    if (m.status === 'ready') await this.must(m.a, { type: 'matchStart', id });
    for (const w of wins) { this.sim.wait(9 * 60_000); await this.must(m.a, { type: 'gameEnd', id, loser: w === 'a' ? m.b : m.a }); }
    s = await this.st();
    if (s.league!.matches.find((x) => x.id === id)!.status === 'in_progress') { this.sim.wait(60_000); await this.must(m.a, { type: 'matchReport', id, a: wins.filter((w) => w === 'a').length, b: wins.filter((w) => w === 'b').length }); }
    if (confirm) await this.must(m.b, { type: 'matchConfirm', id });
  }
  /** play every match of the current league round: the first player wins 2–0, every third match is 1–1 */
  async round() {
    const s = await this.st(), L = s.league!;
    const cur = L.matches.filter((m) => m.round === L.round + 1 && m.status !== 'completed');
    for (const [i, m] of cur.entries()) await this.league(m.id, i % 3 === 2 ? ['a', 'b'] : ['a', 'a']);
    return this.must(this.host, { type: 'nextRound' });
  }
  async ko(key: string, wins: ('a' | 'b')[], confirm = true) {
    const m = koAll((await this.st()).ko).find((x) => x.key === key)!;
    if (m.status === 'ready') await this.must(m.a, { type: 'matchStart', id: key });
    for (const w of wins) { this.sim.wait(11 * 60_000); await this.must(m.a, { type: 'gameEnd', id: key, loser: w === 'a' ? m.b : m.a }); }
    if (confirm) await this.must(m.b, { type: 'matchConfirm', id: key });
  }
  /** the next knockout match that can be played (both players known) */
  async nextKo() { return koAll((await this.st()).ko).find((x) => x && x.a && x.b && x.status !== 'completed'); }
}

const NARR = {
  draft: 'Your first selection is approaching. Choose carefully. Or don’t. The results should be equally entertaining.',
  league: 'The selection process is complete. You now have everything you need to build your decks.',
  ko: 'Only a few of you remain. Statistically, this was predictable.',
};

export async function tvFixtures(): Promise<TvFixture[]> {
  const out: TvFixture[] = [];
  const add = async (d: Driver | null, key: string, group: string, title: string, o: Partial<TvFixture> & { dt?: number } = {}) => {
    const state = d ? clone(await d.st()) : null;
    out.push({ key, group, title, state, now: (d ? d.sim.t : 1_765_000_000_000) + (o.dt ?? 0), lives: d ? d.lives() : {}, narr: null, moment: null, banner: null, ...o });
  };

  // ── link, lobby, elections, seating, draft, deckbuilding (8 players, Champions League) ──
  await add(null, 'link', 'Before the event', 'Link code (TV not linked yet)');
  {
    const d = new Driver(8);
    await d.lobby(3); await add(d, 'lobby-3', 'Lobby', 'Lobby · 3/10, minimum not reached');
    await d.lobby(); await add(d, 'lobby-8', 'Lobby', 'Lobby · 8/10');
    await d.must(d.host, { type: 'startVote' });
    for (const [i, p] of d.ps.slice(0, 5).entries()) await d.must(p, { type: 'castVote', choice: i < 4 ? 'VINTAGE' : 'MODERN' });
    await add(d, 'vote-cube-open', 'Election', 'Cube vote · sealed, 5/8 cast', { dt: 2000 });
    // a tie: four and four → reveal, then the runoff
    for (const p of d.ps.slice(5)) await d.must(p, { type: 'castVote', choice: 'MODERN' });
    await add(d, 'vote-cube-tie', 'Election', 'Cube vote · tie revealed (runoff next)', { dt: 1200 });
    let s = await d.vote('VINTAGE');
    await add(d, 'vote-cube-done', 'Election', 'Cube vote · selected', { dt: 500 });
    await d.must(d.host, { type: 'toFormatVote' });
    s = await d.st();
    for (const [i, p] of d.ps.entries()) s = await d.must(p, { type: 'castVote', choice: s.vote!.options[i % 4] });
    await add(d, 'vote-format-tie', 'Election', 'Format vote · four-way tie revealed', { dt: 1200 });
    for (let i = 0; i < 4 && s.vote!.phase === 'reveal'; i++) { d.sim.wait(4000); s = await d.tick(); }
    for (let i = 0; s.vote!.phase === 'open' && i < d.ps.length; i++) { const p = d.ps[i]; if (!s.vote!.cast[p]) s = await d.must(p, { type: 'castVote', choice: s.vote!.options[i % s.vote!.options.length] }); }
    for (let i = 0; i < 6 && s.vote!.phase !== 'done'; i++) { await add(d, `vote-format-${s.vote!.phase}-${i}`, 'Election', `Format vote · ${s.vote!.phase === 'decide' ? 'second tie, THE CUBE decides' : `runoff ${s.vote!.phase}`}`, { dt: 800 }); d.sim.wait(4000); s = await d.tick(); }
    await add(d, 'vote-format-done', 'Election', 'Format vote · selected', { dt: 500 });
    await d.must(d.host, { type: 'toSeating' });
    await add(d, 'seating-8', 'Seating', 'Seating · 8 at the table', { dt: 500 });
    await d.must(d.host, { type: 'beginDraft' });
    s = await d.st(); d.sim.t = s.draft!.startedAt;
    for (const p of d.ps.slice(0, 3)) await d.must(p, { type: 'confirmPick' });
    await add(d, 'draft-calm', 'Draft', 'Draft · pick 1, plenty of time, 3/8 in', { dt: 20_000, narr: { caption: NARR.draft, speaking: true } });
    s = await d.st();
    await add(d, 'draft-warn', 'Draft', 'Draft · under 50 % of the pick', { dt: s.draft!.deadline - d.sim.t - 25_000 });
    for (const p of d.ps.slice(3, 6)) await d.must(p, { type: 'confirmPick' });
    s = await d.st();
    await add(d, 'draft-crit', 'Draft', 'Draft · last seconds, 2 still picking', { dt: s.draft!.deadline - d.sim.t - 6_000 });
    await add(d, 'draft-expired', 'Draft', 'Draft · time expired, waiting (never advances alone)', { dt: s.draft!.deadline - d.sim.t + 4_000 });
    for (const p of d.ps.slice(6)) await d.must(p, { type: 'confirmPick' });
    await add(d, 'draft-transfer', 'Draft', 'Draft · TRANSFER between picks', { dt: 1_000 });
    await d.skipDraft();
    d.sim.wait(14 * 60_000 + 23_000);
    for (const p of d.ps.slice(0, 5)) { await d.must(p, { type: 'deckReady', ready: true }); d.sim.wait(47_000); }
    await add(d, 'deck-5of8', 'Deckbuilding', 'Deckbuilding · 5/8 ready, clock counting up', { dt: 10_000 });
  }

  // ── Champions League, 8 players: league round with every match state; semis; final in game 3; champion; recap ──
  {
    const d = new Driver(8);
    await d.toPlay('champions');
    let s = await d.st(); const r1 = s.league!.matches.filter((m) => m.round === 1);
    await d.league(r1[1].id, ['a', 'a']);
    await d.league(r1[2].id, ['b', 'a'], false); // reported 1–1, awaiting the opponent's confirmation
    await d.must(r1[0].a, { type: 'matchStart', id: r1[0].id }); d.sim.wait(7 * 60_000);
    await d.life(r1[0].id, [14, 6]);
    await add(d, 'league-cl-r1', 'Champions League', 'League · round 1: live (6 life, on the edge soon), done, confirming, awaiting', { dt: 14_000, narr: { caption: NARR.league, speaking: true } });
    await d.life(r1[0].id, [9, 3]);
    await add(d, 'league-cl-edge', 'Champions League', 'League · spotlight on the edge (3 life)', { dt: 20_000 });
    const prev = clone(await d.st());
    await d.must(r1[0].a, { type: 'gameEnd', id: r1[0].id, loser: r1[0].b });
    const ms = momentsFor(prev, await d.st(), d.sim.t);
    if (ms[0]) await add(d, 'moment-game', 'Moments', `Moment · ${ms[0].kind} (game won)`, { dt: 1500, moment: { m: ms[0], t: 2500 } });
    await d.league(r1[0].id, ['a']);
    await d.must(r1[3].a, { type: 'matchStart', id: r1[3].id }); d.sim.wait(3 * 60_000);
    await d.life(r1[3].id, [17, 12]);
    await d.must(r1[2].b, { type: 'matchConfirm', id: r1[2].id });
    await d.must(d.host, { type: 'nextRound' }).catch(() => null);
    s = await d.st();
    if (s.league!.round === 0) { await d.league(r1[3].id, ['a', 'b']); await d.must(d.host, { type: 'nextRound' }); }
    for (let i = 0; i < 4; i++) await d.round();
    s = await d.st();
    await add(d, 'league-cl-r6', 'Champions League', `League · round ${s.league!.round + 1}/${s.league!.schedule.length}, ADV live`, { dt: 5_000 });
    while ((await d.st()).phase === 'league') await d.round();
    await add(d, 'ko-cl-semis', 'Champions League', 'Top 4 · semifinals about to start', { dt: 5_000 });
    s = await d.st();
    await d.ko('sf2', ['b', 'b']);
    await d.ko('sf1', ['a', 'b'], false);
    await d.life('sf1', [4, 11]);
    await add(d, 'ko-cl-sf1-g3', 'Champions League', 'Top 4 · semifinal 1 in game 3 (sudden death), semi 2 done', { dt: 30_000, narr: { caption: NARR.ko, speaking: true } });
    await d.must((await d.nextKo())!.a, { type: 'gameEnd', id: 'sf1', loser: s.ko!.sf1!.b });
    await d.must(s.ko!.sf1!.b, { type: 'matchConfirm', id: 'sf1' });
    await d.ko('final', ['a', 'b'], false);
    await d.life('final', [2, 15]);
    await add(d, 'ko-cl-final-g3', 'Champions League', 'Top 4 · final, game 3', { dt: 45_000 });
    const f = koAll((await d.st()).ko).find((x) => x.key === 'final')!;
    await d.must(f.a, { type: 'gameEnd', id: 'final', loser: f.a });
    await d.must(f.a, { type: 'matchConfirm', id: 'final' });
    s = await d.st();
    await add(d, 'champion', 'End', 'Champion · coronation (first 30 s)', { dt: 5_000 });
    await add(d, 'recap-1', 'End', 'Recap 1/3 · final order', { dt: 31_000 });
    await add(d, 'recap-2', 'End', 'Recap 2/3 · the night in numbers', { dt: 43_000 });
    await add(d, 'recap-3', 'End', 'Recap 3/3 · awards of the night', { dt: 55_000 });
  }

  // ── Swiss, 7 players (odd: a bye every round) ──
  {
    const d = new Driver(7);
    await d.toPlay('swiss');
    await d.round();
    let s = await d.st(); const cur = s.league!.matches.filter((m) => m.round === s.league!.round + 1);
    await d.league(cur[0].id, ['a', 'b']);
    await d.must(cur[1].a, { type: 'matchStart', id: cur[1].id }); d.sim.wait(5 * 60_000); await d.life(cur[1].id, [8, 13]);
    await add(d, 'league-swiss-7', 'Swiss', 'Swiss · 7 players, round 2, bye, BH column', { dt: 10_000 });
  }
  // ── Swiss + Top 4, 8 players ──
  {
    const d = new Driver(8);
    await d.toPlay('swiss_top4');
    for (let i = 0; i < 2; i++) await d.round();
    await add(d, 'league-swisstop4-8', 'Swiss + Top 4', 'Swiss + Top 4 · round 3, nothing started yet', { dt: 3_000 });
  }

  // ── Groups, 8 players: two groups, the top two cross in the semis ──
  {
    const d = new Driver(8);
    await d.toPlay('groups');
    let s = await d.st(); const cur = s.league!.matches.filter((m) => m.round === 1);
    await d.league(cur[0].id, ['a', 'a']);
    if (cur[1]) { await d.must(cur[1].a, { type: 'matchStart', id: cur[1].id }); d.sim.wait(6 * 60_000); await d.life(cur[1].id, [5, 18]); }
    await add(d, 'league-groups-8', 'Groups', 'Groups · round 1, group tables, one table live', { dt: 10_000 });
    for (let i = 0; i < 6 && (await d.st()).phase === 'league'; i++) await d.round();
    s = await d.st();
    await add(d, 'ko-groups-semis', 'Groups', `Groups · ${s.phase === 'ko' ? 'semifinals (1A v 2B)' : s.phase}`, { dt: 3_000 });
  }

  // ── Single elimination, 6 players (byes in round 1) ──
  {
    const d = new Driver(6);
    await d.toPlay('single_elim');
    await add(d, 'ko-se-6-start', 'Single elimination', 'Single elimination · 6 players, bracket with byes', { dt: 3_000 });
    let m = await d.nextKo();
    if (m) { await d.ko(m.key, ['a', 'a']); }
    m = await d.nextKo();
    if (m) { await d.must(m.a, { type: 'matchStart', id: m.key }); d.sim.wait(4 * 60_000); await d.life(m.key, [12, 7]); }
    await add(d, 'ko-se-6-live', 'Single elimination', 'Single elimination · quarter done, next one live', { dt: 10_000 });
  }

  // ── Double elimination, 8 players: upper and lower brackets ──
  {
    const d = new Driver(8);
    await d.toPlay('double_elim');
    for (let i = 0; i < 6; i++) { const m = await d.nextKo(); if (!m) break; await d.ko(m.key, i % 2 ? ['b', 'b'] : ['a', 'b', 'a']); }
    const m = await d.nextKo();
    if (m) { await d.must(m.a, { type: 'matchStart', id: m.key }); d.sim.wait(8 * 60_000); await d.life(m.key, [3, 9]); }
    await add(d, 'ko-de-8', 'Double elimination', 'Double elimination · upper and lower brackets, a match live', { dt: 12_000 });
    for (let i = 0; i < 20; i++) { const x = await d.nextKo(); if (!x) break; await d.ko(x.key, ['a', 'a']); }
    const s = await d.st();
    if (s.phase === 'champion') await add(d, 'champion-de', 'End', 'Champion · double elimination', { dt: 5_000 });
  }

  // ── 8 players, every table live at once, one per format (owner 09/12: how full screens look) ──
  for (const f of ['champions', 'swiss', 'swiss_top4', 'groups', 'single_elim', 'double_elim']) {
    const d = new Driver(8);
    await d.toPlay(f);
    const s = await d.st();
    const ready = s.phase === 'league' ? s.league!.matches.filter((m) => m.round === 1) : koAll(s.ko).filter((m) => m.status === 'ready');
    const lives: [number, number][] = [[14, 6], [3, 11], [20, 17], [9, 9]];
    for (const [i, m] of ready.entries()) {
      const id = 'key' in m ? (m as { key: string }).key : (m as { id: string }).id;
      await d.must(m.a, { type: 'matchStart', id }); d.sim.wait(90_000);
      await d.life(id, lives[i % lives.length]);
    }
    await add(d, `full8-${f}`, 'Full tables (8)', `${f} · 8 players, every table live`, { dt: 8 * 60_000 });
  }

  // ── Cancelled ──
  {
    const d = new Driver(5);
    await d.lobby(); await d.must(d.host, { type: 'startVote' });
    await d.must(d.host, { type: 'hostCancel' });
    await add(d, 'cancelled', 'End', 'Protocol terminated by the operator', { dt: 1_000 });
  }
  return out;
}
