import { EventState } from '../../shared/engine';
import { nameOf } from '../../domain/profiles';
import { Face, clock } from './kit';

// Deckbuilding (08/12): like the draft, the clock is the screen (counting up); who is still building stays lit.
export function TvDeck({ s, now }: { s: EventState; now: number }) {
  const dk = s.deck; if (!dk) return null;
  const order = s.seats.length ? s.seats : s.players, N = order.length;
  const done = order.filter((p) => dk.ready[p] !== undefined).length;
  return (
    <div className="tv-deck">
      <div className="tv-dk-mid">
        <div className="tv-kicker">DECKBUILDING · NO TIME LIMIT</div>
        <div className="tv-dk-clock">{clock(now - dk.startedAt)}</div>
        <div className="tv-dk-bar" style={{ gridTemplateColumns: `repeat(${N}, minmax(0, 1fr))` }}>{order.map((p, i) => <i key={p} className={i < done ? 'on' : ''} />)}</div>
        <div className="tv-dr-status">{done}/{N} READY · {s.format === 'single_elim' || s.format === 'double_elim' || s.format === 'groups' ? 'THE DRAW' : 'ROUND 1'} STARTS WHEN EVERYONE IS READY</div>
      </div>
      <div className="tv-dk-row">{order.map((p) => {
        const r = dk.ready[p];
        return <div key={p} className={`tv-dk-p ${r !== undefined ? 'ok' : 'wait'}`}><Face id={p} size={120} lit={r === undefined} /><b>{nameOf(p)}</b><small>{r !== undefined ? `✓ READY ${clock(r - dk.startedAt)}` : 'BUILDING…'}</small></div>;
      })}</div>
    </div>
  );
}
