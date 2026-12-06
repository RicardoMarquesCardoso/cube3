// Server side of CUBE³: authoritative, platform-neutral (runs in Deno on Supabase and in Node tests).
import { apply, createEvent, isActivePhase, Action, ACTION_TYPES, EventState, Secret, Tel, STALE_MS } from '../src/shared/engine';
import { isProfile } from '../src/domain/profiles';

export interface Row { id: string; version: number; state: EventState; secret: Secret; updatedAt: number }
export interface Store {
  active(): Promise<Row | null>;
  load(id: string): Promise<Row | null>;
  /** false when another active event already exists (one open protocol at a time). */
  create(id: string, code: string, state: EventState, secret: Secret, tel: Tel[], now: number): Promise<boolean>;
  /** new version, or null if `version` is no longer current (someone committed first). */
  commit(id: string, version: number, state: EventState, secret: Secret, active: boolean, tel: Tel[], now: number): Promise<number | null>;
}
export interface Env { now(): number; rng(): number; sha256(s: string): Promise<string>; sleep(ms: number): Promise<void> }

type Req =
  | { op: 'ping' }
  | { op: 'enter'; player: string; token: string }
  | { op: 'act'; eventId: string; token: string; action: Action };
export type Resp =
  | { ok: true; serverNow: number; eventId?: string; version?: number; state?: EventState; me?: string | null; reply?: unknown }
  | { ok: false; serverNow: number; error: string; eventId?: string; version?: number; state?: EventState };

const ID = /^[a-z0-9-]{4,40}$/;
const TOKEN = /^[A-Za-z0-9_-]{20,100}$/;
const actorOf = (sec: Secret, hash: string) => Object.entries(sec.tokens).find(([, h]) => h === hash)?.[0] ?? null;

function hex(n: number, rng: () => number) { let s = ''; for (let i = 0; i < n; i++) s += Math.floor(rng() * 16).toString(16); return s; }

export async function handle(raw: unknown, store: Store, env: Env): Promise<Resp> {
  const fail = (error: string, extra: Partial<Resp> = {}): Resp => ({ ok: false, serverNow: env.now(), error, ...extra } as Resp);
  if (!raw || typeof raw !== 'object') return fail('BAD_REQUEST');
  const req = raw as Req;
  if (req.op === 'ping') return { ok: true, serverNow: env.now() };

  if (req.op === 'enter') {
    if (!isProfile(req.player)) return fail('UNKNOWN_PROFILE');
    if (typeof req.token !== 'string' || !TOKEN.test(req.token)) return fail('BAD_TOKEN');
    const tokenHash = await env.sha256(req.token);
    for (let attempt = 0; attempt < 6; attempt++) {
      const now = env.now();
      const row = await store.active();
      if (row && (now - row.updatedAt > STALE_MS || !isActivePhase(row.state.phase))) {
        // abandoned protocol: close it so a new one can open
        const st = { ...row.state, phase: row.state.phase === 'champion' ? 'champion' : 'cancelled' } as EventState;
        await store.commit(row.id, row.version, st, row.secret, false, [{ type: 'event_cancelled', actor: null, data: { reason: 'stale' } }], now);
        continue;
      }
      if (!row) {
        const id = `evt-${now.toString(36)}-${hex(4, env.rng)}`;
        const code = `EVT-${hex(4, env.rng).toUpperCase()}`;
        const c = createEvent(id, code, req.player, tokenHash, now);
        if (await store.create(id, code, c.state, c.secret, c.tel, now)) return { ok: true, serverNow: now, eventId: id, version: 1, state: c.state, me: req.player };
        continue;
      }
      const r = apply(row.state, row.secret, { type: 'join', player: req.player, tokenHash }, { now, rng: env.rng, actor: actorOf(row.secret, tokenHash) });
      if (!r.ok) return fail(r.error, { eventId: row.id, version: row.version, state: row.state });
      if (!r.changed) return { ok: true, serverNow: now, eventId: row.id, version: row.version, state: r.state, me: req.player };
      const v = await store.commit(row.id, row.version, r.state, r.secret, isActivePhase(r.state.phase), r.tel, now);
      if (v !== null) return { ok: true, serverNow: now, eventId: row.id, version: v, state: r.state, me: req.player };
      await env.sleep(40 + env.rng() * 120);
    }
    return fail('BUSY_RETRY');
  }

  if (req.op === 'act') {
    if (typeof req.eventId !== 'string' || !ID.test(req.eventId)) return fail('BAD_EVENT');
    if (typeof req.token !== 'string' || !TOKEN.test(req.token)) return fail('BAD_TOKEN');
    const a = req.action as Action;
    if (!a || typeof a !== 'object' || !(ACTION_TYPES as readonly string[]).includes(a.type) || a.type === 'join') return fail('UNKNOWN_ACTION');
    if (JSON.stringify(a).length > 400) return fail('BAD_REQUEST');
    const tokenHash = await env.sha256(req.token);
    for (let attempt = 0; attempt < 8; attempt++) {
      const now = env.now();
      const row = await store.load(req.eventId);
      if (!row) return fail('NO_SUCH_EVENT');
      const actor = actorOf(row.secret, tokenHash);
      const r = apply(row.state, row.secret, a, { now, rng: env.rng, actor });
      if (!r.ok) return fail(r.error, { eventId: row.id, version: row.version, state: row.state });
      if (!r.changed) return { ok: true, serverNow: now, eventId: row.id, version: row.version, state: r.state, me: actor, reply: r.reply };
      const v = await store.commit(row.id, row.version, r.state, r.secret, isActivePhase(r.state.phase), r.tel, now);
      if (v !== null) return { ok: true, serverNow: now, eventId: row.id, version: v, state: r.state, me: actor, reply: r.reply };
      await env.sleep(30 + env.rng() * 100);
    }
    return fail('BUSY_RETRY');
  }
  return fail('BAD_REQUEST');
}

/** In-memory store with the same semantics as the Postgres functions (tests and local preview). */
export class MemoryStore implements Store {
  rows = new Map<string, Row & { active: boolean }>();
  telemetry: (Tel & { eventId: string; at: number })[] = [];
  async active() { for (const r of this.rows.values()) if (r.active) return clone(r); return null; }
  async load(id: string) { const r = this.rows.get(id); return r ? clone(r) : null; }
  async create(id: string, _code: string, state: EventState, secret: Secret, tel: Tel[], now: number) {
    for (const r of this.rows.values()) if (r.active) return false;
    this.rows.set(id, { id, version: 1, state: clone(state), secret: clone(secret), updatedAt: now, active: true });
    for (const t of tel) this.telemetry.push({ ...t, eventId: id, at: now });
    return true;
  }
  async commit(id: string, version: number, state: EventState, secret: Secret, active: boolean, tel: Tel[], now: number) {
    const r = this.rows.get(id);
    if (!r || r.version !== version) return null;
    this.rows.set(id, { id, version: version + 1, state: clone(state), secret: clone(secret), updatedAt: now, active });
    for (const t of tel) this.telemetry.push({ ...t, eventId: id, at: now });
    return version + 1;
  }
}
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
