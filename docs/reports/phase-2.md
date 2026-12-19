# Phase 2 change report: core engine (Trade Calc, Trade Chart, League page)

Status: **confirmed** (Gemini, Dec 19, 2026).
Gate (CLAUDE.md §5): unit tests for keeper pick-shift math, VORP replacement baselines (FLEX / SF splits, 1.5 TEP),
and mobile + desktop layout checks. All pass offline. The live gate (GitHub Actions) also gets Phase 2 checks on the
real leagues; it runs after the push.

## What was built

| File | What it does |
| --- | --- |
| `assets/js/engines/vorp.js` | League-scored projections from the ROS model's per-game stat lines; K/DST from the league's own starts; replacement baselines from `starterSlots[].eligible`; VORP. |
| `assets/js/engines/lineup.js` | Best legal lineup for a week (narrowest slots first); a roster's best-lineup points for each remaining week. |
| `assets/js/engines/trade.js` | Value table (market + scaled VORP blend), tiers, value adjustment (ported), keeper cost / surplus, next-year pick shift and discount, auction dollars, trade verdict, lineup impact. |
| `assets/js/engines/leagueMath.js` | Standings, all-play and luck, remaining schedule, remaining SOS, Monte Carlo playoff odds, power rankings with the playoff-weeks matrix. |
| `assets/js/model.js` | Loads players / projections / values once (retries a failure); builds and caches the value table per league + data version; "your team" per league. |
| `assets/js/views/chart.js` | Trade Chart: search, position and owner filters, tiers, overall / position rank, value, 30-day trend, ROS PPG, owner. |
| `assets/js/views/calc.js` | Trade Calc: Redraft / Keeper toggle, two sides by team, roster quick-add, next-year picks (snake) or dollars (auction), keeper surplus badges, fairness meter, lineup impact, settings. |
| `assets/js/views/leagueDash.js` | League page below the sync box: standings (all-play, luck, playoff %, bye %, SOS), Weekly / ROS toggle (best lineup next week; power rankings + playoff weeks). |
| `tests/engines/check_phase2.mjs` | 90 offline checks (the gate's unit tests and more). |
| `tests/engines/fixtures2.mjs` | Made-up projections and market values matching the made-up test league. |
| `tests/site/check_shell.mjs` | Now 108 browser checks at 1280 and 390 wide, incl. every new view with a synced league. |
| `tests/state/check_live.mjs` | Live gate: Phase 2 engine checks on each real league. |

### Phase 1 code touched (needs review as part of this phase)
- **Both adapters now read the rest of the regular-season schedule** (rows with no points yet), which playoff odds and
  SOS need. Sleeper: matchups through `playoff_week_start - 1`; ESPN: through `matchupPeriodCount`. Before Week 1
  nothing extra is fetched. Schema unchanged (future rows are ordinary rows with 0 points and no starters).
- **Sleeper: a commissioner's score override (`custom_points`) is used** when set (from the dynasty site's playoff
  model). Test added (Phase 1 suite now 117).

## Reused from dynasty-trade-calc (read-only, commit e9be521)
- **Value adjustment** (the stud premium): same curve and constants (KTC structure, fitted there to KTC's live
  calculator). A test replays the dynasty site's own reference trades and matches them (Gibbs vs Bowers: add 4,501;
  Gibbs vs Tate + Coleman: +6,863). Default strength ×0.15 = the dynasty site's FantasyCalc setting, backed by its
  Lab 62 backtest (FantasyCalc best fit ×0.15, 95% 0.15–0.25).
- **Playoff odds spread**: one league-wide spread, Bessel-corrected (tested there on 960 real games: log loss
  0.553 → 0.525), with its 22-point stand-in for the first weeks. Not reused: its "Win Now" weighting (its own notes
  call that weight hand-set and untested).
- `custom_points` (above) and the 5% "fair" band.

## Hand-set numbers (CLAUDE.md §0)

