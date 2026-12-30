import { Component, ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Action, EventState, Phase } from '../shared/engine';
import { advance, hasDue, koMatch, freeMatchFor, CLAIM_MS } from '../shared/engine';
import { nameOf, ROSTER } from '../domain/profiles';
import type { KoMatch } from '../domain/knockout';
import * as net from '../client/net';
import { Background, Damage, tone } from './Fx';
import { Aborted, Champion, Cancelled, Ctx, Deckbuilding, Draft, Entry, Knockout, League, Lobby, Seating, Select, Vote } from './Screens';
import { MatchConsole, ConsoleMatch } from './LifeCounter';
import { OperatorPanel } from './Operator';
import { Profiles, ProfileFile } from './Profiles';
import { history, type History } from '../shared/history';

type Local = 'entry' | 'select' | 'aborted' | 'event' | 'profiles';
type Skin = Phase | 'entry' | 'select' | 'aborted' | 'profiles';
const STAGE: Record<Skin, number> = { entry: 0, select: 0, profiles: 0, lobby: 0, vote: 1, seating: 1, draft: 2, deckbuilding: 2, league: 3, ko: 4, champion: 1, aborted: 4, cancelled: 4 };
const ACCENT: Record<Skin, [string, string]> = {
  entry: ['#36E3FF', '#8B6CFF'], select: ['#36E3FF', '#8B6CFF'], profiles: ['#36E3FF', '#8B6CFF'], lobby: ['#36E3FF', '#8B6CFF'], vote: ['#9B7DFF', '#36E3FF'],
  seating: ['#36E3FF', '#8B6CFF'], draft: ['#FFB020', '#8B6CFF'], deckbuilding: ['#4FE0A0', '#8B6CFF'], league: ['#FF2E88', '#8B6CFF'], ko: ['#FF3B30', '#8B6CFF'],
  champion: ['#F2D27A', '#FFF3C4'], aborted: ['#7D8A99', '#8B6CFF'], cancelled: ['#7D8A99', '#8B6CFF'],
};
const PILL: Record<Skin, string> = { entry: 'STANDBY', select: 'REGISTRY', profiles: 'PROFILES', lobby: 'LOBBY', vote: 'ELECTION', seating: 'SEATING', draft: 'DRAFT', deckbuilding: 'DECKBUILDING', league: 'LEAGUE', ko: 'ELIMINATION', champion: 'RESOLVED', aborted: 'OFFLINE', cancelled: 'OFFLINE' };
const INTEGRITY: Record<Skin, number> = { entry: 71, select: 69, profiles: 70, lobby: 66, vote: 61, seating: 58, draft: 49, deckbuilding: 44, league: 37, ko: 19, champion: 88, aborted: 12, cancelled: 12 };
const DUR = ['18s', '15s', '12s', '10s', '8s'];

