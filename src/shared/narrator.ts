// THE CUBE — the narrator. Lines spoken on the TV (and written on it) at the moments of the event.
// Pure: which cues are due comes only from two consecutive states and the clock; which variant is said
// comes from an injected rng and a history. Audio clips are generated outside (ElevenLabs) from LINES,
// one file per clip id (public/voice/<clip>.mp3); a player's name is its own clip (name_<id>).
//
// Voice rules (art direction): short complete sentences, full stops, never exclamation marks, never shouting.
// Players are "subjects". Formal and polite, passive-aggressive by cold praise, never surprised
// ("variance", "anomaly", "within tolerance"), occasionally dry irony. Never talks about cards.
// Comments only on what is confirmed. Silence on administrative actions (operator overrides, cancel, settings).
import type { EventState } from './engine';
import type { KoMatch } from '../domain/knockout';
import { koAll, rankRows, koLoserOut, isLastMatch } from './engine';
import { commentary } from './commentary';
import { passDirection } from '../domain/draft';
import { nameOf, isBot } from '../domain/profiles';

export type Prio = 1 | 2 | 3 | 4; // low · normal · high · max
export const PRIO_NAME: Record<Prio, string> = { 1: 'LOW', 2: 'NORMAL', 3: 'HIGH', 4: 'MAX' };

/** A line: plain text (its clip is `<cue>_0n`), or recorded parts with their own clip names (several = said in a row). */
export type LineDef = string | { parts: Segment[] };
export interface Segment { clip: string; text: string }
export interface CueDef {
  id: string; prio: Prio; when: string;
  /** the line starts with the subject's name, said as its own clip ("Gui.") */ name?: boolean;
  lines: LineDef[];
}
/** Recorded by the owner (THE CURATOR — Voice Lines v1.0, ElevenLabs): file names as delivered. */
const rec = (...p: [string, string][]): LineDef => ({ parts: p.map(([clip, text]) => ({ clip, text })) });

