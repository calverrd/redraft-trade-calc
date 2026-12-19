# ROS lab, run 1 (Dec 18, 2026)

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
  (ffopportunity), team volume, target / carry / pass shares, and first downs per game (Heath's 1D idea, in place of
  per-route data). Availability from a separate model. Scored per format. Ridge, boosting, and their 50/50 average.
- **Strength of schedule** at 0, half and full strength: almost no effect (small gains at WR and RB on ranking, small
  losses at QB and TE). That matches Subvertadown's finding that schedule strength is a tiebreaker at best. Not used.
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
