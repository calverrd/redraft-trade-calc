# Phase 2 plan: rest-of-season projections

Status: Dec 19, 2026. ROS lab run 2 passes the rule below at every position on 2018-2025; a 2026 holdout confirms QB, RB
and WR, with TE provisional (see `scripts/backtests/ros_lab/README.md`). The Sleeper part of the rule can't be tested
fairly until next season (snapshots started). Plan and pass rule written before any model is fit or graded (same rule as the dynasty
repo's labs). Nothing is built yet.

## What it has to produce

For every player, in each league's own scoring (every `settings.scoring` key, 1.5 TEP included):

- **ROS points**: projected points from next week through the end of that league's regular season.
- **Playoff-window points**: the league's own playoff weeks (`settings.playoffs.startWeek` on).
- **A range**: 10th / 50th / 90th percentile, so two players a few points apart read as a coin flip, not a ranking.

VORP, the trade calculator, the trade chart and the League page's ROS view all read these numbers.

## Influences, and what we take from each

**Sean Koerner** (Action Network; FantasyPros' most accurate in-season ranker in 2015-2017 and 2023, four-time most
accurate projections per the Fantasy Sports Trade Association):
- Projects each player **week by week**, with strength of schedule built into each week, then adds the weeks up. He
  reports both the rest of season and the fantasy-playoff weeks, and says those values can double as trade values.
- His values remove bye-week noise, and he groups players into tiers; he warns that two players ranked close together
  are essentially a coin flip.
- He projects **stat lines** (attempts, yards, receptions) with a median and a probability around it, not just
  fantasy points; the same projections drive his player-prop bets, so they are tested against the betting market
  every week.
- Takeaway: stat-level, week-by-week, checked against the market, with ranges and tiers.

**The Fantasy Footballers** (Andy Holloway, Jason Moore, Mike Wright; top-25 FantasyPros finishes most years
2016-2020, after which they stopped submitting):
- Their rankings are analyst-made rather than a published model, built around **usage** (how much and how a player is
  used), and the site publishes a **consensus of the three** plus each one's own rank.
- Takeaway: usage drives everything, and averaging several independent views beats any single one. For us that means
  blending our model with Sleeper's projections, and grading against FantasyPros' consensus.

**A paid 2026 draft guide** (Late-Round Fantasy Football). Its license allows personal use only, so none of its text,
numbers or derived data go in this public repo; only general principles that are standard in the field:
- Regression to the mean, especially for touchdowns and red-zone volume; rushing production is steadier than passing.
- A projection is the middle of a range; upside cases (a backup whose starter gets hurt) matter for value.
- Team environment (how much a whole offense scores) shapes every player in it.

**Scott Barrett** (Fantasy Points; subscriber article, so principles only, no rankings or player names here):
- **"Exodia" = upside relative to cost.** A must-get player is one whose league-winning ceiling is mispriced by
  multiple rounds; the same player taken rounds earlier is only "a slight value." So the signal is our ceiling vs the
  market's price, not our median alone, and it should be read against the league's own platform price (he finds
  ESPN, Sleeper and Yahoo! prices differ enough to change the targets).
- **Late weeks count more.** The first weeks matter, the final weeks decide titles, and the share of teams that make
  the playoffs changes how much upside is worth (half the league making it: lean upside and second-half points).
- **Timing.** Some players are better trade-for targets than draft picks: workloads that ramp up, a hard early
  schedule, a return from injury. The reverse is the sell-high (older or injury-prone players once the season is late).
- **Replacement level is the waiver wire.** Streaming QB, K and D/ST from free agents gives a real floor, so a
  position's value over replacement should be measured against what is actually available.
- **Handcuffs.** A backup's value is contingent (his starter getting hurt); his own starter's manager gains floor but
  loses ceiling, so a handcuff is worth more to anyone else.
- **League scoring changes everything.** A single unusual scoring rule (points per carry, 6-point passing TDs, TE
  premium) can make a different player the best value.

**Ryan Heath** (Fantasy Points; subscriber article, principles only):
- Judges players by **points against expected points** (FPG vs XFP/G): a player scoring far above his expected points
  is due to fall back, one far below is due to rise. The model's expected-stat inputs (ffopportunity) do this.
- Per-route usage (targets per route run, first downs per route run) as the stats that find league-winners; drops
  aren't predictive. Route counts aren't in the public weekly data, so the lab tests **first downs per game** instead.
- Draft ideas for Phase 4: game your own platform's ADP ("will he still be there at my next pick"), and don't stack too
  many players likely to start the season slowly.

**Subvertadown** (subvertadown.com; new individual RB / WR / TE models in 2026, alongside long-running QB, K and D/ST
models):
- Tested strength of schedule with week-ahead models over 11 seasons: forecast-vs-actual correlations around 0.20 per
  week (TE about 0.15), and team defenses' points allowed carry over year to year only weakly (0.30 vs RB, 0.24 vs WR,
  0.13 vs TE). His advice: a tiebreaker, not a primary factor. The lab tests the schedule factor at 0, half and full
  strength and keeps whichever predicts best.
