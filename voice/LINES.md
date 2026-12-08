# THE CUBE — lines to generate

Generated from `src/shared/narrator.ts` (`npm run voice:lines`). 143 clips. Save each as `public/voice/<file>`; the TV uses a clip only when every clip of a line exists, otherwise it falls back to the browser voice.

## SYSTEM_ONLINE · NORMAL
The TV links to the event.

- `system_online_01.mp3` — [object Object]
- `system_online_02.mp3` — System online. Observation has begun.
- `system_online_03.mp3` — Central display connected. I can see all of you now.
- `system_online_04.mp3` — Online. Please continue behaving normally. It helps the data.
- `system_online_05.mp3` — Connection established. Nothing escapes the record.

## PROTOCOL_OPEN · HIGH
The operator starts the election (first moment of the tournament).

- `protocol_open_01.mp3` — [object Object]
- `protocol_open_02.mp3` — Welcome, subjects. Tonight's tournament will be fair. The results will be accurate.
- `protocol_open_03.mp3` — Welcome, subjects. I trust you are all ready. I have prepared for every outcome.
- `protocol_open_04.mp3` — The protocol is open. Please choose your cube. Carefully. Or quickly. Ideally both.
- `protocol_open_05.mp3` — Good evening, subjects. Let us find out which of you is worth remembering.
- `protocol_open_06.mp3` — Welcome back, subjects. Your previous results have not been forgotten.

## VOTE_RUNOFF · NORMAL
The ballot is tied: runoff with the tied options.

- `vote_runoff_01.mp3` — Your preferences are evenly divided. Please try again. With conviction this time.
- `vote_runoff_02.mp3` — A tie. Democracy is working exactly as well as expected.
- `vote_runoff_03.mp3` — Inconclusive. You have one more opportunity to agree.
- `vote_runoff_04.mp3` — Deadlock. I will allow a second ballot. I will not allow a third.

## CUBE_DECIDES · HIGH
The runoff is tied too: the Cube decides.

- `cube_decides_01.mp3` — Your preferences were inconclusive. I have decided for you. As usual.
- `cube_decides_02.mp3` — Democracy has failed. Fortunately, I have not.
- `cube_decides_03.mp3` — You could not agree. I can. The matter is closed.
- `cube_decides_04.mp3` — Indecision noted. The choice has been made on your behalf. You are welcome.

## VOTE_DONE · NORMAL
The subjects elect the cube (no tie).

- `vote_done_01.mp3` — The majority has spoken. The minority has been noted.
- `vote_done_02.mp3` — Decision recorded. It is binding.
- `vote_done_03.mp3` — A clear preference. How refreshing.
- `vote_done_04.mp3` — Selection confirmed. Any regret will be logged separately.

## FORMAT_SET · NORMAL
The format of the tournament is decided (by the subjects, by the Cube, or the only one available).

- `format_set_01.mp3` — [object Object]
- `format_set_02.mp3` — The protocol has been selected. Objections will not be recorded.
- `format_set_03.mp3` — Format confirmed. The experiment now has a shape.

## SEATING · NORMAL
Seats are drawn.

- `seating_01.mp3` — [object Object]
- `seating_02.mp3` — Seating has been randomised. Any perceived disadvantage is your own.
- `seating_03.mp3` — Please take your assigned seats. The arrangement is not open to negotiation.
- `seating_04.mp3` — Seats assigned. Look at your neighbours. You will be passing them your mistakes.
- `seating_05.mp3` — The seating is random. I checked. Twice.

## DRAFT_START · HIGH
The draft begins (booster 1). Followed by PASS_LEFT/PASS_RIGHT.

- `draft_start_01.mp3` — [object Object]
- `draft_start_02.mp3` — The draft begins. Every choice from now on is permanent.
- `draft_start_03.mp3` — Draft sequence initiated. Please try to make decisions you can defend.
- `draft_start_04.mp3` — Booster one. Open it. Try to look as though you have a plan.
- `draft_start_05.mp3` — The draft begins. I will be watching. I am always watching.

## BOOSTER_2 · HIGH
Booster 2 opens. Followed by PASS_LEFT/PASS_RIGHT.

- `booster_2_01.mp3` — Booster two. Your strategy should be visible by now. To someone.
- `booster_2_02.mp3` — Second booster. Whatever you were doing, please continue with more conviction.
- `booster_2_03.mp3` — Booster two. The direction changes. Your judgement, unfortunately, does not.
- `booster_2_04.mp3` — Second booster. Statistically, this is where regret begins.

## BOOSTER_3 · HIGH
Booster 3 (the last) opens. Followed by PASS_LEFT/PASS_RIGHT.

- `booster_3_01.mp3` — Final booster. Last chance to make sense of your choices.
- `booster_3_02.mp3` — Booster three. This is where the plan either appears or does not.
- `booster_3_03.mp3` — The last booster. There will be no further opportunities. I checked.
- `booster_3_04.mp3` — Final booster. Please finish what you started. Whatever it was.

## PASS_LEFT · HIGH
Instruction after DRAFT_START/BOOSTER_n when the booster passes left.

