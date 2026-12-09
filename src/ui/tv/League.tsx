import { useMemo } from 'react';
import type * as net from '../../client/net';
import { EventState, rankRows, totalRounds, boardMatches } from '../../shared/engine';
import { nameOf } from '../../domain/profiles';
import { cutFor, tiebreakShort } from '../../domain/event';
import { advanceOdds, oddsLabel } from '../../domain/odds';
import { sittingOut, type Match } from '../../domain/league';
import { groupTables, GROUP_NAMES } from '../../domain/groups';
import type { SwissStanding } from '../../domain/swiss';
import { feedOf, FeedMatch, EDGE } from '../feed';
import { Face, TvFeed, TvSpot, TvMini, useSpotlight } from './kit';

// Tournament (08/12, option B "spotlight"): a round bar on top; the tensest table large; the others in small cards;
// standings and the live feed on the right. The spotlight moves to a tenser table after at least 20 s.
export function TvLeague({ s, now, lives }: { s: EventState; now: number; lives: net.EventLives }) {
  const L = s.league!, r = L.round + 1, f = s.format ?? 'champions', swiss = L.kind === 'swiss';
  const cur = L.matches.filter((m) => m.round === r); // the round bar: the round not yet closed
  // the tables (Champions League / Groups roll, 09/12): what is being played or can start now, whatever its round
  const board = boardMatches(L);
  const sit = sittingOut(L.schedule[L.round]), groups = L.kind === 'groups';
  const rows = rankRows(s), cut = Math.max(1, cutFor(f, s.players.length));
  const odds = swiss || groups ? null : advanceOdds(s.players, L.schedule, L.matches, cut, lives);
  const feed = useMemo(() => feedOf(board.map((m): FeedMatch => ({ ...m, tag: `T${m.table}` })), lives, nameOf, 5), [board, lives]); // eslint-disable-line
  const sp = useSpotlight(board, (m) => m.id, lives, now, (a, b) => a.table - b.table);
  const others = board.filter((m) => m !== sp);
  const edge = (m: Match) => { const l = lives[m.id], n = (m.games?.length ?? 0) + 1; return m.status === 'in_progress' && !!l && l.game === n && Math.min(l.life[0], l.life[1]) <= EDGE; };
  const next = r < totalRounds(L) ? `NEXT: ROUND ${r + 1}` : groups ? 'NEXT: SEMIFINALS' : cut > 1 ? `NEXT: TOP ${cut}` : 'LAST ROUND';
  const groupStd = groups ? groupTables(L.groups!, L.matches, nameOf).map((g, gi) => (
            <div key={gi} className="tv-std">
              <div className="tv-std-row head"><span>{GROUP_NAMES[gi]}</span><span>GROUP {GROUP_NAMES[gi]}</span><span>W-D-L</span><span>PTS</span><span>GD</span></div>
              {g.map((x, i) => (
                <div key={x.id} className={`tv-std-row ${i < 2 ? 'top' : ''} ${i === (L.groups!.length === 3 ? 0 : 1) ? 'cut' : ''}`}>
                  <span>{x.rank}{x.shared ? '=' : ''}</span><span className="nm"><Face id={x.id} size={32} lit={i < 2} />{nameOf(x.id)}</span>
                  <span>{x.won}-{x.drawn}-{x.lost}</span><b>{x.points}</b><span>{x.gameDiff > 0 ? `+${x.gameDiff}` : x.gameDiff}</span>
                </div>
              ))}
            </div>
          )) : null;
  // Groups (09/12): the knockout layout — spotlight + live feed on top; the group tables and the round's tables
  // (the league's mini cards) underneath, using the whole height
  if (groups) {
    const gi = (m: Match) => L.groups!.findIndex((g) => g.includes(m.a));
    return (
      <div className="tv-kot grp">
        <div className="tv-kot-top">
          {sp && <TvSpot m={sp} live={lives[sp.id]} now={now} label={`GROUP ${GROUP_NAMES[gi(sp)]} · TABLE ${sp.table}`} />}
          <TvFeed items={feed} />
        </div>
        <div className="tv-kot-bar"><b>GROUPS · THE TOP TWO CROSS IN THE SEMIS</b><span>{sit.length ? `BYE // ${sit.map(nameOf).join(' · ')} · ` : ''}ROUND {r}/{totalRounds(L)} · {next}</span></div>
        <div className="tv-grp">
          <div className="tv-grp-tables">{groupStd}</div>
          <div className="tv-grp-now">{board.map((m) => <TvMini key={m.id} m={m} live={lives[m.id]} now={now} />)}</div>
        </div>
      </div>
    );
  }
  return (
    <div className="tv-tour">
      <div className="tv-roundbar">
        <b>{swiss ? 'SWISS ' : groups ? 'GROUP ' : ''}ROUND {r}/{totalRounds(L)}</b>
        <div className="tv-rb-segs" style={{ gridTemplateColumns: `repeat(${Math.max(1, cur.length)}, minmax(0, 1fr))` }}>{cur.map((m) => {
          const st = m.status === 'completed' ? 'done' : edge(m) ? 'edge' : m.status === 'in_progress' ? 'live' : m.status === 'awaiting_confirmation' ? 'conf' : 'wait';
          return <div key={m.id} className={`tv-rb ${st}`}><i /><span>T{m.table} · {({ done: 'DONE', edge: 'EDGE', live: 'LIVE', conf: 'CONFIRMING', wait: 'AWAITING' } as Record<string, string>)[st]}</span></div>;
        })}</div>
        <span>{sit.length ? `BYE // ${sit.map(nameOf).join(' · ')} · ` : ''}{next}</span>
      </div>
      <div className="tv-tour-body">
        <section className="tv-tour-left">
          {sp && <TvSpot m={sp} live={lives[sp.id]} now={now} />}
          {others.length > 0 && <div className="tv-minis" style={{ gridTemplateColumns: `repeat(${Math.min(4, others.length)}, minmax(0, 1fr))` }}>{others.map((m) => <TvMini key={m.id} m={m} live={lives[m.id]} now={now} />)}</div>}
        </section>
        <section className="tv-tour-right">
          {groups ? groupStd : (
          <div className="tv-std">
            <div className="tv-std-row head"><span>#</span><span>SUBJECT</span><span>W-D-L</span><span>PTS</span><span>{swiss ? 'BH' : 'ADV'}</span></div>
            {rows.map((x, i) => {
              const o = odds?.by.get(x.id);
              return (
                <div key={x.id} className={`tv-std-row ${i < cut ? 'top' : ''} ${i === cut - 1 ? 'cut' : ''}`}>
                  <span>{x.rank}{x.shared ? '=' : ''}</span><span className="nm"><Face id={x.id} size={40} lit={i < cut} />{nameOf(x.id)}</span>
                  <span>{x.won}-{x.drawn}-{x.lost}</span><b>{x.points}</b>
                  <span>{swiss ? (x as SwissStanding).bh : oddsLabel(o)}</span>
                </div>
              );
            })}
            <div className="tv-note">{odds ? `ADV // CHANCE TO MAKE TOP ${cut} · LIVE · ` : ''}{tiebreakShort(f)}</div>
          </div>)}
          <TvFeed items={feed} />
        </section>
      </div>
    </div>
  );
}
