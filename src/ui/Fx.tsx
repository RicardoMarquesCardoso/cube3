import { useMemo } from 'react';
import { PHOTOS } from './photos';
import { nameOf } from '../domain/profiles';

// ───────── photos ─────────
declare global { interface Window { X3_LAGRIFA?: string; X3_MARCELO?: string; X3_AVATARS?: Record<string, string[]> } }
export type WoundSet = Partial<Record<'normal' | 'ferido' | 'muito_ferido', string>>;
/** A player's three wound portraits (normal, wounded, badly wounded): the set the phone console uses
 * (public/x3-avatars.js, all 9 players) or, without it, the older built-in set. */
export function woundSetOf(id: string, builtIn?: WoundSet): WoundSet | undefined {
  const k = (nameOf(id) || id).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  const x = typeof window !== 'undefined' ? window.X3_AVATARS?.[k] : undefined;
  return x && x.length >= 3 ? { normal: x[0], ferido: x[1], muito_ferido: x[2] } : builtIn;
}
export function photoOf(id: string | null | undefined): string | undefined {
  if (!id) return undefined;
  if (id === 'lagrifa') return window.X3_LAGRIFA;
  if (id === 'marcelo') return window.X3_MARCELO;
  // profiles added later have no built-in photo: their profile photo is the Normal portrait of the trio
  return PHOTOS[id] ?? woundSetOf(id)?.normal;
}

// ───────── synth ─────────
let ctx: AudioContext | null = null;
export function tone(f: number, d: number, type: string = 'square') {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ctx = ctx ?? new AC();
    if (ctx.state === 'suspended') void ctx.resume();
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type as OscillatorType; o.frequency.value = f;
    g.gain.setValueAtTime(0.04, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(1e-4, ctx.currentTime + d);
    o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + d + 0.02);
  } catch { /* no audio */ }
}

