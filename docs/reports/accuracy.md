# Change report: accuracy audit (Dec 21, 2026)

Status: reviewed by Gemini Dec 21 (confirmed with fixes, applied below); **not pushed** (waiting for the owner's OK).

The owner asked for a review of all the work so far and for ways to make the site more predictive. Everything that feeds
a number on the site was reread, the live projections were graded against Week 15, and each idea was backtested on past
seasons before it was built. "Miss" = average error in PPR points; lower is better.

## What was wrong

| # | Problem | Effect | Fix |
| --- | --- | --- | --- |
| 1 | Next week used our matchup model alone. It was built and graded as a blend with Sleeper's projection; only the Stats page blended it | Cheat Sheet, Waivers, League lineups, trade values: miss 4.81 instead of 4.65 (2026 Weeks 1-12) | `data/sleeper_week.json` + the blend in `engines/vorp.js`, in the league's own scoring |
| 2 | From Thursday night to Monday the rest-of-season build treated every team that hadn't played yet as if its players had missed a game | Starters' chance of playing fell from 0.68 to 0.56 every weekend (KC and NE players still marked down today) | `team_clock()` in `build_ros.py`: each team has its own cutoff |
| 3 | On Monday, Sunday's "Out" tags zeroed players for the following week | 18 fantasy-relevant players today, e.g. Trevor Lawrence 0 where Sleeper has 21.9 | A tag counts from the Thursday after his team's last game (Wednesday brings the first practice reports); until then the projection decides, and he's marked DNP |
| 4 | This morning's build ran while nflverse was replacing its play-by-play file, got "not found", and went on | Every defense projection gone (Cheat Sheet, Waivers, Schedule Edge) and the Weekly Report's play-by-play sections; the run showed green | Waits for the file (4 more tries, 90 s apart); carries over the last defense stats; `build_kdst.py` needs kickers **and** defenses |
| 5 | `build_kdst.py` needed 28 teams | A week with six teams on a bye (26 playing) would have failed | 90% of the week's schedule, at least 24 |
| 6 | The 2026 holdout graded an unplayed Week 15 as zeros | TE wrongly marked "provisional" | Regraded on complete weeks; label removed |
| 7 | On Sunday night and Monday "next week" was the old week, with one game left | Weekly views listed two teams | The site moves on once under half of the week's teams are still to play |

## What the backtests changed

**Rest-of-season projections** (`scripts/backtests/ros_lab/run4.py`, `RESULTS_run4.md`). Our model had only been compared
with season averages. FantasyPros' rest-of-season consensus beats it at every position; blending in the consensus rank and
injury status beats our model at every position. (Dec 23, audit: this said "beats both". Against the consensus alone, turned
into points by a curve on the rank, the blend is level at QB, RB and WR, and better at TE: rank order +0.040 [+0.024, +0.056],
5 of 5 seasons. So for three positions this number is the experts' ranks as a stat line.) Walk-forward, 2021-2025:

| Miss per game | Season average | Our model (live now) | New, fresh ranks (Fri-Mon) | New, week-old ranks (Tue-Thu) |
| --- | --- | --- | --- | --- |
| QB | 6.46 | 5.26 | **4.63** | 4.92 |
| RB | 4.39 | 3.92 | **3.43** | 3.60 |
| WR | 4.29 | 3.89 | **3.41** | 3.62 |
| TE | 3.70 | 3.35 | **3.01** | 3.17 |

Fresh ranks: better in 5 of 5 seasons at every position and in PPR, half PPR and TE-premium scoring. Week-old ranks: 5 of
5 at QB and RB, 4 of 5 at WR and TE. **2026, looked at once after the design was set:** 4.06 -> 3.58 (3.80 with old ranks).
QB, RB and WR improve; TE is level with fresh ranks (2.62) and slightly worse with old ones (2.73). Without the consensus
file the build falls back to injury status alone (2026: 3.79).

**Buy & Sell** had never been backtested. Old FantasyCalc values don't exist, so FantasyPros' rest-of-season rank stood in
for the market. Signal = rank correlation with points above what a player's market rank usually scores, 2021-2025:

| Read | Signal | Seasons above zero |
| --- | --- | --- |
| Role Forecast | 0.103 | 5 of 5 |
| Expected points per game | 0.016 | 3 of 5 |
| Touchdown luck | 0.008 | 2 of 5 |
| Points under / over expected | -0.029 | 1 of 5 |
| Live score (ROS + Role Forecast + expected points) | 0.074 | 5 of 5 |
| **New score (new ROS + Role Forecast)** | **0.110** | 5 of 5 |

The strongest 15% of buys beat their market rank by 0.9 points a game (58% did); the strongest sells fell short by 0.5 (42%
beat it). A small edge, and the page now says so. Expected points and touchdown flags stay as context.

**Playoff odds** treated each team's average as exact. Pulling averages toward the league's by 4 games, and allowing for
their uncertainty, predicted 390 real matchups of the owner's Sleeper league better (log loss 0.668 -> 0.657; best from
2 to 6). One league, so 4 is a sensible value rather than a precise one.

**Injury rules.** Doubtful players played 1% of the time (139 reports), so they get 0, not a quarter. "A healthy starting QB
plays 90%" made projections worse at every level tried (they play 80%; the new model says 79%), so it's gone. When Sleeper
has a player under a point, its number stands: 99 such players averaged 0.1 on Sunday, where our model said 4.4.

**Trade values:** the 50 / 50 market and points split was hand-set. It's now tested and kept (flat from 25% to 75%).

**Pre-Season tab:** no change. Its backtest left out one season at a time, which also trains on later seasons. Trained only on
earlier ones: rankings nudge +0.086 (4 of 5 seasons above zero, 2024 slightly below), Avoids +0.160 (5 of 5). Expert
disagreement still predicts busts once the rank level is taken out of it (7 of 7 seasons).

**Tested, not used:** FantasyPros' weekly ranks on top of Sleeper (5.54 -> 5.50, under 1%).

## Week 15, replayed

Sunday morning's data through the live code and the new code, 159 fantasy-relevant players in Sunday's games: miss 5.95 ->
5.10; close start / sit calls right 59% -> 65%. **Part of that is late news:** Sleeper's Week 15 numbers could only be had
in their final form. Among the 144 who played and Sleeper expected to: 5.69 -> 5.56. One week proves little; the
backtests above are the evidence.

## Hand-set numbers

| Number | Where | Why |
| --- | --- | --- |
| Tags turn over on the Thursday (UTC) after a week's games | `vorp.js` tagsFreshFrom, `build_ros.py` tags_fresh_from | The first practice reports of a new week come out Wednesday afternoon; the daily build runs before that, so its first tags about the next game are Thursday's |
| Sleeper under 1 point = believe it | `vorp.js` SLEEPER_MIN | See above; 1 point separates "not playing" from a bench role |
| Move on when under half the teams are left | `vorp.js` | Judgement: after Sunday's games the next decision is the next week |
| Unranked = 150; scale limits 0.25-4; availability 0.01-1 | `ros_blend.py` | Guards for fringe players |
| Consensus at most 10 days old; page minimums 20 / 40 / 50 / 20 | `build_ros.py` | The file changes on Fridays: a week plus 3 days; half of a normal page or less = broken |
| Sleeper week needs 200 players | `build_sleeper_week.py` | A normal week has 400+ |
| 4 tries, 90 s apart; 24 teams / 90% | `build_stats.py`, `build_kdst.py` | Longer than an upload; allows two or three gaps |
| Pull of 4 games | `leagueMath.js` | Fit, above |

## Good to know

- FantasyPros' ranks are used inside our projection, not shown; the page notes credit them (via DynastyProcess).
- `week-refresh.yml` (new) refreshes Sleeper's weekly numbers before the Thursday, Sunday and Monday kickoffs.
- On Mondays and Tuesday mornings next week is Sleeper alone until our matchup model builds for it; the page says which.
- A player on IR whom Sleeper projects to return next week keeps that projection, with his IR badge. (Until Dec 23 only the Cheat Sheet had the badge; now lineups and Waivers do too, `season-moments.md`.)
- On a Monday the site is on the next week already, and an Out or Doubtful tag on one of Monday night's teams is about tonight's game: it counts for that one, not for the next week (Dec 23).
- Still untested: the FAAB rule (4% per point a week), the kicker and defense shrink, and Sleeper's projections for weeks
  beyond the next (weekly snapshots started Dec 18; gradable in 2027).
- Weeks 1-3 have no rest-of-season projections: the model starts in Week 4. A consensus-based version is the clearest
  next gain, and there is all summer to build it.
- (Dec 23, audit) Every tab reads Sleeper's stat lines live for the week the site is on, as Stats always did. `sleeper_week.json`
  is what they use when Sleeper doesn't answer.
- (Dec 23, audit, owner) Old FantasyCalc values don't exist, so from now on one copy a week is kept in `data/snapshots/values/` (`scripts/snapshot_values.py`; the first is Dec 19's). A season of them
  grades the 50 / 50 trade blend, Buy & Sell's score and next season's 0.6 / 0.4 blend against the real market.
