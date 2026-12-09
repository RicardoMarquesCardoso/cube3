// The TV's sound effects (owner, 09/12): synthesised with the Web Audio API, no files and no services. They replace the
// server's `fx` beeps on the TV only (phones keep `tone()` in Fx.tsx untouched). They are deliberately quiet and short:
// THE CURATOR's recordings (HTMLAudio in Narrator.tsx) are a different path and are never touched. Cues are raised by
// src/shared/cues.ts and gated around the voice by src/ui/useSfx.ts; `duck` is the last safety for a tail still playing
// when the voice starts.
import type { CueKind } from '../shared/cues';

export type Sound = CueKind;
const LOW_KEY = 'cube3.sfx.low';
const PEAK = 0.14;          // loudest single sound, well under the recordings
const LOW_GAIN = 0.4;       // "low effects": volume ×0.4 …
const DUCK_GAIN = 0.12;     // master level while the voice speaks
const MAX_VOICES = 6;       // sounds at once; more are dropped
/** Minimum ms between two sounds of a kind (a busy evening must not become a rattle). */
const MIN_GAP: Partial<Record<Sound, number>> = { pick_in: 60, game: 1200, match: 1500, sudden: 1500, out: 1500, transfer: 800, overtime: 3000 };

interface Ac {
  ctx: AudioContext; master: GainNode; noise: AudioBuffer;
}
let ac: Ac | null = null;
let low = readLow();
let active = 0;
const lastAt: Partial<Record<Sound, number>> = {};

function readLow(): boolean { try { return localStorage.getItem(LOW_KEY) === '1'; } catch { return false; } }
export const isLow = () => low;
/** Effects low: volume ×0.4, softer timbre, and only the sounds that carry information (see `play`). */
export function setLow(v: boolean) {
  low = v;
  try { localStorage.setItem(LOW_KEY, v ? '1' : '0'); } catch { /* private mode */ }
}

function ensure(): Ac | null {
  if (ac) return ac;
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    const ctx = new AC();
    const master = ctx.createGain(); master.gain.value = 1;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp); comp.connect(ctx.destination);
    const noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.8), ctx.sampleRate);
    const ch = noise.getChannelData(0); let a = 1;
    for (let i = 0; i < ch.length; i++) { a = (a * 1664525 + 1013904223) >>> 0; ch[i] = a / 2 ** 31 - 1; } // fixed noise, no Math.random
    return (ac = { ctx, master, noise });
  } catch { return null; }
}
/** Call from a click or key press: browsers only let audio start after one. */
export function unlock() { const a = ensure(); if (a && a.ctx.state === 'suspended') void a.ctx.resume(); }
/** The voice starts speaking (true) or stops (false): the effects bus drops under it almost at once and returns gently. */
export function duck(on: boolean) {
  const a = ac; if (!a) return;
  const g = a.master.gain, t = a.ctx.currentTime;
  g.cancelScheduledValues(t); g.setValueAtTime(g.value, t);
  if (on) g.linearRampToValueAtTime(DUCK_GAIN, t + 0.05); else g.linearRampToValueAtTime(1, t + 0.4);
}
export const voices = () => active;
/** Test hook: forget the context and the counters. */
export function reset() { ac = null; active = 0; for (const k of Object.keys(lastAt)) delete lastAt[k as Sound]; low = readLow(); }

type Env = { ctx: AudioContext; out: AudioNode; t: number; vol: number };
/** One oscillator note with a fast attack and an exponential release, through a gentle low-pass. */
function note(e: Env, f: number, at: number, dur: number, gain: number, type: OscillatorType = 'sine', cutoff = 6000, f2?: number) {
  const o = e.ctx.createOscillator(), g = e.ctx.createGain(), lp = e.ctx.createBiquadFilter();
  o.type = type; o.frequency.setValueAtTime(f, e.t + at);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, e.t + at + dur);
  lp.type = 'lowpass'; lp.frequency.value = cutoff;
  const peak = Math.max(1e-4, gain * e.vol);
  g.gain.setValueAtTime(1e-4, e.t + at);
  g.gain.exponentialRampToValueAtTime(peak, e.t + at + 0.006);
  g.gain.exponentialRampToValueAtTime(1e-4, e.t + at + dur);
  o.connect(lp); lp.connect(g); g.connect(e.out);
  o.start(e.t + at); o.stop(e.t + at + dur + 0.03);
}
/** A band of the fixed noise buffer, swept from `f0` to `f1`: the whoosh and the soft impact. */
function sweep(e: Env, a: Ac, f0: number, f1: number, at: number, dur: number, gain: number) {
  const s = e.ctx.createBufferSource(), bp = e.ctx.createBiquadFilter(), g = e.ctx.createGain();
  s.buffer = a.noise; bp.type = 'bandpass'; bp.Q.value = 1.2;
  bp.frequency.setValueAtTime(f0, e.t + at); bp.frequency.exponentialRampToValueAtTime(f1, e.t + at + dur);
  const peak = Math.max(1e-4, gain * e.vol);
  g.gain.setValueAtTime(1e-4, e.t + at);
  g.gain.exponentialRampToValueAtTime(peak, e.t + at + dur * 0.35);
  g.gain.exponentialRampToValueAtTime(1e-4, e.t + at + dur);
  s.connect(bp); bp.connect(g); g.connect(e.out);
  s.start(e.t + at); s.stop(e.t + at + dur + 0.03);
}

