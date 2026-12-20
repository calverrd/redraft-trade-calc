# Cheat Sheet tab (Dec 19)

**Owner's ask:** a page like FantasyPros' cheat sheet that lists all players and whether they're available, for every
position, with a toggle between rest-of-season and weekly rankings.

**What it shows** (`#cheatsheet`, Weekly section of the bottom bar):
* Six columns: QB, RB, WR, TE, K, DST (one at a time with the position buttons; stacked on a phone).
* *Rest of season*: projected points in the synced league's scoring summed over the fantasy weeks left (the same
  `buildProjections` the Trade Chart and League page use), so byes and injuries count against a player; the first
  remaining bye week is shown. *Weekly*: one week's projection (week picker, default next week); players with no game
  that week aren't listed.
* Each row: rank, name, NFL team, points, and a mark: ✓ your team (blue), + available (green), nothing for another
  team (its name on hover). *vs.* compares with one team instead of free agents (its players get the +; free agents
  then show "FA"). *Hide others* leaves only yours and the compared group; ranks keep counting everyone.
* No league synced: default scoring, no marks, and a note to sync.
* K and DST: the Schedule Edge projection in season when it's there, else points per start in this league.

**Code:** `engines/cheatsheet.js` (`cheatSheet`, `CHEAT_POS`, `CHEAT_DEPTH`), `views/cheatsheet.js`, the tab in
`app.js` / `index.html`. Hand-set: `CHEAT_DEPTH` QB 40, RB 80, WR 100, TE 40, K 32, DST 32 (about two starters a team at
the deep positions in a 12-team league; judgement).

**Not included (no data for it yet):** injury tags (Q / O) and player photos.

**Tests:** `check_phase2.mjs` +12 (every position, ranking order and no NaN, ROS = sum of the weeks left, statuses
match rosters and IR, weekly = that week's projection, out-of-range week falls back, compare / hide rules, ranks kept
when hiding, no team picked); `check_shell.mjs` +9 a width (all six columns, the three marks, available players on no
roster or IR, Weekly with its week picker, Hide others, compare, one position at a time, no NaN, no sideways scroll).

## Gemini's review (Dec 19): four fixes made

* No league synced: nobody is marked (status `none`: no tint, no +, no tooltip); *Hide others* does nothing.
* Bye = a remaining week the player's NFL team has no game (no projected player on the team scores); a week he alone is
  out (injured, suspended) is no longer called a bye.
* Phone: the two team pickers are capped at the screen width; position buttons are narrower on phones.
* The week picker shows the week actually ranked; a one-week season left reads "week 17", not "weeks 17-17".
Tests: `check_phase2.mjs` +2 (unsynced, byes vs. injuries), `check_shell.mjs` +1 a width (unsynced page has no marks).
Not done (owner's call): injury tags from `data/depth.json` (Out / Doubtful / IR / PUP / NFI / Sus), which is built daily.

## Owner's findings after the push (Dec 19) and fixes

1. **Rest of season and Weekly ranked the same.** Every week was the ROS model's flat per-game rate, so the order only
   changed with byes. Now next week uses the weekly matchup model (`data/proj.json`, the Stats page's projection:
   usage, Vegas line, opponent, teammates out; backtest miss 4.81 PPR points a player-week on 2026 Weeks 1-12), rescaled
   to league scoring by the player's ROS stat line (league points / PPR points per game; 6-point passing TD values for
   QBs when the league uses them). Later weeks stay on the season rate. A matchup factor for those weeks (opponent
   points allowed) was tested, 2021-2025 held out by season: small gains for RB (better in 5 of 5 seasons) and TE (4 of
   5), none for QB / WR; not added yet.
2. **An Out QB (Drake Maye) was a streamer, and the weeks started one late.** Mid-week the ROS build counted the week's
   Thursday / Saturday games as "through Week 15" and projected from Week 16. `build_ros.py` now projects from the last
   week whose games are all final, each team's remaining games are the unplayed ones, and `byes` lists weeks with no
   game on a team's schedule (so a game already played isn't a bye). Injury tags (`data/depth.json`): Out / IR / PUP /
   NFI / suspended = 0 next week; Doubtful = a quarter (judgement); shown as O / IR / D badges on the Cheat Sheet.
3. **A new starter projected for 2 points (Anthony Richardson, 0.16 chance of playing).** The availability model reads
   past snaps. A healthy QB1 on the depth chart (`data/depth-chart.json`) now plays at least 90% of the later weeks
   (judgement), and next week comes from the matchup model (15.8 points for him).

Tests: `check_phase2.mjs` +8 (matchup model rescaled, QB 6-point TDs, late outs, Doubtful, QB1 floor, Out = 0 next
week only, a file for another week ignored, ROS = sum of the weeks). The data file `projections_ros.json` was rebuilt
locally with the new week logic (as of Week 14, Week 15 games left for 28 teams).

### Gemini's review of the weekly fixes (Dec 19): four fixes made
* Week 1 mid-week: with no week final yet, projections start at Week 1 (was: skipped to Week 2).
* A starter Out for one week stays QB1, so his backup doesn't get the 90% floor; only IR / PUP / NFI / suspended pass
  the job on.
* The Weekly note says Out = 0 / Doubtful = a quarter only for next week (the only week it applies).
* A matchup projection for a player with no ROS stat line is used as is (was dropped to 0).
Tests: `check_phase2.mjs` +3.