const ERR: Record<string, string> = {
  STALE_GAME: 'THIS SCREEN WAS ONE STEP BEHIND. CHECK THE GAME AND TRY AGAIN.', NOT_IN_ELIMINATION: 'NOT IN THE KNOCKOUT STAGE.', BAD_CODE: 'THAT CODE IS NOT VALID. CHECK THE TV.',
  IDENTITY_IN_USE: 'IDENTITY ACTIVE ON ANOTHER DEVICE. ASK THE OPERATOR TO RELEASE IT. IF YOU ARE THE OPERATOR, ANOTHER PLAYER CAN TAKE OVER (TAP THEIR NAME, TOP RIGHT).',
  DEVICE_HAS_IDENTITY: 'THIS DEVICE ALREADY HOLDS ANOTHER IDENTITY IN THE PROTOCOL.',
  WRONG_PHASE: 'A PROTOCOL IS ALREADY RUNNING WITHOUT YOU. YOU MAY WATCH IT.',
  PROTOCOL_FULL: 'PROTOCOL FULL. 10 SUBJECTS MAXIMUM.',
  NOT_A_PARTICIPANT: 'THIS DEVICE IS NOT LINKED TO A SUBJECT OF THIS PROTOCOL.',
  OPERATOR_ONLY: 'OPERATOR ONLY.',
  LINK_DOWN: 'NO LINK TO THE CUBE. CHECK YOUR CONNECTION AND TRY AGAIN.',
  BUSY_RETRY: 'THE CUBE IS BUSY. TRY AGAIN.',
  OPPONENT_MUST_CONFIRM: 'YOUR OPPONENT MUST COUNTER-SIGN.',
  PICK_NOT_STARTED: 'STAND BY. THE PICK HAS NOT STARTED.',
  ROUND_IN_PROGRESS: 'ROUND STILL IN PROGRESS.',
  PROTOCOL_CANCELLED: 'PROTOCOL TERMINATED.',
  NEEDS_ANOTHER_PLAYER: 'ANOTHER PLAYER HAS TO CONFIRM.', WAIT_BEFORE_TAKEOVER: 'WAIT TWO MINUTES, THEN TRY AGAIN.',
  NEXT_MATCH_STARTED: 'A MATCH THAT FOLLOWS FROM THIS ONE HAS ALREADY STARTED.', NOTHING_TO_REOPEN: 'THIS RESULT CANNOT BE RE-OPENED.',
  NEED_GROUP_CODE: 'ENTER THE GROUP CODE TO TAKE AN IDENTITY.', WRONG_GROUP_CODE: 'WRONG GROUP CODE.',
  STALE_PICK: 'TOO LATE: THAT PICK IS ALREADY CLOSED.',
  ANOTHER_PROTOCOL_OPEN: 'ANOTHER PROTOCOL IS ALREADY OPEN.',
};
const errText = (e?: string) => (e ? ERR[e] ?? `REQUEST REFUSED // ${e}` : 'UNKNOWN ERROR');
const glitch = (t: string) => { const m: Record<string, string> = { A: '4', E: '3', I: '1', O: '0', S: '5', T: '7' }; return t.split('').map((c, i) => (i % 3 === 0 && m[c] ? m[c] : i % 11 === 5 ? '▓' : c)).join(''); };

export class Boundary extends Component<{ children: ReactNode }, { err: boolean }> {
  state = { err: false };
  static getDerivedStateFromError() { return { err: true }; }
  componentDidCatch(e: unknown) { console.error(e); }
  render() {
    if (!this.state.err) return this.props.children;
    return (
      <div className="app" style={{ ['--a' as string]: '#FF3B30' }}>
        <main className="scr lay"><div className="col fillv" style={{ gap: 18 }}>
          <div className="mono label">SYSTEM FAILURE</div>
          <h1 className="glitch">THE INTERFACE CRASHED.</h1>
          <p className="mono note">THE PROTOCOL IS SAFE ON THE SERVER. RELOAD TO RECONNECT.</p>
          <button className="btn solid" onClick={() => location.reload()}>Reload</button>
        </div></main>
      </div>
    );
  }
}

interface Snap { id: string; version: number; state: EventState }