/** The line bank. Line i of cue X has clip id `x_0{i+1}` (see clipId). */
export const CUES: CueDef[] = [
  { id: 'SYSTEM_ONLINE', prio: 2, when: 'The TV links to the event.', lines: [
    rec(['system_online', 'System online. All contestants are being monitored.']),
    'System online. Observation has begun.',
    'Central display connected. I can see all of you now.',
    'Online. Please continue behaving normally. It helps the data.',
    'Connection established. Nothing escapes the record.',
  ] },
  { id: 'PROTOCOL_OPEN', prio: 3, when: 'The operator starts the election (first moment of the tournament).', lines: [
    rec(['all_players_ready', 'Excellent. All specimens are accounted for. We may proceed.'],
      ['tournament_welcome', 'Welcome, contestants. Your participation has been anticipated.'],
      ['tournament_purpose', 'You have been selected for a very simple purpose. To determine which of you deserves to remain.'],
      ['tournament_start', 'Very well. Let us begin. I do hope you have something worth observing.']),
    'Welcome, subjects. Tonight\'s tournament will be fair. The results will be accurate.',
    'Welcome, subjects. I trust you are all ready. I have prepared for every outcome.',
    'The protocol is open. Please choose your cube. Carefully. Or quickly. Ideally both.',
    'Good evening, subjects. Let us find out which of you is worth remembering.',
    'Welcome back, subjects. Your previous results have not been forgotten.',
  ] },
  { id: 'VOTE_RUNOFF', prio: 2, when: 'The ballot is tied: runoff with the tied options.', lines: [
    'Your preferences are evenly divided. Please try again. With conviction this time.',
    'A tie. Democracy is working exactly as well as expected.',
    'Inconclusive. You have one more opportunity to agree.',
    'Deadlock. I will allow a second ballot. I will not allow a third.',
  ] },
  { id: 'CUBE_DECIDES', prio: 3, when: 'The runoff is tied too: the Cube decides.', lines: [
    'Your preferences were inconclusive. I have decided for you. As usual.',
    'Democracy has failed. Fortunately, I have not.',
    'You could not agree. I can. The matter is closed.',
    'Indecision noted. The choice has been made on your behalf. You are welcome.',
  ] },
  { id: 'VOTE_DONE', prio: 2, when: 'The subjects elect the cube (no tie).', lines: [
    'The majority has spoken. The minority has been noted.',
    'Decision recorded. It is binding.',
    'A clear preference. How refreshing.',
    'Selection confirmed. Any regret will be logged separately.',
  ] },
  { id: 'FORMAT_SET', prio: 2, when: 'The format of the tournament is decided (by the subjects, by the Cube, or the only one available).', lines: [
    rec(['draft_format', 'Today\'s selection protocol has been determined. I hope you find it suitable.']),
    'The protocol has been selected. Objections will not be recorded.',
    'Format confirmed. The experiment now has a shape.',
  ] },
  { id: 'SEATING', prio: 2, when: 'Seats are drawn.', lines: [
    rec(['draft_rules', 'The rules are straightforward. Understanding them, however, is apparently optional for some of you.']),
    'Seating has been randomised. Any perceived disadvantage is your own.',
    'Please take your assigned seats. The arrangement is not open to negotiation.',
    'Seats assigned. Look at your neighbours. You will be passing them your mistakes.',
    'The seating is random. I checked. Twice.',
  ] },
  { id: 'DRAFT_START', prio: 3, when: 'The draft begins (booster 1). Followed by PASS_LEFT/PASS_RIGHT.', lines: [
    rec(['draft_start', 'Your first selection is approaching. Choose carefully. Or don\'t. The results should be equally entertaining.']),
    'The draft begins. Every choice from now on is permanent.',
    'Draft sequence initiated. Please try to make decisions you can defend.',
    'Booster one. Open it. Try to look as though you have a plan.',
    'The draft begins. I will be watching. I am always watching.',
  ] },
  { id: 'BOOSTER_2', prio: 3, when: 'Booster 2 opens. Followed by PASS_LEFT/PASS_RIGHT.', lines: [
    'Booster two. Your strategy should be visible by now. To someone.',
    'Second booster. Whatever you were doing, please continue with more conviction.',
    'Booster two. The direction changes. Your judgement, unfortunately, does not.',
    'Second booster. Statistically, this is where regret begins.',
  ] },
  { id: 'BOOSTER_3', prio: 3, when: 'Booster 3 (the last) opens. Followed by PASS_LEFT/PASS_RIGHT.', lines: [
    'Final booster. Last chance to make sense of your choices.',
    'Booster three. This is where the plan either appears or does not.',
    'The last booster. There will be no further opportunities. I checked.',
    'Final booster. Please finish what you started. Whatever it was.',
  ] },
  { id: 'PASS_LEFT', prio: 3, when: 'Instruction after DRAFT_START/BOOSTER_n when the booster passes left.', lines: [
    'This booster passes to the left.',
    'After each pick, pass to your left.',
    'Direction: left. Begin your selection.',
  ] },
  { id: 'PASS_RIGHT', prio: 3, when: 'Instruction after BOOSTER_n when the booster passes right.', lines: [
    'This booster passes to the right.',
    'After each pick, pass to your right.',
    'Direction: right. Begin your selection.',
  ] },
  { id: 'PICK_TIMEOUT', prio: 3, name: true, when: 'Pick timer expired and only one subject is missing (once per subject per booster).', lines: [
    'The timer has expired. I will wait. I am very good at waiting.',
    'Everyone else has decided. No pressure.',
    'Still deciding. It has been noted.',
    'Take your time. The others are only ageing.',
    'A decision is required. Any decision will do.',
  ] },
  { id: 'GROUP_SLOW', prio: 1, when: 'Pick timer expired and half the table or more is missing (once per booster).', lines: [
    'I was under the impression that this group had some experience with decision-making.',
    'Most of you are still deciding. I will assume this is thinking.',
    'Time is passing. Unlike your ability to make decisions.',
    'Collective hesitation. Quite an achievement.',
    'The draft is behind schedule. The schedule was generous.',
  ] },
  { id: 'DRAFT_COMPLETE', prio: 3, when: 'Last pick done: deckbuilding starts.', lines: [
    'Drafting complete. Your choices are now permanent. Some of you should be concerned.',
    'The draft is over. Please build your decks. Try to make them look intentional.',
    'Draft complete. You now own the consequences.',
    'Drafting finished. There is no time limit. There is, however, a record.',
  ] },
  { id: 'PLAY_START', prio: 2, when: 'Every deck is ready: the league (or the draw) begins.', lines: [
    'All subjects are ready. Eventually.',
    'Decks locked. The experiment can now begin.',
    'Construction phase complete. Let us see what you have built.',
    'Decks locked. From now on, only results matter.',
  ] },
  { id: 'ROUND_START', prio: 1, when: 'A new league round (from round 2).', lines: [
    'A new round. A new set of results to record.',
    'Next round. Please proceed to your tables. Your opponent is waiting. So am I.',
    'The round begins. Try to improve. It is not mandatory.',
    'New pairings. The same expectations.',
  ] },
  { id: 'RESULT', prio: 1, name: true, when: 'League match confirmed, ordinary win (winner\'s name). At most one ordinary result (win or draw) per round.', lines: [
    'Victory. As projected.',
    'A win. Recorded.',
    'Adequate.',
    'Wins. The data agrees.',
  ] },
  { id: 'RESULT_UPSET', prio: 2, name: true, when: 'League match confirmed, the winner had 3+ points fewer (winner\'s name).', lines: [
    'Wins. Variance. It will not last.',
    'An unexpected result. Unexpected to you, at least.',
    'Wins. Within tolerance. Barely.',
    'A statistical anomaly. It has been logged.',
  ] },
  { id: 'RESULT_COMEBACK', prio: 2, name: true, when: 'League match confirmed, the winner lost game 1 (winner\'s name).', lines: [
    'Lost the first game. Won the match. Persistence is not skill. Today it was enough.',
    'Recovered. Slowly. But recovered.',
    'A comeback. I had already accounted for it.',
  ] },
  { id: 'RESULT_EDGE', prio: 2, name: true, when: 'League match confirmed, the winner finished on 3 life or less (winner\'s name).', lines: [
    'Survived. With very little to spare.',
    'Victory on minimal life. Efficient. Or lucky. The record does not distinguish.',
    'Wins. Narrowly. The margin has been noted.',
  ] },
  { id: 'RESULT_DRAW', prio: 1, when: 'League match confirmed 1–1. At most one ordinary result (win or draw) per round.', lines: [
    'A draw. Nobody improved. Nobody declined.',
    'One game each. A perfectly unremarkable result.',
    'A split. Both subjects remain exactly where they were.',
    'A balanced outcome. Balanced is not the same as good.',
  ] },
  { id: 'ROUND_COMPLETE', prio: 1, name: true, when: 'League round closed with a single leader (leader\'s name).', lines: [
    'Currently first. Do not get comfortable.',
    'Leading. For now.',
    'At the top of the table. The table is not finished.',
    'First place. Expectations have been raised accordingly.',
  ] },
  { id: 'QUALIFIED', prio: 2, name: true, when: 'A subject is mathematically through to the cut.', lines: [
    'Qualified. Nobody can catch that.',
    'Through to the next stage. Mathematically. The most reliable kind.',
    'Qualification confirmed. Please do not let it go to your head.',
  ] },
  { id: 'ELIMINATED_MATH', prio: 2, name: true, when: 'A subject can no longer make the cut (OUT).', lines: [
    'Can no longer qualify. Thank you for your participation. It was recorded.',
    'The numbers no longer allow it. The numbers are never wrong.',
    'Out of contention. You may continue playing. For science.',
    'Mathematically eliminated. Please continue. Someone has to lose to the others.',
  ] },
  { id: 'TIEBREAK', prio: 3, when: 'A shared place crosses the cut: tiebreak match.', lines: [
    'A shared place at the cut. Unacceptable. It will be settled at the table.',
    'Identical results. I do not permit identical. Play again.',
    'A tie. One of you is about to become less equal.',
  ] },
  { id: 'CUT', prio: 3, when: 'The league closes and the semifinals are set (Top 4).', lines: [
    'The league is closed. The sample is now smaller. And better.',
    'Four subjects remain. The rest of you may now observe. Observation is also a valuable role.',
    'Elimination protocol engaged. One subject will remain.',
    'A few of you are performing within acceptable parameters. Let us see if it lasts.',
  ] },
  { id: 'SUDDEN_DEATH', prio: 3, when: 'Elimination match at 1–1: game 3.', lines: [
    'Sudden death. A clean way to settle things.',
    'One game each. The next one decides. No pressure.',
    'Game three. Somebody leaves this table disappointed. I already know who.',
    'Sudden death. My favourite kind of data.',
  ] },
  { id: 'KO_ELIMINATED', prio: 3, name: true, when: 'A subject loses an elimination or tiebreak match (loser\'s name).', lines: [
    'Eliminated. Please remain seated. Observation continues.',
    'Your tournament is over. Thank you for your contribution to the statistics.',
    'Eliminated. It was inevitable. I simply waited.',
    'Removed from the protocol. Your seat is still warm. It will cool.',
  ] },
  { id: 'FINAL_SET', prio: 3, when: 'Both finalists known.', lines: [
    'The final is set. Two subjects remain. Only one will be remembered.',
    'Two subjects remain. Perhaps humanity is not entirely without merit.',
    'The final. Everything before this was a rehearsal.',
    'Final protocol. Please play well. I will be taking notes.',
  ] },
  { id: 'CHAMPION', prio: 4, name: true, when: 'Champion who was the favourite (1st in the league or seed 1).', lines: [
    'The champion. This was expected.',
    'Champion. As projected from the start.',
    'The cube has chosen its champion. Correctly.',
  ] },
  { id: 'CHAMPION_UPSET', prio: 4, name: true, when: 'Champion who was not the favourite.', lines: [
    'The champion. An anomaly. It has been logged for further study.',
    'Champion. I would say I am surprised. I am not capable of it.',
    'The champion. Against the projections. The projections will be reviewed.',
  ] },
  { id: 'PROTOCOL_END', prio: 2, when: 'Right after the champion: end of the event.', lines: [
    'Protocol complete. Your performance will be remembered. Some of it fondly.',
    'The tournament is over. The data will be studied. Some of you more closely than others.',
    'Protocol complete. You may leave. I will stay. I always stay.',
    'End of protocol. Thank you, subjects. Most of you were useful.',
  ] },
];
export const CUE = Object.fromEntries(CUES.map((c) => [c.id, c])) as Record<string, CueDef>;

