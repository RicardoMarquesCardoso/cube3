import { useMemo } from 'react';
import { EventState } from '../../shared/engine';
import { nameOf } from '../../domain/profiles';
import { formatName } from '../../domain/event';
import { recap, Line, Recap } from '../../shared/commentary';
import { Face } from './kit';

/** End of the event: the champion first, then it alternates with the recap. */
// End of the event (08/12): the champion for 30 s (option A, coronation), then the recap in three pages
// (final order, the night in numbers, awards of the night), 12 s each, with the champion back between cycles.
const END_CHAMP_MS = 30000, END_PAGE_MS = 12000, END_BACK_MS = 15000;
export function TvEnd({ s, now, lines }: { s: EventState; now: number; lines: Line[] }) {
  const r = useMemo(() => recap(s), [s]);
  const at = lines.find((l) => l.key === 'champ')?.at ?? now, t = now - at;
  if (t < END_CHAMP_MS) return <TvChampion s={s} r={r} />;
  const pages = r.awards.length ? 3 : 2, cycle = pages * END_PAGE_MS + END_BACK_MS, u = (t - END_CHAMP_MS) % cycle;
  if (u >= pages * END_PAGE_MS) return <TvChampion s={s} r={r} />;
  const i = Math.floor(u / END_PAGE_MS), left = END_PAGE_MS - (u % END_PAGE_MS);
  const head = <TvRecapHead i={i} n={pages} left={left} title={['FINAL ORDER', 'THE NIGHT IN NUMBERS', 'AWARDS OF THE NIGHT'][i]} />;
  return <div className="tv-end">{head}{i === 0 ? <TvRecapOrder r={r} /> : i === 1 ? <TvRecapNumbers r={r} /> : <TvRecapAwards r={r} />}</div>;
}
function TvRecapHead({ i, n, left, title }: { i: number; n: number; left: number; title: string }) {
  return (
    <div className="tv-rc-head"><b>RECAP {i + 1}/{n} · {title}</b>
      <div className="tv-rc-segs">{Array.from({ length: n }, (_, k) => <i key={k} className={k < i ? 'done' : k === i ? 'now' : ''} style={k === i ? { ['--p' as string]: `${(1 - left / END_PAGE_MS) * 100}%` } : undefined} />)}</div>
      <span>NEXT IN {Math.ceil(left / 1000)} S</span></div>
  );
}
function TvRecapOrder({ r }: { r: Recap }) {
  const [c, ...rest] = r.order;
  const col = (p: number) => (p === 2 ? 'silver' : p <= 4 ? 'bronze' : '');
  return (
    <div className="tv-rc-order">
      {c && <div className="tv-rc-champ"><em>1</em><Face id={c.id} size={340} lit /><b>{nameOf(c.id)}</b><small>{c.note}</small></div>}
      <div className={`tv-rc-list ${rest.length > 8 ? 'dense' : ''}`}>{rest.map((o) => (
        <div key={o.id} className={`tv-rc-row ${col(o.place)}`}><em>{o.place}</em><Face id={o.id} size={104} lit={o.place <= 4} /><div><b>{nameOf(o.id)}</b><small>{o.note}</small></div></div>
      ))}</div>
    </div>
  );
}
function TvRecapNumbers({ r }: { r: Recap }) {
  return (
    <div className="tv-rc-num">
      {r.moment && <div className="tv-rc-moment"><small>MOMENT OF THE NIGHT</small><p>{r.moment.text}</p></div>}
      <div className="tv-rc-tiles" style={{ gridTemplateColumns: `repeat(${Math.min(4, Math.max(2, Math.ceil(r.tiles.length / 2)))}, minmax(0, 1fr))` }}>{r.tiles.map((x) => (
        <div key={x.k} className={`tv-rc-tile ${x.tone ?? ''}`}><span>{x.k}</span><div>{x.who && <Face id={x.who} size={64} lit />}<b>{x.v}</b></div><small>{x.sub}</small></div>
      ))}</div>
    </div>
  );
}
function TvRecapAwards({ r }: { r: Recap }) {
  return (
    <div className="tv-rc-awards" style={{ gridTemplateColumns: `repeat(${r.awards.length <= 4 ? 2 : 3}, minmax(0, 1fr))` }}>{r.awards.map((a) => (
      <div key={a.name} className="tv-rc-award"><div className={`tv-rc-aw ${a.tone}`}><i />{a.name}</div><Face id={a.who} size={160} lit /><b>{nameOf(a.who)}</b><small>{a.why}</small></div>
    ))}</div>
  );
}
// Champion, option A "coronation": the portrait large, the name huge, the record, the route match by match.
function TvChampion({ s, r }: { s: EventState; r: Recap }) {
  const c = s.champion!;
  const rec = r.record ? `${r.record.w}W ${r.record.d}D ${r.record.l}L` : '';
  return (
    <div className="tv-champa">
      <div className="tv-ca-photo"><div className="tv-ca-glow" /><Face id={c} size={600} lit /><span className="tv-ca-badge">{s.code}</span></div>
      <div className="tv-ca-text">
        <div className="tv-kicker">PROTOCOL COMPLETE // CHAMPION</div>
        <h1>{nameOf(c)}</h1>
        <div className="tv-ca-line">{[rec, r.final ? `FINAL ${r.final.score} VS ${nameOf(r.final.opp)}` : '', r.duration].filter(Boolean).join(' · ')}</div>
        <div className="tv-ca-sub">{s.cube} · {formatName(s.format ?? 'champions')}</div>
        {r.route.length > 0 && <>
          <div className="tv-ca-lbl">THE ROUTE</div>
          <div className="tv-ca-route">{r.route.slice(-6).map((x, i) => (
            <div key={i} className={`tv-ca-chip ${x.won ? 'w' : x.won === false ? 'l' : 'd'}`}>
              <div><span>{x.label.replace('ROUND ', 'R').replace('SEMIFINAL', 'SEMI')}</span><b>{x.won ? 'W' : x.won === false ? 'L' : 'D'}</b></div>
              <div><Face id={x.opp} size={56} /><div><span className="nm">{nameOf(x.opp)}</span><em>{x.score}</em></div></div>
            </div>
          ))}</div>
        </>}
      </div>
    </div>
  );
}
