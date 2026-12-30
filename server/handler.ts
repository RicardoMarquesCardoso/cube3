// Server side of CUBE³: authoritative, platform-neutral (runs in Deno on Supabase and in Node tests).
import { apply, createEvent, isActivePhase, Action, ACTION_TYPES, EventState, Secret, Tel, STALE_MS, GameLife, koMatch, rolling } from '../src/shared/engine';
import { LifeRow, LifeOp, applyLifeOps, freshLife, SEEN_MAX } from '../src/domain/life';
import { gameNo, Playable } from '../src/domain/play';
import { isProfile } from '../src/domain/profiles';

export interface Row { id: string; version: number; state: EventState; secret: Secret; updatedAt: number }
export interface Store {
  active(): Promise<Row | null>;
  load(id: string): Promise<Row | null>;
  /** false when another active event already exists (one open protocol at a time). */
  create(id: string, code: string, state: EventState, secret: Secret, tel: Tel[], now: number): Promise<boolean>;
  /** new version, or null if `version` is no longer current (someone committed first). */
  commit(id: string, version: number, state: EventState, secret: Secret, active: boolean, tel: Tel[], now: number): Promise<number | null>;
  /** live life totals of one match (row key = eventId:matchId) */
  loadLife(eventId: string, matchId: string): Promise<{ row: LifeRow; version: number } | null>;
  /** writes if `version` is current (0 = create); false on conflict */
  saveLife(eventId: string, matchId: string, row: LifeRow, version: number): Promise<boolean>;
}
export interface Env { now(): number; rng(): number; sha256(s: string): Promise<string>; sleep(ms: number): Promise<void>; /** when set, a phone needs it to take an identity (never committed: a server secret) */ groupCode?: string }

type Req =
  | { op: 'ping' }
  | { op: 'enter'; player: string; token: string; code?: string }
  | { op: 'act'; eventId: string; token: string; action: Action }
  | { op: 'life'; eventId: string; token: string; id: string; game: number; ops: LifeOp[]; bid?: string };
export type Resp =
  | { ok: true; serverNow: number; eventId?: string; version?: number; state?: EventState; me?: string | null; reply?: unknown; life?: LifeRow; lifeVersion?: number }
  | { ok: false; serverNow: number; error: string; eventId?: string; version?: number; state?: EventState };