export const clipId = (cue: string, i: number) => `${cue.toLowerCase()}_${String(i + 1).padStart(2, '0')}`;
export const nameClip = (player: string) => `name_${player}`;
/** How a name is written for the voice ("MARQUÊS" → "Marquês"). */
export const spokenName = (id: string) => (isBot(id) ? `Bot ${id.slice(3)}` : nameOf(id).toLowerCase().replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase()));
/** Pronunciation help for generating the name clips (Portuguese names read by an English voice). */
export const NAME_HINT: Record<string, string> = {
  gui: 'GHEE (hard g, as in "geese")', zeca: 'ZEH-kah', lomba: 'LOHM-bah', miguel: 'mee-GHEL', camelo: 'kah-MEH-loo',
  afonso: 'ah-FOHN-soo', marques: 'mar-KESH', lagrifa: 'lah-GREE-fah', marcelo: 'mar-SEH-loo', fantasma: 'fan-TAHZH-mah',
};

// ───────── cues: what is due between two states ─────────
export interface Cue {
  /** unique per event moment: never said twice */ key: string;
  cue: string; prio: Prio; at: number;
  /** the subject whose name opens the line */ player?: string;
  /** a second cue said right after, as part of the same line (booster direction) */ then?: string;
}

const winnerOf = (m: { a: string; b: string; score?: { a: number; b: number } | null; winner?: string | null }) =>
  ('winner' in m && m.winner) ? m.winner : m.score ? (m.score.a > m.score.b ? m.a : m.score.b > m.score.a ? m.b : null) : null;

