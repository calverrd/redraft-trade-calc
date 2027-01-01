# ROS lab

## Run 4 (Dec 21, 2026): expert consensus and injury status; and a correction to the 2026 holdout

`run4.py`, `RESULTS_run4.md`; the arithmetic is `scripts/proj/ros_blend.py`, shared with the daily build. Run 3's model was
only ever compared with season-to-date averages. FantasyPros' rest-of-season consensus (DynastyProcess' weekly copies,
2020 on) beats it at every position, and a blend of the two plus injury status beats our model at every position (Dec 23, audit: not "both";
against the consensus alone it's better only at TE, see `docs/reports/accuracy.md`). Walk-forward 2021-2025, average
miss in PPR points per remaining team game, run 3 -> run 4: QB 5.26 -> 4.63, RB 3.92 -> 3.43, WR 3.89 -> 3.41, TE 3.35 ->
3.01, better in 5 of 5 seasons each. With ranks and injury tags a week old (Tuesday to Thursday): 4.92, 3.60, 3.62, 3.17,
4 or 5 of 5. 2026 through Week 14, fit on 2020-2025: all positions 4.06 -> 3.58 (3.80 with old ranks); TE is level (2.62),
2.73 with old ranks. Run 3's availability model gave players on injured reserve 47% of the remaining games; they played 16%.

An interaction term (rank x model) was tried and dropped: same accuracy, but it made a better model projection lower
the top players' result.

**Correction:** `HOLDOUT_2026.md` below graded "through Week 15" on a stats file that held one Week 15 game, so 30 teams'
players were counted as scoring 0 in a week they hadn't played. Rerun on complete weeks (through Week 14, cutoffs 4-12),
run 2's model beats season-to-date PPG on both measures at every position, TE included (2.65 vs 2.84; rank 0.551 vs
0.516). TE is no longer marked provisional. The 14-week rerun also replaces `HOLDOUT_2026_k12.md` and the TE caveats in runs 2 and 3.

## Run 3 (Dec 19, 2026): per-stat combining passes everywhere; ranges calibrated; model in production

`run3.py`, `RESULTS_run3.md`. Run 2 combined fantasy points per scoring format; the site needs stat lines it can score
with any league's settings, so each stat is now combined on its own (capped model stat + season-to-date stat, weights
fit only on earlier seasons). With the ridge model alone (no boosting needed) it passes the rule at every position in
PPR, half PPR and TEP6 (PPR error vs season-to-date: QB -1.19, RB -0.40, WR -0.36, TE -0.39 pts/game; ranking +0.08 to
+0.15; all intervals exclude zero). Ranges (10th-90th percentile factors by position and cutoff, from earlier seasons):
80.6% / 80.0% / 80.8% of later outcomes land inside at QB / RB / WR (target 80%), 88.5% at TE (a little wide).

**Production:** `scripts/proj/build_ros.py` runs this exact model (it imports `ros_lab.py`) in the daily data build and
writes `data/projections_ros.json`; the fixed weights it uses are `scripts/proj/ros_coefficients.json` (written by
`run3.py` from all 2018-2025 rows; refit each offseason). `tests/proj/check_ros_output.py` guards each build.

## Run 2 (Dec 19, 2026): passes at every position on 2018-2025; holdout confirms QB, RB, WR

