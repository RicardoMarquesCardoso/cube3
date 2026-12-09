// Feeds the TV's sound effects from the event: cues from state changes (src/shared/cues.ts), the countdown from the
// server clock, and the gate that keeps every effect out of THE CURATOR's way. Replaces playing the server's `fx` beeps
// on the TV. Like useNarrator it only reads: the event, the server clock and whether the voice is speaking.
import { useEffect, useRef } from 'react';
import type { EventState } from '../shared/engine';
import { eventCues, timeCues, countdownBeats, pickRunning, stillValid, decide, Cue } from '../shared/cues';
import * as sfx from './sfx';

const LOOKAHEAD_MS = 320; // beats this close are scheduled on the audio clock (the TV re-renders every 250 ms)
const LATE_MS = 90;       // a beat later than this is stale: skipped, never played late
interface Pending { cue: Cue; at: number }

/**
 * `now` is the server clock; `voiceBusy` is true while THE CURATOR speaks with sound on (captions without audio do not
 * count); `low` is the "effects low" switch.
 */
export function useSfx(state: EventState | null, now: number, voiceBusy: boolean, low: boolean) {
  const prev = useRef<EventState | null>(null);
  const latest = useRef<EventState | null>(null);
  const said = useRef(new Set<string>());
  const pending = useRef<Pending[]>([]);
  const silentSince = useRef(-Infinity); // when the voice last stopped
  const busy = useRef(false);
  latest.current = state;

  /** Judge every waiting cue against the voice: play it, keep it waiting or drop it. */
  const flush = (s: EventState) => {
    const t = Date.now(), quiet = t - silentSince.current, keep: Pending[] = [];
    for (const p of pending.current) {
      const v = decide(p.cue.kind, t - p.at, busy.current, quiet);
      if (v === 'wait') { keep.push(p); continue; }
      if (v === 'drop' || !stillValid(p.cue, s)) continue;
      sfx.play(p.cue.kind, { n: p.cue.n, by: p.cue.by, level: p.cue.level });
    }
    pending.current = keep;
  };

  useEffect(() => { sfx.setLow(low); }, [low]);

  // the voice starts or stops: the effects bus ducks under it at once
  useEffect(() => {
    sfx.duck(voiceBusy);
    if (busy.current && !voiceBusy) silentSince.current = Date.now();
    busy.current = voiceBusy;
  }, [voiceBusy]);

  // state changes: what just happened (the first state only sets the baseline)
  useEffect(() => {
    if (!state) { prev.current = null; return; }
    if (prev.current && prev.current.id !== state.id) { prev.current = null; said.current.clear(); pending.current = []; }
    try {
      for (const c of eventCues(prev.current, state)) { if (said.current.has(c.key)) continue; said.current.add(c.key); pending.current.push({ cue: c, at: Date.now() }); }
      prev.current = state;
      flush(state);
    } catch (e) { console.warn('sfx cues', e); prev.current = state; } // never take the TV down
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  // every tick: the clock's cues, the countdown, and the queue
  useEffect(() => {
    const s = latest.current; if (!s) return;
    try {
      for (const c of timeCues(s, now)) { if (said.current.has(c.key)) continue; said.current.add(c.key); pending.current.push({ cue: c, at: Date.now() }); }
      // countdown beats, scheduled ahead on the audio clock so they land on the real timer
      if (s.draft && pickRunning(s, now)) {
        const tag = `${s.draft.pos.pack}.${s.draft.pos.pick}`, quiet = Date.now() - silentSince.current;
        for (const b of countdownBeats(s.draft, now - LATE_MS, now + LOOKAHEAD_MS)) {
          const key = `bt:${tag}:${b.k}`;
          if (said.current.has(key)) continue;
          said.current.add(key);
          // a beat never waits for the voice: it is dropped while the voice speaks
          if (decide('tick', 0, busy.current, quiet) !== 'play') continue;
          sfx.play('tick', { delay: Math.max(0, (b.at - now) / 1000), level: b.level });
        }
      }
      flush(s);
    } catch (e) { console.warn('sfx', e); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now, voiceBusy]);
}