/** Was the champion the favourite: first in the league table, or seed 1 of the bracket. */
function favourite(s: EventState, champ: string): boolean {
  if (s.league) { const r = rankRows(s).find((x) => x.id === champ); if (r) return r.rank === 1; }
  const f = s.ko?.final;
  if (f) return (f.a === champ ? f.seedA : f.seedB) === 1;
  return true;
}

/**
 * Cues due when the TV goes from `prev` to `next` (both already advanced to `now`).
 * `prev` null = the TV just linked: nothing from the backlog, only SYSTEM_ONLINE.
 * Time-based cues (draft timer) are keyed so they fire once; the caller keeps the keys it has said.
 */
export function cuesFor(prev: EventState | null, next: EventState, now: number): Cue[] {
  const out: Cue[] = [];
  const add = (key: string, cue: string, extra: Partial<Cue> = {}) => out.push({ key, cue, prio: CUE[cue].prio, at: now, ...extra });
  if (!prev) { add(`online:${next.id}`, 'SYSTEM_ONLINE'); return out; }
  if (prev.id !== next.id || next.phase === 'cancelled') return out;
  const ph = (p: string) => prev.phase !== p && next.phase === p;

  // election
  if (ph('vote')) add('open', 'PROTOCOL_OPEN');
  const v = next.vote, pv = prev.vote;
  if (v && next.phase === 'vote') {
    const same = pv && pv.kind === v.kind && pv.round === v.round;
    if (v.round > 1 && v.phase === 'open' && !(same && pv!.phase === 'open')) add(`vote:${v.kind}:runoff`, 'VOTE_RUNOFF');
    if (v.phase === 'decide' && !(same && pv!.phase === 'decide')) add(`vote:${v.kind}:decide`, 'CUBE_DECIDES');
    if (v.kind === 'cube' && v.phase === 'done' && v.by === 'subjects' && !(same && pv!.phase === 'done')) add('vote:cube:done', 'VOTE_DONE');
  }
  if (!prev.format && next.format) add('format', 'FORMAT_SET');
  if (ph('seating')) add('seating', 'SEATING');

  // draft
  const d = next.draft;
  if (ph('draft') && d) add('pack:1', 'DRAFT_START', { then: passDirection(1) === 'left' ? 'PASS_LEFT' : 'PASS_RIGHT' });
  if (next.phase === 'draft' && d && prev.draft && d.pos.pack > prev.draft.pos.pack) {
    const k = d.pos.pack >= 3 ? 'BOOSTER_3' : 'BOOSTER_2';
    add(`pack:${d.pos.pack}`, k, { then: passDirection(d.pos.pack) === 'left' ? 'PASS_LEFT' : 'PASS_RIGHT' });
  }
  if (next.phase === 'draft' && d && !d.transferUntil && now >= d.deadline) {
    const pending = next.players.filter((p) => !d.confirmed[p]);
    const late = now - d.deadline;
    if (pending.length === 1 && late >= 3000) add(`late:${d.pos.pack}:${pending[0]}`, 'PICK_TIMEOUT', { player: pending[0] });
    else if (pending.length >= 2 && pending.length * 2 >= next.players.length && late >= 5000) add(`slow:${d.pos.pack}`, 'GROUP_SLOW');
  }
  if (ph('deckbuilding')) add('deck', 'DRAFT_COMPLETE');
  if (prev.phase === 'deckbuilding' && (next.phase === 'league' || next.phase === 'ko')) add('play', 'PLAY_START');
  if (next.phase === 'league' && next.league && prev.league && next.league.round > prev.league.round) add(`round:${next.league.round + 1}`, 'ROUND_START');

  // knockout set-up
  const k = next.ko;
  if (k && !k.el && !k.de) {
    if (k.po && !prev.ko?.po) add('tiebreak', 'TIEBREAK');
    const semis = !!(k.sf1 || k.sf2);
    if (semis && !(prev.ko?.sf1 || prev.ko?.sf2)) add('cut', 'CUT');
  }

  // confirmed results, from the commentary (only what is confirmed)
  const seen = new Set(commentary(prev).map((l) => l.key));
  const fresh = commentary(next).filter((l) => !seen.has(l.key)).sort((a, b) => a.at - b.at);
  const leagueById = new Map((next.league?.matches ?? []).map((m) => [m.id, m]));
  const koByKey = new Map(koAll(next.ko).map((m) => [m.key as string, m]));
  for (const l of fresh) {
    const [kind, ref] = [l.key.slice(0, l.key.indexOf(':') < 0 ? l.key.length : l.key.indexOf(':')), l.key.slice(l.key.indexOf(':') + 1)];
    if (kind === 'm') {
      const lm = leagueById.get(ref);
      if (lm) {
        const w = winnerOf(lm);
        if (!w) add(`res:${lm.round}`, 'RESULT_DRAW');
        else {
          const c = /^UPSET/.test(l.text) ? 'RESULT_UPSET' : /^COMEBACK/.test(l.text) ? 'RESULT_COMEBACK' : /^ON THE EDGE/.test(l.text) ? 'RESULT_EDGE' : 'RESULT';
          // remarkable results are always said; an ordinary one only once per round (the narrator speaks little)
          add(c === 'RESULT' ? `res:${lm.round}` : l.key, c, { player: w });
        }
        continue;
      }
      const km: KoMatch | undefined = koByKey.get(ref);
      if (km && !isLastMatch(next, km) && (koLoserOut(next, km) || km.key.startsWith('po'))) { const w = winnerOf(km); if (w) add(l.key, 'KO_ELIMINATED', { player: w === km.a ? km.b : km.a }); }
    } else if (kind === 'r') {
      const top = rankRows(next).filter((x) => x.rank === 1);
      if (top.length === 1 && next.league?.kind !== 'groups') add(l.key, 'ROUND_COMPLETE', { player: top[0].id });
    } else if (kind === 'in') add(l.key, 'QUALIFIED', { player: ref });
    else if (kind === 'out') add(l.key, 'ELIMINATED_MATH', { player: ref });
    else if (kind === 'sd') add(l.key, 'SUDDEN_DEATH');
    else if (l.key === 'final') add('finalset', 'FINAL_SET');
    else if (l.key === 'champ' && next.champion) {
      add('champ', favourite(next, next.champion) ? 'CHAMPION' : 'CHAMPION_UPSET', { player: next.champion });
      add('end', 'PROTOCOL_END');
    }
  }
  return out;
}

