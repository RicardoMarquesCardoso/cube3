import { EventState } from '../../shared/engine';
import { nameOf } from '../../domain/profiles';
import { Face, Qr } from './kit';

// Lobby (08/12): ten places, taken or waiting; the count large; the QR in its own panel.
export function TvLobby({ s, url }: { s: EventState; url: string }) {
  const n = s.players.length, slots = Array.from({ length: 10 }, (_, i) => s.players[i] ?? null);
  return (
    <div className="tv-lob">
      <section className="tv-lb-left">
        <div className="tv-kicker">PROTOCOL OPEN // SUBJECTS ROUTED TO LOBBY</div>
        <div className="tv-slots">{slots.map((p, i) => p ? (
          <div key={p} className="tv-slot"><Face id={p} size={176} lit /><b>{nameOf(p)}</b><small className={p === s.host ? 'acc' : ''}>{p === s.host ? 'OPERATOR' : `SUBJECT ${String(i + 1).padStart(2, '0')}`}</small></div>
        ) : (
          <div key={`e${i}`} className="tv-slot empty"><div className="tv-slot-box"><span>{String(i + 1).padStart(2, '0')}</span></div><b>AWAITING</b><small>&nbsp;</small></div>
        ))}</div>
        <div className="tv-count"><em>{n}<span>/10</span></em><p>{n >= 4 ? 'MINIMUM 4 REACHED' : `MINIMUM 4 · ${4 - n} MORE`}<br /><span>THE OPERATOR STARTS THE ELECTION</span></p></div>
      </section>
      <section className="tv-join">
        <div className="tv-kicker">SCAN TO JOIN</div>
        <div className="tv-qr-box"><Qr text={url} size="min(20vw, 36vh)" /></div>
        <div className="tv-url">{url.replace(/^https?:\/\//, '').replace(/\/$/, '')}</div>
        <div className="tv-note">PICK YOUR FACE · LOCK IN</div>
      </section>
    </div>
  );
}
