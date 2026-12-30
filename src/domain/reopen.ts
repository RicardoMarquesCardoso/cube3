// Re-opening a confirmed knockout result. When a result is confirmed the engine records what it changed in the
// bracket; re-opening puts those values back, as long as nothing that followed from it has started.
type Json = unknown;
export interface KoChange { path: string[]; before?: Json; after: string }
export interface KoUndo { changes: KoChange[]; /** matches already decided before this one */ done: string[] }

/** Key order does not survive Postgres jsonb, so values are compared in a canonical form. */
export function canon(v: Json): string {
  if (v === undefined || v === null) return 'null';
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (typeof v === 'object') {
    const o = v as Record<string, Json>;
    return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canon(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v);
}
const isMatch = (v: Json) => !!v && typeof v === 'object' && 'status' in (v as object);
const isBox = (v: Json): v is Record<string, Json> => !!v && typeof v === 'object' && !isMatch(v);
/** The differences between two brackets; a match is one value, containers are walked. */
export function koChanges(before: Json, after: Json, path: string[] = []): KoChange[] {
  if (canon(before) === canon(after)) return [];
  const walk = isBox(after) && (isBox(before) || (before === undefined && !Array.isArray(after)));
  if (!walk) return [{ path, ...(before === undefined ? {} : { before }), after: canon(after) }];
  const b = (before ?? {}) as Record<string, Json>, a = after as Record<string, Json>;
  return [...new Set([...Object.keys(b), ...Object.keys(a)])].flatMap((k) => koChanges(b[k], a[k], [...path, k]));
}
