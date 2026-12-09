// The linked TV's frame (header, phase screen, THE CUBE's strip, ticker) and the link-code screen. Pure: the data comes
// in by props from Central.tsx (live) or Preview.tsx (sample states).
import type * as net from '../../client/net';
import { EventState } from '../../shared/engine';
import { formatName } from '../../domain/event';
import { Background } from '../Fx';
import { Line } from '../../shared/commentary';
import { NarratorStrip, type NarratorView } from '../Narrator';
import { TvMoment, type Shown } from '../Moments';
import { appUrl, PHASE } from './kit';
import { TvLobby } from './Lobby';
import { TvVote } from './Vote';
import { TvSeats } from './Seats';
import { TvDraft } from './Draft';
import { TvDeck } from './Deck';
import { TvLeague } from './League';
import { TvKo } from './Ko';
import { TvEnd } from './End';

/** The screen shown until the operator links this TV: the link code and the three steps. */
export function TvLink({ code }: { code: string }) {
  return (
    <div className="tv">
      <Background fps={20} />
      <div className="tv-link">
        <div className="tv-logo">CUBE<sup>3</sup> <span>// CENTRAL</span></div>
        <div className="tv-kicker">LINK THIS SCREEN TO THE PROTOCOL</div>
        <div className="tv-code" aria-label={`Link code ${code.split('').join(' ')}`}>{code.slice(0, 3)}<i>-</i>{code.slice(3)}</div>
        <ol className="tv-steps">
          <li>On the operator&apos;s phone open <b>OPS</b></li>
          <li>Tap <b>LINK CENTRAL</b> and type this code</li>
          <li>This screen follows the event until the champion. It never controls anything.</li>
        </ol>
        <div className="tv-note">ricardomarquescardoso.github.io/cube3 · WAITING FOR THE OPERATOR…</div>
      </div>
    </div>
  );
}

export interface TvShellProps {
  s: EventState; now: number; link: net.LinkState; lives: net.EventLives; lines: Line[];
  narr: NarratorView | null; moment: { cur: Shown | null; t: number }; banner: { text: string; until: number } | null;
  voice: boolean; onVoice: () => void;
  /** effects low (volume and intensity of the sound effects; never the voice): the switch is shown when `onSfx` is given */
  sfxLow?: boolean; onSfx?: () => void;
}
/** Before play the strip only repeats the protocol log (owner, 09/12: useless there): hidden, its space goes to the screen. */
const PRE_PLAY: Partial<Record<EventState['phase'], true>> = { lobby: true, vote: true, seating: true, draft: true, deckbuilding: true };
/** A linked TV: header, the screen of the current phase, THE CUBE's strip and the commentary ticker. Pure: everything
 *  comes in by props (the preview page renders it with sample states). */
export function TvShell({ s, now, link, lives, lines, narr, moment, banner, voice, onVoice, sfxLow, onSfx }: TvShellProps) {
  const f = s.format ?? 'champions';
  return (
    <div className={`tv tv-${s.phase} ${narr?.speaking ? 'talk' : ''}`}>
      <Background fps={20} />
      <header className="tv-head">
        <div className="tv-logo sm">CUBE<sup>3</sup></div>
        <div className="tv-meta">{s.code} · {s.cube ?? '—'} · {s.format ? formatName(f) : 'FORMAT PENDING'} · {s.players.length} SUBJECTS</div>
        <div className={`tv-pill ${link}`}>{PHASE[s.phase] ?? s.phase}</div>
        <div className="tv-clock">{new Date(now).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</div>
        <button className="tv-sound off" onClick={onVoice} aria-pressed={voice}>VOICE {voice ? 'ON' : 'OFF'}</button>
        {onSfx && <button className="tv-sound off" onClick={onSfx} aria-pressed={!!sfxLow}>FX LOW {sfxLow ? 'ON' : 'OFF'}</button>}
      </header>
      <main className="tv-main">
        {s.phase === 'lobby' && <TvLobby s={s} url={appUrl()} />}
        {s.phase === 'vote' && <TvVote s={s} now={now} />}
        {s.phase === 'seating' && <TvSeats s={s} />}
        {s.phase === 'draft' && <TvDraft s={s} now={now} />}
        {s.phase === 'deckbuilding' && <TvDeck s={s} now={now} />}
        {s.phase === 'league' && <TvLeague s={s} now={now} lives={lives} />}
        {s.phase === 'ko' && <TvKo s={s} now={now} lives={lives} />}
        {s.phase === 'champion' && <TvEnd s={s} now={now} lines={lines} />}
        {s.phase === 'cancelled' && <div className="tv-center"><h1>PROTOCOL TERMINATED.</h1></div>}
        {moment.cur && (s.phase === 'league' || s.phase === 'ko') && <TvMoment shown={moment.cur} t={moment.t} s={s} lives={lives} />}
      </main>
      <NarratorStrip view={narr} />
      {!PRE_PLAY[s.phase] && <footer className="tv-ticker" aria-live="polite">
        {(() => {
          const fresh = lines.filter((l) => now - l.at < 15 * 60000).slice(0, 3);
          return <>
            <span className="tv-tag">{fresh.length ? 'COMMENTARY' : 'LIVE FEED'}</span>
            <div className="tv-lines">
              {fresh.map((l, i) => <span key={l.key} className={`cm ${i === 0 && now - l.at < 90000 ? 'new' : ''}`}>{l.text}</span>)}
              {s.log.slice(0, 4 - fresh.length).map((l, i) => <span key={`${i}${l}`} className={!fresh.length && i === 0 ? 'new' : ''}>{l}</span>)}
            </div>
          </>;
        })()}
      </footer>}
      {banner && banner.until > now && <div className="tv-banner"><div>{banner.text}</div></div>}
    </div>
  );
}
