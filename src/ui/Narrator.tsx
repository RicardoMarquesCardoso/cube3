// THE CUBE on the TV: watches the event, queues its lines, says them (generated clips if present,
// part by part, the browser voice where a part has no clip) and writes them in the narrator strip at the bottom of the screen.
import { useEffect, useRef, useState } from 'react';
import type { EventState } from '../shared/engine';
import { cuesFor, render, nextFrom, History, Spoken, Segment } from '../shared/narrator';

const HISTORY_KEY = 'cube3.narrator.history';
const TYPE_CPS = 32; // letters per second on screen
const HOLD_MS = 1500; // the line stays briefly after it was said, then the strip hides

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
/** Say a line: each part from its recorded clip when there is one, otherwise with the browser voice. */
/** What the strip shows one after another: each part of the line, a name joined to the part after it. */
export function pagesOf(line: Spoken): { text: string; parts: Segment[] }[] {
  const out: { text: string; parts: Segment[] }[] = [];
  let carry: Segment[] = [];
  for (const x of line.segments) {
    if (x.clip.startsWith('name_')) { carry.push(x); continue; }
    const parts = [...carry, x]; carry = [];
    out.push({ text: parts.map((p) => p.text).join(' '), parts });
  }
  if (carry.length) out.push({ text: carry.map((p) => p.text).join(' '), parts: carry });
  return out;
}
/** Say a page: each part from its recorded clip when there is one, otherwise with the browser voice. */
async function sayParts(parts: Segment[]): Promise<void> {
  const have = await clips();
  for (let i = 0; i < parts.length; i++) {
    const x = parts[i];
    if (!(have.has(x.clip) && await playClip(x.clip))) await browserVoice(x.text);
    if (i < parts.length - 1) await new Promise((r) => setTimeout(r, 250));
  }
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface NarratorView { text: string; shown: number; speaking: boolean }

/**
 * Feeds the narrator from the event. `state` is the last committed state; `now` the server clock.
 * Sound plays only when `audible`; with sound off the lines are still written (timed by their length).
 * A long line (the opening: four recorded clips) is shown part by part, in step with the voice.
 */
export function useNarrator(state: EventState | null, now: number, audible: boolean): NarratorView | null {
  const prev = useRef<EventState | null>(null);
  const said = useRef(new Set<string>());
  const hist = useRef<History>(loadHistory());
  const queue = useRef<Spoken[]>([]);
  const lastEnd = useRef(0);
  const busy = useRef(false);
  const [cur, setCur] = useState<{ text: string; started: number; ended: number | null } | null>(null);
  const have = useRef<Set<string>>(new Set());
  useEffect(() => { void clips().then((x) => { have.current = x; }); }, []);

  // new cues: on every new state, and every second in the draft (the pick timer)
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
      if (said.current.has(c.key)) continue;
      said.current.add(c.key);
      if (c.prio === 4) queue.current = []; // the champion: nothing older is worth saying any more
      queue.current.push(render(c, Math.random, hist.current, have.current)); changed = true;
    }
    if (changed) saveHistory(hist.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, draftTick]);

  // the queue: one line at a time, page by page
  useEffect(() => {
    if (busy.current) return;
    const { line, rest } = nextFrom(queue.current, now, lastEnd.current);
    queue.current = rest;
    if (!line) return;
    busy.current = true;
    const t0 = Date.now(), n0 = now;
    void (async () => {
      const pages = pagesOf(line);
      for (const [i, pg] of pages.entries()) {
        const started = Date.now();
        setCur({ text: pg.text, started, ended: null });
        const typed = (pg.text.length / TYPE_CPS) * 1000;
        if (audible) await sayParts(pg.parts); else await wait(Math.max(typed, 2000 + pg.text.length * 55));
        const left = typed - (Date.now() - started);
        if (left > 0) await wait(left);
        if (i < pages.length - 1) await wait(400);
      }
      const t = Date.now();
      lastEnd.current = n0 + (t - t0); busy.current = false;
      setCur((c) => (c ? { ...c, ended: t } : c));
    })();
  }, [now, audible]);

  if (!cur) return null;
  const t = Date.now();
  if (cur.ended && t - cur.ended > HOLD_MS) return null;
  return { text: cur.text, shown: Math.min(cur.text.length, Math.floor(((t - cur.started) / 1000) * TYPE_CPS)), speaking: !cur.ended };
}

/** The narrator strip: slides in over the bottom of the screen while THE CUBE speaks, hides right after. */
export function NarratorStrip({ view }: { view: NarratorView | null }) {
  // keep the last line on screen while the strip fades out
  const last = useRef<NarratorView | null>(null);
  if (view) last.current = view;
  const v = view ?? last.current;
  return (
    <div className={`tv-narr ${view ? 'on' : ''}`} aria-live="polite" aria-hidden={!view}>
      <div className="tv-eye" aria-hidden="true"><svg viewBox="0 0 26 12"><path d="M1 6 Q13 -2 25 6 Q13 14 1 6 Z" /><rect x="11" y="3" width="4" height="6" /></svg></div>
      <div className="tv-narr-body">
        <small>▸ TX // THE CUBE</small>
        {v && <p className="typed" aria-label={v.text}><span className="gh" aria-hidden="true">{v.text}<i className="tv-caret">▌</i></span><span>{v.text.slice(0, v.shown)}{view && v.shown < v.text.length && <i className="tv-caret" aria-hidden="true">▌</i>}</span></p>}
      </div>
    </div>
  );
}
