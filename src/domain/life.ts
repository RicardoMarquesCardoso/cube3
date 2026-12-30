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

// ───────── synced table counter (server-side record) ─────────
/** The live life totals of one match's current game, kept apart from the event state. */
export interface LifeRow { game: number; life: [number, number]; curve: [number, number, number][]; t0: number; /** ids of the latest tap batches applied, so a re-sent batch is not counted twice */ seen?: string[] }
export const SEEN_MAX = 120;
/** delta on a side, or an absolute value (manual entry / undo of a manual entry) */
export type LifeOp = { side: 0 | 1; d?: number; set?: number };
export const START_LIFE = 20;
export const freshLife = (game: number, now: number): LifeRow => ({ game, life: [START_LIFE, START_LIFE], curve: [[0, START_LIFE, START_LIFE]], t0: now });
/** Applies a batch of ops; curve points closer than 3 s merge so the record stays small (≤ 240 points). */
export function applyLifeOps(row: LifeRow, ops: LifeOp[], now: number): LifeRow {
  const life: [number, number] = [row.life[0], row.life[1]];
  for (const o of ops) {
    if (o.side !== 0 && o.side !== 1) continue;
    if (typeof o.set === 'number' && Number.isFinite(o.set)) life[o.side] = clampLife(o.set);
    else if (typeof o.d === 'number' && Number.isFinite(o.d)) life[o.side] = clampLife(life[o.side] + o.d);
  }
  if (life[0] === row.life[0] && life[1] === row.life[1]) return row;
  const t = Math.max(0, Math.round((now - row.t0) / 1000));
  const curve = row.curve.slice();
  const last = curve[curve.length - 1];
  if (last && t - last[0] < 3 && curve.length > 1) curve[curve.length - 1] = [last[0], life[0], life[1]];
  else curve.push([t, life[0], life[1]]);
  return { ...row, life, curve: curve.length > 240 ? [curve[0], ...curve.slice(-239)] : curve };
}
const clampLife = (v: number) => Math.max(-99, Math.min(999, Math.round(v)));
