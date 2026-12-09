// Profiles and history: pure functions of the finished, OFFICIAL editions (operator-marked).
// Test events, cancelled events and unmarked events never count.
import type { EventState } from './engine';
import { completed, recap } from './commentary';
import { isProfile } from '../domain/profiles';

export interface Edition {
  id: string; code: string; n: number; at: number; format: string | null; cube: string | null;
  players: string[]; champion: string; runnerUp: string | null; order: { id: string; place: number }[];
}
export type Res = 'W' | 'D' | 'L';
export interface Rival { id: string; w: number; d: number; l: number; streak: { r: Res; n: number } | null }
export interface Finish { n: number; place: number; of: number; champion: boolean }
export interface ProfileStats {
  id: string; editions: number; titles: number; titleEds: number[]; best: number | null; finishes: Finish[];
  w: number; d: number; l: number; gw: number; gl: number; rivals: Rival[]; lastAt: number | null;
}
export interface History { editions: Edition[]; profiles: Record<string, ProfileStats> }

export const isEdition = (s: EventState | null | undefined): s is EventState =>
  !!s && s.official === true && s.phase === 'champion' && !!s.champion;

const blank = (id: string): ProfileStats => ({ id, editions: 0, titles: 0, titleEds: [], best: null, finishes: [], w: 0, d: 0, l: 0, gw: 0, gl: 0, rivals: [], lastAt: null });

/** Everything the profile screens show, from the raw event states (any order, any mix). */
export function history(states: EventState[], roster: string[]): History {
  const eds = states.filter(isEdition).sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  const profiles: Record<string, ProfileStats> = Object.fromEntries(roster.map((id) => [id, blank(id)]));
  const pairs = new Map<string, Res[]>(); // "a|b" → results from a's side, oldest first
  const editions: Edition[] = eds.map((s, i) => {
    const n = i + 1, players = s.players.filter(isProfile);
    const order = recap(s).order.filter((o) => isProfile(o.id)).map((o, k) => ({ id: o.id, place: k + 1 }));
    for (const o of order) {
      const p = profiles[o.id]; if (!p) continue;
      p.editions += 1; p.lastAt = s.createdAt;
      p.finishes.push({ n, place: o.place, of: order.length, champion: o.id === s.champion });
      p.best = p.best === null ? o.place : Math.min(p.best, o.place);
      if (o.id === s.champion) { p.titles += 1; p.titleEds.push(n); }
    }
    for (const m of completed(s)) {
      const a = m.a, b = m.b, sc = m.score;
      if (!sc || !isProfile(a) || !isProfile(b) || a === b) continue;
      const ra: Res = sc.a > sc.b ? 'W' : sc.a < sc.b ? 'L' : 'D';
      const rb: Res = ra === 'W' ? 'L' : ra === 'L' ? 'W' : 'D';
      for (const [me, opp, r, gw, gl] of [[a, b, ra, sc.a, sc.b], [b, a, rb, sc.b, sc.a]] as const) {
        const p = profiles[me]; if (!p) continue;
        if (r === 'W') p.w += 1; else if (r === 'L') p.l += 1; else p.d += 1;
        p.gw += gw; p.gl += gl;
        const k = `${me}|${opp}`; pairs.set(k, [...(pairs.get(k) ?? []), r]);
      }
    }
    const runnerUp = order.find((o) => o.place === 2)?.id ?? null;
    return { id: s.id, code: s.code, n, at: s.createdAt, format: s.format, cube: s.cube, players, champion: s.champion!, runnerUp, order };
  });
  for (const [k, rs] of pairs) {
    const [me, opp] = k.split('|'); const p = profiles[me]; if (!p) continue;
    p.rivals.push({ id: opp, w: rs.filter((r) => r === 'W').length, d: rs.filter((r) => r === 'D').length, l: rs.filter((r) => r === 'L').length, streak: streak(rs) });
  }
  for (const p of Object.values(profiles)) {
    p.rivals.sort((x, y) => (y.w + y.d + y.l) - (x.w + x.d + x.l) || (y.streak?.n ?? 0) - (x.streak?.n ?? 0) || x.id.localeCompare(y.id));
    p.finishes.reverse(); // newest first
  }
  return { editions, profiles };
}

/** The latest run of equal results (oldest first in), e.g. L W W W → 3 W. */
export function streak(rs: Res[]): { r: Res; n: number } | null {
  if (!rs.length) return null;
  const last = rs[rs.length - 1]; let n = 0;
  for (let i = rs.length - 1; i >= 0 && rs[i] === last; i--) n++;
  return { r: last, n };
}

/** Registry order: titles, then best finish, then editions played, then name. */
export function registryOrder(h: History, roster: { id: string; name: string }[]): string[] {
  return roster.slice().sort((x, y) => {
    const a = h.profiles[x.id], b = h.profiles[y.id];
    return (b?.titles ?? 0) - (a?.titles ?? 0) || (a?.best ?? 99) - (b?.best ?? 99) || (b?.editions ?? 0) - (a?.editions ?? 0) || x.name.localeCompare(y.name);
  }).map((p) => p.id);
}

/** Share of games won, as a whole percentage (null with no games). */
export const gamePct = (p: ProfileStats): number | null => (p.gw + p.gl ? Math.round((100 * p.gw) / (p.gw + p.gl)) : null);
