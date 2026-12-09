// TV commentary by rules (MVP step 4). Built from the event state only, and only from what is confirmed
// (completed matches, finished games, closed rounds), so a correction by the operator rewrites it.
// Pure: the same state always gives the same lines. Also the end-of-event recap.
import type { EventState } from './engine';
import type { KoMatch } from '../domain/knockout';
import { rankRows, koAll, koLabel, koLoserOut, isLastMatch } from './engine';
import type { Match, Standing } from '../domain/league';
import { standings } from '../domain/league';
import { swissStandings } from '../domain/swiss';
import { advanceOdds } from '../domain/odds';
import { cutFor } from '../domain/event';
import { groupTables, GROUP_NAMES } from '../domain/groups';
import { nameOf } from '../domain/profiles';

export interface Line {
  key: string; at: number; text: string;
  /** how remarkable (1 = routine … 10 = the title); the recap's "moment of the night" is the highest */ weight: number;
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
  const l = w === m.a ? m.b : m.a;
  const out = !isKo(m) || isLastMatch(s, m) ? '' : koLoserOut(s, m) ? ` ${nameOf(l)} IS ELIMINATED.`
    : s.ko?.de && m.key === 'final' ? ' ONE LOSS EACH: GRAND FINAL 2.' : s.ko?.de ? ` ${nameOf(l)} DROPS TO THE LOWER BRACKET.` : '';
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
  } else if (isKo(m) && !s.ko?.el && !s.ko?.de && !m.key.startsWith('po')) {
    const sw = w === m.a ? m.seedA : m.seedB, sl = w === m.a ? m.seedB : m.seedA;
    if (sw > sl) cands.push({ key, at, weight: 6, text: `UPSET // SEED #${sw} ${nameOf(w)} KNOCKS OUT SEED #${sl} ${nameOf(l)} ${sc}.` });
  }
  if (g.length >= 2 && g.every((y) => y.winner === w) && g.every((y) => y.by === 'life')) cands.push({ key, at, weight: 4, text: `CLEAN SWEEP // ${nameOf(w)} ${sc} ${nameOf(l)} — BOTH GAMES ON LIFE.${out}` });
  if (m.startedAt && at - m.startedAt >= 50 * 60000) cands.push({ key, at, weight: 3, text: `MARATHON // ${lab} TOOK ${Math.round((at - m.startedAt) / 60000)} MIN. ${nameOf(w)} ${sc} ${nameOf(l)}.${out}` });
  return cands.sort((p, q) => q.weight - p.weight)[0];
}

const memo = new WeakMap<EventState, Line[]>();
/** Cached per state object (the TV narrator compares consecutive states). */
export function commentary(s: EventState): Line[] {
  const hit = memo.get(s); if (hit) return hit;
  const r = build(s); memo.set(s, r); return r;
}
function build(s: EventState): Line[] {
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
      if (L.kind === 'groups') {
        const lead = groupTables(L.groups!, L.matches.filter((m) => m.round <= r), nameOf).map((g, i) => {
          const tp = g.filter((x) => x.rank === 1);
          return `${GROUP_NAMES[i]}: ${tp.length === 1 ? nameOf(tp[0].id) : tp.map((x) => nameOf(x.id)).join('/')} ${tp[0].points} PTS`;
        });
        out.push({ key: `r:${r}`, at: at + 1, weight: 2, text: `GROUP ROUND ${r} CLOSED // ${lead.join(' · ')}` });
        continue;
      }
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
      out.push({ key: `sd:${m.key}`, at: g[1].endedAt, weight: fin ? 7 : 5, text: `SUDDEN DEATH // ${koLabel(s, m.key)}: ${nameOf(m.a)} AND ${nameOf(m.b)} GO TO GAME 3.`});
    }
  }
  const f = s.ko?.final;
  if (f && f.a && f.b) {
    const prev = koAll(s.ko).filter((m) => m.key !== 'final' && m.status === 'completed').map(endOf);
    out.push({ key: 'final', at: Math.max(0, ...prev) + 3, weight: 5, text: `THE ${s.ko?.de ? 'GRAND ' : ''}FINAL IS SET // ${nameOf(f.a)} VS ${nameOf(f.b)}. ONE PLAYER WILL REMAIN.` });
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
    out.push({ key: 'champ', at, weight: 10, text: `${nameOf(s.champion)} IS THE CHAMPION OF ${s.code} // ${s.cube ?? ''}` });
  }
  return out.sort((a, b) => b.at - a.at || b.weight - a.weight);
}