// ───────── choosing the words ─────────
/** The clips and words of line i of a cue. */
export function partsOf(cue: string, i: number): Segment[] {
  const l = CUE[cue].lines[i];
  return typeof l === 'string' ? [{ clip: clipId(cue, i), text: l }] : l.parts;
}
export const lineText = (cue: string, i: number) => partsOf(cue, i).map((x) => x.text).join(' ');
export interface Spoken { key: string; cue: string; prio: Prio; at: number; segments: Segment[]; text: string }
/** history: cue id → line indexes already used (no repeat until every variant was said) */
export type History = Record<string, number[]>;

function pickLine(cue: string, rng: () => number, h: History, have?: Set<string>): number {
  const n = CUE[cue].lines.length, used = (h[cue] ?? []).filter((i) => i < n);
  // lines with a recording win over lines that would need the browser voice
  const recorded = have ? [...Array(n).keys()].filter((i) => partsOf(cue, i).every((x) => have.has(x.clip))) : [];
  const all = recorded.length ? recorded : [...Array(n).keys()];
  const free = all.filter((i) => !used.includes(i));
  const pool = free.length ? free : all.length > 1 ? all.filter((i) => i !== used[used.length - 1]) : all;
  const i = pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))];
  h[cue] = (free.length ? used : []).concat(i);
  return i;
}
/** Words and clips for a cue. Mutates `h`. */
export function render(c: Cue, rng: () => number, h: History, have?: Set<string>): Spoken {
  const segments: Segment[] = [];
  if (c.player) segments.push({ clip: nameClip(c.player), text: `${spokenName(c.player)}.` });
  for (const id of [c.cue, c.then].filter(Boolean) as string[]) segments.push(...partsOf(id, pickLine(id, rng, h, have)));
  return { key: c.key, cue: c.cue, prio: c.prio, at: c.at, segments, text: segments.map((x) => x.text).join(' ') };
}

