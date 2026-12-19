# Weekly projections

`build_proj.py` writes `data/proj.json` (run by `.github/workflows/proj-refresh.yml` Thu / Sat / Sun in season, and on Tuesdays by `.github/workflows/stats-refresh.yml`, right after the stats build and before the Weekly Report).
The page (Stats tab → Projections, League tab → Matchups) blends it with Sleeper's own projection in each league's scoring:

    final = Sleeper (league scoring) + w × (ours − Sleeper (PPR))        QBs in 6-pt passing TD leagues use the 6-pt versions
    w (our share): QB 0.6, RB 0.25, WR 0.3, TE 0.45

## Backtest (Dec 2026)

Walk-forward by season, trained only on earlier seasons, features from games before the target week.
Average miss, PPR points per player-week; start/sit = share of pairs in the weekly decision tiers
(QB 8-16, RB 15-36, WR 20-48, TE 6-16) ordered correctly.

| 2022-2025 (19,847) | QB | RB | WR | TE | All | Start/sit |
|---|---|---|---|---|---|---|
| Shrunk season average | 6.55 | 4.95 | 4.99 | 3.80 | 4.92 | 57.0% |
| + Vegas multiplier on the average | 6.57 | 4.95 | 5.02 | 3.80 | 4.94 | 56.6% |
| Model, no lines | 6.11 | 4.81 | 4.89 | 3.74 | 4.78 | 59.0% |
| Model + lines (v1) | 6.06 | 4.77 | 4.86 | 3.70 | 4.74 | 59.3% |
| + usage, recency, own injury tag (v2, shipped) | 6.01 | 4.73 | 4.84 | 3.68 | 4.72 | 60.1% |

Lines: full model minus no-lines = −0.037 (95% CI −0.044 to −0.029), every position below zero.

Against Sleeper (their archived weekly projections, players both projected):

| 2026 weeks 1-12 (3,288), blend weights fit on 2025 | QB | RB | WR | TE | All | Start/sit |
|---|---|---|---|---|---|---|
| Shrunk average | 6.54 | 5.03 | 4.94 | 4.15 | 4.96 | 54.3% |
| Ours | 6.22 | 4.84 | 4.83 | 4.04 | 4.81 | 56.0% |
| Sleeper | 6.17 | 4.70 | 4.70 | 3.98 | 4.70 | 56.9% |
| Blend | 6.13 | 4.66 | 4.66 | 3.90 | 4.65 | 57.3% |

(2025: ours 4.75, Sleeper 4.70, blend 4.59. Fit QB share was 0.8; 2026 preferred 0.5, shipped 0.6.)

Tried and dropped: wind / temperature (worse), bigger boosting (same), boosting alone (worse), absolute-error loss
(−0.1 MAE only by projecting ~0.5 low: bad for matchup totals). Kept: TEs trained on all positions (start/sit 55.6 → 57.8%).

Priors: the position prior (QB 15.5, RB 8.5, WR 8.5, TE 6.5), the 4-game baseline pull and the 4-game schedule-edge
pull are hand-set and untested (NUMBERS.md P1–P3; tests are NOTES J16).

Caveats: nflverse lines are closing lines, so live accuracy will be a little worse. Players ruled Out / Doubtful
get no projection; Sleeper injury status Out / IR / Suspended / PUP sets the projection to 0.

## Live scorecard (from Week 13, 2026)

`build_proj.py` freezes each run's projections (ours + Sleeper's, with Sleeper's injury status) in
`data/projlog/<season>-w<week>.json`. `scorecard.py` grades every finished week into `data/proj-scorecard.json`:
each team from its last snapshot before its own kickoff, players listed Out / IR / Suspended / PUP dropped, MAE /
RMSE / bias / start-sit by position for ours, Sleeper and the blend (QBs also at 6-pt passing TDs), plus the week's
first (usually Tuesday) snapshot vs the final one on the same players. Week 13: KC / LAR played Thursday before the
first snapshot, so they're skipped.

## Betting lines for Schedule Edge (Dec 2026)

`build_lines.py` writes `data/lines.json` (this season's games, nflverse `spread_line` / `total_line` / roof) on the same
runs. Stats → Schedule Edge uses it for D/ST and K: a posted line gives the implied team totals; games without one use
team ratings from each team's last 6 posted lines (+0.8 home). Backtest 2016–2025 (each season fit on earlier ones):
D/ST weekly ranking 0.31 with the line vs 0.23 without; 4-week windows 0.30 vs 0.23 (better in 99.8% of season
bootstraps). K: implied team total + dome + team kicking pace 0.17 vs 0.10 for pace alone.

Graded against Sleeper's archived projections (api.sleeper.com/projections, pts_std), 2023-2025 Weeks 4-18, 45 weeks,
our models fit only on earlier seasons (standard scoring; rank = within-week Spearman; pairs = share of two-team
comparisons ordered right):

| | Rank | Pairs | Avg miss |
|---|---|---|---|
| K: ours | 0.171 | 56.6% | 3.76 |
| K: Sleeper | 0.107 | 53.9% | 3.77 |
| K: team pace alone | 0.089 | 53.6% | 3.83 |
| D/ST: new (line) | 0.337 | 63.0% | 4.01 |
| D/ST: Sleeper | 0.305 | 61.6% | 4.17 |
| D/ST: old (own + opponent) | 0.241 | 59.2% | 4.11 |

Ours beat Sleeper's weekly ranking in 99.7% (K) and 99.4% (D/ST) of week bootstraps.

## Streamers (Dec 2026)

`build_streamers.py` (after the projections, every run; on Tuesdays after the Weekly Report) writes `data/streamers.json`
for Weekly Report → Streamers and adds the run's list to `data/streamlog/<season>-w<week>.json`. `stream_grade.py`
grades each finished week into `data/stream-scorecard.json`, each team from its last list before its kickoff (same rule
as the projections scorecard). The pick rule, tiers and reason keys are in the two docstrings. No backtest yet.