// ───────── recap ─────────
export interface RecapTile { k: string; v: string; sub: string; who?: string; tone?: 'gold' | 'red' }
export interface Award { name: string; who: string; why: string; tone: 'gold' | 'cyan' | 'red' | 'violet' | 'amber' }
export interface Recap {
  /** final order: id, place, note (how far they got / record) */
  order: { id: string; place: number; note: string }[];
  /** the champion's matches, in order */
  route: { label: string; opp: string; score: string; won: boolean | null }[];
  moment: Line | null;
  stats: { k: string; v: string }[];
  /** the champion's record over every match of the night, and the final */
  record: { w: number; d: number; l: number } | null;
  final: { opp: string; score: string } | null;
  /** from the first result's match start to the last result, e.g. 4H12 */
  duration: string | null;
  /** numbers of the night (only the ones there is data for) */
  tiles: RecapTile[];
  /** distinctions of the night, computed from confirmed matches and games (only the ones that happened) */
  awards: Award[];
}
const minsShort = (ms: number) => `${Math.max(1, Math.round(ms / 60000))}′`;
const hhmm = (ms: number) => `${Math.floor(ms / 3600000)}H${N2(Math.round((ms % 3600000) / 60000))}`;
const botOnly = (m: AnyMatch) => /^bot/i.test(m.a) && /^bot/i.test(m.b);
export function recap(s: EventState): Recap {
  const all = completed(s), champ = s.champion;
  const L = s.league, rows = L ? rankRows(s) : [];
  const leagueRank = new Map(rows.map((x, i) => [x.id, i]));
  // how far each player got in the knockout (higher = further)
  const stage = new Map<string, number>(), what = new Map<string, string>();
  for (const m of koAll(s.ko)) {
    if (m.status !== 'completed' || m.key.startsWith('po')) continue;
    const w = winnerOf(m)!, l = w === m.a ? m.b : m.a;
    if (!isLastMatch(s, m) && !koLoserOut(s, m)) continue; // double elimination: an upper-bracket loss is not the end
    const depth = isLastMatch(s, m) ? 100 : m.key === 'final' ? 95 : m.key.startsWith('sf') ? 90 : m.key.startsWith('l') ? 20 + Number(/^l(\d+)/.exec(m.key)?.[1] ?? 0) : 10 + Number(/^e(\d+)/.exec(m.key)?.[1] ?? 0);
    if ((stage.get(l) ?? -1) < depth) { stage.set(l, depth); what.set(l, isLastMatch(s, m) ? 'FINALIST' : `OUT IN THE ${koLabel(s, m.key).replace(/( ·)? \d+$/, '')}`); }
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
  const record = champ ? { w: route.filter((x) => x.won === true).length, d: route.filter((x) => x.won === null).length, l: route.filter((x) => x.won === false).length } : null;
  const last = s.ko?.em?.gf2?.status === 'completed' ? s.ko.em.gf2 : s.ko?.final; // double elimination: the second grand final decides
  const fin = last && last.status === 'completed' && champ ? last : null;
  const final = fin ? (() => { const x = score(fin), me = fin.a === champ; return { opp: me ? fin.b : fin.a, score: me ? `${x.a}–${x.b}` : `${x.b}–${x.a}` }; })() : null;
  const lines = commentary(s).filter((l) => l.key !== 'champ');
  const moment = lines.length ? [...lines].sort((a, b) => b.weight - a.weight || b.at - a.at)[0] : null;
  const games = all.flatMap((m) => m.games ?? []);
  // real matches only for durations: bot against bot is simulated, and under a minute is a manual report
  const timed = all.filter((m) => m.startedAt && !m.manual && !botOnly(m) && (m.games ?? []).some((x) => x.by !== 'manual'))
    .map((m) => ({ m, ms: endOf(m) - m.startedAt! })).filter((x) => x.ms >= 60000).sort((a, b) => b.ms - a.ms);
  const stats: { k: string; v: string }[] = [
    { k: 'MATCHES', v: String(all.length) },
    { k: 'GAMES', v: `${games.length} · ${games.filter((g) => g.by === 'life').length} ON LIFE · ${games.filter((g) => g.by === 'concede').length} CONCEDED` },
  ];
  const tiles: RecapTile[] = [{ k: 'MATCHES', v: String(all.length), sub: `${games.length} games · ${games.filter((g) => g.by === 'life').length} on life · ${games.filter((g) => g.by === 'concede').length} conceded` }];
  // the biggest drop between two points of a life curve
  let swing: { d: number; who: string; was: number; is: number; where: string } | null = null;
  for (const m of all) for (const g of m.games ?? []) {
    const c = g.curve ?? [];
    for (let i = 1; i < c.length; i++) for (const side of [0, 1] as const) {
      const d = c[i - 1][side + 1] - c[i][side + 1];
      if (d > 0 && (!swing || d > swing.d)) swing = { d, who: side === 0 ? m.a : m.b, was: c[i - 1][side + 1], is: c[i][side + 1], where: isKo(m) ? koLabel(s, m.key).toLowerCase() : `round ${m.round}` };
    }
  }
  if (swing && swing.d >= 3) tiles.push({ k: 'BIGGEST SWING', v: `−${swing.d}`, sub: `${nameOf(swing.who)}, ${swing.was} → ${swing.is}, ${swing.where}`, who: swing.who, tone: 'red' });
  if (timed.length) {
    const lo = timed[0], hi = timed[timed.length - 1];
    stats.push({ k: 'LONGEST MATCH', v: `${mins(lo.ms)} · ${nameOf(lo.m.a)} VS ${nameOf(lo.m.b)}` });
    tiles.push({ k: 'LONGEST MATCH', v: minsShort(lo.ms), sub: `${nameOf(lo.m.a)} vs ${nameOf(lo.m.b)}` });
    if (timed.length > 1) {
      stats.push({ k: 'FASTEST MATCH', v: `${mins(hi.ms)} · ${nameOf(hi.m.a)} VS ${nameOf(hi.m.b)}` });
      tiles.push({ k: 'FASTEST MATCH', v: minsShort(hi.ms), sub: `${nameOf(hi.m.a)} vs ${nameOf(hi.m.b)}` });
    }
  }
  if (s.deck?.endedAt) {
    stats.push({ k: 'DECKBUILDING', v: mins(s.deck.endedAt - s.deck.startedAt) });
    const last = Object.entries(s.deck.ready).filter(([p]) => !/^bot/i.test(p)).sort((a, b) => b[1] - a[1])[0];
    tiles.push({ k: 'DECKBUILDING', v: minsShort(s.deck.endedAt - s.deck.startedAt), sub: last ? `last ready: ${nameOf(last[0])}` : s.deck.forced ? 'started by the operator' : 'everyone ready', who: last?.[0] });
  }
  const firstAt = Math.min(...all.map((m) => m.startedAt ?? endOf(m))), lastAt = Math.max(0, ...all.map(endOf));
  if (lastAt > s.createdAt) stats.push({ k: 'PROTOCOL', v: hhmm(lastAt - s.createdAt) });
  const duration = all.length && lastAt > firstAt ? hhmm(lastAt - firstAt) : null;
  if (lastAt > s.createdAt) tiles.push({ k: 'PROTOCOL', v: hhmm(lastAt - s.createdAt), sub: 'from the lobby to the last result' });
  // ── distinctions of the night ──
  const awards: Award[] = [];
  if (champ && record && record.l === 0 && route.length) awards.push({ name: 'UNDEFEATED', who: champ, why: 'champion without losing a match', tone: 'gold' });
  const comeback = [...all].reverse().find((m) => { const w = winnerOf(m), g = m.games ?? []; return w && g.length >= 2 && g[0].winner !== w; });
  if (comeback) { const w = winnerOf(comeback)!, o = w === comeback.a ? comeback.b : comeback.a, x = score(comeback); awards.push({ name: 'COMEBACK', who: w, why: `lost game 1 to ${nameOf(o)}, won ${Math.max(x.a, x.b)}–${Math.min(x.a, x.b)}`, tone: 'cyan' }); }
  let edge: { who: string; life: number } | null = null;
  for (const m of all) for (const g of m.games ?? []) {
    if (!g.life || g.by === 'manual') continue;
    const life = g.winner === m.a ? g.life[0] : g.life[1];
    if (life > 0 && life <= 3 && (!edge || life < edge.life)) edge = { who: g.winner, life };
  }
  if (edge) awards.push({ name: edge.life === 1 ? 'ONE LIFE' : 'ON THE EDGE', who: edge.who, why: `won a game on ${edge.life} life`, tone: 'red' });
  const slayer = [...koAll(s.ko)].reverse().find((m) => m.status === 'completed' && !m.key.startsWith('po') && winnerOf(m) && (winnerOf(m) === m.a ? m.seedA > m.seedB && m.seedB === 1 : m.seedB > m.seedA && m.seedA === 1));
  if (slayer) awards.push({ name: 'GIANT SLAYER', who: winnerOf(slayer)!, why: 'beat the #1 seed', tone: 'violet' });
  const sweeps = new Map<string, number>();
  for (const m of all) { const g = m.games ?? [], w = winnerOf(m), x = score(m); if (w && Math.abs(x.a - x.b) === 2 && g.length === 2 && g.every((y) => y.by === 'life')) sweeps.set(w, (sweeps.get(w) ?? 0) + 1); }
  const sw = [...sweeps].sort((a, b) => b[1] - a[1])[0];
  if (sw) awards.push({ name: sw[1] > 1 ? `CLEAN SWEEP ×${sw[1]}` : 'CLEAN SWEEP', who: sw[0], why: sw[1] > 1 ? `${sw[1]} 2–0s, every game on life` : 'a 2–0 with both games on life', tone: 'cyan' });
  const first = all.find((m) => winnerOf(m));
  if (first && awards.length < 6) awards.push({ name: 'FIRST BLOOD', who: winnerOf(first)!, why: 'won the first match of the night', tone: 'amber' });
  return { order, route, moment, stats, record, final, duration, tiles, awards: awards.slice(0, 6) };
}