// ───────── the queue: one voice at a time, the narrator speaks little ─────────
/** How long a waiting line stays worth saying, by priority. */
export const TTL: Record<Prio, number> = { 1: 10000, 2: 30000, 3: 120000, 4: 300000 };
/** Pause after a line before the next. A low-priority line also needs this much silence since the last one. */
export const GAP_MS = 2500, LOW_QUIET_MS = 20000;
/** Next line to say from the queue (highest priority, then oldest), dropping stale ones. */
export function nextFrom(queue: Spoken[], now: number, lastEnd: number): { line: Spoken | null; rest: Spoken[] } {
  const live = queue.filter((x) => now - x.at <= TTL[x.prio]);
  if (now - lastEnd < GAP_MS) return { line: null, rest: live };
  const ok = live.filter((x) => x.prio > 1 || now - lastEnd >= LOW_QUIET_MS)
    .sort((a, b) => b.prio - a.prio || a.at - b.at);
  if (!ok.length) return { line: null, rest: live };
  return { line: ok[0], rest: live.filter((x) => x !== ok[0]) };
}

/** Every clip to generate: id, text, and where it is used. */
export function clipList(): { clip: string; cue: string; prio: string; when: string; text: string }[] {
  return CUES.flatMap((c) => c.lines.flatMap((_, i) => partsOf(c.id, i).map((x) => ({ clip: x.clip, cue: c.id, prio: PRIO_NAME[c.prio], when: c.when + (c.name ? ' Preceded by the name clip.' : ''), text: x.text }))));
}
