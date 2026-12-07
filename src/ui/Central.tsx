// TV central (…/cube3/#central): a read-only big screen for the PC connected to the TV.
// It shows a link code; the operator types it in OPS → LINK CENTRAL; from then on the TV follows the event,
// from the lobby to the champion. Sound plays here only (after one click, browsers require it).
import { useEffect, useMemo, useRef, useState } from 'react';
import * as net from '../client/net';
import { advance, EventState, rankRows, totalRounds, koAll, koLabel, KoMatch } from '../shared/engine';
import { nameOf, isBot } from '../domain/profiles';
import { formatName, cutFor, tiebreakShort } from '../domain/event';
import { advanceOdds, oddsLabel } from '../domain/odds';
import { roundName } from '../domain/bracket';
import { dirLabel, pickIndex, totalPicks } from '../domain/draft';
import type { Match } from '../domain/league';
import type { SwissStanding } from '../domain/swiss';
import { photoOf, tone, Background } from './Fx';

const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function myCode(): string {
  try {
    const k = 'cube3.central.code', c = localStorage.getItem(k);
    if (c && /^[A-Z0-9]{6}$/.test(c)) return c;
    const a = new Uint32Array(6); crypto.getRandomValues(a);
    const n = Array.from(a, (x) => ALPHA[x % ALPHA.length]).join('');
    localStorage.setItem(k, n); return n;
  } catch { return 'CUBE33'; }
}
const N2 = (n: number) => String(n).padStart(2, '0');
const clock = (ms: number) => { const t = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60; return h ? `${h}:${N2(m)}:${N2(s)}` : `${N2(m)}:${N2(s)}`; };
const down = (ms: number) => { const t = Math.max(0, Math.ceil(ms / 1000)); return `${N2(Math.floor(t / 60))}:${N2(t % 60)}`; };
const PHASE: Record<string, string> = { lobby: 'LOBBY', vote: 'ELECTION', seating: 'SEATING', draft: 'DRAFT', deckbuilding: 'DECKBUILDING', league: 'LEAGUE', ko: 'ELIMINATION', champion: 'RESOLVED', cancelled: 'TERMINATED' };

function Face({ id, size, lit, dim }: { id: string; size: number; lit?: boolean; dim?: boolean }) {
  const src = photoOf(id);
  return (
    <div className={`tv-face ${lit ? 'lit' : ''} ${dim ? 'dim' : ''}`} style={{ width: size, height: size }}>
      {src ? <img src={src} alt="" /> : <span>{isBot(id) ? 'BOT' : nameOf(id).slice(0, 2)}</span>}
    </div>
  );
}

