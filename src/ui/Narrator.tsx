// THE CUBE on the TV: watches the event, queues its announcements and plays the owner's recordings
// (public/voice/<id>.mp3) one at a time — nothing is synthesised. While a recording plays, the bubble shows
// its words (the owner's script, voice/voices.csv), with a voice meter.
import { useEffect, useRef, useState } from 'react';
import type { EventState } from '../shared/engine';
import { cuesFor, render, nextFrom, stillDue, lengthMs, History, Spoken } from '../shared/narrator';
import { TIMED_CUES } from '../shared/voicetime';

const HISTORY_KEY = 'cube3.voice.history';
const HOLD_MS = 1500; // the bubble stays briefly after the last recording, then hides

function loadHistory(): History {
  try { const h = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? '{}'); return h && typeof h === 'object' ? h : {}; } catch { return {}; }
}
function saveHistory(h: History) { try { localStorage.setItem(HISTORY_KEY, JSON.stringify(h)); } catch { /* private mode */ } }

/** Recordings published under voice/ (voice/manifest.json, written by the build). */
let manifest: Promise<Set<string>> | null = null;
function installed(): Promise<Set<string>> {
  manifest ??= fetch('voice/manifest.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : [])).then((x) => new Set<string>(Array.isArray(x) ? x : [])).catch(() => new Set<string>());
  return manifest;
}
/** Cut short: stops the recording playing now and any pause, so a line the server is waiting for starts at once. */
let cut: () => void = () => {};
let cutP: Promise<void> = new Promise((r) => { cut = r; });
function interrupt() { const c = cut; cutP = new Promise((r) => { cut = r; }); c(); }
/** Play one recording to the end. Resolves false (and logs) when it is missing or cannot be played. */
function playClip(id: string): Promise<boolean> {
  return new Promise((done) => {
    try {
      const a = new Audio(`voice/${id}.mp3`);
      void cutP.then(() => { a.pause(); done(true); });
      const t = setTimeout(() => done(true), 30000);
      a.onended = () => { clearTimeout(t); done(true); };
      a.onerror = () => { clearTimeout(t); console.warn('voice: cannot play', id); done(false); };
      void a.play().catch((e) => { clearTimeout(t); console.warn('voice: blocked', id, e?.name ?? e); done(false); });
    } catch { done(false); }
  });
}
const wait = (ms: number) => Promise.race([new Promise((r) => setTimeout(r, ms)), cutP]);
const TIMED = new Set(TIMED_CUES);

export interface NarratorView { caption: string; speaking: boolean }
/** Lines that close a screen (owner, 09/12): the TV keeps the previous screen until their first recording has been
 * said, then opens the next one (whose intro, if any, follows). */
const CLOSING: Record<string, true> = { PROTOCOL_OPEN: true, DRAFT_COMPLETE: true, PLAY_START: true };
const HOLD_CAP_MS = 20000; // never hold a screen longer than this
export interface Hold { phase: EventState['phase']; at: number }

/**
 * Feeds the voice from the event. `state` is the last committed state; `now` the server clock.
 * Sound plays only when `audible` (VOICE ON, after the first click on the TV page); without sound the bubble
 * still shows each announcement for as long as its recordings last.
 */
const GAME_WIN_GAP_MS = 60_000;
export function useNarrator(state: EventState | null, now: number, audible: boolean): { view: NarratorView | null; hold: Hold | null } {
  const prev = useRef<EventState | null>(null);
  const latest = useRef<EventState | null>(null);
  const said = useRef(new Set<string>());
  const hist = useRef<History>(loadHistory());
  const queue = useRef<Spoken[]>([]);
  const lastEnd = useRef(0);
  const lastGameWin = useRef(-Infinity);
  const busy = useRef(false);
  const [cur, setCur] = useState<{ caption: string; ended: number | null } | null>(null);
  const [hold, setHold] = useState<Hold | null>(null); // the screen kept while a closing line is said
  latest.current = state;

  // new announcements: on every new state, and every second in the draft (the pick timer)
  const draftTick = state?.phase === 'draft' ? Math.floor(now / 1000) : 0;
  useEffect(() => {
    if (!state) { prev.current = null; return; }
    if (prev.current && prev.current.id !== state.id) { prev.current = null; said.current.clear(); }
    const before = prev.current;
    const cs = cuesFor(before, state, now);
    prev.current = state;
    let changed = false;
    for (const c0 of cs) {
      // said already: never twice — or its fallback (a second 1–1 in a stage is a game won, not sudden death again)
      const c = said.current.has(c0.key) && c0.fallback ? c0.fallback : c0;
      if (said.current.has(c.key)) continue;
      said.current.add(c.key);
      // games won: at most one a minute, or a busy evening never stops talking
      if (c.cue === 'GAME_WIN') { if (now - lastGameWin.current < GAME_WIN_GAP_MS) continue; lastGameWin.current = now; }
      if (c.prio === 4) queue.current = []; // the champion: nothing older is worth saying any more
      // the server starts a timer when this line should end: drop what waits, cut what plays, say it now
      if (TIMED.has(c.cue)) { queue.current = queue.current.filter((x) => TIMED.has(x.cue)); if (busy.current) { interrupt(); lastEnd.current = 0; } }
      if (CLOSING[c.cue] && before) setHold({ phase: before.phase, at: Date.now() });
      queue.current.push(render(c, Math.random, hist.current)); changed = true;
    }
    if (changed) saveHistory(hist.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, draftTick]);

  // the queue: one announcement at a time, its recordings back to back
  useEffect(() => {
    if (busy.current) return;
    const { line, rest } = nextFrom(queue.current, now, lastEnd.current);
    queue.current = rest;
    if (!line) { if (hold && !queue.current.some((x) => CLOSING[x.cue])) setHold(null); return; } // dropped: stop holding
    if (!stillDue(line, latest.current)) return; // e.g. the late player picked meanwhile: cancelled
    busy.current = true;
    const t0 = Date.now(), n0 = now, mine = cutP;
    void (async () => {
      // subtitles in step with the voice: each part (a name joined to its line) shows while it plays
      const have = audible ? await installed() : null;
      for (const [pi, part] of line.parts.entries()) {
        if (cutP !== mine) break; // cut short by a line the server waits for
        setCur({ caption: part.text, ended: null });
        if (have) {
          for (const [i, id] of part.clips.entries()) {
            if (!have.has(id)) { console.warn('voice: not installed', id); continue; }
            // blocked (no click on the page yet) or failed: keep the words up as long as the recording lasts
            if (!(await playClip(id))) await wait(Math.max(1500, lengthMs([id])));
            if (i < part.clips.length - 1) await wait(120); // name → line: one sentence
          }
          if (pi < line.parts.length - 1) await wait(300);
        } else await wait(Math.max(2000, lengthMs(part.clips)));
        if (pi === 0 && CLOSING[line.cue]) setHold(null); // the closing words are said: open the next screen
      }
      const t = Date.now();
      if (cutP !== mine) { if (CLOSING[line.cue]) setHold(null); busy.current = false; lastEnd.current = 0; return; }
      lastEnd.current = n0 + (t - t0); busy.current = false;
      setCur((c) => (c ? { ...c, ended: t } : c));
    })();
  }, [now, audible]);

  // a closing line just became due (its effect has not run yet): hold from this very render, no flash of the next screen
  const p0 = prev.current;
  const due = !!(p0 && state && p0.id === state.id && p0.phase !== state.phase
    && cuesFor(p0, state, now).some((c) => CLOSING[c.cue] && !said.current.has(c.key)));
  const held = due ? { phase: p0!.phase, at: Date.now() } : hold && Date.now() - hold.at < HOLD_CAP_MS ? hold : null;
  if (!cur || (cur.ended && Date.now() - cur.ended > HOLD_MS)) return { view: null, hold: held };
  return { view: { caption: cur.caption, speaking: !cur.ended }, hold: held };
}

/** The narrator bubble: appears while THE CUBE speaks, with a voice meter and the words being said. */
export function NarratorStrip({ view }: { view: NarratorView | null }) {
  const last = useRef<NarratorView | null>(null);
  if (view) last.current = view;
  const v = view ?? last.current;
  return (
    <div className={`tv-narr ${view ? 'on' : ''}`} aria-live="polite" aria-hidden={!view}>
      <div className="tv-eye" aria-hidden="true"><svg viewBox="0 0 26 12"><path d="M1 6 Q13 -2 25 6 Q13 14 1 6 Z" /><rect x="11" y="3" width="4" height="6" /></svg></div>
      <div className="tv-narr-body">
        <small>▸ TX // THE CUBE</small>
        {v && <p className="tv-narr-cap"><span className={`tv-vu ${view?.speaking ? 'on' : ''}`} aria-hidden="true"><i /><i /><i /><i /><i /><i /><i /></span><span className="tv-narr-txt">{v.caption}</span></p>}
      </div>
    </div>
  );
}
