// TV commentary by rules (MVP step 4). Built from the event state only, and only from what is confirmed
// (completed matches, finished games, closed rounds), so a correction by the operator rewrites it.
// Pure: the same state always gives the same lines. Also the end-of-event recap.
import type { EventState } from './engine';
import type { KoMatch } from '../domain/knockout';
import { rankRows, koAll, koLabel } from './engine';
import type { Match, Standing } from '../domain/league';
import { standings } from '../domain/league';
import { swissStandings } from '../domain/swiss';
import { advanceOdds } from '../domain/odds';
import { cutFor } from '../domain/event';
import { nameOf } from '../domain/profiles';

export interface Line {
  key: string; at: number; text: string;
  /** how remarkable (1 = routine … 10 = the title); the recap's "moment of the night" is the highest */ weight: number;
  /** spoken by the TV voice (special moments only) */ voice?: string;
}
type AnyMatch = Match | KoMatch;
const N2 = (n: number) => String(n).padStart(2, '0');
export const mins = (ms: number) => { const t = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(t / 60)}:${N2(t % 60)}`; };
const isKo = (m: AnyMatch): m is KoMatch => 'key' in m;
const idOf = (m: AnyMatch) => (isKo(m) ? m.key : m.id);
/** when a match was decided: the report time, or the end of its last game */
export const endOf = (m: AnyMatch) => m.reportedAt ?? m.games?.[m.games.length - 1]?.endedAt ?? m.startedAt ?? 0;
const label = (s: EventState, m: AnyMatch) => (isKo(m) ? koLabel(s, m.key) : `TABLE ${m.table} · R${m.round}`);
const score = (m: AnyMatch) => m.score ?? { a: (m.games ?? []).filter((g) => g.winner === m.a).length, b: (m.games ?? []).filter((g) => g.winner === m.b).length };
const winnerOf = (m: AnyMatch): string | null => {
  if (isKo(m) && m.winner) return m.winner;
  const x = score(m); return x.a > x.b ? m.a : x.b > x.a ? m.b : null;
};
/** Title-case for the voice ("MARQUÊS" → "Marquês"). */
const say = (id: string) => nameOf(id).toLowerCase().replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase());

/** Every completed match of the event, oldest first. */
export function completed(s: EventState): AnyMatch[] {
  const all: AnyMatch[] = [...(s.league?.matches ?? []), ...koAll(s.ko)];
  return all.filter((m) => m.status === 'completed' && m.score).sort((x, y) => endOf(x) - endOf(y));
}

/** League standings counting only rounds ≤ r. */
function tableAt(s: EventState, r: number): Standing[] {
  const L = s.league!, ms = L.matches.filter((m) => m.round <= r);
  if (L.kind === 'swiss') {
    const byes = Object.fromEntries(Object.entries(L.byes ?? {}).filter(([k]) => Number(k) <= r));
    return swissStandings(s.players, ms, byes, nameOf);
  }
  return standings(s.players, ms, nameOf);
}

function matchLine(s: EventState, m: AnyMatch, before: Map<string, number> | null): Line {
  const at = endOf(m), lab = label(s, m), x = score(m), w = winnerOf(m), g = m.games ?? [];
  const key = `m:${idOf(m)}`, sc = `${Math.max(x.a, x.b)}–${Math.min(x.a, x.b)}`;
  if (!w) return { key, at, weight: 2, text: `${lab} // ${nameOf(m.a)} AND ${nameOf(m.b)} SPLIT THE POINTS ${x.a}–${x.b}` };
  const l = w === m.a ? m.b : m.a, out = isKo(m) && !m.key.startsWith('po') && m.key !== 'final' ? ` ${nameOf(l)} IS ELIMINATED.` : '';
  const cands: Line[] = [{ key, at, weight: 1, text: `${lab} // ${nameOf(w)} BEATS ${nameOf(l)} ${sc}.${out}` }];
  const last = g[g.length - 1];
  if (g.length === 3 && g[0].winner === l) cands.push({ key, at, weight: 8, text: `COMEBACK // ${nameOf(w)} DROPS GAME 1 AND TAKES ${lab} 2–1 OVER ${nameOf(l)}.${out}` });
  if (last && last.winner === w && last.by === 'life' && last.life) {
    const wl = last.life[w === m.a ? 0 : 1];
    if (wl <= 3) cands.push({ key, at, weight: 7, text: `ON THE EDGE // ${nameOf(w)} SURVIVES ON ${wl} LIFE — ${lab} ${sc} OVER ${nameOf(l)}.${out}` });
  }
  if (before) {
    const pw = before.get(w) ?? 0, pl = before.get(l) ?? 0;
    if (pl - pw >= 3) cands.push({ key, at, weight: 6, text: `UPSET // ${nameOf(w)} (${pw} PTS) TAKES DOWN ${nameOf(l)} (${pl} PTS) ${sc}.` });
  } else if (isKo(m) && !s.ko?.el && !m.key.startsWith('po')) {
    const sw = w === m.a ? m.seedA : m.seedB, sl = w === m.a ? m.seedB : m.seedA;
    if (sw > sl) cands.push({ key, at, weight: 6, text: `UPSET // SEED #${sw} ${nameOf(w)} KNOCKS OUT SEED #${sl} ${nameOf(l)} ${sc}.` });
  }
  if (g.length >= 2 && g.every((y) => y.winner === w) && g.every((y) => y.by === 'life')) cands.push({ key, at, weight: 4, text: `CLEAN SWEEP // ${nameOf(w)} ${sc} ${nameOf(l)} — BOTH GAMES ON LIFE.${out}` });
  if (m.startedAt && at - m.startedAt >= 50 * 60000) cands.push({ key, at, weight: 3, text: `MARATHON // ${lab} TOOK ${Math.round((at - m.startedAt) / 60000)} MIN. ${nameOf(w)} ${sc} ${nameOf(l)}.${out}` });
  return cands.sort((p, q) => q.weight - p.weight)[0];
}

