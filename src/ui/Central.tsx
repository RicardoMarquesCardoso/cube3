// TV central (…/cube3/#central): a read-only big screen for the PC connected to the TV.
// It shows a link code; the operator types it in OPS → LINK CENTRAL; from then on the TV follows the event,
// from the lobby to the champion. Sound plays here only (after one click, browsers require it).
import { useEffect, useMemo, useRef, useState } from 'react';
import * as net from '../client/net';
import { advance, EventState } from '../shared/engine';
import { commentary, Line } from '../shared/commentary';
import { useNarrator } from './Narrator';
import { useMoments } from './Moments';
import { useSfx } from './useSfx';
import * as sfx from './sfx';
import { TvLink, TvShell } from './tv/Shell';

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

export function Central() {
  const code = useMemo(myCode, []);
  const [snap, setSnap] = useState<net.Snapshot | null>(null);
  const [linked, setLinked] = useState<string | null>(null);
  const [link, setLink] = useState<net.LinkState>('polling');
  const [lives, setLives] = useState<net.EventLives>({});
  // sound is on by default (VOICE ON); browsers only let audio start after a first click or key press,
  // so the first interaction anywhere on the TV page unlocks it
  const sound = true;
  const [, tick] = useState(0);
  const announced = useRef(0);
  const [banner, setBanner] = useState<{ text: string; until: number } | null>(null);
  const [voice, setVoice] = useState(true);
  const [fxLow, setFxLow] = useState(sfx.isLow); // effects low (volume and intensity only; the voice is not affected)
  const shown = useRef<EventState | null>(null); // the last state shown (kept while a closing line is said)
  useEffect(() => {
    const unlock = () => {
      sfx.unlock();
      for (const e of ['pointerdown', 'keydown'] as const) window.removeEventListener(e, unlock);
    };
    for (const e of ['pointerdown', 'keydown'] as const) window.addEventListener(e, unlock);
    return () => { for (const e of ['pointerdown', 'keydown'] as const) window.removeEventListener(e, unlock); };
  }, []);
  const lines = useMemo<Line[]>(() => (snap ? commentary(snap.state) : []), [snap]);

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
  // announcements (the server's `fx` beeps are not played on the TV any more: useSfx has its own effects)
  useEffect(() => {
    const s = snap?.state; if (!s) return;
    if (s.announce && s.announce.seq !== announced.current) {
      announced.current = s.announce.seq;
      if (s.announce.until > net.now()) setBanner({ text: s.announce.text, until: Math.max(s.announce.until, net.now() + 3500) });
    }
  }, [snap]);
  // the voice: THE CUBE plays the owner's recordings at the moments of the event (while VOICE is ON)
  const { view: narr, hold } = useNarrator(snap?.state ?? null, net.now(), sound && voice);
  // big moments when a match is decided: the player in large, with their own phrase
  const moment = useMoments(snap?.state ?? null, net.now());
  // sound effects: synthesised, quiet, and out of the voice's way (they wait or drop while THE CURATOR speaks)
  useSfx(snap?.state ?? null, net.now(), !!narr?.speaking && sound && voice, fxLow);

  const now = net.now();
  const live = snap ? advance(snap.state, now) : null;
  if (!live) return <TvLink code={code} />;
  // a line that closes a screen is said over that screen: the last state shown of it stays until the words end
  const keep = !!hold && live.phase !== hold.phase && shown.current?.phase === hold.phase;
  const s = keep ? shown.current! : live;
  if (!keep) shown.current = live;
  return <TvShell s={s} now={now} link={link} lives={lives} lines={lines} narr={narr} moment={moment} banner={banner} voice={voice} onVoice={() => setVoice((x) => !x)} sfxLow={fxLow} onSfx={() => setFxLow((x) => !x)} />;
}
