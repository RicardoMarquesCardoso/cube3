// THE CUBE on the TV: watches the event, queues its lines, says them (generated clips if present,
// otherwise the browser voice) and writes them in the narrator strip at the bottom of the screen.
import { useEffect, useRef, useState } from 'react';
import type { EventState } from '../shared/engine';
import { cuesFor, render, nextFrom, History, Spoken } from '../shared/narrator';

const HISTORY_KEY = 'cube3.narrator.history';
const TYPE_CPS = 32; // letters per second on screen
const HOLD_MS = 6000; // the line stays after it was said

function loadHistory(): History {
  try { const h = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? '{}'); return h && typeof h === 'object' ? h : {}; } catch { return {}; }
}
function saveHistory(h: History) { try { localStorage.setItem(HISTORY_KEY, JSON.stringify(h)); } catch { /* private mode */ } }

/** Clip ids generated and published under voice/ (voice/manifest.json, written by the build). */
let manifest: Promise<Set<string>> | null = null;
function clips(): Promise<Set<string>> {
  manifest ??= fetch('voice/manifest.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : [])).then((x) => new Set<string>(Array.isArray(x) ? x : [])).catch(() => new Set<string>());
  return manifest;
}
function browserVoice(text: string): Promise<void> {
  return new Promise((done) => {
    try {
      const sy = window.speechSynthesis; if (!sy) return done();
      const u = new SpeechSynthesisUtterance(text);
      const vs = sy.getVoices(), v = vs.find((x) => x.lang === 'en-GB' && /male|daniel|arthur|george/i.test(x.name)) ?? vs.find((x) => x.lang === 'en-GB') ?? vs.find((x) => x.lang.startsWith('en'));
      if (v) u.voice = v;
      u.lang = 'en-GB'; u.rate = 0.88; u.pitch = 0.6; u.volume = 1;
      const t = setTimeout(done, 4000 + text.length * 120); // some browsers never fire onend
      u.onend = u.onerror = () => { clearTimeout(t); done(); };
      sy.speak(u);
    } catch { done(); }
  });
}
function playClip(id: string): Promise<boolean> {
  return new Promise((done) => {
    try {
      const a = new Audio(`voice/${id}.mp3`);
      const t = setTimeout(() => done(true), 20000);
      a.onended = () => { clearTimeout(t); done(true); };
      a.onerror = () => { clearTimeout(t); done(false); };
      void a.play().catch(() => { clearTimeout(t); done(false); });
    } catch { done(false); }
  });
}
/** Say a line: its clips one after another when they all exist, otherwise the browser voice. */
async function say(line: Spoken): Promise<void> {
  const have = await clips();
  if (line.segments.every((x) => have.has(x.clip))) {
    for (let i = 0; i < line.segments.length; i++) {
      if (!(await playClip(line.segments[i].clip))) { await browserVoice(line.segments.slice(i).map((x) => x.text).join(' ')); return; }
      if (i < line.segments.length - 1) await new Promise((r) => setTimeout(r, 350));
    }
    return;
  }
  await browserVoice(line.text);
}

export interface NarratorView { text: string; shown: number; speaking: boolean }

/**
 * Feeds the narrator from the event. `state` is the last committed state; `now` the server clock.
 * Sound plays only when `audible`; with sound off the lines are still written (timed by their length).
 */
export function useNarrator(state: EventState | null, now: number, audible: boolean): NarratorView | null {
  const prev = useRef<EventState | null>(null);
  const said = useRef(new Set<string>());
  const hist = useRef<History>(loadHistory());
  const queue = useRef<Spoken[]>([]);
  const lastEnd = useRef(0);
  const busy = useRef(false);
  const [cur, setCur] = useState<{ line: Spoken; started: number; ended: number | null } | null>(null);

  // new cues: on every new state, and every second in the draft (the pick timer)
  const draftTick = state?.phase === 'draft' ? Math.floor(now / 1000) : 0;
  useEffect(() => {
    if (!state) { prev.current = null; return; }
    if (prev.current && prev.current.id !== state.id) { prev.current = null; said.current.clear(); }
    const cs = cuesFor(prev.current, state, now);
    prev.current = state;
    let changed = false;
    for (const c of cs) {
      if (said.current.has(c.key)) continue;
      said.current.add(c.key);
      if (c.prio === 4) queue.current = []; // the champion: nothing older is worth saying any more
      queue.current.push(render(c, Math.random, hist.current)); changed = true;
    }
    if (changed) saveHistory(hist.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, draftTick]);

  // the queue: one line at a time
  useEffect(() => {
    if (busy.current) return;
    const { line, rest } = nextFrom(queue.current, now, lastEnd.current);
    queue.current = rest;
    if (!line) return;
    busy.current = true;
    const started = Date.now();
    setCur({ line, started, ended: null });
    const typed = (line.text.length / TYPE_CPS) * 1000;
    const finish = () => { const t = Date.now(); lastEnd.current = now + (t - started); busy.current = false; setCur((c) => (c && c.line === line ? { ...c, ended: t } : c)); };
    if (audible) void say(line).then(() => setTimeout(finish, Math.max(0, typed - (Date.now() - started))));
    else setTimeout(finish, Math.max(typed, 2500 + line.text.length * 55));
  }, [now, audible]);

  if (!cur) return null;
  const t = Date.now();
  if (cur.ended && t - cur.ended > HOLD_MS) return null;
  return { text: cur.line.text, shown: Math.min(cur.line.text.length, Math.floor(((t - cur.started) / 1000) * TYPE_CPS)), speaking: !cur.ended };
}

/** The narrator strip: the eye, OBSERVING when silent, the line being said written in light red. */
export function NarratorStrip({ view }: { view: NarratorView | null }) {
  return (
    <div className={`tv-narr ${view ? 'on' : ''}`} aria-live="polite">
      <div className="tv-eye" aria-hidden="true"><svg viewBox="0 0 26 12"><path d="M1 6 Q13 -2 25 6 Q13 14 1 6 Z" /><rect x="11" y="3" width="4" height="6" /></svg></div>
      <div className="tv-narr-body">
        <small>{view ? '▸ TX // THE CUBE' : '● OBSERVING'}</small>
        {view && <p aria-label={view.text}>{view.text.slice(0, view.shown)}{view.shown < view.text.length && <i className="tv-caret" aria-hidden="true">▌</i>}</p>}
      </div>
    </div>
  );
}