- `pass_left_01.mp3` — This booster passes to the left.
- `pass_left_02.mp3` — After each pick, pass to your left.
- `pass_left_03.mp3` — Direction: left. Begin your selection.

## PASS_RIGHT · HIGH
Instruction after BOOSTER_n when the booster passes right.

- `pass_right_01.mp3` — This booster passes to the right.
- `pass_right_02.mp3` — After each pick, pass to your right.
- `pass_right_03.mp3` — Direction: right. Begin your selection.

## PICK_TIMEOUT · HIGH
Pick timer expired and only one subject is missing (once per subject per booster). Preceded by the name clip.

- `pick_timeout_01.mp3` — The timer has expired. I will wait. I am very good at waiting.
- `pick_timeout_02.mp3` — Everyone else has decided. No pressure.
- `pick_timeout_03.mp3` — Still deciding. It has been noted.
- `pick_timeout_04.mp3` — Take your time. The others are only ageing.
- `pick_timeout_05.mp3` — A decision is required. Any decision will do.

## GROUP_SLOW · LOW
Pick timer expired and half the table or more is missing (once per booster).

- `group_slow_01.mp3` — I was under the impression that this group had some experience with decision-making.
- `group_slow_02.mp3` — Most of you are still deciding. I will assume this is thinking.
- `group_slow_03.mp3` — Time is passing. Unlike your ability to make decisions.
- `group_slow_04.mp3` — Collective hesitation. Quite an achievement.
- `group_slow_05.mp3` — The draft is behind schedule. The schedule was generous.

## DRAFT_COMPLETE · HIGH
Last pick done: deckbuilding starts.

- `draft_complete_01.mp3` — Drafting complete. Your choices are now permanent. Some of you should be concerned.
- `draft_complete_02.mp3` — The draft is over. Please build your decks. Try to make them look intentional.
- `draft_complete_03.mp3` — Draft complete. You now own the consequences.
- `draft_complete_04.mp3` — Drafting finished. There is no time limit. There is, however, a record.

## PLAY_START · NORMAL
Every deck is ready: the league (or the draw) begins.

- `play_start_01.mp3` — All subjects are ready. Eventually.
- `play_start_02.mp3` — Decks locked. The experiment can now begin.
- `play_start_03.mp3` — Construction phase complete. Let us see what you have built.
- `play_start_04.mp3` — Decks locked. From now on, only results matter.

## ROUND_START · LOW
A new league round (from round 2).

- `round_start_01.mp3` — A new round. A new set of results to record.
- `round_start_02.mp3` — Next round. Please proceed to your tables. Your opponent is waiting. So am I.
- `round_start_03.mp3` — The round begins. Try to improve. It is not mandatory.
- `round_start_04.mp3` — New pairings. The same expectations.

