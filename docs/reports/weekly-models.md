# Change report: the dynasty site's Dec 22 models here too (Dec 22, 2026)

Status: **live since Dec 22** (8bf76d1; its data from ee051ad), pushed on the owner's word before a review pass. **Gemini confirmed it the same day, no blockers:** the files copied from the dynasty site with that site's review, and this
site's own code (Stats, Cheat Sheet, Waivers, Buy & Sell, the daily job) from a file of its own. **Done.** Open for January: the injury tags below.

**Owner's ask (Dec 22):** this site has the same projections, Schedule Edge, Role Forecast and usage score as the dynasty site, so carry the new models over and have both sites use the same thing.

## What a visitor sees change

| Page | Before | Now | Tested (each season by a fit on earlier ones) |
| --- | --- | --- | --- |
| Stats, Projections; next week on Cheat Sheet, League lineups, Waivers, trade values | Sleeper moved toward our model by one fixed share per position | Sleeper plus the points a learned mix adds or takes off | Close start / sit pairs right: 57.0% -> 57.3% (Sleeper 56.5%), better in 5 of 5 seasons, 2022-2026. A small step |
| Stats, Role Forecast and 0-100 score; Buy & Sell cards; Waivers stashes | Last 4 games and season | Also last season, draft pick, NFL year and his newest games; the 0-100 score stays a read of this season | Average miss, next 4 games: RB 3.33 -> 3.21, WR 3.06 -> 2.92, TE 2.09 -> 1.97; 6 of 6 seasons |
| Stats, Schedule Edge | Raw points allowed | Edge, the new default: adds last season, the betting market, home field and roofs. Raw FPA and PAE are one tap away | Order of the next 4 weeks: 0.092 -> 0.131, 12 of 12 seasons |
| Kickers (Stats, Cheat Sheet, Waivers) | Implied points, dome | Also the point spread and outdoor games from Week 13 on | Better of two kickers: 56.3% -> 56.8%, 18 of 22 seasons; since 2018 +0.14, and in 2026 behind Sleeper so far (53.2% against 54.6%) |
| Kicker and D/ST points in past games | Blocked kicks not counted as misses; safeties and fumbled-kick TDs charged to the defense | As Sleeper scores them | Points allowed the same in all 3,166 D/ST games since 2021, kicker points in 99.8% |

Not touched: the rest-of-season model, trade values' method, Pre-Season, Draft, Keepers, the Weekly Report.

## How it was carried over

- `stats.html`: the Stats block is a copy of the dynasty page's (Dec 19). A three-way merge brought it up to the Dec 22 version: nine of ten copied blocks hadn't changed there; the tenth had six conflicts, all colours or
  wording, settled in this site's favour.
- `scripts/`: `build_proj.py`, `build_lines.py` and `kdst_log.py` were untouched copies and are replaced; `mix.py` and `mix_model.json` are new; `build_stats.py` was merged (no conflicts), this site's own parts kept.
- `engines/vorp.js`: next week reads the mix (`m` in `data/proj.json`), else the old blend. Leagues where a passing TD pays 5 now count as 6-point ones do, as on the Stats page.
- `engines/mispricing.js` and `scripts/build_usage.py`: the new Role Forecast, same weights as the page. "Role rising / shrinking" is unchanged.
- `data/stats/2025.json`: last season's finished file, read by Schedule Edge only (800 KB, loaded when that view opens). The Season menu still lists this season only. Next season the 2026 file takes its place by itself.
- `build-data.yml`: yesterday's `proj.json` and `lines.json` go in, so teams that have played keep their numbers and a line the source blanks keeps its last value.

## Proof that the two sites agree

The same data files through both sites' own page code: Role Forecast and score 540 players, Schedule Edge 2,176 team-weeks, kickers and defenses 96 team-games, Proj 3,306 rows in each of three scorings. **0 differences.** The
season file the two builders make is byte for byte the same. New `tests/site/check_models.mjs` (19) keeps it that way: both forecasts against the fitted model, one set of weights, next week = Proj on the Stats page in five
scorings, page = script for every kicker and defense left.

## Buy & Sell: does the score take the new Role Forecast?

Yes, by a rule filed before the run (`scripts/backtests/buysell_role_v3/`). A better forecast of points isn't automatically better at spotting market mistakes, since part of what's new in it (last season, draft pick) the
market already knows. On 2021-2025, against the same stand-in for the market as the Dec 21 backtest: signal 0.197 -> 0.216 (+0.019 [+0.005, +0.033]), at least as good in 4 of 5 seasons. Among startable players only it's level
(+0.004 [-0.019, +0.027]). The small edge the page describes stays a small edge.

## After it goes live

Schedule Edge and the kicker formula change at once. The mix and the new Role Forecast wait for the next **Build data** run (daily at 3:17 am Central, or by hand); until then the pages show the old numbers, by design.

## Checked after Gemini's answer (Dec 22)

- **Cheat Sheet against the Stats page, every player on the live files, seven scorings:** 603 on both pages, the same number for all but two known groups, bar one rounding tie. About 135 whom Sleeper has under a point (its number
  stands here), and **28 tagged Out or IR.** The Stats page shows those as 0; the Cheat Sheet lets a tag left over from last week's game count only from Thursday (`tagsFreshFrom`). Both rules are older than these models. Gemini's
  answer named only the first group.
