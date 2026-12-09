import { EventState } from '../../shared/engine';
import { nameOf } from '../../domain/profiles';
import { dirLabel, passDirection } from '../../domain/draft';
import { stadiumSeats, stadiumPath } from '../seats';
import { Face } from './kit';

/** Seating: the oval table with every seat, and faint LED chevrons between neighbours that chase in the
 *  direction pack 1 travels (LEFT = to the next seat clockwise, as on the phones). */
export function TvSeats({ s }: { s: EventState }) {
  const n = s.seats.length, box = { w: 220, h: 100 };
  const cw = passDirection(1) === 'left'; // clockwise = seat i → i+1
  const at = stadiumPath(box, { w: 182, h: 64 });
  const leds = n > 1 ? Array.from({ length: n }, (_, i) => [0.36, 0.5, 0.64].map((f, k) => ({ p: at((i + f) / n), k: cw ? k : 2 - k }))) : [];
  return (
    <div className="tv-col fill">
      <div className="tv-seatwrap">
        <div className="tv-oval" style={{ ['--n' as string]: n }}>
          <div className="tv-felt"><span>THE TABLE</span><b>PACK 1 PASSES {dirLabel(1)}</b><small>PACK 2 {dirLabel(2)} · PACK 3 {dirLabel(3)}</small></div>
          <svg className="tv-leds" viewBox={`0 0 ${box.w} ${box.h}`} aria-hidden="true">
            {leds.flat().map(({ p, k }, j) => (
              <path key={j} d="M-1.3,-1.9 L1.1,0 L-1.3,1.9" className={`k${k}`} transform={`translate(${p.x.toFixed(2)} ${p.y.toFixed(2)}) rotate(${(p.deg + (cw ? 0 : 180)).toFixed(1)})`} />
            ))}
          </svg>
          {stadiumSeats(n, box, { w: 196, h: 76 }).map((pos, i) => {
            const p = s.seats[i];
            return <div key={p} className="tv-seat" style={{ left: `${pos.left}%`, top: `${pos.top}%` }}><Face id={p} size={120} lit /><b><span>{i + 1}</span> {nameOf(p)}</b></div>;
          })}
        </div>
      </div>
    </div>
  );
}