| Number | Where | Source |
| --- | --- | --- |
| Market weight 0.5 (VORP 0.5) | `trade.js W_MARKET` | Even split as a starting point; not backtested for trade value. |
| VORP scale | `buildValueTable` | Not hand-set: VORP is multiplied so the players above replacement sum to the same total as as many top market values. No market data: best player = 10,000 (FantasyCalc's usual top). |
| Future discount 15–25%, default 20% | `FUTURE_DISCOUNT` | The spec's range; default = its middle. |
| Fair 5%, slight edge 15% | `FAIR_BANDS` | 5% = dynasty site's Fair default; 15% judgement (display only). |
| Keeper rule: round −1, price +$5 | `KEEPER_RULE_DEFAULT` | The spec's own examples; the page lets the league change them. Undrafted: last round / min bid + increase. |
| Value adjustment ×0.15 + curve constants | `ADJ` | Dynasty site (above). |
| K/DST shrink 3 starts | `KDST_SHRINK_STARTS` | Judgement (about a quarter season); not fitted. |
| K/DST replacement = league average start | `buildProjections` | Rule, not a number: they're streamed, and only started players have data. |
| Fantasy season end = playoff start + log2(bracket) − 1 | `fantasyWeeks` | Rule; Sleeper's two-week rounds aren't modeled. |
| 10,000 simulations | `SIMS` | Precision choice (odds move < 0.5 pt between runs). |
| Spread stand-in 22 | `SPREAD_STAND_IN` | Dynasty site P7 (hand-set there; first weeks only). |
| Tiers: gap > mean + 1 SD among the top 200 | `tiers` | Plain statistical cut. |
| Next-year pick slot: mid-round | `itemValue` | Slot unknown a year ahead. |

## Decisions
1. **Kickers and defenses** have no stat model and no market value: valued from points scored in the league's
   lineups (shrunk toward the position average), and their replacement level is the league's average start, since
   they're streamed. Found in review: using "best leftover started player" put replacement near 0 and valued a
   kicker above a star (screenshot check); fixed and tested.
2. **Weekly start / sit** uses the ROS model's per-game projection × chance of playing for next week, with byes; the
   page says it isn't a week-specific matchup projection. (The weekly model that beat it on the dynasty site isn't
   built here yet.)
3. **Lineup impact** is the honest redraft check next to the value verdict: each team's best lineup for every
   remaining week, before vs after.
4. **Next-year values** (picks, dollars, keeper surplus) use the market alone (FantasyCalc redraft), since this
   season's VORP says nothing about next year.
5. **Seeds** by wins then points for; division winners don't get automatic spots (said on the page).

## Checks
- `check_phase2.mjs` 90/90; `check_phase1.mjs` 118/118; `check_shell.mjs` 108/108; syntax check passes (after Gemini's fixes).
- Break tests (each must fail, each did): FLEX/SF filled by slot name instead of `eligible` (1 fail); TE premium
  ignored (2); no keeper pick shift (3); K/DST replacement at 0 (2).
- Real data (no league, 1QB and SF): 603 valued players, none NaN; FLEX starts go 9 WR / 3 RB; in SF all 12 SF
  starts go to QBs and Allen / Purdy move to 2 and 4.
- Live-gate dry run on the made-up league (network stubbed): all Phase 2 checks pass.
- Screenshots at 1280 and 390 (Tailwind built locally, since its CDN is blocked here): no sideways scroll, no
  errors.

## Gemini review (Dec 19, 2026): confirmed with fixes, all fixed

**Gemini's confirmation pass (Dec 19, 2026): all three fixes confirmed. Phase 2 is confirmed.** Its one new note (the live gate's odds check would fail on a pre-season league, where odds are now blank on purpose) is fixed: that check now accepts blank odds before Week 1 or without a schedule.

| Finding | Fix | Test (fails on the old code) |
| --- | --- | --- |
| Trade Calc: changing a side's team cleared that side's items, leaving the other side holding the old team's players | Clears the other side (whose items came from the changed team); this side's items come from the unchanged team and stay | Browser check at 1280 and 390 |
| ESPN before Week 1 kept Week 1's rows | No matchup rows before Week 1 (as with Sleeper) | Phase 1 check |
| Before Week 1 the standings said "Regular season over" and gave 0-0 teams seeds | Odds carry a status: `final` only once the current week is past the regular season; `preseason` and `no_schedule` show no odds and say why | 4 engine checks |

Gemini couldn't check the styled layout (the browser test stubs Tailwind) or rerun the real-data check (the data files
weren't in the bundle); both were done here with screenshots and the real files, and the live gate runs on the
owner's leagues after the push.

## Known limits
- Projections cover QB/RB/WR/TE; scoring rules the model has no column for (first downs, yardage bonuses...) are
  listed on the page.
- TE projections are provisional (they missed the 2026 holdout on points).
- FantasyCalc values are 12-team values whatever the league size.
- `data/proj.json` and `data/streamers.json` are seed copies from the dynasty site and aren't used yet.