export function commentary(s: EventState): Line[] {
  const out: Line[] = [];
  const L = s.league;
  // league: points before each round (for upsets), round closings, clinches
  const pointsBefore = new Map<number, Map<string, number>>();
  if (L) {
    const rounds = [...new Set(L.matches.map((m) => m.round))].sort((a, b) => a - b);
    for (const r of rounds) pointsBefore.set(r, new Map(tableAt(s, r - 1).map((x) => [x.id, x.points])));
    const cut = cutFor(s.format ?? 'champions', s.players.length);
    const known = new Set<string>();
    for (const r of rounds) {
      const ms = L.matches.filter((m) => m.round === r);
      if (!ms.every((m) => m.status === 'completed')) break;
      const at = Math.max(...ms.map(endOf)), t = tableAt(s, r), top = t.filter((x) => x.rank === 1);
      out.push({ key: `r:${r}`, at: at + 1, weight: 2, text: top.length === 1
        ? `ROUND ${r} CLOSED // ${nameOf(top[0].id)} LEADS ON ${top[0].points} PTS`
        : `ROUND ${r} CLOSED // ${top.map((x) => nameOf(x.id)).join(', ')} SHARE THE LEAD ON ${top[0].points} PTS` });
      // champions league only: who is mathematically through / out (exact only)
      if (L.kind !== 'swiss' && cut > 1) {
        const left = L.schedule.reduce((n, rr) => n + rr.pairs.length, 0) - L.matches.filter((m) => m.round <= r).length;
        if (left > 10 || left === 0) continue;
        const odds = advanceOdds(s.players, L.schedule, L.matches.filter((m) => m.round <= r), cut);
        for (const [id, o] of odds.by) {
          if (!o.sure || known.has(id)) continue;
          known.add(id);
          out.push(o.p > 0.5
            ? { key: `in:${id}`, at: at + 2, weight: 5, text: `${nameOf(id)} IS THROUGH TO THE TOP ${cut}. NOBODY CAN CATCH THAT.` }
            : { key: `out:${id}`, at: at + 2, weight: 3, text: `${nameOf(id)} CAN NO LONGER MAKE THE TOP ${cut}.` });
        }
      }
    }
  }
  for (const m of completed(s)) out.push(matchLine(s, m, !isKo(m) && L ? pointsBefore.get(m.round) ?? null : null));
  // knockout: sudden death and the final
  for (const m of koAll(s.ko)) {
    const g = m.games ?? [];
    if (g.length >= 2 && g[0].winner !== g[1].winner) {
      const fin = m.key === 'final';
      out.push({ key: `sd:${m.key}`, at: g[1].endedAt, weight: fin ? 7 : 5, text: `SUDDEN DEATH // ${koLabel(s, m.key)}: ${nameOf(m.a)} AND ${nameOf(m.b)} GO TO GAME 3.`,
        ...(fin ? { voice: `Sudden death. The final goes to game three.` } : {}) });
    }
  }
  const f = s.ko?.final;
  if (f && f.a && f.b) {
    const prev = koAll(s.ko).filter((m) => m.key !== 'final' && m.status === 'completed').map(endOf);
    out.push({ key: 'final', at: Math.max(0, ...prev) + 3, weight: 5, text: `THE FINAL IS SET // ${nameOf(f.a)} VS ${nameOf(f.b)}. ONE PLAYER WILL REMAIN.`, voice: `The final is set. ${say(f.a)} versus ${say(f.b)}.` });
  }
  // deckbuilding
  const dk = s.deck;
  if (dk) {
    const humans = Object.entries(dk.ready).filter(([p]) => !/^bot\d$/.test(p)).sort((a, b) => a[1] - b[1]);
    if (humans.length) out.push({ key: 'deck1', at: humans[0][1], weight: 2, text: `FIRST DECK LOCKED // ${nameOf(humans[0][0])} AFTER ${mins(humans[0][1] - dk.startedAt)}` });
    if (dk.endedAt) {
      const lastOne = humans.length > 1 && !dk.forced ? humans[humans.length - 1][0] : null;
      out.push({ key: 'deck', at: dk.endedAt, weight: 2, text: `${dk.forced ? 'PLAY STARTED BY THE OPERATOR' : 'ALL DECKS LOCKED'} AFTER ${mins(dk.endedAt - dk.startedAt)}${lastOne ? `. LAST TO LOCK: ${nameOf(lastOne)}` : ''}` });
    }
  }
  if (s.champion) {
    const at = Math.max(0, ...completed(s).map(endOf)) + 5;
    out.push({ key: 'champ', at, weight: 10, text: `${nameOf(s.champion)} IS THE CHAMPION OF ${s.code} // ${s.cube ?? ''}`, voice: `The cube has chosen its champion. ${say(s.champion)}.` });
  }
  return out.sort((a, b) => b.at - a.at || b.weight - a.weight);
}