- (Dec 23, audit) The rest-of-season model was graded after Weeks 4 to 14. After Weeks 15 and 16 it runs on Week 14's weights and
  ranges, ungraded.
- (Dec 23, audit) Quoted here, on the pages or in the code, with no script in the repo: the 50 / 50 trade blend (0.476 / 0.475 / 0.470 in
  `trade.js`), Buy & Sell's 0.103 / 0.110 and +0.9 / -0.5, the playoff-odds pull, Doubtful players' 1% and the healthy-QB rule. The pull was
  worked out again on 510 matchups of the same league (2019-2026): log loss 0.686 without it, 0.663 at 4 or 5 games, level from 3 to 8. So 4
  stands; the figures above don't come back.
- (Dec 23, audit) Sleeper's projected first downs aren't a projection: it sends a tenth of the projected yards for every player, every season
  since 2018. Really it's about half of that (a back's rushes: 2.6 a game against 5.0 projected, 2021-2026). See `audit-fixes-dec23.md`.

## Checks

Phase 1 146, Phase 2 149, Phase 3 53, Phase 4 63, Keepers 54, Pre-Season engine 69, shell 242, Stats 30, draft 37, Pre-Season
page 98, stamps 7, styles 6, new builder tests 63, defense builder 11, syntax and the other Python suites pass. The Pre-Season
page test had started failing by itself (it assumed the changes tracker was under a week old); it now uses its own
snapshot. Opened with the owner's real Sleeper league: League, Cheat Sheet, Waivers, Buy & Sell and Trade Chart, no errors.

