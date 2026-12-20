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