// ───────── recap ─────────
export interface Recap {
  /** final order: id, place, note (how far they got / record) */
  order: { id: string; place: number; note: string }[];
  /** the champion's matches, in order */
  route: { label: string; opp: string; score: string; won: boolean | null }[];
  moment: Line | null;
  stats: { k: string; v: string }[];
}
export function recap(s: EventState): Recap {
  const all = completed(s), champ = s.champion;
  const L = s.league, rows = L ? rankRows(s) : [];
  const leagueRank = new Map(rows.map((x, i) => [x.id, i]));
  // how far each player got in the knockout (higher = further)
  const stage = new Map<string, number>(), what = new Map<string, string>();
  for (const m of koAll(s.ko)) {
    if (m.status !== 'completed' || m.key.startsWith('po')) continue;
    const w = winnerOf(m)!, l = w === m.a ? m.b : m.a;
    const depth = m.key === 'final' ? 100 : m.key.startsWith('sf') ? 90 : 10 + Number(/^e(\d+)/.exec(m.key)?.[1] ?? 0);
    if ((stage.get(l) ?? -1) < depth) { stage.set(l, depth); what.set(l, m.key === 'final' ? 'FINALIST' : `OUT IN THE ${koLabel(s, m.key).replace(/ \d+$/, '')}`); }
  }
  if (champ) { stage.set(champ, 200); what.set(champ, 'CHAMPION'); }
  const ids = [...s.players].sort((a, b) => (stage.get(b) ?? -1) - (stage.get(a) ?? -1) || (leagueRank.get(a) ?? 99) - (leagueRank.get(b) ?? 99));
  const order = ids.map((id, i) => {
    const r = rows.find((x) => x.id === id);
    const rec = r ? `${r.won}W ${r.drawn}D ${r.lost}L · ${r.points} PTS` : '';
    return { id, place: i + 1, note: [what.get(id), rec].filter(Boolean).join(' · ') || '—' };
  });
  const route = champ ? all.filter((m) => m.a === champ || m.b === champ).map((m) => {
    const x = score(m), mine = m.a === champ ? x.a : x.b, theirs = m.a === champ ? x.b : x.a;
    return { label: isKo(m) ? koLabel(s, m.key) : `ROUND ${m.round}`, opp: m.a === champ ? m.b : m.a, score: `${mine}–${theirs}`, won: mine > theirs ? true : mine < theirs ? false : null };
  }) : [];
  const lines = commentary(s).filter((l) => l.key !== 'champ');
  const moment = lines.length ? [...lines].sort((a, b) => b.weight - a.weight || b.at - a.at)[0] : null;
  const games = all.flatMap((m) => m.games ?? []);
  const timed = all.filter((m) => m.startedAt && !m.manual && (m.games ?? []).some((x) => x.by !== 'manual')).map((m) => ({ m, ms: endOf(m) - m.startedAt! })).sort((a, b) => b.ms - a.ms);
  const stats: { k: string; v: string }[] = [
    { k: 'MATCHES', v: String(all.length) },
    { k: 'GAMES', v: `${games.length} · ${games.filter((g) => g.by === 'life').length} ON LIFE · ${games.filter((g) => g.by === 'concede').length} CONCEDED` },
  ];
  if (timed.length) {
    const lo = timed[0], hi = timed[timed.length - 1];
    stats.push({ k: 'LONGEST MATCH', v: `${mins(lo.ms)} · ${nameOf(lo.m.a)} VS ${nameOf(lo.m.b)}` });
    if (timed.length > 1) stats.push({ k: 'FASTEST MATCH', v: `${mins(hi.ms)} · ${nameOf(hi.m.a)} VS ${nameOf(hi.m.b)}` });
  }
  if (s.deck?.endedAt) stats.push({ k: 'DECKBUILDING', v: mins(s.deck.endedAt - s.deck.startedAt) });
  const lastAt = Math.max(0, ...all.map(endOf));
  if (lastAt > s.createdAt) stats.push({ k: 'PROTOCOL', v: `${Math.floor((lastAt - s.createdAt) / 3600000)}H${N2(Math.round(((lastAt - s.createdAt) % 3600000) / 60000))}` });
  return { order, route, moment, stats };
}