## Gemini review (Dec 21): confirmed with fixes

| Finding | Result |
| --- | --- |
| Medium: the 2-day stale-tag rule zeroed a player ruled out of a Thursday game from Sunday to Tuesday | Right. Every team's tags now turn over on the same day, the Thursday after the week's games. Gemini suggested Wednesday; the daily build runs Wednesday 3:17 am Central, before that day's practice reports, so its tags are still last week's. **Found while fixing it:** `build_ros.py` had the same mistake (a Thursday team's old tags were weighted as this week's injury report over the weekend); it uses the same rule now |
| Medium: `teamScoring` can return `NaN` for a team with no games | Not so: this file's `mean()` returns 0 for an empty list, so such a team already got the league average. Written as a plain sum anyway, with a test |
| Low: `load_tags()` skips `depth.json`'s `out`; strip `.0` from ids | Added both. No effect today: all 196 players in `out` are in `inj`, and no id ends in `.0` |
| Low: if one of two weeks fails, `build_sleeper_week.py` drops it; `week-refresh.yml` has no guard | Right. The last build's numbers for that week are kept (same season only), with a warning in the run; the workflow skips when there is no projections file |

## Follow-up (Dec 21): the same data now gives the same projections

Two builds from the same data gave wide receivers different chances of playing (230 of 243 moved, by up to 7 points).
Cause: past 10,000 training rows scikit-learn starts holding out a random tenth of them to decide when to stop training;
only WR had that many (12,018), and RB would have joined in about three seasons. Fix: `early_stopping=False` in
`ros_lab.py`, so every row is always used, as at the other positions. Accuracy is unchanged (WR availability error,
2019-2026: 0.2932 fixed, 0.2933 average of six random runs), and it is how the model was graded in every season but 2025
and 2026, so the weights stay. Checked: three builds from the same data are identical.