const ID = /^[a-z0-9-]{4,40}$/;
const TOKEN = /^[A-Za-z0-9_-]{20,100}$/;
const codeKey = (s: unknown) => (typeof s === 'string' ? s.slice(0, 80).replace(/[\s-]+/g, '').toUpperCase() : '');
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
    const want = codeKey(env.groupCode);
    if (want && codeKey(req.code) !== want) return fail(codeKey(req.code) ? 'WRONG_GROUP_CODE' : 'NEED_GROUP_CODE');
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
      let life: GameLife | null = null;
      if (a.type === 'gameEnd' && typeof a.id === 'string' && MATCH_ID.test(a.id)) {
        const l = await store.loadLife(row.id, a.id);
        if (l) life = { id: a.id, game: l.row.game, life: l.row.life, curve: l.row.curve };
      }
      const r = apply(row.state, row.secret, a, { now, rng: env.rng, actor, life });
      if (!r.ok) return fail(r.error, { eventId: row.id, version: row.version, state: row.state });
      if (!r.changed) return { ok: true, serverNow: now, eventId: row.id, version: row.version, state: r.state, me: actor, reply: r.reply };
      // re-opening a finished event makes it the open protocol again: there can only be one
      if (!isActivePhase(row.state.phase) && isActivePhase(r.state.phase)) {
        const other = await store.active();
        if (other && other.id !== row.id) return fail('ANOTHER_PROTOCOL_OPEN', { eventId: row.id, version: row.version, state: row.state });
      }
      const v = await store.commit(row.id, row.version, r.state, r.secret, isActivePhase(r.state.phase), r.tel, now);
      if (v !== null) return { ok: true, serverNow: now, eventId: row.id, version: v, state: r.state, me: actor, reply: r.reply };
      await env.sleep(30 + env.rng() * 100);
    }
    return fail('BUSY_RETRY');
  }
  if (req.op === 'life') {
    // live life totals: validated against the event (a running match of yours, its current game), stored apart
    if (typeof req.eventId !== 'string' || !ID.test(req.eventId)) return fail('BAD_EVENT');
    if (typeof req.token !== 'string' || !TOKEN.test(req.token)) return fail('BAD_TOKEN');
    if (typeof req.id !== 'string' || !MATCH_ID.test(req.id) || !Number.isInteger(req.game)) return fail('BAD_REQUEST');
    if (!Array.isArray(req.ops) || req.ops.length > 60) return fail('BAD_REQUEST');
    if (req.bid !== undefined && (typeof req.bid !== 'string' || !BATCH_ID.test(req.bid))) return fail('BAD_REQUEST');
    const tokenHash = await env.sha256(req.token);
    const ev = await store.load(req.eventId);
    if (!ev) return fail('NO_SUCH_EVENT');
    const actor = actorOf(ev.secret, tokenHash);
    const m = findLive(ev.state, req.id);
    if (!m) return fail('MATCH_NOT_RUNNING');
    if (!actor || (actor !== m.a && actor !== m.b && actor !== ev.state.host)) return fail('NOT_YOUR_MATCH');
    const game = gameNo(m);
    if (req.game !== game) return fail('STALE_GAME', { life: undefined } as Partial<Resp>);
    for (let attempt = 0; attempt < 8; attempt++) {
      const now = env.now();
      const cur = await store.loadLife(req.eventId, req.id);
      const base = cur && cur.row.game === game ? cur.row : freshLife(game, m.gameStartedAt ?? now);
      // a batch re-sent because its reply got lost: already counted
      if (cur && req.bid && base.seen?.includes(req.bid)) return { ok: true, serverNow: now, life: cur.row, lifeVersion: cur.version };
      const applied = applyLifeOps(base, req.ops, now);
      const next = req.bid ? { ...applied, seen: [...(base.seen ?? []), req.bid].slice(-SEEN_MAX) } : applied;
      if (cur && cur.row === next) return { ok: true, serverNow: now, life: next, lifeVersion: cur.version };
      if (await store.saveLife(req.eventId, req.id, next, cur?.version ?? 0)) return { ok: true, serverNow: now, life: next, lifeVersion: (cur?.version ?? 0) + 1 };
      await env.sleep(20 + env.rng() * 60);
    }
    return fail('BUSY_RETRY');
  }
  return fail('BAD_REQUEST');
}

const BATCH_ID = /^[A-Za-z0-9_-]{8,40}$/;
const MATCH_ID = /^(r\d{1,2}t\d{1,2}|sf1|sf2|final|gf2|po\d{1,2}_\d{1,2}|[ewl]\d_\d{1,2})$/;
/** the running match with this id (any round in rolling leagues, the current round in Swiss; or a knockout match), or null */
function findLive(s: EventState, id: string): Playable | null {
  let m: (Playable & { round?: number }) | null | undefined = null;
  if (s.phase === 'league' && s.league) { const x = s.league.matches.find((y) => y.id === id); m = x && (rolling(s.league) || x.round === s.league.round + 1) ? x : null; }
  else if (s.phase === 'ko' && s.ko) m = koMatch(s.ko, id);
  return m && m.status === 'in_progress' ? (m as never) : null;
}

/** In-memory store with the same semantics as the Postgres functions (tests and local preview). */
export class MemoryStore implements Store {
  rows = new Map<string, Row & { active: boolean }>();
  telemetry: (Tel & { eventId: string; at: number })[] = [];
  lives = new Map<string, { row: LifeRow; version: number }>();
  async loadLife(e: string, m: string) { const r = this.lives.get(`${e}:${m}`); return r ? clone(r) : null; }
  async saveLife(e: string, m: string, row: LifeRow, version: number) {
    const k = `${e}:${m}`, cur = this.lives.get(k);
    if ((cur?.version ?? 0) !== version) return false;
    this.lives.set(k, { row: clone(row), version: version + 1 }); return true;
  }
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