- Grades accuracy against other sources with several measures, and plans to report Kendall's tau (concordance) and a
  weighted footrule because plain correlations behave poorly on big player pools. The lab reports concordance next to
  Spearman as a secondary measure (the pass rule above doesn't change).
- His QB pages show ranges built from similar historical games, a comparables approach to ranges (an option for step 6).

## Design

1. **Stat-level weekly model.** Change the copied weekly model (`scripts/proj/build_proj.py`, which today predicts
   PPR points) to predict each stat: pass attempts / yards / TDs / INTs, carries / rush yards / TDs, targets /
   receptions / receiving yards / TDs, fumbles lost. Structure: volume (team plays x the player's share) times
   efficiency (per-attempt rates pulled toward position and career norms). TDs come from expected TDs (xFP-style
   opportunity) pulled toward his own rate only as his sample grows.
2. **Team environment by week.** Each remaining week gets a team scoring expectation and an opponent adjustment
   (strength of schedule). Posted game lines where they exist (this week; `scripts/proj/build_lines.py` already reads
   them); further out, team ratings built from season-to-date implied totals and results.
3. **Roles.** The Role Forecast (snap, route, target / air-yard and carry share), ported from the dynasty site, sets
   each player's share; vacated shares go to teammates when someone is out.
4. **Availability.** Each week weighted by the chance he plays (injury status, IR return windows); byes from the
   schedule.
5. **Scoring.** Each projected stat line is scored with the league's own `settings.scoring`, so one projection serves
   every league.
6. **Ranges.** Simulate each remaining week from the model's own historical misses (by position and role) to get the
   10 / 50 / 90 percentiles of the ROS total.
7. **Use what Barrett's ideas need** (Phase 2 for the projection pieces, Phases 3-4 for the boards):
   - a **playoff-weighted value** next to plain ROS points: the league's playoff weeks count extra, and how much
     depends on the share of teams that make the playoffs (`settings.playoffs.teams` / `numTeams`);
   - **replacement level from the league's real free agents** once a league is synced (the best available player at
     each position), falling back to the `numTeams x starters` rule before a sync;
   - **a weekly curve, not just a total**, so the site can see a player whose projected weeks rise (a buy window)
     or fall (a sell window);
   - **a ceiling-vs-price signal** (90th percentile against FantasyCalc value, or ADP on the league's own platform
     in draft season) for "Exodia"-style targets;
   - **contingent value for backups**: the projection if the starter misses time, weighted by that chance.
8. **Blend.** Mix with Sleeper's weekly projections for the remaining weeks (re-scored per league), with weights fit in
   the backtest, as the weekly model already does.

## Grading (pass rule set before results)

Data: nflverse 2016-2025 for our model (walk-forward: each season predicted only from earlier seasons, features only
from games before the cutoff week). Sleeper's archived weekly projections 2022-2025 (in the dynasty repo,
`data/archive/sleeper-proj-*.csv.gz`) for the head-to-head.

At cutoff weeks 4, 6, 8, 10, 12 and 14 of each season, for players with a projection at the cutoff:
- **Target**: actual points over the rest of the regular season, in PPR, half PPR, and 1.5 TEP / 6-point passing TD.
- **Metrics**: mean absolute error of ROS points per game, by position; Spearman rank correlation within position;
  for the trade use case, how often the model orders pairs of startable players correctly; range calibration (the
  10-90 range should hold about 80% of outcomes).
- **Baselines**: season-to-date PPG (shrunk), Sleeper's weekly projections summed over the remaining weeks, and
  FantasyPros' rest-of-season consensus where history exists.
- **Ships only if** the final blend beats both season-to-date PPG and Sleeper's sum on MAE and on Spearman, at every
  position, with season-resampled 95% intervals (5,000 draws) that exclude zero. Against FantasyPros it must at least
  match on Spearman where data exists. A position that fails falls back to the best baseline, and the site says so.

## Open items

- **FantasyPros history.** DynastyProcess publishes today's FantasyPros consensus (including redraft overall) daily;
  whether past snapshots exist needs checking. If not, start logging it daily now so next season has a record.
- **Timing.** The 2026 regular season has three weeks left, so the model's first real use is the 2027 season;
  building and grading it in the offseason fits the dynasty repo's own January plans.
- **Draft guide data (Phase 4).** The spec's `data/guides/` and `guide_signals.json` would publish paid-guide content
  from a public repo, which the guide's license forbids. Phase 4 needs another plan (local-only, or a private repo).
