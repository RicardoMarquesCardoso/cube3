// THE CUBE on the TV: watches the event, queues its announcements and plays the owner's recordings
// (public/voice/<id>.mp3) one at a time — nothing is synthesised. While a recording plays, the bubble shows
// who and what it is about, with a voice meter (the recordings have no transcript yet).
import { useEffect, useRef, useState } from 'react';
import type { EventState } from '../shared/engine';
import { cuesFor, render, nextFrom, stillDue, lengthMs, History, Spoken } from '../shared/narrator';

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
/** Play one recording to the end. Resolves false (and logs) when it is missing or cannot be played. */
function playClip(id: string): Promise<boolean> {
  return new Promise((done) => {
    try {
      const a = new Audio(`voice/${id}.mp3`);
      const t = setTimeout(() => done(true), 30000);
      a.onended = () => { clearTimeout(t); done(true); };
      a.onerror = () => { clearTimeout(t); console.warn('voice: cannot play', id); done(false); };
      void a.play().catch((e) => { clearTimeout(t); console.warn('voice: blocked', id, e?.name ?? e); done(false); });
    } catch { done(false); }
  });
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ───────── one voice only ─────────
// Two TV pages open (a second tab, or one left open from an older version) would each play the event:
// the same moment twice, one under the other. Only the newest TV page in this browser speaks; the others
// show the bubble in silence.
const OWNER_KEY = 'cube3.voice.owner';
const ME = Math.random().toString(36).slice(2);
function claimVoice() { try { localStorage.setItem(OWNER_KEY, JSON.stringify({ id: ME, at: Date.now() })); } catch { /* private mode */ } }
function ownVoice(): boolean {
  try {
    const o = JSON.parse(localStorage.getItem(OWNER_KEY) ?? 'null');
    if (!o || o.id === ME) return true;
    if (Date.now() - o.at > 5000) { claimVoice(); return true; } // the other page is gone
    return false;
  } catch { return true; }
}
let claimed = false;
function keepVoice() {
  if (claimed) return; claimed = true;
  claimVoice();
  setInterval(() => { try { const o = JSON.parse(localStorage.getItem(OWNER_KEY) ?? 'null'); if (!o || o.id === ME || Date.now() - o.at > 5000) claimVoice(); } catch { /* */ } }, 1000);
}

/** The build this page runs (app.js?v=…), and whether a newer one is published: an old page never speaks. */
const myBuild = (() => { try { return (document.querySelector('script[src*="app.js?v="]') as HTMLScriptElement | null)?.src.split('v=')[1] ?? ''; } catch { return ''; } })();
export function useNewBuild(): boolean {
  const [stale, setStale] = useState(false);
  useEffect(() => {
    if (!myBuild) return;
    const look = () => fetch('index.html', { cache: 'no-cache' }).then((r) => (r.ok ? r.text() : '')).then((h) => {
      const v = /app\.js\?v=([0-9a-f]+)/.exec(h)?.[1];
      if (v && v !== myBuild) setStale(true);
    }).catch(() => { /* offline: keep going */ });
    void look();
    const t = setInterval(look, 60000);
    return () => clearInterval(t);
  }, []);
  return stale;
}

export interface NarratorView { caption: string; speaking: boolean }

/**
 * Feeds the voice from the event. `state` is the last committed state; `now` the server clock.
 * Sound plays only when `audible` (VOICE ON, after the first click on the TV page); without sound the bubble
 * still shows each announcement for as long as its recordings last.
 */
export function useNarrator(state: EventState | null, now: number, audible: boolean): NarratorView | null {
  const prev = useRef<EventState | null>(null);
  const latest = useRef<EventState | null>(null);
  const said = useRef(new Set<string>());
  const hist = useRef<History>(loadHistory());
  const queue = useRef<Spoken[]>([]);
  const lastEnd = useRef(0);
  const busy = useRef(false);
  const [cur, setCur] = useState<{ caption: string; ended: number | null } | null>(null);
  latest.current = state;
  useEffect(keepVoice, []);

  // new announcements: on every new state, and every second in the draft (the pick timer)
  const draftTick = state?.phase === 'draft' ? Math.floor(now / 1000) : 0;
  useEffect(() => {
    if (!state) { prev.current = null; return; }
    if (prev.current && prev.current.id !== state.id) { prev.current = null; said.current.clear(); }
    // the lobby screen has no narrator: nothing is said there, and nothing is saved for later
    if (state.phase === 'lobby') { prev.current = state; queue.current = []; return; }
    const cs = cuesFor(prev.current, state, now);
    prev.current = state;
    let changed = false;
    for (const c of cs) {
      if (said.current.has(c.key)) continue; // announced already: never twice
      said.current.add(c.key);
      if (c.prio === 4) queue.current = []; // the champion: nothing older is worth saying any more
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
    if (!line) return;
    if (!stillDue(line, latest.current)) return; // e.g. the late player picked meanwhile: cancelled
    busy.current = true;
    const t0 = Date.now(), n0 = now;
    void (async () => {
      setCur({ caption: line.caption, ended: null });
      if (audible && ownVoice()) {
        const have = await installed();
        for (const [i, id] of line.clips.entries()) {
          if (!have.has(id)) { console.warn('voice: not installed', id); continue; }
          await playClip(id);
          if (i < line.clips.length - 1) await wait(250);
        }
      } else await wait(Math.max(2000, lengthMs(line.clips)));
      const t = Date.now();
      lastEnd.current = n0 + (t - t0); busy.current = false;
      setCur((c) => (c ? { ...c, ended: t } : c));
    })();
  }, [now, audible]);

  if (!cur) return null;
  if (cur.ended && Date.now() - cur.ended > HOLD_MS) return null;
  return { caption: cur.caption, speaking: !cur.ended };
}

/** The narrator bubble: appears while THE CUBE speaks, with a voice meter and who/what it is about. */
export function NarratorStrip({ view }: { view: NarratorView | null }) {
  const last = useRef<NarratorView | null>(null);
  if (view) last.current = view;
  const v = view ?? last.current;
  return (
    <div className={`tv-narr ${view ? 'on' : ''}`} aria-live="polite" aria-hidden={!view}>
      <div className="tv-eye" aria-hidden="true"><svg viewBox="0 0 26 12"><path d="M1 6 Q13 -2 25 6 Q13 14 1 6 Z" /><rect x="11" y="3" width="4" height="6" /></svg></div>
      <div className="tv-narr-body">
        <small>▸ TX // THE CUBE</small>
        {v && <p className="tv-narr-cap"><span className={`tv-vu ${view?.speaking ? 'on' : ''}`} aria-hidden="true"><i /><i /><i /><i /><i /><i /><i /></span>{v.caption}</p>}
      </div>
    </div>
  );
}
