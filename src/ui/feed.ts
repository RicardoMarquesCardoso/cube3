// Live feed for the TV: what is happening at the tables, built only from what the table consoles record
// (life totals, their curve, games won or conceded, final scores). Never cards. Pure, so the TV can rebuild
// it after a reload and the same state always gives the same feed.
import type { GameRec } from '../domain/league';

export interface FeedMatch {
  id: string; tag: string; a: string; b: string; status: string;
  games?: GameRec[]; gameStartedAt?: number; startedAt?: number; reportedAt?: number; score?: { a: number; b: number };
}
export type FeedLives = Record<string, { game: number; life: [number, number]; curve?: [number, number, number][] }>;
export interface FeedItem { key: string; at: number; tag: string; text: string; tone?: 'hot' | 'done' | 'tx' }

/** a burst of damage or healing this big (between two curve points) is worth a line */
export const SWING = 5;
/** at or below this, a player is "on the edge" */
export const EDGE = 5;
/** at most one line of The Cube per this many ms */
const CUBE_GAP = 60000;

const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const pick = (key: string, xs: string[]) => xs[hash(key) % xs.length];
const fill = (t: string, v: Record<string, string | number>) => t.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ''));

const CUBE_EDGE = ['{N}. {NAME} is approaching a conclusion.', '{NAME} at {N}. The outcome is becoming clear.', '{N} life. Statistically, this is where it ends for {NAME}.'];
const CUBE_WIN = ['{W} defeats {L}. As projected.', '{W} defeats {L}. It has been recorded.', '{L} has been processed. {W} continues.'];
const CUBE_DRAW = ['Points shared. Neither subject distinguished itself.', 'A draw. The data remains inconclusive.'];

function swings(m: FeedMatch, n: number, t0: number, curve: [number, number, number][] | undefined, name: (id: string) => string, out: FeedItem[]) {
  if (!curve || curve.length < 2) return;
  const ids = [m.a, m.b], edged = [false, false];
  for (let i = 1; i < curve.length; i++) {
    const at = t0 + curve[i][0] * 1000;
    for (const s of [0, 1] as const) {
      const was = curve[i - 1][s + 1], is = curve[i][s + 1], d = is - was, who = name(ids[s]);
      const edge = was > EDGE && is <= EDGE && is > 0;
      const key = `${m.id}:g${n}:${i}:${s}`;
      if (d <= -SWING) out.push({ key, at, tag: m.tag, tone: 'hot', text: `${who} ${was} → ${is} · −${-d} IN ONE SWING${edge ? ' · ON THE EDGE' : ''}` });
      else if (d >= SWING) out.push({ key, at, tag: m.tag, text: `${who} RECOVERS +${d} · ${was} → ${is}` });
      else if (edge) out.push({ key, at, tag: m.tag, tone: 'hot', text: `${who} AT ${is} · ON THE EDGE` });
      if (edge && !edged[s]) {
        edged[s] = true;
        out.push({ key: `${key}:cube`, at: at + 1, tag: '◉', tone: 'tx', text: fill(pick(key, CUBE_EDGE), { N: is, NAME: who }) });
      }
    }
  }
}

export function feedOf(ms: FeedMatch[], lives: FeedLives, name: (id: string) => string, limit = 8): FeedItem[] {
  const out: FeedItem[] = [];
  for (const m of ms) {
    const g = m.games ?? [];
    if (m.startedAt) out.push({ key: `${m.id}:start`, at: m.startedAt, tag: m.tag, text: `STARTED · ${name(m.a)} VS ${name(m.b)}` });
    g.forEach((x) => {
      swings(m, x.n, x.startedAt, x.curve, name, out);
      const loser = x.winner === m.a ? m.b : m.a, ls = loser === m.a ? 0 : 1, at0 = x.life ? x.life[ls] : null;
      const how = x.by === 'concede' ? ` · ${name(loser)} CONCEDED${at0 !== null ? ` AT ${at0}` : ''}` : x.by === 'life' && at0 !== null ? ` · ${name(loser)} AT ${at0}` : '';
      out.push({ key: `${m.id}:g${x.n}:end`, at: x.endedAt, tag: m.tag, text: `GAME ${x.n} → ${name(x.winner)}${how}` });
    });
    const live = lives[m.id], n = g.length + 1;
    if (m.status === 'in_progress' && live && live.game === n) swings(m, n, m.gameStartedAt ?? m.startedAt ?? 0, live.curve, name, out);
    if ((m.status === 'completed' || m.status === 'awaiting_confirmation') && m.score) {
      const at = m.reportedAt ?? g[g.length - 1]?.endedAt ?? m.startedAt ?? 0, { a, b } = m.score;
      const sweep = Math.abs(a - b) === 2 && g.length === 2 && g.every((x) => x.by === 'life');
      out.push({ key: `${m.id}:final`, at, tag: m.tag, tone: 'done', text: `FINAL · ${name(m.a)} ${a}–${b} ${name(m.b)}${sweep ? ' · CLEAN SWEEP' : ''}` });
      const w = a > b ? m.a : b > a ? m.b : null, l = w === m.a ? m.b : m.a;
      out.push({ key: `${m.id}:final:cube`, at: at + 1, tag: '◉', tone: 'tx', text: w ? fill(pick(m.id, CUBE_WIN), { W: name(w), L: name(l) }) : pick(m.id, CUBE_DRAW) });
    }
  }
  out.sort((x, y) => x.at - y.at || (x.key < y.key ? -1 : 1));
  // The Cube speaks rarely: drop its lines that come too soon after the previous one
  let last = -Infinity;
  const kept = out.filter((x) => { if (x.tone !== 'tx') return true; if (x.at - last < CUBE_GAP) return false; last = x.at; return true; });
  return kept.reverse().slice(0, limit);
}