Code: `run2.py` (applies the fixes to run 1's saved predictions), `holdout_2026.py`. Tables: `RESULTS_run2.md`, `HOLDOUT_2026.md`.

Diagnosis of run 1: (a) the straight-line (ridge) model extrapolated wildly for odd stat lines, worst for a TE who throws passes
(projected at up to 127 PPR points a game); (b) at QB the model's per-game skill estimate ranked QBs worse than plain
season-to-date PPG (0.37 vs 0.45), and its availability estimate was worse than the share of games played so far.

Fixes, each measured on its own (PPR; all three formats in `RESULTS_run2.md`):

| Step | What | QB | RB | WR | TE |
|---|---|---|---|---|---|
| run 1 | as before | fail (ranking) | pass | pass | fail (error) |
| cap | each projected stat <= 2 x the player's best rate so far + the position average | fail | pass | pass | pass |
| ens | 50/50 ridge + boosting | fail | pass | pass | pass |
| stack | per position: final = a x model + b x season-to-date PPG (+ availability the same way), fit only on earlier seasons' out-of-sample rows | **pass** | **pass** | **pass** | **pass** |

Final model vs season-to-date PPG, PPR, 2018-2025 (season-resampled 95% intervals, all exclude zero): QB error -1.21 pts/game,
ranking +0.074; RB -0.40, +0.082; WR -0.40, +0.119; TE -0.46, +0.142. Same verdict in half PPR and 1.5 TEP / 6-pt passing TD.

**Caveat:** the fixes were chosen after seeing run 1 on the same seasons. So a season no choice was made on was graded:
**2026** (trained on 2016-2025; cutoffs 4-10, graded through Week 15, the last week played). QB, RB and WR beat
season-to-date PPG on both measures (QB ranking 0.67 vs 0.56). **TE did not:** better ranking (0.53 vs 0.51) but worse
error (2.72 vs 2.31), from projecting TEs about 1.9 pts/game too high; the biggest misses are TEs who then played few of
their remaining games (availability, in an injury-heavy TE season). One season can't separate bad luck from a flaw:
TE stays provisional, and the holdout is rerun after Week 17.

**Sleeper, fairly:** one week ahead (its projection for Week k+1 vs ours at the cutoff, players who played), Sleeper is
slightly better at every position (e.g. RB error 5.50 vs 5.74), as expected for a model built for the rest of the season
rather than next week's matchup; a blend mostly follows Sleeper. A fair rest-of-season comparison needs Sleeper's
future-week projections as they stood at each cutoff: `scripts/snapshot_sleeper_future.py` now saves them every Tuesday
(workflow `snapshot-sleeper.yml`), so 2027 can be graded against them.

Not done yet: the first-downs input was included but not tested on its own (needs a full refit); ranges and tiers;
playoff-weighted value.

**Against the dynasty site's weekly model** (`vs_dynasty_2026.py`, `VS_DYNASTY_2026.md`): 2026 Weeks 13-15, 577 player-weeks,
same players, PPR. The new model projected once after Week 12; the dynasty model and Sleeper projected each week fresh.
Average miss: new 4.57, dynasty weekly 4.45, Sleeper 4.28, dynasty site's shipped blend 4.25. For **next week**, the
weekly model (blended with Sleeper) is better and should stay the next-week number on both sites; the ROS model is
for the rest of the season, which the dynasty site doesn't project today. Three weeks only: a first read.
At a Week 12 cutoff (`HOLDOUT_2026_k12.md`) TE again ranks better but misses more on points: TE stays provisional.

# Run 1 (Dec 18, 2026)

Plan and pass rule: `docs/phase-2-ros-plan.md`, written before this ran. Code: `ros_lab.py`. Full tables: `RESULTS.md`.
Data: nflverse weekly stats and ffopportunity expected stats 2015-2025 (public), Sleeper's archived weekly projections
2022-2025 (the dynasty repo's `data/archive`). Walk-forward: each test season 2018-2025 is predicted by models fit only
on earlier seasons, at cutoffs after Weeks 4, 6, 8, 10, 12 and 14, with only games through the cutoff as inputs.
Pool: top QB 30 / RB 60 / WR 72 / TE 30 by season-to-date PPR points at each cutoff (8,904 player-cutoffs).
Target: actual points from the cutoff through Week 17 per remaining team game (missed games count 0).

## Verdict: does not ship yet

| vs season-to-date PPG (2018-2025, 95% season-resampled intervals) | QB | RB | WR | TE |
|---|---|---|---|---|
| Error (MAE), ridge + boosting average | better | better | better | not significant |
| Ranking (Spearman), ridge + boosting average | not significant | better | better | better |

RB and WR pass on both measures in every scoring format tested (PPR, half PPR, 1.5 TEP with 6-point passing TDs).
QB fails on ranking (it's more accurate on points, but orders QBs no better than their season-to-date PPG), and TE fails
on error (better on average, but the interval crosses zero). The plan says a position that fails falls back to the best
baseline; nothing goes on the site from this run.

## What was tested

- **Stat-level model** (each stat per game: pass att / yd / TD / INT, carries, rush yd / TD, targets, receptions, rec
  yd / TD, fumbles lost, 2-pt), by position, from season-to-date, last-4 and prior-season rates, expected stats
  (ffopportunity), team volume, target / carry / pass shares, and first downs per game (an analyst's idea, in place of
  per-route data). Availability from a separate model. Scored per format. Ridge, boosting, and their 50/50 average.
- **Strength of schedule** at 0, half and full strength: almost no effect (small gains at WR and RB on ranking, small
  losses at QB and TE). That matches the streaming site's finding that schedule strength is a tiebreaker at best. Not used.
- **Ridge + boosting average** beat either alone on error at every position (the weekly model uses the same 50/50 mix).

## The Sleeper comparison is not valid (yet)

Sleeper's archive holds each week's projection as made **that week**, so by Week 15 it knew everything through Week 14,
plus who was injured or benched. A player who got hurt gets near-zero projections for the weeks he missed, which
gives away the target. Its rest-of-season "correlation" of 0.85 against our 0.36-0.58 reflects that leak, not a better
model. A fair test needs Sleeper's projections for future weeks **as they stood at the cutoff**. Fix: snapshot Sleeper's
projections for every remaining week once a week from now on (an addition to the daily data build), so 2027 can be
graded fairly, and meanwhile compare one-week-ahead only (a week's projection made just before that week is fair).

## Next (run 2)

1. QB ranking: add QB-specific inputs (rushing share of points, designed runs, team pass rate, the starter's job
   security) and test them one at a time.
2. TE error: the boosting model did better at TE (MAE 2.83 vs ridge 3.09); test a TE-specific mix weight.
3. Fair Sleeper benchmark: one-week-ahead comparison now; weekly forward snapshots for next season.
4. Ranges and tiers (10 / 50 / 90 from the model's own misses), then playoff-weighted value.
