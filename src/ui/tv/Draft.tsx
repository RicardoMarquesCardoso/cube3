import { EventState } from '../../shared/engine';
import { nameOf } from '../../domain/profiles';
import { dirLabel, pickIndex, totalPicks } from '../../domain/draft';
import { Face, down } from './kit';

// Draft: the timer is the screen. It grows and turns from cyan to amber to red as the pick runs out;
// at zero it blinks and waits (the draft never advances on its own). THE CUBE comments in the narrator strip.
// Thresholds scale with the pick: warn at min(30 s, 50 %), critical at min(10 s, 25 %).
export function TvDraft({ s, now }: { s: EventState; now: number }) {
  const d = s.draft; if (!d) return null;
  const dur = Math.max(1000, d.durationMs ?? d.deadline - d.startedAt);
  const waiting = now < d.startedAt, moving = !!d.transferUntil;
  const left = moving ? 0 : waiting ? dur : d.deadline - now;
  const pending = s.seats.filter((p) => !d.confirmed[p]);
  const done = s.seats.length - pending.length;
  const st: 'calm' | 'warn' | 'crit' | 'exp' = moving || waiting || !pending.length ? 'calm'
    : left <= 0 ? 'exp' : left <= Math.min(10000, dur * 0.25) ? 'crit' : left <= Math.min(30000, dur * 0.5) ? 'warn' : 'calm';
  const danger = st === 'crit' || st === 'exp';
  const who = pending.map(nameOf);
  const arrow = dirLabel(d.pos.pack).startsWith('◀') ? '◀' : '▶';
  return (
    <div className={`tv-drs ${st}`}>
      {danger && <div className="tv-dr-veil" aria-hidden="true" />}
      <div className="tv-dr-mid">
        <div className="tv-kicker">PACK {d.pos.pack}/3 · PICK {d.pos.pick}/15 · PASS {dirLabel(d.pos.pack)}</div>
        <div className="tv-dr-timer">{moving ? 'TRANSFER' : waiting ? 'READY' : down(left)}</div>
        <div className="tv-bar"><i style={{ width: `${Math.max(0, Math.min(1, left / dur)) * 100}%` }} /></div>
        <div className="tv-dr-status">{st === 'exp' ? `TIME EXPIRED · AWAITING ${who.join(', ')}` : `${done}/${s.seats.length} INPUTS RECEIVED · ${pickIndex(d.pos)}/${totalPicks()} · NEXT: DECKBUILDING`}</div>
      </div>
      <div className="tv-dr-seats">
        <span className="tv-dr-tag">SEATING<br />ORDER {arrow}</span>
        <div className="tv-dr-row">
          {s.seats.map((p, i) => {
            const ok = !!d.confirmed[p];
            return (
              <div key={p} className={`tv-dr-seat ${ok ? 'ok' : 'wait'}`}>
                <div className="tv-dr-p"><Face id={p} size={80} lit={!ok} dim={ok && danger} /><b>{nameOf(p)}</b><small>{ok ? 'IN' : danger ? 'AWAITING' : '···'}</small></div>
                {i < s.seats.length - 1 && <span className="tv-dr-arrow" aria-hidden="true">{arrow}</span>}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