export interface PlayOpts {
  /** seconds from now (schedule ahead on the audio clock) */ delay?: number;
  /** pick_in: which input (pitch) */ n?: number;
  /** tick: 0..1 tension */ level?: number;
  /** game: how it ended */ by?: 'life' | 'concede';
}
/** Play one sound. Returns false when it was not played (no audio, suspended, rate-limited, too many at once, or left out
 * in low mode). Never throws. */
export function play(kind: Sound, o: PlayOpts = {}): boolean {
  try {
    const a = ensure(); if (!a) return false;
    if (a.ctx.state !== 'running') { void a.ctx.resume(); return false; } // never queue stale sounds behind a blocked context
    const delay = Math.max(0, o.delay ?? 0);
    // low mode keeps what carries information: it drops the small confirmation clicks, the start tone and the quiet half of the countdown
    if (low && (kind === 'pick_in' || kind === 'go' || (kind === 'tick' && (o.level ?? 0) < 0.55))) return false;
    const nowMs = Date.now(), gap = MIN_GAP[kind];
    if (gap && nowMs - (lastAt[kind] ?? -1e12) < gap) return false;
    if (active >= MAX_VOICES) return false;
    lastAt[kind] = nowMs;
    const vol = PEAK * (low ? LOW_GAIN : 1);
    const e: Env = { ctx: a.ctx, out: a.master, t: a.ctx.currentTime + delay, vol };
    const soft = low ? 2600 : 6000; // low mode also rounds off the top
    let len = 0.1;
    switch (kind) {
      case 'pick_in': { // a small click that climbs a semitone with every input
        const f = 740 * Math.pow(2, (Math.min(o.n ?? 1, 12) - 1) / 12);
        note(e, f, 0, 0.07, 0.8, 'triangle', soft); note(e, f * 1.5, 0, 0.05, 0.25, 'sine', soft); len = 0.1; break;
      }
      case 'transfer': { // the packs move: a short whoosh and a soft thump
        sweep(e, a, 380, 2200, 0, 0.42, 0.9); note(e, 150, 0.02, 0.22, 0.7, 'sine', 600, 70); len = 0.5; break;
      }
      case 'go': { // the first pick of a pack starts: two rising notes
        note(e, 660, 0, 0.1, 0.6, 'sine', soft); note(e, 990, 0.1, 0.16, 0.6, 'sine', soft); len = 0.3; break;
      }
      case 'tick': { // countdown: higher, louder and sharper as the pick runs out
        const l = Math.max(0, Math.min(1, o.level ?? 0));
        note(e, 900 + 1000 * l, 0, 0.045, 0.25 + 0.75 * l, 'triangle', soft);
        if (l > 0.8) note(e, 2 * (900 + 1000 * l), 0, 0.03, 0.2 * l, 'sine', soft);
        len = 0.08; break;
      }
      case 'overtime': { // time expired: two soft, low, falling notes — discreet, under the voice
        note(e, 330, 0, 0.32, 0.55, 'sine', 900); note(e, 247, 0.22, 0.45, 0.55, 'sine', 900); len = 0.75; break;
      }
      case 'game': { // a game ends: a thud for a life total at zero, two light falling notes for a concession
        if (o.by === 'life') { note(e, 160, 0, 0.26, 0.9, 'sine', 700, 62); sweep(e, a, 900, 300, 0, 0.14, 0.35); len = 0.3; }
        else { note(e, 520, 0, 0.12, 0.5, 'triangle', soft); note(e, 390, 0.12, 0.2, 0.5, 'triangle', soft); len = 0.35; }
        break;
      }
      case 'match': { // a match is confirmed: a rising triad
        note(e, 523, 0, 0.11, 0.55, 'triangle', soft); note(e, 659, 0.09, 0.11, 0.55, 'triangle', soft); note(e, 784, 0.18, 0.24, 0.6, 'triangle', soft); len = 0.45; break;
      }
      case 'sudden': { // 1–1: two close notes that beat against each other
        note(e, 392, 0, 0.6, 0.45, 'sine', 1400); note(e, 415, 0, 0.6, 0.45, 'sine', 1400); len = 0.65; break;
      }
      case 'out': { // someone is out: three falling notes
        note(e, 392, 0, 0.16, 0.55, 'triangle', soft); note(e, 311, 0.15, 0.16, 0.55, 'triangle', soft); note(e, 233, 0.3, 0.36, 0.6, 'triangle', soft); len = 0.7; break;
      }
      case 'champion': { // the title is settled: a rising arpeggio and a held chord (shorter in low mode)
        const arp = low ? [392, 494, 587] : [392, 494, 587, 784];
        arp.forEach((f, i) => note(e, f, i * 0.16, 0.3, 0.5, 'triangle', soft));
        const t0 = arp.length * 0.16;
        for (const f of low ? [392, 587] : [392, 494, 587, 784]) { note(e, f, t0, 1.3, 0.38, 'triangle', soft); note(e, f / 2, t0, 1.3, 0.22, 'sine', soft); }
        len = t0 + 1.4; break;
      }
    }
    active += 1;
    setTimeout(() => { active = Math.max(0, active - 1); }, (delay + len) * 1000 + 60);
    return true;
  } catch { return false; }
}
