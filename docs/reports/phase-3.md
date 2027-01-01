# Phase 3 change report: Buy & Sell, Waiver Wire

Status: **confirmed** (Gemini, Dec 19, 2026).
Gate (CLAUDE.md §5): the free-agent filter excludes every rostered (and IR) player in synced Sleeper / ESPN leagues;
Buy / Sell scores sort cleanly with zero NaN. Both pass offline (engine tests and the browser), and the live gate now
checks both on the owner's real leagues (runs after the push).

## What was built

| File | What it does |
| --- | --- |
| `scripts/fetch_nflverse.py`, `scripts/build_stats.py` | Copied from dynasty-trade-calc (commit e9be521). Changes: current season only (`FETCH_FIRST`, `STATS_FIRST`), no draft-picks file. Same logic otherwise: snap counts via PFR ids, snap-only games added, special-teams-only rows dropped, ffopportunity expected points and expected TDs, play-by-play fumbles. |
| `scripts/build_usage.py` | New: the season stats file -> `data/usage.json` (606 players through week 15, 196 KB): Role Forecast inputs (season and last 4), box-score totals, expected points and expected vs actual TDs. Writes nothing below 300 players. |
| `assets/js/engines/mispricing.js` | Role Forecast (ported), league scoring of box totals, expected PPG in league scoring, the Redraft Mispricing Score and the two boards. |
| `assets/js/engines/waivers.js` | Free agents, stashes, streamers, bids (FAAB % or claim order). |
| `assets/js/views/buysell.js`, `views/waivers.js` | The two tabs. |
| `.github/workflows/build-data.yml` | Builds `data/usage.json` daily (failed build keeps yesterday's file). |
| `tests/engines/check_phase3.mjs` | 33 offline checks (the gate and more); `tests/proj/test_build_usage.py` 10 checks. |
| `tests/site/check_shell.mjs` | 128 browser checks, incl. both tabs with a synced league and the gate on the page. |
| `tests/state/check_live.mjs` | Live gate: Phase 3 checks on each real league. |

## Reused from dynasty-trade-calc (read-only)
- **Role Forecast** (index.html `UTIL_W` / `UTIL_W2`; its NUMBERS.md N59 / N60, METHODS.md §3): next-4-games PPR PPG
  from snap %, rush share, target share, air-yard share and PPG, last 4 games and season blended. Tested there held
  out by season (misses RB 3.39, WR 3.16, TE 2.45 PPG; beats xFP/G at every position). **Port check:** run on the
  dynasty site's own 2026 stats file, the dynasty page's functions (extracted from its index.html) and this port
  agree on all 435 RB / WR / TE within 0.0016 PPG (rounding).
- **Expected points in league scoring** (its `xfpLeague`): ffopportunity xFP moved to the league's catch, TE-premium,
  pass-TD and INT values; compared with actual points on the same partial scoring.
- **Box-score scoring map** (its `STATS_LINEAR`), the role-riser cut (8 points on the 0-100 scale, its Weekly Report).

## The Redraft Mispricing Score
Per position (RB / WR / TE): production percentile = the average of his percentiles on rest-of-season PPG (league
scoring), the Role Forecast and expected PPG (league scoring); score = production percentile - market percentile
(FantasyCalc redraft). Boards: a gap of 10+ points, **ordered by value**: the market value of a player at his
production percentile minus his own. Found on real data: ordered by the raw percentile gap, the Buy board led with
players worth almost nothing on the market (Cade Otton, market 14); ordered by value it leads with Jakobi Meyers and
Chris Olave (both TD-unlucky), and Sell with Saquon Barkley, Tee Higgins and Christian Watson (TD-inflated).
Flags: TD-inflated / unlucky (2+ TDs off expected), over / under-producing opportunity (2+ PPG off expected), role
rising / shrinking. QBs are left off (no Role Forecast) and counted with every other excluded player.
**Not backtested**: equal weights, a ranking rule. A backtest would need past market values (the dynasty repo has
fc-history.json) and is the obvious next lab.

## Hand-set numbers (CLAUDE.md §0)

| Number | Where | Source |
| --- | --- | --- |
| Role Forecast weights | `ROLE_W`, `ROLE_W2` | Dynasty site N59 / N60 (fitted there; N59 not exactly reproducible there, R33). |
| Min games 4 | `MIN_GAMES` | The forecast's last-4-games read needs 4. |
| Role move 8 | `ROLE_MOVE` | Dynasty site's role-riser cut. |
| TD flag 2, opportunity flag 2 PPG | `TD_FLAG`, `OPP_FLAG` | Judgement, not fitted. |
| Board cut 10 points, 25 per board | `BOARD_CUT`, `BOARD_SIZE` | Judgement; display. |
| Equal weights on the 3 production reads | `mispricing` | Judgement (not backtested). |
| What it took in other leagues, by position and week | `bidPrices.js` (`BID_PRICES`), `leaguesPaid` | Counts: 125,003 players won in 779 public leagues with a bid budget, 2023 to 2026, Weeks 1 to 16 (`scripts/backtests/faab_bids/prices.py`). In place of the 4% a point since Dec 31, 2026: J126 tested that and a fitted price against a plain table by week and position: the fitted price did no better, the 4% did worse. |
| 15 stashes, 5 streamers per position, 15 bids | `waivers.js` | Display. |
| usage.json minimum 300 players | `build_usage.py` | Sanity floor (a week has ~450 with Sleeper ids). |

## Checks
- `check_phase3.mjs` 38/38; `test_build_usage.py` 11/11 (after Gemini's fixes); `check_phase2.mjs` 90/90; `check_phase1.mjs` 129/129;
  `check_shell.mjs` 128/128.
- Break tests (each must fail, each did): IR left out of the free-agent filter (3 fails); Buy board order flipped (1);
  Role Forecast blend weights swapped (1); TE premium dropped from box scoring (1).
- Found by the tests: the made-up league gave Team 1 no bids (its roster is the best), so the bid checks had passed
  on an empty list; tests now use the weakest team and require bids. The made-up data had no mispricing at all, so
  the Buy board was empty; some made-up players now break out in both projections and usage.
- Real data (default 12-team PPR): 157 players scored, 33 left off (31 QBs, 1 no usage, 1 under 4 games), no NaN.
- Live-gate dry run on the made-up league: Phase 3 checks pass.
- Screenshots at 1280 and 390 (Tailwind built locally): no sideways scroll, no errors.

## Gemini review (Dec 19, 2026): confirmed with fixes, all fixed

**Gemini's confirmation pass (Dec 19, 2026): all four fixes confirmed, no new problems. Phase 3 is confirmed.**

| Finding | Fix | Test (fails on the old code) |
| --- | --- | --- |
| Actual TDs summed over every game, expected TDs only over games with expected points: on the day ffopportunity trails, a new TD looked like TD luck | Actual TDs now over the same games as expected TDs | `test_build_usage.py` |
| A team below 0 FAAB (the schema allows it) got negative dollar bids | Remaining FAAB floored at 0 | `check_phase3.mjs` |
| Last season's usage.json could show for a league in a new season | `usageFor`: usage counts only for its own season (Buy & Sell, Waivers) | `check_phase3.mjs` |
| No ESPN free-agent test; usage test not run on push | ESPN gate tests added (espn:<id> players, defenses, IR). The usage test already ran on push: checks.yml runs every `tests/proj/test_*.py` (line 25, not in the bundle). | `check_phase3.mjs` |

On what Gemini couldn't check: `build_stats.py` with `STATS_FIRST` = 2026 was run here end to end on the real nflverse
files (613 players, 5,059 games, Sleeper ids on 606; play-by-play, snap counts and expected points all downloaded),
and the Role Forecast parity check was run here against the dynasty repo's own page and stats file.

## Known limits
- ~~K / DST streamers come from the league's own starts~~: fixed Dec 19 (below).
- Weekly streamers use the ROS model's per-game rate for next week (no matchup).
- Expected points can trail box scores by a day (ffopportunity publishes after the games); those games are left out
  of expected PPG.
- The ESPN past-week fix (kickers / defenses in ESPN leagues) is committed separately and confirmed by Gemini; it
  isn't pushed yet either.

## Addition (Dec 19): kicker and defense projections (Schedule Edge)

After the push, the Waivers K / DST streamer lists were mostly empty: they came from the league's own starts, and
free-agent kickers and defenses are rarely started. Now:
- `scripts/build_kdst.py` (new) projects every team's kicker and defense for each remaining week with the dynasty
  calculator's Schedule Edge model, by running its own port, `scripts/proj/kdst_log.py` (copied unchanged at the
  seed), `ours()`: team scoring, opponent effect, implied team total from the betting line (nflverse schedule, via
  the seed copy of `build_lines.py`; estimated from each team's last 6 lines when none is posted), dome. Standard
  scoring. Backtested there on 2023-2025 and graded live there. Each team's kicker = who kicked in its latest game
  (DynastyProcess id, else this site's crosswalk by gsis id, else a unique kicker name). Writes nothing below 28
  teams; nothing when the season is over. Daily in `build-data.yml` -> `data/kdst.json`.
  Real run (Dec 19): 32 teams, weeks 15-18 (posted lines for 15-16), all 32 kickers matched.
- `vorp.js`: when `kdst.json` is for this season, every team's defense and current kicker get these projections
  (0 on a bye; a week the file doesn't cover uses the team's average), replacing the league-starts rates. With all
  32 projected, replacement level works as usual, plus a streaming floor: each week's (starts + 1)-th best at the
  position, summed (they're picked up week to week).
- Values: K / DST still have no market value, so (per CLAUDE.md §2) they're valued on VORP alone. On real data the
  top defense ranks about 51st overall and the top kicker about 70th (production above the streaming baseline; the
  trade market would price them near zero). Owner's call whether to discount them.
- Tests: `test_build_kdst.py` 8 checks (weeks left, byes, line vs estimated, kicker matching three ways, the two
  write guards); `check_phase3.mjs` now 50 (every defense and kicker projected, byes, season gate, uncovered week,
  streaming baseline, streamers filled with free agents only, no league); browser 130 (K and DST streamers filled);
  live gate: K / DST streamers listed when the league starts them. Break tests: season check removed (1 fail); the
  file ignored (7 fails).

Gemini review of this addition (Dec 19): not confirmed, four findings, all fixed:
| Finding | Fix | Test (fails on the old code) |
| --- | --- | --- |
| Rams: nflverse "LA" vs this site's "LAR" made a second, unowned Rams defense (a rostered DST could show as a free agent) | build_kdst.py keys the output with the site's ids (LA -> LAR); vorp.js maps too, and finds the Rams' remaining games under either code | test_build_kdst.py; check_phase3 (file written with LA -> one LAR) |
| With kdst.json, kickers started earlier and since cut kept their league-starts projection | league-starts rates only when kdst.json isn't used | check_phase3 |
| Kicker name fallback could match a retired kicker | name match only among kickers on that team | test_build_kdst.py (a same-name kicker with no team is never matched) |
| Live check would fail after the last fantasy week | skipped when no week is left | live-gate dry run |
Real rebuild: 32 teams, LAR present, all 32 kickers matched; the chart has one Rams defense.
