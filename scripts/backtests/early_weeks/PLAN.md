# J124: a rest-of-season number after Weeks 1, 2 and 3

Filed Dec 31, 2026 with its code, before the run. Owner's standing request: keep looking for edges. January list item 4.

**What the pages do.** The rest-of-season build starts in Week 4 (`scripts/proj/build_ros.py` `MIN_WEEK`), because its model was only ever graded from there. After Weeks 1 to 3 the Cheat Sheet, Waivers and the lineups have no numbers, in the
weeks with the most waiver claims (22% of a season's won claims, `faab_bids`).

**What is known.** Two earlier tests, in other chats, disagreed. "Upgrade tests" (Dec 24, the owner's file): the experts' lists alone missed by 3.35, points so far by 4.06, the draft price by 3.65, and in 2026 the gain was there (3.25 against
3.72). The night work's version (`early_ros.py`, taken out) found nothing gained on season averages after Weeks 1 to 3 of 2026. Neither used the site's own model at those weeks, and neither set this pass rule. So this is a second look at a
question whose answer looked good once; the new part is what would really be built.

## The question

Is the site's own way of making the number, run after Weeks 1, 2 and 3, closer to what players then score than the two things a manager already has: points a game so far, and where he was drafted in August?

## Data

- Seasons 2011 to 2026 (nflverse weekly stats, ffopportunity's expected stats; 2010 is read only as 2011's season before). 2026 is graded through Week 15, the others through Week 17. 2026's Weeks 16 to 18 are not read.
- August places: the Pre-Season model's own table (2012 on). Injury status: the coming week's report and roster status, from 2016 (before it the roster file's status is the season's end). Experts' rest-of-season lists: the first one after the
  week's games, 2021 on; in 2024 only after Week 3.
- A row is a player with a game played, a season and a cutoff week (1, 2, 3). Graded: the top 30 quarterbacks, 60 backs, 72 receivers and 30 tight ends by points a game so far, together with the same numbers by August place.
- A player drafted early with no game yet has no row, as on the site from Week 4: 2 to 7 of the first ten rounds' 120 a season since 2020 (`--count`).

## What is compared (PPR points for every game his team still plays; a missed game counts 0)

1. **Points a game so far**, pulled to the average as the lab always did (`baseline_std`).
2. **His August place**: what that place at his position went on to give after such a week.
3. **Our model alone**: `ros_lab.py` trained on Weeks 1 to 3, with run 3's cap and combining.
4. **Model + August place**: run 4's last step (`ros_blend.py`) with his August place where the experts' place would be, and his injury status. For Tuesday to Thursday, and whenever the experts' list is missing.
5. **Model + experts' places**: the live build's last step as it is.

Everything a season is graded on was fit on earlier seasons only. Form 3 starts in 2014, form 4 is graded 2018 to 2026 (nine seasons), form 5 2022 to 2026 (five).

## The pass rule

- **Form 4 passes** if its average miss is at least 0.10 points a game lower than form 1's and than form 2's, the 98.75% ranges (four comparisons; 10,000 draws of player-seasons) stay below 0, and it is lower in at least 7 of 9 seasons against each.
- **Form 5 passes** by the same rule with at least 4 of 5 seasons. It is used, once the week's list is in, if it also misses by less than form 4 on the same rows in at least 3 of 5 seasons; else form 4 serves all week.
- **A position** where the winner's miss isn't lower than both form 1's and form 2's stays without numbers until Week 4.
- **What follows.** Passed: `build_ros.py` starts after Week 1 with these weights (its own set, the Week 4 ones stay as they are), held with the rest until after Week 18, live by September 2027. Trade values stay on the market alone until Week 4:
  that isn't tested here. Not passed: the pages go on saying when projections start.
- One run. No other weeks, forms or pools on these seasons afterwards.

Hand-set: the 0.10 points (judgement: less than that nobody would see in a lineup), the pools (the lab's), 10,000 draws, three seasons before the first call.

## Where I'd look hardest for my own error

- The experts' lists cover five seasons, one of them only after Week 3. A range by player-seasons doesn't know that whole seasons differ; the count of seasons is there for that.
- After Week 1 a player has one game: points so far is a poor opponent then, so his August place is the one that matters.
- August places before 2020 come from another list than those after; both are preseason consensus.
- 2026 is graded two weeks shorter than the others.

Run: `python3 lab.py DATA_DIR STATUS_DIR FP_DIR ROWS.pkl --selftest`, then `--count`, then once without.

## Result (Dec 31, 2026, one run; `out/run.txt`): both pass

Average miss in PPR points for every game his team still plays:

| | Points a game so far | August place | Our model alone | Model + August place | Model + experts' places |
| --- | --- | --- | --- | --- | --- |
| 2018 to 2026 (nine seasons, 2,387 player-seasons) | 4.06 | 3.50 | 3.53 | **3.26** | |
| 2022 to 2026 (five seasons, 1,298 player-seasons) | 4.09 | 3.53 | 3.49 | 3.24 | **3.15** |

**"Points a game so far" isn't the plain average** (Fable, Dec 31): it is pulled toward the average by a game at RB, WR and TE and then cut by the share of games all players play (0.68 to 0.77), which is too much for these men: 7.44 on average against the
8.88 they scored. So 4.06 is a weak rival. The fair one is the August place, 3.50 (0.33 low, ours 0.34). And of the 0.24 gained on it, 0.08 comes from men on injured reserve.

- *Model + August place* against points so far: -0.80 [98.75% -0.94, -0.66]; against his August place: -0.24 [-0.32, -0.15]. Lower in nine of nine seasons both times, at every position, and after each of the three weeks.
- *Model + experts' places*: -0.94 [-1.13, -0.75] and -0.38 [-0.51, -0.24], five of five. Against the August place on the same rows -0.09, five of five: it takes over once the week's list is in.
- No position is left out. In half PPR and with 1.5 a tight end catch and 6 a passing touchdown the order is the same.
- **The two earlier tests, explained in part.** Against points so far the gain is large in every season, 2026 included, so the night work's "nothing gained" isn't seen here. After Week 1 his August place alone (3.38) beats our model alone (3.58):
  a version without the draft price would have looked weak.

**Said plainly:** the August version is meant for Tuesday to Thursday too, but it was graded with the coming week's final injury report, which isn't out by then. Expect a little less on those days (from Week 4 on, a week-old status cost 0.16 to
0.29, ranks included). And a player with no game yet still gets no number.

## The Tuesday number (filed Dec 31, 2026, before it was run; a check of the build, not a second look for a form)

The build (`scripts/proj/build_ros.py`, "early") makes the August version every morning, also from Tuesday to Thursday, when most waivers run. Injury tags are then about the game just played, so it uses only the long-absence lists and leaves "Out",
"Doubtful" and "Questionable" off until they turn over on Thursday. The run above had the coming week's report. `tuesday.py` grades exactly what the build shows on a Tuesday: the same weights, rows and seasons, with the week's own reserve list as the
only tag.

- **Rule:** if its average miss over the nine seasons is lower than points so far's and than the August place's, the numbers show every day. If not, they wait for Thursday each week.
- Nothing else is chosen from it: no weights, tags, days or pools. One run.

**Result (Dec 31, 2026, one run; `out/tuesday.txt`): it shows every day.** As known on a Tuesday the miss is 3.30 (4.06 points so far, 3.50 August place, 3.26 with the coming week's report): -0.77 [95% -0.88, -0.65] and -0.20 [-0.26, -0.14], lower in nine of
nine seasons both times and after each of the three weeks.

## What was built (Dec 31, 2026; held until after Week 18, live by September 2027)

- `scripts/proj/build_ros.py` starts the morning after Week 1 is over. Until a game of Week 4 is played it trains `ros_lab.py` on Weeks 1 to 3 of 2011 on, uses the weights `weights.py` fits on every season (`ros_coefficients.json`, "early_weeks"),
  and marks the file `early`. A team's players get the experts' version once the list is newer than its last game and the tags have turned over (Friday or so), the August version until then. No August board, or a short one: no numbers, as before.
- `replay.py` runs that build as of eight mornings of 2026 and holds it to `lab.py`'s own numbers for the week: 0.16 to 0.32 points apart (r 0.97 or more; the weights here have seen 2026, the lab's haven't, and Tuesday's tags are fewer).
  From Week 4 on the build writes the same file as before this change, to the byte but for the time (checked on 2026 after Week 15).
- **The pages** show lineups, the Cheat Sheet, bids and streamers in Weeks 2 to 4. Trade values stay the market's alone, and the calc shows no record, no finder and no playoff odds for a trade: those were tested on later weeks with values that count
  the projections. The playoff odds stay as they were. Next week's own number doesn't move the weeks after it (`laterRate`) nor do matchups: that step was fit from Week 4 on, and the numbers here were graded without it.
- The Waivers bid rule (4% a point) is gone since J126: the page shows what other leagues paid for the position that week, and Weeks 1 to 3 have rows of their own there.
- **After Fable's check (Dec 31):** the build's early choices are functions of their own with tests (`season_part`, `information`, `early_signs`; four faults Fable planted in them got past the old tests); tags are as old as the files they come from, not as today; with no market file there are no trade values before Week 4.
