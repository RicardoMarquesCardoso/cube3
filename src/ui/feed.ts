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

// Short lines (09/12, owner): the feed is read from across the room, so every line is a few words.
// Swings: "ZECA −6 → 14", "LOMBA +6 → 26", "CAMELO ON 4"; games: "G1 LOMBA", "G2 ZECA · CONCEDED";
// matches: "GUI VS ZECA", "GUI 2–0 ZECA · SWEEP". THE CUBE no longer writes in the feed: it speaks in its bubble.
function swings(m: FeedMatch, n: number, t0: number, curve: [number, number, number][] | undefined, name: (id: string) => string, out: FeedItem[]) {
  if (!curve || curve.length < 2) return;
  const ids = [m.a, m.b];
  for (let i = 1; i < curve.length; i++) {
    const at = t0 + curve[i][0] * 1000;
    for (const s of [0, 1] as const) {
      const was = curve[i - 1][s + 1], is = curve[i][s + 1], d = is - was, who = name(ids[s]);
      const edge = was > EDGE && is <= EDGE && is > 0;
      const key = `${m.id}:g${n}:${i}:${s}`;
      if (d <= -SWING) out.push({ key, at, tag: m.tag, tone: 'hot', text: `${who} −${-d} → ${is}` });
      else if (d >= SWING) out.push({ key, at, tag: m.tag, text: `${who} +${d} → ${is}` });
      else if (edge) out.push({ key, at, tag: m.tag, tone: 'hot', text: `${who} ON ${is}` });
    }
  }
}

export function feedOf(ms: FeedMatch[], lives: FeedLives, name: (id: string) => string, limit = 8): FeedItem[] {
  const out: FeedItem[] = [];
  for (const m of ms) {
    const g = m.games ?? [];
    if (m.startedAt) out.push({ key: `${m.id}:start`, at: m.startedAt, tag: m.tag, text: `${name(m.a)} VS ${name(m.b)}` });
    g.forEach((x) => {
      swings(m, x.n, x.startedAt, x.curve, name, out);
      out.push({ key: `${m.id}:g${x.n}:end`, at: x.endedAt, tag: m.tag, text: `G${x.n} ${name(x.winner)}${x.by === 'concede' ? ' · CONCEDED' : ''}` });
    });
    const live = lives[m.id], n = g.length + 1;
    if (m.status === 'in_progress' && live && live.game === n) swings(m, n, m.gameStartedAt ?? m.startedAt ?? 0, live.curve, name, out);
    if ((m.status === 'completed' || m.status === 'awaiting_confirmation') && m.score) {
      const at = m.reportedAt ?? g[g.length - 1]?.endedAt ?? m.startedAt ?? 0, { a, b } = m.score;
      const sweep = Math.abs(a - b) === 2 && g.length === 2 && g.every((x) => x.by === 'life');
      out.push({ key: `${m.id}:final`, at: at + 1, tag: m.tag, tone: 'done', text: `${name(m.a)} ${a}–${b} ${name(m.b)}${sweep ? ' · SWEEP' : ''}` });
    }
  }
  out.sort((x, y) => x.at - y.at || (x.key < y.key ? -1 : 1));
  return out.reverse().slice(0, limit);
}
