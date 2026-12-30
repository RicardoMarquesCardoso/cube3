// Network layer: intentions go to the cube3-act edge function; state comes back via Realtime
// (with polling as a safety net). Clock offset to the server is measured on every call.
import type { Action, EventState } from '../shared/engine';

export const SUPABASE_URL = 'https://wxsmdsadidlvbowjptkv.supabase.co';
// Public anon key (read-only on cube3_events by RLS; all writes are validated by the edge function).
export const ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Ind4c21kc2FkaWRsdmJvd2pwdGt2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMwOTM2MzgsImV4cCI6MjEwODY2OTYzOH0.sB1F-NeZsi3bYwTSbsLZ5mF1yr_UXWDpI8JGNm4roLo';
// ?api=http://localhost:PORT points the app at a local test server running the same server code.
const LOCAL_API = (() => {
  try { const a = new URLSearchParams(location.search).get('api'); return a && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(a) ? a : null; } catch { return null; }
})();
const FN = LOCAL_API ? `${LOCAL_API}/act` : `${SUPABASE_URL}/functions/v1/cube3-act`;
const REST = LOCAL_API ? `${LOCAL_API}/events` : `${SUPABASE_URL}/rest/v1/cube3_events`;
const LIVES = LOCAL_API ? `${LOCAL_API}/lives` : `${SUPABASE_URL}/rest/v1/cube3_lives`;
const H = { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}` };

export interface Snapshot { id: string; version: number; state: EventState }
export interface Resp {
  ok: boolean; serverNow: number; error?: string; eventId?: string; version?: number;
  state?: EventState; me?: string | null; reply?: { myVote?: string | null; me?: string | null; host?: boolean };
  life?: LifeRow; lifeVersion?: number;
}
export interface LifeRow { game: number; life: [number, number]; curve: [number, number, number][]; t0: number; seen?: string[] }
export interface LifeSnap { row: LifeRow; version: number }
export type LifeOp = { side: 0 | 1; d?: number; set?: number };

// ───────── storage (may be unavailable) ─────────
const ls = {
  get(k: string) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
  del(k: string) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
};
/** ?dev=NAME gives a tab its own device identity (testing several players on one computer). */
const devSuffix = (() => { try { const d = new URLSearchParams(location.search).get('dev'); return d ? '.' + d.replace(/[^a-z0-9]/gi, '').slice(0, 12) : ''; } catch { return ''; } })();
let memToken = '';
export function deviceToken(): string {
  const k = 'cube3.device' + devSuffix;
  let t = ls.get(k) || memToken;
  if (!t) {
    const b = new Uint8Array(24); crypto.getRandomValues(b);
    t = btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    ls.set(k, t); memToken = t;
  }
  return t;
}
export interface Session { eventId: string; player: string | null }
export const session = {
  get(): Session | null { try { return JSON.parse(ls.get('cube3.session' + devSuffix) || 'null'); } catch { return null; } },
  set(s: Session) { ls.set('cube3.session' + devSuffix, JSON.stringify(s)); },
  clear() { ls.del('cube3.session' + devSuffix); },
};

// ───────── clock ─────────
let offset = 0, bestRtt = Infinity;
export const now = () => Date.now() + offset;
function sample(sent: number, serverNow: number) {
  const recv = Date.now(), rtt = recv - sent;
  if (!Number.isFinite(serverNow)) return;
  // keep the sample with the smallest round trip (most precise), but let it age
  if (rtt <= bestRtt * 1.5 || rtt < 400) { offset = serverNow - (sent + rtt / 2); bestRtt = Math.min(bestRtt * 1.05, rtt); }
}

// ───────── calls ─────────
async function post(body: unknown, timeoutMs = 12000): Promise<Resp> {
  const sent = Date.now();
  const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(FN, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal });
    const j = (await r.json()) as Resp;
    sample(sent, j.serverNow);
    return j;
  } catch {
    return { ok: false, serverNow: now(), error: 'LINK_DOWN' };
  } finally { clearTimeout(tm); }
}
export const ping = () => post({ op: 'ping' }, 6000);
export const groupCode = { get: () => ls.get('cube3.group') ?? '', set: (c: string) => ls.set('cube3.group', c) };
export const enter = (player: string, code = groupCode.get()) => post({ op: 'enter', player, token: deviceToken(), code });
export const act = (eventId: string, action: Action) => post({ op: 'act', eventId, token: deviceToken(), action });

async function rest(q: string): Promise<Snapshot[] | null> {
  try {
    const r = await fetch(`${REST}?${q}`, { headers: H, cache: 'no-store' });
    if (!r.ok) return null;
    return (await r.json()) as Snapshot[];
  } catch { return null; }
}
export async function fetchEvent(id: string): Promise<Snapshot | null> {
  const r = await rest(`id=eq.${encodeURIComponent(id)}&select=id,version,state`); return r?.[0] ?? null;
}
/** Finished official editions, for the profile screens (the screen filters again with isEdition). */
export async function fetchEditions(): Promise<EventState[] | null> {
  const r = await rest('phase=eq.champion&state->>official=eq.true&select=id,version,state&order=created_at.asc');
  return r ? r.map((x) => x.state) : null;
}
export async function fetchActive(): Promise<Snapshot | null> {
  const r = await rest('active=eq.true&select=id,version,state'); return r?.[0] ?? null;
}

// ───────── live updates ─────────
type SupaLib = { createClient(url: string, key: string, o?: unknown): SupaClient };
type Channel = { on(...a: unknown[]): Channel; subscribe(cb?: (s: string) => void): Channel };
type SupaClient = { channel(n: string): Channel; removeChannel(c: Channel): void };
let client: SupaClient | null | undefined;
function supa(): SupaClient | null {
  if (client !== undefined) return client;
  const lib = (window as unknown as { supabase?: SupaLib }).supabase;
  client = lib ? lib.createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
  return client;
}
export type LinkState = 'live' | 'polling' | 'down';

/** Calls onSnap with every newer version of the event. Returns an unsubscribe function. */
export function watch(eventId: string, onSnap: (s: Snapshot) => void, onLink: (l: LinkState) => void): () => void {
  let stopped = false, live = false, lastOk = Date.now();
  const pull = async () => {
    const s = await fetchEvent(eventId);
    if (stopped) return;
    if (s) { lastOk = Date.now(); onSnap(s); }
    onLink(live ? 'live' : Date.now() - lastOk > 15000 ? 'down' : 'polling');
  };
  const sb = LOCAL_API ? null : supa();
  let ch: Channel | null = null;
  if (sb) {
    try {
      ch = sb.channel(`cube3:${eventId}`)
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'cube3_events', filter: `id=eq.${eventId}` },
          (p: { new?: Snapshot }) => {
            const n = p.new;
            if (n && n.state && typeof n.version === 'number') { lastOk = Date.now(); onSnap({ id: n.id, version: n.version, state: n.state }); }
            else void pull();
          })
        .subscribe((status: string) => {
          live = status === 'SUBSCRIBED';
          onLink(live ? 'live' : 'polling');
          if (live) void pull(); // catch anything missed while connecting
        });
    } catch { ch = null; }
  }
  void pull();
  // safety net: frequent polling without Realtime, slow polling with it
  let t = 0;
  const loop = () => { if (stopped) return; void pull(); t = window.setTimeout(loop, live ? 15000 : 2500); };
  t = window.setTimeout(loop, 2500);
  const vis = () => { if (document.visibilityState === 'visible') void pull(); };
  document.addEventListener('visibilitychange', vis);
  window.addEventListener('online', vis);
  return () => {
    stopped = true; clearTimeout(t);
    document.removeEventListener('visibilitychange', vis); window.removeEventListener('online', vis);
    if (sb && ch) try { sb.removeChannel(ch); } catch { /* ignore */ }
  };
}

// ───────── synced life totals (one row per running match, apart from the event) ─────────
/** An id per batch of taps: sending the same batch again (lost reply) does not count it twice. */
export const batchId = () => Array.from(crypto.getRandomValues(new Uint8Array(9)), (x) => x.toString(16).padStart(2, '0')).join('');
export const sendLife = (eventId: string, id: string, game: number, ops: LifeOp[], bid: string) => post({ op: 'life', eventId, token: deviceToken(), id, game, ops, bid }, 8000);
export async function fetchLife(eventId: string, id: string): Promise<LifeSnap | null> {
  try {
    const r = await fetch(`${LIVES}?key=eq.${encodeURIComponent(eventId + ':' + id)}&select=game,life,curve,t0,version`, { headers: H, cache: 'no-store' });
    if (!r.ok) return null;
    const x = ((await r.json()) as (LifeRow & { version: number })[])[0];
    return x ? { row: { game: x.game, life: x.life, curve: x.curve, t0: Number(x.t0) }, version: x.version } : null;
  } catch { return null; }
}
/** Life totals of every match of the event (for live ADV and the TV): match id → current game + totals. */
export type EventLives = Record<string, { game: number; life: [number, number]; curve?: [number, number, number][] }>;
export async function fetchEventLives(eventId: string): Promise<EventLives | null> {
  try {
    const r = await fetch(`${LIVES}?event_id=eq.${encodeURIComponent(eventId)}&select=match_id,game,life,curve`, { headers: H, cache: 'no-store' });
    if (!r.ok) return null;
    const rows = (await r.json()) as { match_id: string; game: number; life: [number, number]; curve?: [number, number, number][] }[];
    return Object.fromEntries(rows.map((x) => [x.match_id, { game: x.game, life: x.life, curve: x.curve }]));
  } catch { return null; }
}
export function watchEventLives(eventId: string, onLives: (l: EventLives) => void): () => void {
  let stopped = false, live = false, cur: EventLives = {};
  const pull = async () => { const l = await fetchEventLives(eventId); if (!stopped && l) { cur = l; onLives(cur); } };
  const sb = LOCAL_API ? null : supa();
  let ch: Channel | null = null;
  if (sb) {
    try {
      ch = sb.channel(`cube3lives:${eventId}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'cube3_lives', filter: `event_id=eq.${eventId}` },
          (p: { new?: { match_id: string; game: number; life: [number, number]; curve?: [number, number, number][] } }) => {
            const n = p.new;
            if (n && n.match_id && Array.isArray(n.life)) { cur = { ...cur, [n.match_id]: { game: n.game, life: n.life, curve: n.curve } }; onLives(cur); }
          })
        .subscribe((status: string) => { live = status === 'SUBSCRIBED'; if (live) void pull(); });
    } catch { ch = null; }
  }
  void pull();
  let t = 0;
  const loop = () => { if (stopped) return; void pull(); t = window.setTimeout(loop, live ? 20000 : 4000); };
  t = window.setTimeout(loop, 4000);
  return () => { stopped = true; clearTimeout(t); if (sb && ch) try { sb.removeChannel(ch); } catch { /* ignore */ } };
}
/** Follows one match's life row (Realtime, with polling as a safety net). */
export function watchLife(eventId: string, id: string, onSnap: (s: LifeSnap) => void): () => void {
  let stopped = false, live = false;
  const pull = async () => { const s = await fetchLife(eventId, id); if (!stopped && s) onSnap(s); };
  const sb = LOCAL_API ? null : supa();
  let ch: Channel | null = null;
  if (sb) {
    try {
      ch = sb.channel(`cube3life:${eventId}:${id}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'cube3_lives', filter: `key=eq.${eventId}:${id}` },
          (p: { new?: LifeRow & { version: number } }) => {
            const n = p.new;
            if (n && Array.isArray(n.life) && typeof n.version === 'number') onSnap({ row: { game: n.game, life: n.life, curve: n.curve, t0: Number(n.t0), seen: n.seen }, version: n.version });
            else void pull();
          })
        .subscribe((status: string) => { live = status === 'SUBSCRIBED'; if (live) void pull(); });
    } catch { ch = null; }
  }
  void pull();
  let t = 0;
  const loop = () => { if (stopped) return; void pull(); t = window.setTimeout(loop, live ? 10000 : 1500); };
  t = window.setTimeout(loop, 1500);
  return () => { stopped = true; clearTimeout(t); if (sb && ch) try { sb.removeChannel(ch); } catch { /* ignore */ } };
}
