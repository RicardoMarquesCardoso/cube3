// How long THE CUBE speaks at the draft moments that open a pick, so the pick timer starts only after the
// voice has finished (owner, 09/12). Server and TV agree: the server delays the pick's start by this much when a
// TV is linked. The longest variant counts (the TV picks one at random), plus the pauses between recordings and a
// margin for the TV to see the new state and start playing.
import { CLIP } from './voice';

const PART_GAP_MS = 300; // pause between two recordings of one announcement (src/ui/Narrator.tsx)
export const VOICE_MARGIN_MS = 2500; // the TV sees the change and starts playing
const len = (ids: string[]) => ids.reduce((t, id) => t + (CLIP[id]?.s ?? 0) * 1000, 0) + PART_GAP_MS * Math.max(0, ids.length - 1);
const longest = (seqs: string[][]) => Math.max(...seqs.map(len));
const nn = (k: number) => String(k).padStart(2, '0');
const ks = (n: number) => Array.from({ length: n }, (_, i) => nn(i + 1));

/** The draft intro (booster 1, before the first pick). */
export const DRAFT_INTRO_MS = len(['draft_format', 'draft_rules', 'draft_start']);
/** A booster change (booster 2 / 3, before its first pick). */
export const boosterMs = (pack: number) => longest(ks(3).map((k) => [`pack_complete_${k}`, pack >= 3 ? 'booster_3_01' : 'booster_2_01']));
/** The pass line said on the first pass of a booster (before pick 2). */
export const PASS_MS = longest(ks(4).flatMap((k) => [[`pass_left_${k}`], [`pass_right_${k}`]]));
/** The end of the draft (deckbuilding clock): "Draft complete…" then "Deckbuilding is now available…". */
export const DECK_INTRO_MS = len(['draft_complete', 'deckbuilding_available']);
/** Announcements the server waits for: the TV cuts whatever it is saying to start these at once (src/ui/Narrator.tsx). */
export const TIMED_CUES = ['DRAFT_START', 'BOOSTER_2', 'BOOSTER_3', 'PASS_LEFT', 'PASS_RIGHT', 'DRAFT_COMPLETE'];