export function App() {
  const [screen, setScreen] = useState<Local>('entry');
  const [snap, setSnapRaw] = useState<Snap | null>(null);
  const [me, setMe] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [active, setActive] = useState<EventState | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ text: string; until: number } | null>(null);
  const [selErr, setSelErr] = useState<string | null>(null);
  const [canWatch, setCanWatch] = useState(false);
  const [hist, setHist] = useState<History | null>(null);
  const [histErr, setHistErr] = useState(false);
  const [file, setFile] = useState<string | null>(null);
  const loadHistory = useCallback(async () => {
    setHistErr(false);
    const st = await net.fetchEditions();
    if (st) setHist(history(st, ROSTER.map((p) => p.id))); else setHistErr(true);
  }, []);
  useEffect(() => { document.querySelector('main.scr')?.scrollTo(0, 0); }, [file, screen]);
  const openProfiles = () => { setFile(null); setScreen('profiles'); say('ARCHIVE OPENED. SUBJECT FILES LOADED.'); void loadHistory(); };
  const [myVote, setMyVote] = useState<string | null>(null);
  const [sound, setSound] = useState(true);
  const [link, setLink] = useState<net.LinkState>('polling');
  const [ops, setOps] = useState(false);
  const [role, setRole] = useState(false);
  const [askCode, setAskCode] = useState(false);
  const [code, setCode] = useState('');
  const [counter, setCounter] = useState<string | null>(null);
  const [annSeen, setAnnSeen] = useState(0);
  const [now, setNow] = useState(net.now());
  const [localLog, setLocalLog] = useState<string[]>(['INITIALIZING CUBE PROTOCOL...']);
  const played = useRef(-1);
  // the saved session (read at start; cleared when the phone leaves an event, so 'Reconnect' never points at a closed one)
  const [resume, setResume] = useState(() => net.session.get());

  const say = (line: string) => setLocalLog((l) => [line, ...l].slice(0, 4));
  const setSnap = useCallback((s: Snap) => {
    setSnapRaw((cur) => (cur && cur.id === s.id && cur.version > s.version ? cur : s));
  }, []);

  // clock
  useEffect(() => { void net.ping(); const t = setInterval(() => void net.ping(), 60000); return () => clearInterval(t); }, []);

  // live state for the current event
  const eventId = snap?.id;
  useEffect(() => {
    if (!eventId || screen !== 'event') return;
    return net.watch(eventId, setSnap, setLink);
  }, [eventId, screen, setSnap]);

  // registry: show the active protocol while choosing an identity
  useEffect(() => {
    if (screen !== 'select') return;
    let off = false;
    const pull = async () => { const a = await net.fetchActive(); if (!off) setActive(a?.state ?? null); };
    void pull(); const t = setInterval(pull, 4000);
    return () => { off = true; clearInterval(t); };
  }, [screen]);

  const view = useMemo(() => (snap ? advance(snap.state, now) : null), [snap, now]);
  const s = view;
  // the draft (hold to transmit) and the election ("the Cube decides") animate from the clock; the rest is in seconds
  const tickMs = s?.phase === 'draft' || s?.phase === 'vote' ? 100 : 250;
  useEffect(() => { const t = setInterval(() => setNow(net.now()), tickMs); return () => clearInterval(t); }, [tickMs]);
  const skin: Skin = screen === 'event' && s ? s.phase : screen === 'event' ? 'lobby' : screen;

  // sounds: play what the server queued, never the backlog from before we arrived
  useEffect(() => {
    if (!s) return;
    const top = s.fx.length ? s.fx[s.fx.length - 1].id : 0;
    if (played.current < 0) { played.current = top; return; }
    for (const f of s.fx) if (f.id > played.current) { if (sound) tone(f.f, f.d, f.type); played.current = f.id; }
  }, [s?.fxSeq]); // eslint-disable-line react-hooks/exhaustive-deps

  // "your table is free": told once per match, not on the first look after opening the app
  const free = s && me ? freeMatchFor(s, me) : null;
  const freeKey = free && snap ? `${snap.id}:${free.id}` : '';
  const told = useRef<string | null>(null);
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    if (!snap || !me) { told.current = null; return; }
    if (told.current === null) { told.current = freeKey; return; }
    if (!free || freeKey === told.current) return;
    told.current = freeKey;
    const text = `YOUR TABLE IS FREE // VS ${nameOf(free.opp)}`;
    setToast({ text, until: Date.now() + 6000 });
    if (sound) tone(880, 0.18, 'sine');
    navigator.vibrate?.([200, 100, 200]);
    if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
      void navigator.serviceWorker?.getRegistration().then((r) => r?.showNotification('CUBE³', { body: text, tag: freeKey, icon: 'icon-192.png' })).catch(() => {});
    }
  }, [freeKey, snap?.id, me]); // eslint-disable-line react-hooks/exhaustive-deps
  const canAsk = !asked && typeof Notification !== 'undefined' && Notification.permission === 'default' && 'serviceWorker' in navigator;

  // announcements: only fresh ones
  useEffect(() => { if (snap && annSeen === 0) setAnnSeen(snap.state.announce && snap.state.announce.until > net.now() ? snap.state.announce.seq - 1 : snap.state.announce?.seq ?? 0); }, [snap, annSeen]);
  const overlay = s?.announce && s.announce.seq > annSeen && now < s.announce.until ? s.announce : null;

  // calls
  const inflight = useRef(false);
  // actions from this phone go out one after another (a tap during another request waits; it is never dropped)
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const act = useCallback(async (a: Action, quiet = false) => {
    if (!snap) return;
    const id = snap.id;
    const run = async () => {
      const r = await net.act(id, a);
      if (r.state && r.eventId && typeof r.version === 'number') setSnap({ id: r.eventId, version: r.version, state: r.state });
      if (r.reply && 'myVote' in r.reply) setMyVote(r.reply.myVote ?? null);
      if (!r.ok && !quiet) setToast({ text: errText(r.error), until: Date.now() + 4000 });
      return r;
    };
    if (quiet) return run();
    inflight.current = true; setBusy(true);
    const p = chain.current.then(run, run);
    chain.current = p.catch(() => undefined);
    const r = await p;
    inflight.current = false; setBusy(false);
    return r;
  }, [snap, setSnap]);

  // commit due time-based transitions (one phone at a time, staggered by seat)
  const lastTick = useRef(0);
  useEffect(() => {
    if (!snap || screen !== 'event') return;
    if (!hasDue(snap.state, now)) return;
    const idx = Math.max(0, me ? snap.state.players.indexOf(me) : 9);
    if (Date.now() - lastTick.current < 1500 + idx * 250) return;
    lastTick.current = Date.now();
    void act({ type: 'tick' }, true);
  }, [now, snap, me, screen, act]);

  // my own sealed vote after a reload
  const voteKey = s?.vote ? `${s.vote.kind}${s.vote.round}` : '';
  useEffect(() => { if (voteKey && me) void act({ type: 'whoami' }, true); else setMyVote(null); }, [voteKey, me]); // eslint-disable-line react-hooks/exhaustive-deps

  // keep the screen awake while drafting or counting life (re-acquire when the tab comes back)
  const wake = screen === 'event' && (s?.phase === 'draft' || !!counter);
  useEffect(() => {
    if (!wake || !('wakeLock' in navigator)) return;
    let lock: { release(): Promise<void> } | null = null, off = false;
    const get = () => { (navigator as unknown as { wakeLock: { request(t: string): Promise<{ release(): Promise<void> }> } }).wakeLock.request('screen').then((l) => { if (off) void l.release(); else lock = l; }).catch(() => {}); };
    get();
    const vis = () => { if (document.visibilityState === 'visible') get(); };
    document.addEventListener('visibilitychange', vis);
    return () => { off = true; document.removeEventListener('visibilitychange', vis); void lock?.release().catch(() => {}); };
  }, [wake]);

  // ───────── navigation ─────────
  const join = async (player: string) => {
    setBusy(true); setSelErr(null); setCanWatch(false);
    const r = await net.enter(player, code.trim() || net.groupCode.get());
    setBusy(false);
    if (r.ok && r.eventId && r.state && typeof r.version === 'number') {
      if (code.trim()) net.groupCode.set(code.trim());
      setAskCode(false); setCode('');
      net.session.set({ eventId: r.eventId, player }); setResume({ eventId: r.eventId, player });
      played.current = -1; setAnnSeen(0);
      setMe(player); setSnap({ id: r.eventId, version: r.version, state: r.state }); setScreen('event');
      return true;
    }
    setSelErr(errText(r.error));
    if (r.error === 'NEED_GROUP_CODE' || r.error === 'WRONG_GROUP_CODE') setAskCode(true);
    if (r.error === 'WRONG_PHASE' && r.eventId) setCanWatch(true);
    return false;
  };
  const watchActive = async () => {
    const a = await net.fetchActive();
    if (!a) return;
    net.session.set({ eventId: a.id, player: null }); setResume({ eventId: a.id, player: null });
    played.current = -1; setAnnSeen(0); setMe(null); setSnap(a); setScreen('event');
  };
  const reconnect = async () => {
    if (!resume) return false;
    setBusy(true);
    const ev = await net.fetchEvent(resume.eventId);
    setBusy(false);
    if (!ev) { net.session.clear(); setResume(null); return false; }
    played.current = -1; setAnnSeen(0); setSnap(ev); setScreen('event');
    if (!resume.player) { setMe(null); return true; }
    const r = await net.act(ev.id, { type: 'whoami' });
    if (r.reply?.me === resume.player) { setMe(resume.player); return true; }
    // identity was released or this device was replaced: try to take it back
    if (ev.state.players.includes(resume.player) && (await join(resume.player))) return true;
    setMe(null); say('IDENTITY NOT LINKED TO THIS DEVICE. WATCHING.');
    return true;
  };
  const leaveToEntry = () => {
    net.session.clear(); setResume(null); setSnapRaw(null); setMe(null); setCounter(null); setOps(false); setSel(null); setScreen('entry');
    say('PROTOCOL CLOSED. THE CUBE WAITS.');
  };
  // after leaving the lobby or being removed, drop back to the registry
  useEffect(() => {
    if (screen === 'event' && s && me && s.phase === 'lobby' && !s.players.includes(me) && !busy) {
      net.session.clear(); setResume(null); setSnapRaw(null); setMe(null); setScreen('select'); say('DISCONNECTED FROM LOBBY.');
    }
  }, [screen, s, me, busy]);

  const openCounter = (id: string) => setCounter(id);
  // live ADV: life totals of every running match (only while a round-robin league is being played)
  const [lives, setLives] = useState<net.EventLives>({});
  const wantLives = screen === 'event' && !!snap && snap.state.phase === 'league' && snap.state.league?.kind !== 'swiss';
  useEffect(() => { if (!wantLives || !snap) return; return net.watchEventLives(snap.id, setLives); }, [wantLives, snap?.id]); // eslint-disable-line
  // the match the console is showing (league round in play, or a knockout key)
  const consoleMatch: { m: ConsoleMatch; bestOf: 2 | 3 } | null = (() => {
    if (!counter || !s) return null;
    if (s.phase === 'league' && s.league) { const m = s.league.matches.find((x) => x.id === counter && (s.league!.kind !== 'swiss' || x.round === s.league!.round + 1)); return m ? { m, bestOf: 2 } : null; }
    if (s.phase === 'ko' && s.ko) {
      const m = koMatch(s.ko, counter);
      return m ? { m: { ...m, id: m.key }, bestOf: 3 } : null;
    }
    return null;
  })();
  useEffect(() => { if (counter && s && !consoleMatch) setCounter(null); }, [counter, s, consoleMatch]);

  // ───────── render ─────────
  const stage = STAGE[skin], [a, b] = ACCENT[skin];
  const integrity = Math.max(7, INTEGRITY[skin] - (Math.floor(now / 900) % 5));
  const fps = Math.max(3, 24 - stage * 4 - (Math.floor(now / 700) % 4));
  // (09/12, owner: no log strip at the bottom of the phone; its height goes to the screen)
  const ctx: Ctx | null = s ? { s, me, now, busy, myVote, act: (x) => void act(x), openCounter, lives } : null;
  const isHost = !!s && !!me && s.host === me && s.phase !== 'cancelled';
  // operator not responding: any other player may ask for the role, and a second one confirms it
  const player = !!s && !!me && s.players.includes(me) && !/^bot\d$/.test(me) && s.phase !== 'cancelled';
  const claim = s?.claim && now - s.claim.at < CLAIM_MS ? s.claim : null;
  const linkLabel = link === 'live' ? 'LIVE' : link === 'polling' ? 'SYNC' : 'NO LINK';

  return (
    <div className={`app ${counter ? '' : 'jolt'}`} style={{ ['--a' as string]: a, ['--b' as string]: b, animationDuration: DUR[stage] }}>
      <Background fps={fps} />
      <Damage stage={stage} accent={a} />
      <header className="bar lay">
        <div>
          <div className="logo">CUBE<b>{'³'}</b></div>
          <div className="sub mono brown">
            {s ? `${s.code} · ` : ''}{s?.cube ? `${s.cube} · ` : ''}
            {screen === 'event' ? <span style={{ color: link === 'down' ? '#FF3B30' : link === 'polling' ? '#FFB020' : '#7D8A99' }}>{linkLabel} {'·'} </span> : null}
            INTEGRITY <span style={{ color: integrity < 30 ? '#FF3B30' : integrity < 55 ? '#FFB020' : '#7D8A99' }}>{integrity}%</span>
          </div>
        </div>
        <div className="row">
          {isHost && <button className="pill mono" style={{ background: 'none', cursor: 'pointer' }} onClick={() => setOps(true)} aria-label="Operator console">OPS</button>}
          {player && !isHost && screen === 'event'
            ? <button className="pill mono" style={{ background: 'none', cursor: 'pointer' }} onClick={() => setRole(true)} aria-label="Operator not responding">{nameOf(me!)}</button>
            : <span className="pill mono">{me && screen === 'event' ? nameOf(me) : PILL[skin]}</span>}
          <button className="iconbtn" aria-label={sound ? 'Mute sound' : 'Enable sound'} onClick={() => setSound(!sound)}>
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path d="M4 9h4l5-4v14l-5-4H4z" />
              {sound ? <path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11" /> : <path d="M17 9l5 6M22 9l-5 6" />}
            </svg>
          </button>
        </div>
      </header>
      <main className={`scr lay ${stage >= 4 ? 'desync' : ''}`}>
        {screen === 'entry' && <Entry resume={resume ? (resume.player ? nameOf(resume.player) : 'spectator') : null}
          onEnter={async () => { tone(440, 0.2, 'sine'); if (resume && (await reconnect())) return; setScreen('select'); say('SUBJECT REGISTRY LOADED. SELECT YOUR IDENTITY.'); }}
          onAbort={() => { setScreen('aborted'); say('CONNECTION TERMINATED BY SUBJECT.'); }} onProfiles={openProfiles} />}
        {screen === 'profiles' && !file && <Profiles h={hist} error={histErr} onRetry={() => void loadHistory()} onOpen={(id) => { setFile(id); if (sound) tone(640, 0.05); }} onBack={() => setScreen('entry')} />}
        {screen === 'profiles' && file && <ProfileFile key={file} id={file} h={hist} onOpen={(id) => setFile(id)} onBack={() => setFile(null)} />}
        {screen === 'aborted' && <Aborted onReconnect={() => { setScreen('entry'); say('RECONNECTING TO CUBE...'); }} />}
        {screen === 'select' && <Select sel={sel} onSel={(id) => { setSel(id); if (sound) tone(640, 0.05); }} active={active} busy={busy} error={selErr}
          onLock={() => sel && void join(sel)} code={askCode ? code : null} onCode={setCode} onWatch={canWatch || (active && active.phase !== 'lobby') ? () => void watchActive() : null} />}
        {screen === 'event' && ctx && s && (
          <>
            {claim && player && (
              <div className="panel hot col" style={{ gap: 8 }} role="alert">
                <span className="mono note">{`${nameOf(claim.by)} ASKS TO BE OPERATOR IN PLACE OF ${nameOf(s.host)}.`}</span>
                {isHost ? <button className="btn solid sm" disabled={busy} onClick={() => void act({ type: 'dropTakeOver' })}>Keep the role</button>
                  : claim.by !== me ? <button className="btn solid sm" disabled={busy} onClick={() => void act({ type: 'takeOver' })}>{`Confirm ${nameOf(claim.by)}`}</button>
                  : <div className="grid2">
                      <button className="btn ghost sm" disabled={busy} onClick={() => void act({ type: 'dropTakeOver' })}>Withdraw</button>
                      <button className="btn sm" disabled={busy} onClick={() => void act({ type: 'takeOver' })}>Take it now</button>
                    </div>}
              </div>
            )}
            {!me && s.phase !== 'champion' && s.phase !== 'cancelled' && <div className="pending mono" style={{ padding: 8 }}>SPECTATOR MODE // READ ONLY</div>}
            {s.phase === 'lobby' && <Lobby {...ctx} />}
            {s.phase === 'vote' && s.vote && <Vote {...ctx} />}
            {s.phase === 'seating' && <Seating {...ctx} />}
            {s.phase === 'draft' && s.draft && <Draft {...ctx} />}
            {s.phase === 'deckbuilding' && s.deck && <Deckbuilding {...ctx} />}
            {s.phase === 'league' && s.league && <League {...ctx} />}
            {s.phase === 'ko' && s.ko && <Knockout {...ctx} />}
            {s.phase === 'champion' && <Champion s={s} onNew={leaveToEntry} />}
            {s.phase === 'cancelled' && <Cancelled s={s} onNew={leaveToEntry} />}
            {canAsk && player && (s.phase === 'league' || s.phase === 'ko') && (
              <button className="linkbtn mono" onClick={() => { void Notification.requestPermission().finally(() => setAsked(true)); }}>NOTIFY ME WHEN MY TABLE IS FREE</button>
            )}
          </>
        )}
      </main>
      {toast && Date.now() < toast.until && (
        <button className="mono" role="alert" onClick={() => setToast(null)}
          style={{ position: 'absolute', left: 12, right: 12, bottom: 16, zIndex: 50, padding: '12px 14px', background: '#1a0606', border: '1px solid #FF3B30', color: '#F0C8C4', fontSize: 11, letterSpacing: '.08em', textAlign: 'left', cursor: 'pointer' }}>
          {toast.text}
        </button>
      )}
      {consoleMatch && snap && me && <MatchConsole eventId={snap.id} m={consoleMatch.m} me={me} host={!!s && s.host === me} bestOf={consoleMatch.bestOf} busy={busy} act={(x) => void act(x)} onClose={() => setCounter(null)} />}
      {role && s && player && !isHost && (
        <div className="sheet" role="dialog" aria-modal="true" aria-label="Operator not responding" onClick={() => setRole(false)}>
          <div className="sheet-in panel col" style={{ gap: 10 }} onClick={(e) => e.stopPropagation()}>
            <b>{`OPERATOR ${nameOf(s.host)} NOT RESPONDING?`}</b>
            <span className="mono note">ASK FOR THE ROLE. ANOTHER PLAYER HAS TO CONFIRM.</span>
            <button className="btn solid" disabled={busy || !!claim} onClick={() => { void act({ type: 'takeOver' }); setRole(false); }}>Ask to be operator</button>
            <button className="btn" onClick={() => setRole(false)}>Close</button>
          </div>
        </div>
      )}
      {ops && s && me && <OperatorPanel s={s} me={me} act={(x) => void act(x)} busy={busy} onClose={() => setOps(false)} />}
      {overlay && (
        <button className="overlay" onClick={() => setAnnSeen(overlay.seq)}>
          <div className="stripes" style={{ width: 120, height: 6, opacity: 0.7 }} />
          <span className="t glitch">{overlay.text}</span>
          <span className="mono" style={{ fontSize: 10, color: 'var(--dim)', letterSpacing: '.2em' }}>TAP TO SKIP</span>
        </button>
      )}
    </div>
  );
}
