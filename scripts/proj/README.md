# Weekly projections

`build_proj.py` writes `data/proj.json` (run by `.github/workflows/proj-refresh.yml` Thu / Sat / Sun in season, and on Tuesdays by `.github/workflows/stats-refresh.yml`, right after the stats build and before the Weekly Report).
The page (Stats tab → Projections, League tab → Matchups) shows, since Dec 22 2026, a learned mix of ours and Sleeper's (`mix.py`, `mix_model.json`; NUMBERS N176–N179):

    step 1  = Sleeper + w × (ours − Sleeper)      full PPR, QBs at −2 an interception; w (our share): QB 0.6, RB 0.25, WR 0.3, TE 0.45
    shown   = step 1 + a learned correction       half ridge, half boosted trees, fit on 2018–2025 to what step 1 missed
    "m"     = shown − Sleeper                     written to proj.json; the page adds it to Sleeper's live number in the league's scoring
                                                  (QBs where a passing TD pays 5+: scaled by Sleeper's 6-point number over its 4-point one)

- **Fallback:** no "m" in the file (an older build, a failed step, `PROJ_MIX_OFF=1`) and the page shows step 1, the number it showed before; QBs in 6-point leagues then use the
  6-point versions of both sides. An input the model expects and the build doesn't have (`check_inputs`) also switches the mix off for that run, and the log names it.
- **The weather** (Dec 23 2026; `wx.py`; the dynasty repo's NUMBERS N203, N205, N206 and scripts/backtests/weather_proj): from 36 hours before kickoff, each kind of weather in a game's forecast moves QB, RB, WR, TE and K by a share of what
  it has done to that position since 2000. Written as "wx": {built, games, adj: {team: percents}}; `stats.html` and `engines/vorp.js` multiply this week's points by it in any scoring. D/ST has none. A game under way keeps what the last run
  gave it. One request to Open-Meteo a run; no answer = the last run's numbers for up to 24 hours, else none. `PROJ_WX_OFF=1` turns it off. The older WR-only rain (`weather.py`) stays off: `PROJ_WEATHER_WR=1` on top would count rain twice.
- **Before kickoffs** (`refresh_wx.py`, this repo only; `week-refresh.yml`): the forecast in "wx" is brought up to date without a build.
- **The Weather tab's schedule** (`build_venues.py` -> `data/venues.json`): every game's kickoff and stadium, from the same games.csv. New stadium: add its coordinates to stadiums.json.
- **Later in the week** (`carry_over`): teams that have played keep their p, m, r and weather from the earlier run, so their number doesn't change after kickoff. "mix" describes this run only.
- **The expert consensus** can be a third source between the two steps. It is built, tested and off (`CONSENSUS_ON`): it needs its publisher's permission, then the owner's call (N177).
- **Tested** (scripts/backtests/stack_lab; games with an offensive snap that Sleeper projected above 0): squared error against step 1 −0.136 [−0.194, −0.076] on 2022–2025 (4 of 4
  seasons) and −0.162 [−0.321, −0.004] in 2026 Weeks 1–15; close start/sit pairs 57.3% right, against 57.0% for step 1 and 56.5% for Sleeper, 2022–2026.
- **Refit** each January: `scripts/backtests/stack_lab/export_model.py` writes mix_model.json; `make_fixture.py` rewrites the test's fixture from the same fit.
- **Retractable roofs** (N180): nflverse leaves them blank until the game is over; an upcoming one counts as closed (`fill_roofs`, here and in build_lines.py).

The tables below are from the two weeks before that, for step 1 ("Blend") and our own number.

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
pull are hand-set; the Dec 18 lab tried alternatives (NUMBERS.md P1–P3) and none changed the result enough to matter.

Caveats: nflverse lines are closing lines, so live accuracy will be a little worse. The own-injury and teammate-out inputs use the final report,
which Tuesday–Thursday runs don't have yet (Fable review 5), so the backtest describes the week's last run. Players ruled Out / Doubtful
get no projection; Sleeper injury status Out / IR / Suspended / PUP sets the projection to 0.

## Live scorecard (from Week 13, 2026)

`build_proj.py` freezes each run's projections (ours + Sleeper's, with Sleeper's injury status) in
`data/projlog/<season>-w<week>.json`. `scorecard.py` grades every finished week into `data/proj-scorecard.json`:
each team from its last snapshot before its own kickoff, players listed Out / IR / Suspended / PUP dropped, MAE /
RMSE / bias / start-sit by position for ours, Sleeper and step 1 ("blend"; from the first run that logs it, "mix" grades the shown number beside them on the same players) (QBs also at 6-pt passing TDs). A QB's Sleeper PPR is graded at
−2 per interception like the page (pts_ppr − pass_int; snapshots from Dec 20 carry pass_int, earlier weeks stay on
Sleeper's −1 and are counted in `qb_int_rule`); each snapshot stamps its model (training window, commit), plus the week's
first (usually Tuesday) snapshot vs the final one on the same players. Week 13: KC / LAR played Thursday before the
first snapshot, so they're skipped.

## Betting lines for Schedule Edge (Dec 2026)

`build_lines.py` writes `data/lines.json` (this season's games, nflverse `spread_line` / `total_line` / roof) on the same
runs. Stats → Schedule Edge uses it for D/ST and K: a posted line gives the implied team totals; games without one use
team ratings from each team's last 6 posted lines (+0.8 home). Backtest 2016–2025 (each season fit on earlier ones):
D/ST weekly ranking 0.31 with the line vs 0.23 without; 4-week windows 0.30 vs 0.23 (better in 99.8% of season
bootstraps). K, second version (Dec 22 2026, scripts/backtests/kdst_v2): implied team total, spread, fixed dome, outdoors from Week 13 on and
team kicking pace; pairs 56.8% vs 56.3% for the first version (no spread, no cold) over 2004-2025, 18 of 22 seasons.

Graded against Sleeper's archived projections (api.sleeper.com/projections, pts_std) and the weekly expert consensus (Friday ranks), our formulas
refit for each season on earlier ones (standard scoring as Sleeper pays it; rank = within-week Spearman; pairs = share of two-team comparisons ordered
right; scripts/backtests/kdst_v2/out/bench.txt):

| Weeks 3+ | Rank | Pairs | Seasons ours better |
|---|---|---|---|
| K, 2018-2025: ours / Sleeper | 0.162 / 0.111 | 56.0% / 53.9% | 7 of 8 |
| K, Oct 2020-2025: ours / experts | 0.162 / 0.148 | 55.8% / 55.4% | 5 of 6 |
| D/ST, 2018-2025: ours / Sleeper | 0.279 / 0.258 | 60.3% / 59.6% | 7 of 8 |
| D/ST, Oct 2020-2025: ours / experts | 0.266 / 0.252 | 59.9% / 59.4% | 5 of 6 |

The first grading (early December: 2023-2025 Weeks 4-18, the first kicker version, before the scoring fixes):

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