## RESULT · LOW
League match confirmed, ordinary win (winner's name). At most one ordinary result (win or draw) per round. Preceded by the name clip.

- `result_01.mp3` — Victory. As projected.
- `result_02.mp3` — A win. Recorded.
- `result_03.mp3` — Adequate.
- `result_04.mp3` — Wins. The data agrees.

## RESULT_UPSET · NORMAL
League match confirmed, the winner had 3+ points fewer (winner's name). Preceded by the name clip.

- `result_upset_01.mp3` — Wins. Variance. It will not last.
- `result_upset_02.mp3` — An unexpected result. Unexpected to you, at least.
- `result_upset_03.mp3` — Wins. Within tolerance. Barely.
- `result_upset_04.mp3` — A statistical anomaly. It has been logged.

## RESULT_COMEBACK · NORMAL
League match confirmed, the winner lost game 1 (winner's name). Preceded by the name clip.

- `result_comeback_01.mp3` — Lost the first game. Won the match. Persistence is not skill. Today it was enough.
- `result_comeback_02.mp3` — Recovered. Slowly. But recovered.
- `result_comeback_03.mp3` — A comeback. I had already accounted for it.

## RESULT_EDGE · NORMAL
League match confirmed, the winner finished on 3 life or less (winner's name). Preceded by the name clip.

- `result_edge_01.mp3` — Survived. With very little to spare.
- `result_edge_02.mp3` — Victory on minimal life. Efficient. Or lucky. The record does not distinguish.
- `result_edge_03.mp3` — Wins. Narrowly. The margin has been noted.

## RESULT_DRAW · LOW
League match confirmed 1–1. At most one ordinary result (win or draw) per round.

- `result_draw_01.mp3` — A draw. Nobody improved. Nobody declined.
- `result_draw_02.mp3` — One game each. A perfectly unremarkable result.
- `result_draw_03.mp3` — A split. Both subjects remain exactly where they were.
- `result_draw_04.mp3` — A balanced outcome. Balanced is not the same as good.

## ROUND_COMPLETE · LOW
League round closed with a single leader (leader's name). Preceded by the name clip.

- `round_complete_01.mp3` — Currently first. Do not get comfortable.
- `round_complete_02.mp3` — Leading. For now.
- `round_complete_03.mp3` — At the top of the table. The table is not finished.
- `round_complete_04.mp3` — First place. Expectations have been raised accordingly.

## QUALIFIED · NORMAL
A subject is mathematically through to the cut. Preceded by the name clip.

- `qualified_01.mp3` — Qualified. Nobody can catch that.
- `qualified_02.mp3` — Through to the next stage. Mathematically. The most reliable kind.
- `qualified_03.mp3` — Qualification confirmed. Please do not let it go to your head.

## ELIMINATED_MATH · NORMAL
A subject can no longer make the cut (OUT). Preceded by the name clip.

- `eliminated_math_01.mp3` — Can no longer qualify. Thank you for your participation. It was recorded.
- `eliminated_math_02.mp3` — The numbers no longer allow it. The numbers are never wrong.
- `eliminated_math_03.mp3` — Out of contention. You may continue playing. For science.
- `eliminated_math_04.mp3` — Mathematically eliminated. Please continue. Someone has to lose to the others.

## TIEBREAK · HIGH
A shared place crosses the cut: tiebreak match.

- `tiebreak_01.mp3` — A shared place at the cut. Unacceptable. It will be settled at the table.
- `tiebreak_02.mp3` — Identical results. I do not permit identical. Play again.
- `tiebreak_03.mp3` — A tie. One of you is about to become less equal.

## CUT · HIGH
The league closes and the semifinals are set (Top 4).

- `cut_01.mp3` — The league is closed. The sample is now smaller. And better.
- `cut_02.mp3` — Four subjects remain. The rest of you may now observe. Observation is also a valuable role.
- `cut_03.mp3` — Elimination protocol engaged. One subject will remain.
- `cut_04.mp3` — A few of you are performing within acceptable parameters. Let us see if it lasts.

## SUDDEN_DEATH · HIGH
Elimination match at 1–1: game 3.

- `sudden_death_01.mp3` — Sudden death. A clean way to settle things.
- `sudden_death_02.mp3` — One game each. The next one decides. No pressure.
- `sudden_death_03.mp3` — Game three. Somebody leaves this table disappointed. I already know who.
- `sudden_death_04.mp3` — Sudden death. My favourite kind of data.

## KO_ELIMINATED · HIGH
A subject loses an elimination or tiebreak match (loser's name). Preceded by the name clip.

- `ko_eliminated_01.mp3` — Eliminated. Please remain seated. Observation continues.
- `ko_eliminated_02.mp3` — Your tournament is over. Thank you for your contribution to the statistics.
- `ko_eliminated_03.mp3` — Eliminated. It was inevitable. I simply waited.
- `ko_eliminated_04.mp3` — Removed from the protocol. Your seat is still warm. It will cool.

## FINAL_SET · HIGH
Both finalists known.

- `final_set_01.mp3` — The final is set. Two subjects remain. Only one will be remembered.
- `final_set_02.mp3` — Two subjects remain. Perhaps humanity is not entirely without merit.
- `final_set_03.mp3` — The final. Everything before this was a rehearsal.
- `final_set_04.mp3` — Final protocol. Please play well. I will be taking notes.

## CHAMPION · MAX
Champion who was the favourite (1st in the league or seed 1). Preceded by the name clip.

- `champion_01.mp3` — The champion. This was expected.
- `champion_02.mp3` — Champion. As projected from the start.
- `champion_03.mp3` — The cube has chosen its champion. Correctly.

## CHAMPION_UPSET · MAX
Champion who was not the favourite. Preceded by the name clip.

- `champion_upset_01.mp3` — The champion. An anomaly. It has been logged for further study.
- `champion_upset_02.mp3` — Champion. I would say I am surprised. I am not capable of it.
- `champion_upset_03.mp3` — The champion. Against the projections. The projections will be reviewed.

## PROTOCOL_END · NORMAL
Right after the champion: end of the event.

- `protocol_end_01.mp3` — Protocol complete. Your performance will be remembered. Some of it fondly.
- `protocol_end_02.mp3` — The tournament is over. The data will be studied. Some of you more closely than others.
- `protocol_end_03.mp3` — Protocol complete. You may leave. I will stay. I always stay.
- `protocol_end_04.mp3` — End of protocol. Thank you, subjects. Most of you were useful.

## NAMES
One clip per subject, said before lines that name them.

- `name_gui.mp3` — Gui. (GHEE (hard g, as in "geese"))
- `name_zeca.mp3` — Zeca. (ZEH-kah)
- `name_lomba.mp3` — Lomba. (LOHM-bah)
- `name_miguel.mp3` — Miguel. (mee-GHEL)
- `name_camelo.mp3` — Camelo. (kah-MEH-loo)
- `name_afonso.mp3` — Afonso. (ah-FOHN-soo)
- `name_marques.mp3` — Marquês. (mar-KESH)
- `name_lagrifa.mp3` — Lagrifa. (lah-GREE-fah)
- `name_marcelo.mp3` — Marcelo. (mar-SEH-loo)
- `name_fantasma.mp3` — Fantasma. (fan-TAHZH-mah)
