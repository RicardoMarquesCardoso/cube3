import { EventState } from '../../shared/engine';
import { nameOf } from '../../domain/profiles';
import { formatName, describeFormat, FormatId } from '../../domain/event';
import { Face, down } from './kit';

// Election (08/12): big cards; while sealed only who has voted (faces light up); on the reveal each card fills with its share.
export function TvVote({ s, now }: { s: EventState; now: number }) {
  const v = s.vote; if (!v) return null;
  const N = s.players.length, cast = s.players.filter((p) => v.cast[p]).length;
  const names = (id: string) => (v.kind === 'cube' ? id : formatName(id));
  const sub = (id: string) => (v.kind === 'cube' ? `CUBE · AT LEAST ${N * 45} CARDS FOR ${N}` : describeFormat(id as FormatId, N));
  const shown = !!v.counts && v.phase !== 'open', total = shown ? Math.max(1, Object.values(v.counts!).reduce((a, b) => a + b, 0)) : 1;
  const title = v.phase === 'done' ? `SELECTED: ${names(v.winner!)}` : v.phase === 'decide' ? 'THE CUBE WILL DECIDE.' : v.phase === 'reveal' ? 'DEADLOCK.' : v.kind === 'cube' ? 'CHOOSE YOUR CUBE.' : 'CHOOSE YOUR PROTOCOL.';
  const status = v.phase === 'open' ? `${cast}/${N} BALLOTS SEALED · RESULTS HIDDEN UNTIL EVERYONE VOTES` : v.phase === 'done' ? (v.by === 'cube' ? 'THE CUBE HAS DECIDED' : v.by === 'only' ? 'ONLY ONE OPTION' : `${cast}/${N} BALLOTS · MAJORITY`) : v.phase === 'decide' ? 'A SECOND TIE. THE CUBE WILL CHOOSE.' : 'TIE · RUNOFF BETWEEN THE TIED OPTIONS';
  return (
    <div className="tv-vot">
      <div><div className="tv-kicker">ELECTION {v.kind === 'cube' ? '1/2 · CUBE' : `2/2 · FORMAT · CUBE LOCKED // ${s.cube ?? '—'}`}{v.round > 1 ? ' · RUNOFF' : ''}</div><h1>{title}</h1></div>
      <div className={`tv-cards n${v.options.length}`}>{v.options.map((o) => {
        const n = v.counts?.[o] ?? 0, win = v.winner === o;
        return (
          <div key={o} className={`tv-card ${win ? 'win' : ''} ${v.tied.includes(o) && v.phase !== 'done' ? 'tied' : ''}`}>
            {shown && <i className="tv-card-fill" style={{ width: `${(n / total) * 100}%` }} />}
            <div><b>{names(o)}</b><small>{sub(o)}</small></div>
            {shown ? <em>{n}</em> : <span className="tv-sealed">■ SEALED</span>}
          </div>
        );
      })}</div>
      <div className="tv-voters">
        <div className="tv-voters-row">{s.players.map((p) => (
          <div key={p} className={`tv-voter ${v.cast[p] ? 'on' : ''}`}><Face id={p} size={104} lit={!!v.cast[p]} dim={!v.cast[p]} /><b>{nameOf(p)}</b><small>{v.cast[p] ? 'SEALED' : 'THINKING…'}</small></div>
        ))}</div>
        <div className="tv-vote-status">{status}{v.until > now && v.phase !== 'open' ? ` · ${down(v.until - now)}` : ''}</div>
      </div>
    </div>
  );
}