// ───────── background & damage ─────────
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
function meshPath() {
  const pts: number[][][] = [];
  for (let i = 0; i <= 12; i++) {
    const row: number[][] = [];
    for (let c = 0; c <= 6; c++) {
      const edge = c === 0 || c === 6 || i === 0 || i === 12;
      row.push([c * 65 + (edge ? 0 : rnd(-22, 22)), i * 70 + (edge ? 0 : rnd(-24, 24))]);
    }
    pts.push(row);
  }
  let d = '';
  const ln = (a: number[], b: number[]) => { d += `M${a[0].toFixed(0)} ${a[1].toFixed(0)}L${b[0].toFixed(0)} ${b[1].toFixed(0)}`; };
  for (let i = 0; i < 12; i++) for (let c = 0; c < 6; c++) {
    const p = pts[i][c], q = pts[i][c + 1], r = pts[i + 1][c], s = pts[i + 1][c + 1];
    ln(p, q); ln(p, r); (i + c) % 2 ? ln(p, s) : ln(q, r);
  }
  return d;
}
function tiles() {
  const kinds = ['checker', 'smear', 'void', 'dupe', 'smear', 'checker', 'void', 'dupe', 'smear'];
  const bg: Record<string, string> = {
    checker: 'repeating-conic-gradient(#FF00D4 0 25%, #000 0 50%) 0 0/12px 12px',
    smear: 'linear-gradient(#36E3FF, transparent)', void: '#000',
    dupe: 'repeating-linear-gradient(0deg, rgba(139,108,255,.9) 0 1px, transparent 1px 4px)',
  };
  return kinds.map((k) => ({
    left: `${Math.floor(rnd(0, 8)) * 12.5}%`, top: `${Math.floor(rnd(1, 16)) * 6}%`,
    width: k === 'smear' ? `${Math.round(rnd(1, 3))}px` : `${48 * (Math.random() < 0.4 ? 2 : 1)}px`,
    height: k === 'smear' ? `${Math.round(rnd(140, 420))}px` : '48px',
    background: bg[k], opacity: k === 'void' ? 0.3 : k === 'smear' ? 0.12 : 0.06,
    animationDuration: `${rnd(3, 9).toFixed(1)}s`, animationDelay: `-${rnd(0, 9).toFixed(1)}s`,
  }));
}
function blocks() {
  const cs = ['#36E3FF', '#9B7DFF', '#FFFFFF', '#FF2E88', '#FFB020'];
  return Array.from({ length: 14 }, (_, i) => ({
    left: `${Math.floor(rnd(0, 24)) * 4}%`, top: `${Math.floor(rnd(4, 50)) * 1.9}%`,
    width: `${16 * Math.ceil(rnd(0.01, 4))}px`, height: `${16 * Math.ceil(rnd(0.01, 2))}px`,
    background: cs[i % 5], opacity: 0.22,
    animationDuration: `${rnd(7, 14).toFixed(1)}s`, animationDelay: `-${rnd(0, 7).toFixed(1)}s`,
  }));
}
export function Background({ fps }: { fps: number }) {
  const d = useMemo(meshPath, []), t = useMemo(tiles, []);
  return (
    <div className="bgl" aria-hidden="true">
      <svg className="pop" viewBox="0 0 390 844" preserveAspectRatio="none"><path d={d} stroke="#8B6CFF" strokeWidth=".7" fill="none" opacity=".09" /></svg>
      <svg className="fx-ghost" viewBox="0 0 390 844" preserveAspectRatio="none"><path d={d} stroke="#36E3FF" strokeWidth=".6" fill="none" opacity=".045" /></svg>
      {t.map((s, i) => <div key={i} className="fx tile" style={s} />)}
      <div className="mono" style={{ position: 'absolute', left: 14, bottom: 84, fontSize: 8, letterSpacing: '.14em', color: '#2A3240' }}>GPU FALLBACK // RENDER PIPELINE DEGRADED // {fps} FPS</div>
    </div>
  );
}
export function Damage({ stage, accent }: { stage: number; accent: string }) {
  const b = useMemo(blocks, []);
  const n = Math.min(3, 1 + Math.floor(stage / 2));
  const cs = [accent, '#9B7DFF', '#FF2E88', '#36E3FF', '#FFFFFF', accent, '#FFB020'];
  return (
    <>
      <div className="scan" aria-hidden="true" />
      <div className="roll" aria-hidden="true" />
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="tear" aria-hidden="true" style={{ top: `${(9 + i * 13) % 92}%`, height: 2 + ((i * 7) % 9), background: cs[i], animationDuration: `${(13 - stage * 1.2 + i * 3.1).toFixed(1)}s`, animationDelay: `${(i * 0.7).toFixed(1)}s` }} />
      ))}
      {b.slice(0, Math.max(0, stage - 2) * 2).map((s, i) => <div key={i} className="fx blk" aria-hidden="true" style={s} />)}
      {stage >= 3 && <div className="fx" aria-hidden="true" style={{ left: '73%', top: 0, bottom: 0, width: 1, background: '#36E3FF', opacity: 0.18, zIndex: 42 }} />}
      {stage >= 4 && <div className="fx" aria-hidden="true" style={{ left: 0, right: 0, top: '72%', height: 1, background: '#FF2E88', opacity: 0.16, zIndex: 42 }} />}
    </>
  );
}
const FACES = ['rotateY(0deg)', 'rotateY(90deg)', 'rotateY(180deg)', 'rotateY(-90deg)', 'rotateX(90deg)', 'rotateX(-90deg)'];
export function HeroCube() {
  return (
    <div className="hero" aria-hidden="true">
      <div className="hero-floor" /><div className="hero-beams" /><div className="hero-scan" />
      <div className="hero-reticle"><i /><i /><i /><i /><span className="mono">SUBJECT DETECTED</span><span className="mono">THREAT // UNRESOLVED</span></div>
      <div className="hero-scene"><div className="hero-tilt">
        <div className="hero-ring r1"><b /></div><div className="hero-ring r2"><b /></div>
        <div className="hero-cube">
          {FACES.map((f) => <div key={f} className="hf" style={{ transform: `${f} translateZ(66px)` }}><div className="eye"><span /></div></div>)}
          <div className="core">{FACES.map((f) => <div key={f} className="cf" style={{ transform: `${f} translateZ(26px)` }} />)}</div>
        </div>
      </div></div>
      <div className="hero-shadow" />
    </div>
  );
}
