// Life counter (accessory, local to the table's device; never decides anything).
export interface LifeStep { side: 0 | 1; before: number; after: number; at: number; manual: boolean }
export interface Counter { life: [number, number]; history: LifeStep[] }

export const newCounter = (start = 20): Counter => ({ life: [start, start], history: [] });
const clamp = (v: number) => Math.max(-99, Math.min(999, Math.round(v)));
const withLife = (c: Counter, side: 0 | 1, v: number): [number, number] => {
  const l: [number, number] = [c.life[0], c.life[1]]; l[side] = v; return l;
};

/** ± taps on the same side within `groupMs` merge into one undo step. */
export function adjust(c: Counter, side: 0 | 1, delta: number, now: number, groupMs = 1500): Counter {
  const before = c.life[side], after = clamp(before + delta);
  if (after === before) return c;
  const last = c.history[c.history.length - 1];
  if (last && !last.manual && last.side === side && now - last.at <= groupMs)
    return { life: withLife(c, side, after), history: [...c.history.slice(0, -1), { ...last, after, at: now }] };
  return { life: withLife(c, side, after), history: [...c.history, { side, before, after, at: now, manual: false }] };
}
export function setManual(c: Counter, side: 0 | 1, value: number, now: number): Counter {
  if (!Number.isFinite(value)) return c;
  const before = c.life[side], after = clamp(value);
  return after === before ? c : { life: withLife(c, side, after), history: [...c.history, { side, before, after, at: now, manual: true }] };
}
export function undo(c: Counter): Counter {
  const last = c.history[c.history.length - 1];
  return last ? { life: withLife(c, last.side, last.before), history: c.history.slice(0, -1) } : c;
}
export const reset = () => newCounter();
export function recentDelta(c: Counter, side: 0 | 1, now: number, groupMs = 1500): number | null {
  const last = c.history[c.history.length - 1];
  return !last || last.side !== side || now - last.at > groupMs ? null : last.after - last.before;
}

export type Wound = 'normal' | 'ferido' | 'muito_ferido';
export const WOUND_THRESHOLDS = { ferido: 15, muitoFerido: 10 };
export const woundState = (life: number): Wound =>
  life <= WOUND_THRESHOLDS.muitoFerido ? 'muito_ferido' : life <= WOUND_THRESHOLDS.ferido ? 'ferido' : 'normal';
export const woundLevel = (w: Wound) => (w === 'normal' ? 0 : w === 'ferido' ? 1 : 2);