- **The 0 is often wrong early in the week.** On the first Tuesday run of Weeks 14 and 15, 31 tagged players had 3+ points from Sleeper, and 22 of them played. Sleeper said 10.2 on average and they scored 5.7 (0 for those who
  sat), so its full number is too high as well. A small count, looked at once, with no plan filed; January tests a rule for both sites.
- **Old and new Role Forecasts can't mix in one file.** `build_stats.py` gives "rf" to every RB, WR and TE or to none, and today's file has all 440 with 4+ games on version 3.

## Where I'd look hardest for my own error

- Two sites, two copies of the code. A change to one has to be made in both; the tests here catch a formula that drifts from its fitted model, not a new model on the other site.
- "Sleeper has him under a point: its number stands" is this site's own tested rule and still applies here, so a deep bench player can differ from the Stats page by a point or so.
- The mix learned Sleeper's habits through 2025. If Sleeper changes its projections it goes stale; refit each January with the dynasty site's.

## Checks

Phase 1 146, Phase 2 155 (+6: the mix), Phase 3 57 (+4: the new forecast), Phase 4 63, Pre-Season engine 123, Keepers 54, browser 242, Stats page 30, draft 57, Pre-Season page 212, stamps 7, styles 6, models 19 (new), syntax,
and every Python suite (new: test_mix 18, test_kdst 9, test_role_priors 3, test_dec22_fixes 7; test_build_usage +2). Browser, models and Phase 3 also on a copy with the next build's data files. Opened at 390 px on that
copy: Projections and Schedule Edge, no page errors.

# Second report: the dynasty site's Dec 24 models here too (Dec 24, 2026)

Status: **built on a branch (`dec24-same-numbers`), not live.** The dynasty site has had the weekly one since 8:49 that morning, so until this goes up the two sites' weekly numbers differ. The owner's word of Dec 23 is to hold model upgrades
here until after Week 18, so this one is his to decide: match now, or wait.

**Picking this up (Dec 24, 2:45 p.m.).** Saved here, not merged; Gemini read it that day, no blockers, and would hold it until after Week 18. It sits on main as of 9e5e603, where every test passed; main has moved on since (the tab audit). On that day's main the clashes were version stamps and three import lines
(`app.js`, `model.js`, `views/chart.js`: keep both sides' names). So: rebase on main, `node scripts/stamp_versions.mjs`, take `scripts/proj/` and `data/next-game.json` fresh from the dynasty site if it has changed them, then run every test in checks.yml, the season moments too. The Week 18 refits may replace these model files; check first.

| Page | Before | With this | Tested (each season by a fit on earlier ones) |
| --- | --- | --- | --- |
| Next week everywhere (Stats, Cheat Sheet, lineups, Waivers, trade values) | Sleeper plus a learned mix that reads the player alone | The mix also reads his team: whether Sleeper's numbers add up for it against the betting line, who is out or back, his QB, the rest days | Squared error -0.150 [-0.200, -0.099] on 2022-2025, 4 of 4 seasons; 2026 -0.040, too small to tell from chance. Close start / sit pairs 57.4% right against the Dec 22 mix's 57.1%, and 57.5% against Sleeper's 56.4% |
| Role Forecast's points a game (Stats, Buy & Sell cards, Waivers) | His role, last season, draft pick | Then part of the way toward Sleeper's number for his next game | Average miss RB 3.12 -> 3.05, WR 2.87 -> 2.80, TE 1.96 -> 1.92, 4 of 4 seasons each, on Sleeper's numbers as they stand early in the week; 2026 RB and WR the same way, TE level |

Not touched: the 0-100 score, the rest-of-season model, the Buy & Sell score. That score was tested on the forecast without the new step (Dec 22), and Sleeper's next number is news the market has too, so it reads the old number (`base`) until someone tests it.

- `scripts/proj/`: `build_proj.py`, `mix.py`, `team_context.py` and `mix_model_team.json` are untouched copies of the dynasty site's. Any trouble with the new inputs falls back to the Dec 22 mix by itself.
- `build-data.yml` also saves `data/next-game.json` and `data/projlog/qbs/`. A next-game file for another week, or none, leaves the forecast as it was.
- `stats.html` (`rfNext`, `usageNext`), `engines/mispricing.js` (`RF4_W`, `withNextGame`): one set of weights, held together by `check_models.mjs` 1b, which also checks the fitted model's own numbers.
- `stats.html`, a player's range: shown under 5 points (RB / WR / TE), it now says a back finishes under the floor about 1 week in 3, a receiver or tight end nearly 1 in 2. The range models learn only from games with a touch; counting weeks he never got the ball, 33% (RB), 43% (WR) and 48% (TE) of such weeks finish
  under it (2023-2025; the dynasty site's N227). Words only: the ranges are the same files.

**Where I'd look hardest for my own error:** the 2026 gains are small and could be chance; the step toward the next game leans on Sleeper's early-week numbers, which were moved back from its closing ones by a rule learned on two weeks of 2026.
