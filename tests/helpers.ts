import { handle, MemoryStore, Env, Resp } from '../server/handler';
import type { Action, EventState } from '../src/shared/engine';
import { createHash } from 'node:crypto';

export function seeded(seed = 1) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}
export class Sim {
  store = new MemoryStore();
  t = 1_765_000_000_000;
  rng = seeded(7);
  env: Env = {
    now: () => this.t, rng: () => this.rng(),
    sha256: async (s) => createHash('sha256').update('cube3:' + s).digest('hex'),
    sleep: async () => {},
  };
  eventId = '';
  tokens: Record<string, string> = {};
  tok(p: string) { return (this.tokens[p] ??= `tok_${p}_${'x'.repeat(24)}`); }
  async enter(p: string, token = this.tok(p)): Promise<Resp> {
    const r = await handle({ op: 'enter', player: p, token }, this.store, this.env);
    if (r.ok && r.eventId) this.eventId = r.eventId;
    return r;
  }
  async act(p: string, action: Action, token = this.tok(p)): Promise<Resp> {
    return handle({ op: 'act', eventId: this.eventId, token, action }, this.store, this.env);
  }
  async must(p: string, action: Action): Promise<EventState> {
    const r = await this.act(p, action);
    if (!r.ok) throw new Error(`${p} ${action.type}: ${r.error}`);
    return r.state!;
  }
  async life(p: string, id: string, game: number, ops: { side: 0 | 1; d?: number; set?: number }[], token = this.tok(p)): Promise<Resp> {
    return handle({ op: 'life', eventId: this.eventId, token, id, game, ops }, this.store, this.env);
  }
  async state(): Promise<EventState> { return (await this.store.load(this.eventId))!.state; }
  wait(ms: number) { this.t += ms; }
}
