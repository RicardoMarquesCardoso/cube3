// Supabase Edge Function entry (Deno). Bundled by build.mjs into supabase/functions/cube3-act/index.ts.
// Writes go only through here, with the service role; the browser can only read cube3_events.
import { handle, Store, Row, Env } from './handler';
import type { EventState, Secret, Tel } from '../src/shared/engine';

declare const Deno: { env: { get(k: string): string | undefined }; serve(h: (r: Request) => Promise<Response> | Response): void };

const URL_ = Deno.env.get('SUPABASE_URL')!;
const KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const r = await fetch(`${URL_}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  if (!r.ok) throw new Error(`${fn}: ${r.status} ${await r.text()}`);
  return (await r.json()) as T;
}
interface DbRow { id: string; version: number; state: EventState; secret: Secret; updated_at: string }
const toRow = (x: DbRow | null | undefined): Row | null =>
  x && x.id ? { id: x.id, version: x.version, state: x.state, secret: x.secret, updatedAt: Date.parse(x.updated_at) } : null;
const telRows = (tel: Tel[], now: number) => tel.map((t) => ({ at: now, type: t.type, actor: t.actor ?? null, data: t.data }));

const store: Store = {
  async active() { const r = await rpc<DbRow[]>('cube3_active', {}); return toRow(r[0]); },
  async load(id) { const r = await rpc<DbRow[]>('cube3_load', { p_id: id }); return toRow(r[0]); },
  async create(id, code, state, secret, tel, now) {
    return rpc<boolean>('cube3_create', { p_id: id, p_code: code, p_state: state, p_secret: secret, p_tel: telRows(tel, now) });
  },
  async commit(id, version, state, secret, active, tel, now) {
    return rpc<number | null>('cube3_commit', { p_id: id, p_version: version, p_state: state, p_secret: secret, p_phase: state.phase, p_active: active, p_tel: telRows(tel, now) });
  },
  async loadLife(eventId, matchId) {
    const r = await fetch(`${URL_}/rest/v1/cube3_lives?key=eq.${encodeURIComponent(eventId + ':' + matchId)}&select=game,life,curve,t0,seen,version`, {
      headers: { apikey: KEY, Authorization: `Bearer ${KEY}` },
    });
    if (!r.ok) throw new Error(`lives: ${r.status} ${await r.text()}`);
    const x = ((await r.json()) as { game: number; life: [number, number]; curve: [number, number, number][]; t0: number; seen: string[] | null; version: number }[])[0];
    return x ? { row: { game: x.game, life: x.life, curve: x.curve, t0: Number(x.t0), seen: x.seen ?? [] }, version: x.version } : null;
  },
  async saveLife(eventId, matchId, row, version) {
    const v = await rpc<number | null>('cube3_life_save_v2', { p_event: eventId, p_match: matchId, p_game: row.game, p_life: row.life, p_curve: row.curve, p_t0: row.t0, p_seen: row.seen ?? [], p_version: version });
    return v !== null;
  },
};

const env: Env = {
  now: () => Date.now(),
  groupCode: Deno.env.get('CUBE3_GROUP_CODE'),
  rng: () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32,
  async sha256(s) {
    const b = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('cube3:' + s)));
    return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  },
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
};

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405, headers: CORS });
  let body: unknown;
  try { body = await req.json(); } catch { body = null; }
  try {
    const out = await handle(body, store, env);
    return new Response(JSON.stringify(out), { headers: { ...CORS, 'Content-Type': 'application/json' } });
  } catch (e) {
    console.error(e);
    return new Response(JSON.stringify({ ok: false, serverNow: Date.now(), error: 'SERVER_ERROR' }), { status: 500, headers: { ...CORS, 'Content-Type': 'application/json' } });
  }
});
