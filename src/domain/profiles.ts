// The roster. Only the administrator adds profiles. Photos live in ui/photos.ts.
export interface Profile { id: string; name: string }
export const ROSTER: Profile[] = [
  { id: 'gui', name: 'GUI' },
  { id: 'zeca', name: 'ZECA' },
  { id: 'lomba', name: 'LOMBA' },
  { id: 'miguel', name: 'MIGUEL' },
  { id: 'camelo', name: 'CAMELO' },
  { id: 'afonso', name: 'AFONSO' },
  { id: 'marques', name: 'MARQUÊS' },
  { id: 'lagrifa', name: 'LAGRIFA' },
  { id: 'marcelo', name: 'MARCELO' },
  { id: 'drpaulo', name: 'DR.PAULO' },
  { id: 'fantasma', name: 'FANTASMA' },
];
export const isProfile = (id: unknown): id is string => typeof id === 'string' && ROSTER.some((p) => p.id === id);
export const nameOf = (id: string | null | undefined) =>
  id ? (isBot(id) ? `BOT-0${id.slice(3)}` : ROSTER.find((p) => p.id === id)?.name ?? id) : '\u2014';
/** Test bots added by the operator: bot1…bot9. */
export const isBot = (id: string | null | undefined): boolean => !!id && /^bot\d$/.test(id);
