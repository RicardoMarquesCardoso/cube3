import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type * as net from '../../client/net';
import { EventState, koAll, koLabel } from '../../shared/engine';
import type { KoMatch } from '../../domain/knockout';
import { nameOf } from '../../domain/profiles';
import { roundName } from '../../domain/bracket';
import { deColumns, deNodes, deView, deLoserOut } from '../../domain/double';
import { feedOf, FeedMatch } from '../feed';
import { Face, TvFeed, TvSpot, useSpotlight, lifeTone } from './kit';

// Knockouts (09/12, owner): like the league, a match is always in the spotlight (with the live feed beside it), and
// underneath, the shape of the format: single elimination as a mirrored tree with the final in the middle, double
// elimination as the upper bracket (two lives) and the lower bracket (last life), the league's top 4 / tiebreaks as a
// small tree. The spotlighted match is marked inside the bracket; the eliminated are struck through in red.
type Slot = string | null | undefined; // undefined = not known yet, null = bye
interface KNode { key: string; label: string; a: Slot; b: Slot; m?: KoMatch; side: 'L' | 'C' | 'R' | 'w' | 'l' | 'gf'; col: number; ta?: string; tb?: string }
interface KEdge { from: string; to: string; drop?: boolean }
function koShape(s: EventState): { nodes: KNode[]; edges: KEdge[]; mode: 'el' | 'de' | 'plain' } {
  const k = s.ko!, nodes: KNode[] = [], edges: KEdge[] = [];
  if (k.el) {
    const { size, rounds, adv } = k.el;
    for (let r = 1; r <= rounds; r++) {
      const c = size / 2 ** r;
      for (let i = 1; i <= c; i++) {
        const key = r === rounds ? 'final' : `e${r}_${i}`;
        const m = r === rounds ? k.final ?? undefined : k.em?.[key];
        const en = (x: string | null | undefined): Slot => (x === '' ? undefined : x);
        const left = i <= c / 2;
        nodes.push({ key, label: r === rounds ? 'FINAL' : `${roundName(size, r)} ${i}`, a: m ? m.a : en(adv[r - 1][2 * i - 2]), b: m ? m.b : en(adv[r - 1][2 * i - 1]), m,
          side: r === rounds ? 'C' : left ? 'L' : 'R', col: r === rounds ? rounds : left ? r : 2 * rounds - r });
        if (r < rounds) edges.push({ from: key, to: r + 1 === rounds ? 'final' : `e${r + 1}_${Math.ceil(i / 2)}` });
      }
    }
    return { nodes, edges, mode: 'el' };
  }
  if (k.de) {
    const ms: Record<string, KoMatch> = { ...(k.em ?? {}), ...(k.final ? { final: k.final } : {}) };
    const v = deView(k.de, ms), cols = deColumns(k.de.size);
    const colOf = (key: string) => cols.findIndex((c) => c.keys.includes(key));
    const upper = cols.filter((c) => c.side === 'w').length;
    for (const n of deNodes(k.de.size)) {
      const w = v.who[n.key], side = n.side;
      const ci = colOf(n.key);
      // a slot not known yet says where its player comes from: "WINNER US1", "LOSER UQ2" (drops are not drawn)
      const from = (src: (typeof n)['a']) => ('w' in src ? `WINNER ${koTag(s, src.w)}` : 'l' in src ? `LOSER ${koTag(s, src.l)}` : undefined);
      nodes.push({ key: n.key, label: koLabel(s, n.key).replace('UPPER ', '').replace('LOWER ', ''), a: ms[n.key]?.a ?? w?.[0], b: ms[n.key]?.b ?? w?.[1], m: ms[n.key], side,
        col: side === 'w' ? ci : side === 'l' ? ci - upper : 0, ta: from(n.a), tb: from(n.b) });
      for (const src of [n.a, n.b]) if ('w' in src && src.w.slice(0, 1) === n.key.slice(0, 1)) edges.push({ from: src.w, to: n.key });
    }
    if (v.who.gf2) nodes.push({ key: 'gf2', label: 'GRAND FINAL 2', a: v.who.gf2[0], b: v.who.gf2[1], m: k.em?.gf2, side: 'gf', col: 1 });
    return { nodes, edges, mode: 'de' };
  }
  const tb = Object.values(k.tb ?? {});
  tb.forEach((m, i) => nodes.push({ key: m.key, label: `TIEBREAK ${i + 1}`, a: m.a, b: m.b, m, side: 'L', col: 0 }));
  if (k.sf1) nodes.push({ key: 'sf1', label: 'SEMIFINAL 1', a: k.sf1.a, b: k.sf1.b, m: k.sf1, side: 'L', col: 1 });
  if (k.sf1 || k.sf2 || k.final) nodes.push({ key: 'final', label: 'FINAL', a: k.final?.a, b: k.final?.b, m: k.final ?? undefined, side: 'C', col: 2 });
  if (k.sf2) nodes.push({ key: 'sf2', label: 'SEMIFINAL 2', a: k.sf2.a, b: k.sf2.b, m: k.sf2, side: 'R', col: 3 });
  if (k.sf1) edges.push({ from: 'sf1', to: 'final' });
  if (k.sf2) edges.push({ from: 'sf2', to: 'final' });
  return { nodes, edges, mode: 'plain' };
}
/** what is at stake in the spotlighted match, in a few words */
function koStakes(s: EventState, key: string): string {
  const k = s.ko!;
  if (key.startsWith('po')) return 'TIEBREAK · THE LOSER IS OUT';
  if (k.de) {
    if (key === 'final') return 'GRAND FINAL';
    if (key === 'gf2') return 'ONE LIFE EACH · FOR THE TITLE';
    return deLoserOut(key) ? 'LAST LIFE · THE LOSER IS OUT' : 'THE LOSER DROPS TO THE LOWER BRACKET';
  }
  return key === 'final' ? 'FOR THE TITLE' : 'THE LOSER IS OUT';
}
export function TvKo({ s, now, lives }: { s: EventState; now: number; lives: net.EventLives }) {
  const k = s.ko!, all = koAll(k);
  const { nodes, edges, mode } = useMemo(() => koShape(s), [s.ko]); // eslint-disable-line
  const open = all.filter((m) => m.status === 'in_progress' || m.status === 'ready' || m.status === 'awaiting_confirmation');
  const sp = useSpotlight(open.length ? open : all.slice(-1), (m) => m.key, lives, now);
  const feed = useMemo(() => feedOf(all.map((m): FeedMatch => ({ ...m, id: m.key, tag: koTag(s, m.key) })), lives, nameOf, 6), [s.ko, lives]); // eslint-disable-line
  // who is out, and (double) how many lives each one has left
  const losses = new Map<string, number>(), out = new Set<string>();
  for (const m of all) if (m.status === 'completed' && m.winner) {
    const l = m.winner === m.a ? m.b : m.a;
    losses.set(l, (losses.get(l) ?? 0) + 1);
    if (!k.de || deLoserOut(m.key)) out.add(l);
  }
  const livesLeft = (p: string) => Math.max(0, 2 - (losses.get(p) ?? 0));
  const remain = s.players.filter((p) => !out.has(p)).length;
  const title = mode === 'de' ? 'DOUBLE ELIMINATION · TWO LIVES EACH' : mode === 'el' ? 'THE BRACKET · LOSE ONCE AND YOU ARE OUT' : 'ONE PLAYER WILL REMAIN';
  return (
    <div className={`tv-kot ${mode}`}>
      <div className="tv-kot-top">
        {sp ? <TvSpot m={sp} live={lives[sp.key]} now={now} label={koLabel(s, sp.key)} stakes={`${(sp.games?.length ?? 0) === 2 && sp.status === 'in_progress' ? 'SUDDEN DEATH · ' : ''}${koStakes(s, sp.key)}`} />
          : <div className="tv-spot chamf"><div className="tv-spot-head"><span>AWAITING THE NEXT MATCH</span></div></div>}
        <TvFeed items={feed} />
      </div>
      <div className="tv-kot-bar"><b>{title}</b><span>{remain} OF {s.players.length} REMAIN</span></div>
      <KoBracket nodes={nodes} edges={edges} mode={mode} spot={sp?.key} lives={lives} out={out} livesLeft={k.de ? livesLeft : undefined} />
    </div>
  );
}
function KoRow({ p, m, side, live, out, lifeLeft, tbd }: { p: Slot; m?: KoMatch; side: 0 | 1; live: [number, number] | null; out: boolean; lifeLeft?: number; tbd?: string }) {
  if (p === undefined) return <div className="tv-kn-row tbd"><i className="tv-kn-ph" /><span>{tbd ?? 'TBD'}</span></div>;
  if (p === null) return <div className="tv-kn-row tbd"><i className="tv-kn-ph" /><span>BYE</span></div>;
  const g = m?.games ?? [], won = g.filter((x) => x.winner === p).length;
  const sc = live ? String(live[side]) : m?.score ? String(side === 0 ? m.score.a : m.score.b) : m?.status === 'in_progress' ? String(won) : '';
  const win = m?.status === 'completed' && m.winner === p;
  const lv = live ? lifeTone(live[side]) : '';
  return (
    <div className={`tv-kn-row ${out ? 'out' : ''} ${win ? 'win' : ''}`}>
      <Face id={p} size={36} lit={!out} life={live ? live[side] : undefined} />
      <b>{nameOf(p)}</b>
      {lifeLeft !== undefined && !out && <span className={`tv-kn-lives ${lifeLeft === 1 ? 'last' : ''}`}>{[0, 1].map((i) => <i key={i} className={i < lifeLeft ? 'on' : ''} />)}</span>}
      <em className={`${live ? 'life' : ''} ${lv}`}>{sc}</em>
    </div>
  );
}
function KoBracket({ nodes, edges, mode, spot, lives, out, livesLeft }: { nodes: KNode[]; edges: KEdge[]; mode: 'el' | 'de' | 'plain'; spot?: string; lives: net.EventLives; out: Set<string>; livesLeft?: (p: string) => number }) {
  const box = useRef<HTMLDivElement>(null);
  const [paths, setPaths] = useState<{ d: string; cls: string }[]>([]);
  useLayoutEffect(() => {
    const el = box.current; if (!el) return;
    const measure = () => {
      const r0 = el.getBoundingClientRect(), at = (key: string) => el.querySelector<HTMLElement>(`[data-k="${key}"]`)?.getBoundingClientRect();
      const ps: { d: string; cls: string }[] = [];
      for (const e of edges) {
        const a = at(e.from), b = at(e.to); if (!a || !b) continue;
        const fromRight = a.left + a.width / 2 < b.left + b.width / 2;
        const x1 = (fromRight ? a.right : a.left) - r0.left, y1 = a.top + a.height / 2 - r0.top;
        const x2 = (fromRight ? b.left : b.right) - r0.left, y2 = b.top + b.height / 2 - r0.top;
        if (e.drop) { const yb = a.bottom - r0.top, yt = b.top - r0.top, xa = a.left + a.width * .7 - r0.left, xb = b.left + b.width * .3 - r0.left; ps.push({ d: `M${xa},${yb} V${(yb + yt) / 2} H${xb} V${yt}`, cls: 'drop' }); continue; }
        const mx = (x1 + x2) / 2;
        const lit = nodes.find((n) => n.key === e.from)?.m?.status === 'completed';
        ps.push({ d: `M${x1},${y1} H${mx} V${y2} H${x2}`, cls: lit ? 'lit' : '' });
      }
      const key = JSON.stringify(ps);
      setPaths((old) => (JSON.stringify(old) === key ? old : ps));
    };
    measure();
    const ro = new ResizeObserver(measure); ro.observe(el);
    return () => ro.disconnect();
  });
  const node = (n: KNode) => {
    const m = n.m, run = m?.status === 'in_progress', g = (m?.games?.length ?? 0) + 1;
    const lv = run && lives[n.key] && lives[n.key].game === g ? lives[n.key].life : null;
    const isOut = (p: Slot) => !!p && out.has(p) && m?.status === 'completed' && m.winner !== p;
    const st = n.key === spot ? '★ SPOTLIGHT' : run ? `● G${g}` : m?.status === 'awaiting_confirmation' ? 'CONFIRMING' : m?.status === 'completed' ? 'DONE' : '';
    const bye = !m && (n.a === null || n.b === null);
    if (bye) {
      const p = n.a ?? n.b;
      return (
        <div key={n.key} data-k={n.key} className="tv-kn bye">
          <div className="tv-kn-head"><span>{n.label}</span><span>BYE</span></div>
          {p ? <KoRow p={p} side={0} live={null} out={false} lifeLeft={livesLeft ? livesLeft(p) : undefined} /> : <div className="tv-kn-row tbd"><span>EMPTY</span></div>}
        </div>
      );
    }
    return (
      <div key={n.key} data-k={n.key} className={`tv-kn ${n.key === spot ? 'spot' : ''} ${run ? 'run' : ''} ${m?.status === 'completed' ? 'done' : ''} ${n.side === 'l' ? 'low' : ''} ${n.key === 'final' || n.key === 'gf2' ? 'gold' : ''} ${bye ? 'bye' : ''}`}>
        <div className="tv-kn-head"><span>{n.label}</span><span>{st}</span></div>
        <KoRow p={n.a} m={m} side={0} live={lv} out={isOut(n.a)} lifeLeft={n.a && livesLeft && m?.status !== 'completed' ? livesLeft(n.a) : undefined} tbd={n.ta} />
        <KoRow p={n.b} m={m} side={1} live={lv} out={isOut(n.b)} lifeLeft={n.b && livesLeft && m?.status !== 'completed' ? livesLeft(n.b) : undefined} tbd={n.tb} />
      </div>
    );
  };
  const colsOf = (side: KNode['side'][]) => {
    const ns = nodes.filter((n) => side.includes(n.side)), cols = [...new Set(ns.map((n) => n.col))].sort((a, b) => a - b);
    return cols.map((c) => <div key={c} className="tv-kc">{ns.filter((n) => n.col === c).map(node)}</div>);
  };
  return (
    <div ref={box} className={`tv-kb ${mode}`}>
      <svg className="tv-kb-lines" aria-hidden="true">{paths.map((p, i) => <path key={i} d={p.d} className={p.cls} />)}</svg>
      {mode === 'de' ? (<>
        <div className="tv-kb-band up"><small>UPPER BRACKET · TWO LIVES</small><div className="tv-kb-cols">{colsOf(['w'])}</div></div>
        <div className="tv-kb-band low"><small>LOWER BRACKET · LAST LIFE</small><div className="tv-kb-cols">{colsOf(['l'])}</div></div>
        <div className="tv-kb-gf">{colsOf(['gf'])}</div>
      </>) : <div className={`tv-kb-cols mirror ${mode}`}>{colsOf(['L', 'C', 'R'])}</div>}
    </div>
  );
}
/** short tag for the feed: SF1, SF2, FINAL, TB, QF1… */
export function koTag(s: EventState, key: string) {
  if (key === 'final') return 'FINAL';
  if (key === 'sf1' || key === 'sf2') return key.toUpperCase();
  if (key.startsWith('po')) return 'TB';
  const l = koLabel(s, key);
  if (key === 'gf2') return 'GF2';
  return l.split(' ').filter((w) => w !== '·').map((w) => (/^\d+$/.test(w) ? w : w[0])).join('');
}