export function Central() {
  const code = useMemo(myCode, []);
  const [snap, setSnap] = useState<net.Snapshot | null>(null);
  const [linked, setLinked] = useState<string | null>(null);
  const [link, setLink] = useState<net.LinkState>('polling');
  const [lives, setLives] = useState<net.EventLives>({});
  const [sound, setSound] = useState(false);
  const [, tick] = useState(0);
  const played = useRef(0), announced = useRef(0);
  const [banner, setBanner] = useState<{ text: string; until: number } | null>(null);

  // clock: keep in step with the server
  useEffect(() => { void net.ping(); const t = setInterval(() => void net.ping(), 60000); return () => clearInterval(t); }, []);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 250); return () => clearInterval(t); }, []);
  // not linked: look at the active event until our code appears in it
  useEffect(() => {
    let off = false;
    const look = async () => {
      const a = await net.fetchActive();
      if (off) return;
      if (a && (a.state.centrals ?? []).includes(code)) { setLinked(a.id); setSnap(a); }
      else if (linked && a && a.id !== linked) { setLinked(null); setSnap(null); } // a new event: link again
    };
    void look();
    const t = setInterval(() => void look(), linked ? 15000 : 2500);
    return () => { off = true; clearInterval(t); };
  }, [code, linked]);
  // linked: follow the event live
  useEffect(() => {
    if (!linked) return;
    return net.watch(linked, (s) => {
      if (!(s.state.centrals ?? []).includes(code)) { setLinked(null); setSnap(null); return; }
      setSnap((c) => (!c || s.version >= c.version ? s : c));
    }, setLink);
  }, [linked, code]);
  const wantLives = !!snap && (snap.state.phase === 'league' || snap.state.phase === 'ko');
  useEffect(() => { if (!wantLives || !linked) return; return net.watchEventLives(linked, setLives); }, [wantLives, linked]);
  // sound and announcements
  useEffect(() => {
    const s = snap?.state; if (!s) return;
    if (!played.current) played.current = s.fx.length ? s.fx[s.fx.length - 1].id : 0;
    for (const f of s.fx) if (f.id > played.current) { if (sound) tone(f.f, f.d, f.type); played.current = f.id; }
    if (s.announce && s.announce.seq !== announced.current) {
      announced.current = s.announce.seq;
      if (s.announce.until > net.now()) setBanner({ text: s.announce.text, until: Math.max(s.announce.until, net.now() + 3500) });
    }
  }, [snap, sound]);

  const now = net.now();
  const s = snap ? advance(snap.state, now) : null;
  if (!s) {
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
  const f = s.format ?? 'champions';
  return (
    <div className={`tv tv-${s.phase}`}>
      <Background fps={20} />
      <header className="tv-head">
        <div className="tv-logo sm">CUBE<sup>3</sup></div>
        <div className="tv-meta">{s.code} · {s.cube ?? '—'} · {s.format ? formatName(f) : 'FORMAT PENDING'} · {s.players.length} SUBJECTS</div>
        <div className={`tv-pill ${link}`}>{PHASE[s.phase] ?? s.phase}</div>
        <div className="tv-clock">{new Date(now).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</div>
        {!sound && <button className="tv-sound" onClick={() => { setSound(true); tone(440, 0.2, 'sine'); }}>CLICK TO ENABLE SOUND</button>}
      </header>
      <main className="tv-main">
        {s.phase === 'lobby' && <TvLobby s={s} />}
        {s.phase === 'vote' && <TvVote s={s} now={now} />}
        {s.phase === 'seating' && <TvSeats s={s} />}
        {s.phase === 'draft' && <TvDraft s={s} now={now} />}
        {s.phase === 'deckbuilding' && <TvDeck s={s} now={now} />}
        {s.phase === 'league' && <TvLeague s={s} now={now} lives={lives} />}
        {s.phase === 'ko' && <TvKo s={s} now={now} lives={lives} />}
        {s.phase === 'champion' && <TvChampion s={s} />}
        {s.phase === 'cancelled' && <div className="tv-center"><h1>PROTOCOL TERMINATED.</h1></div>}
      </main>
      <footer className="tv-ticker" aria-live="polite">
        <span className="tv-tag">LIVE FEED</span>
        <div className="tv-lines">{s.log.slice(0, 4).map((l, i) => <span key={`${i}${l}`} className={i === 0 ? 'new' : ''}>{l}</span>)}</div>
      </footer>
      {banner && banner.until > now && <div className="tv-banner"><div>{banner.text}</div></div>}
    </div>
  );
}

// ───────── phases ─────────
function TvLobby({ s }: { s: EventState }) {
  return (
    <div className="tv-col">
      <h1>SUBJECTS ROUTED TO LOBBY</h1>
      <div className="tv-grid">{s.players.map((p) => (
        <div key={p} className="tv-player"><Face id={p} size={170} lit /><b>{nameOf(p)}</b>{p === s.host && <small>OPERATOR</small>}</div>
      ))}</div>
      <div className="tv-note big">JOIN AT ricardomarquescardoso.github.io/cube3 · {s.players.length}/10 · MINIMUM 4</div>
    </div>
  );
}
function TvVote({ s, now }: { s: EventState; now: number }) {
  const v = s.vote; if (!v) return null;
  const cast = s.players.filter((p) => v.cast[p]).length;
  const names = (id: string) => (v.kind === 'cube' ? id : formatName(id));
  return (
    <div className="tv-col">
      <div className="tv-kicker">{v.kind === 'cube' ? 'CUBE ELECTION' : 'PROTOCOL ELECTION'}{v.round > 1 ? ' // RUNOFF' : ''}</div>
      <h1>{v.phase === 'done' ? `SELECTED: ${names(v.winner!)}` : v.phase === 'decide' ? 'THE CUBE WILL DECIDE.' : v.phase === 'reveal' ? 'DEADLOCK.' : 'BALLOTS ARE SEALED.'}</h1>
      <div className="tv-options">{v.options.map((o) => {
        const n = v.counts?.[o];
        return <div key={o} className={`tv-opt ${v.winner === o ? 'win' : ''} ${v.tied.includes(o) && v.phase !== 'done' ? 'tied' : ''}`}><b>{names(o)}</b>{n !== undefined && <span>{n}</span>}</div>;
      })}</div>
      <div className="tv-grid small">{s.players.map((p) => <div key={p} className="tv-player"><Face id={p} size={96} lit={!!v.cast[p]} dim={!v.cast[p]} /><b>{nameOf(p)}</b></div>)}</div>
      <div className="tv-note big">{cast}/{s.players.length} BALLOTS SEALED{v.until > now ? ` · ${down(v.until - now)}` : ''}</div>
    </div>
  );
}
function TvSeats({ s }: { s: EventState }) {
  const n = s.seats.length;
  return (
    <div className="tv-col">
      <h1>SEATING IS FINAL.</h1>
      <div className="tv-ring" style={{ ['--n' as string]: n }}>
        {s.seats.map((p, i) => {
          const a = (i / n) * Math.PI * 2 - Math.PI / 2;
          return <div key={p} className="tv-seat" style={{ left: `${50 + Math.cos(a) * 40}%`, top: `${50 + Math.sin(a) * 40}%` }}><Face id={p} size={110} lit /><b>{i + 1}. {nameOf(p)}</b></div>;
        })}
        <div className="tv-ring-mid">PACK 1 PASSES {dirLabel(1)}</div>
      </div>
    </div>
  );
}
function TvDraft({ s, now }: { s: EventState; now: number }) {
  const d = s.draft; if (!d) return null;
  const left = d.transferUntil ? 0 : d.deadline - now;
  const done = s.seats.filter((p) => d.confirmed[p]).length;
  return (
    <div className="tv-split">
      <div className="tv-col">
        <div className="tv-kicker">PACK {d.pos.pack}/3 · PICK {d.pos.pick}/15 · PASS {dirLabel(d.pos.pack)}</div>
        <div className={`tv-timer ${left < 10000 && !d.transferUntil ? 'hot' : ''}`}>{d.transferUntil ? 'TRANSFER' : now < d.startedAt ? 'READY' : down(left)}</div>
        <div className="tv-bar"><i style={{ width: `${(pickIndex(d.pos) / totalPicks()) * 100}%` }} /></div>
        <div className="tv-note big">{done}/{s.players.length} INPUTS RECEIVED · NEXT: DECKBUILDING</div>
      </div>
      <div className="tv-grid">{s.seats.map((p, i) => <div key={p} className="tv-player"><Face id={p} size={130} lit={!!d.confirmed[p]} dim={!d.confirmed[p]} /><b>{i + 1}. {nameOf(p)}</b></div>)}</div>
    </div>
  );
}
function TvDeck({ s, now }: { s: EventState; now: number }) {
  const dk = s.deck; if (!dk) return null;
  const order = [...s.players].sort((a, b) => (dk.ready[a] ?? Infinity) - (dk.ready[b] ?? Infinity));
  return (
    <div className="tv-split">
      <div className="tv-col">
        <div className="tv-kicker">DECKBUILDING · NO TIME LIMIT</div>
        <div className="tv-timer">{clock(now - dk.startedAt)}</div>
        <div className="tv-note big">{s.players.filter((p) => dk.ready[p] !== undefined).length}/{s.players.length} READY · {s.format === 'single_elim' ? 'THE DRAW' : 'ROUND 1'} STARTS WHEN EVERYONE IS READY</div>
      </div>
      <div className="tv-grid">{order.map((p) => (
        <div key={p} className="tv-player"><Face id={p} size={130} lit={dk.ready[p] !== undefined} dim={dk.ready[p] === undefined} /><b>{nameOf(p)}</b>
          <small>{dk.ready[p] !== undefined ? `READY ${clock(dk.ready[p] - dk.startedAt)}` : 'BUILDING…'}</small></div>
      ))}</div>
    </div>
  );
}

/** One table: both players, games score, life totals of the game in progress. */
function TvTable({ label, m, live, now, feature }: { label: string; m: Match | KoMatch; live?: { game: number; life: [number, number] }; now: number; feature?: boolean }) {
  const g = m.games ?? [], wa = g.filter((x) => x.winner === m.a).length, wb = g.filter((x) => x.winner === m.b).length;
  const n = g.length + 1, running = m.status === 'in_progress';
  const life = running && live && live.game === n ? live.life : null;
  const score = m.score ? `${m.score.a}–${m.score.b}` : running ? `${wa}–${wb}` : 'VS';
  const winner = 'winner' in m ? m.winner : m.status === 'completed' && m.score ? (m.score.a > m.score.b ? m.a : m.score.b > m.score.a ? m.b : null) : null;
  const st = m.status === 'ready' ? 'AWAITING START' : running ? `GAME ${n}${m.startedAt ? ` · ${clock(now - m.startedAt)}` : ''}` : m.status === 'awaiting_confirmation' ? 'CONFIRMING' : 'FINAL';
  return (
    <div className={`tv-table ${running ? 'run' : ''} ${feature ? 'feature' : ''} ${m.status === 'completed' ? 'done' : ''}`}>
      <div className="tv-table-head"><span>{label}</span><span className={running ? 'acc' : ''}>{st}</span></div>
      <div className="tv-table-body">
        <div className={`tv-side ${winner === m.b ? 'lose' : ''}`}><Face id={m.a} size={feature ? 120 : 78} lit={running || winner === m.a} /><b>{nameOf(m.a)}</b>{life && <em className={life[0] <= 5 ? 'low' : ''}>{life[0]}</em>}</div>
        <div className="tv-score">{score}</div>
        <div className={`tv-side r ${winner === m.a ? 'lose' : ''}`}>{life && <em className={life[1] <= 5 ? 'low' : ''}>{life[1]}</em>}<b>{nameOf(m.b)}</b><Face id={m.b} size={feature ? 120 : 78} lit={running || winner === m.b} /></div>
      </div>
    </div>
  );
}
function TvLeague({ s, now, lives }: { s: EventState; now: number; lives: net.EventLives }) {
  const L = s.league!, r = L.round + 1, f = s.format ?? 'champions', swiss = L.kind === 'swiss';
  const cur = L.matches.filter((m) => m.round === r);
  const bye = L.schedule[L.round]?.bye;
  const rows = rankRows(s), cut = Math.max(1, cutFor(f, s.players.length));
  const odds = swiss ? null : advanceOdds(s.players, L.schedule, L.matches, cut, lives);
  return (
    <div className="tv-split wide">
      <div className="tv-col">
        <div className="tv-kicker">{swiss ? 'SWISS ' : ''}ROUND {r}/{totalRounds(L)} · {cur.filter((m) => m.status === 'completed').length}/{cur.length} TABLES DONE</div>
        <div className="tv-tables">{cur.map((m) => <TvTable key={m.id} label={`TABLE ${m.table}`} m={m} live={lives[m.id]} now={now} />)}</div>
        {bye && <div className="tv-note big">BYE // {nameOf(bye)} {swiss ? '— 2–0 WIN' : '— NO POINTS'}</div>}
      </div>
      <div className="tv-std">
        <div className="tv-std-row head"><span>#</span><span>SUBJECT</span><span>P</span><span>W-D-L</span><span>PTS</span><span>{swiss ? 'BH' : 'ADV'}</span></div>
        {rows.map((x, i) => {
          const o = odds?.by.get(x.id);
          return (
            <div key={x.id} className={`tv-std-row ${i < cut ? 'top' : ''} ${i === cut - 1 ? 'cut' : ''}`}>
              <span>{x.rank}{x.shared ? '=' : ''}</span><span className="nm"><Face id={x.id} size={34} lit={i < cut} />{nameOf(x.id)}</span>
              <span>{x.played}</span><span>{x.won}-{x.drawn}-{x.lost}</span><b>{x.points}</b>
              <span>{swiss ? (x as SwissStanding).bh : oddsLabel(o)}</span>
            </div>
          );
        })}
        <div className="tv-note">TIEBREAK // {tiebreakShort(f)}</div>
        {odds && <div className="tv-note">ADV // CHANCE TO MAKE TOP {cut} · LIVE FROM THE TABLES</div>}
      </div>
    </div>
  );
}
function TvKo({ s, now, lives }: { s: EventState; now: number; lives: net.EventLives }) {
  const k = s.ko!, all = koAll(k);
  const live = all.filter((m) => m.status === 'in_progress');
  const feature = live.find((m) => (m.games?.length ?? 0) === 2) ?? (k.final && k.final.status !== 'completed' ? k.final : live[0]);
  let groups: { title: string; ms: KoMatch[] }[];
  if (k.el) {
    groups = Array.from({ length: k.el.rounds }, (_, i) => i + 1).map((r) => ({
      title: roundName(k.el!.size, r),
      ms: r === k.el!.rounds ? (k.final ? [k.final] : []) : Object.values(k.em ?? {}).filter((m) => m.key.startsWith(`e${r}_`)),
    })).filter((g) => g.ms.length);
  } else {
    groups = [
      ...(k.po ? [{ title: k.po.cut === 1 ? 'TITLE TIEBREAK' : 'TIEBREAK', ms: Object.values(k.tb ?? {}) }] : []),
      ...(k.sf1 || k.sf2 ? [{ title: 'SEMIFINALS', ms: [k.sf1, k.sf2].filter(Boolean) as KoMatch[] }] : []),
      ...(k.final ? [{ title: 'FINAL', ms: [k.final] }] : []),
    ];
  }
  return (
    <div className="tv-split wide">
      <div className="tv-col">
        <div className="tv-kicker">ONE PLAYER WILL REMAIN</div>
        {feature ? <TvTable label={`${koLabel(s, feature.key)}${(feature.games?.length ?? 0) === 2 && feature.status === 'in_progress' ? ' // GAME 3 · SUDDEN DEATH' : ''}`} m={feature} live={lives[feature.key]} now={now} feature />
          : <h1>AWAITING THE NEXT MATCH.</h1>}
      </div>
      <div className="tv-bracket">{groups.map((g) => (
        <div key={g.title} className="tv-round"><div className="tv-kicker">{g.title}</div>
          {g.ms.map((m) => <TvTable key={m.key} label={koLabel(s, m.key)} m={m} live={lives[m.key]} now={now} />)}
        </div>
      ))}</div>
    </div>
  );
}
function TvChampion({ s }: { s: EventState }) {
  const c = s.champion!;
  const r = s.league ? rankRows(s).find((x) => x.id === c) : null;
  return (
    <div className="tv-center champ">
      <div className="tv-kicker">THE CUBE HAS CHOSEN ITS CHAMPION</div>
      <Face id={c} size={360} lit />
      <h1 className="tv-champ-name">{nameOf(c)}</h1>
      <div className="tv-note big">{s.cube} · {formatName(s.format ?? 'champions')}{r ? ` · ${r.won}W ${r.drawn}D ${r.lost}L · ${r.points} PTS` : ''}</div>
    </div>
  );
}
