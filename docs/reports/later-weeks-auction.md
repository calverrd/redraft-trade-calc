# Change report: scoring, later weeks, playoff odds and three new cards (Dec 24, 2026)

Status: pushed Dec 24, 2026 (the owner typed it). Fitted on top of the audit fixes, the two small ones after them and the Weather page (`4d195dc`, live since Dec 24, 7:50 am). Gemini read this report and then the code (Dec 24) and approved it to push, no blockers; its points and what came of them are at the end. It confirmed the last commit and the line that keeps the weather out of the later weeks too.

## What a visitor sees change

| Page | Before | Now | Tested |
| --- | --- | --- | --- |
| **A bug.** Stats, points in finished games, and Buy & Sell's points, in leagues with first downs | A touchdown counted as a first down too: 0.5 or 1 point too many each time | First downs as Sleeper counts them; four more bonuses counted. ESPN does pay a first down on a touchdown, so an ESPN league's first-down points go on its touchdowns too | Against Sleeper's own points in 1,003 leagues: in the worst-hit leagues 41% of player-weeks were wrong, now under 8% (return yards) |
| Next week and after, leagues that score first downs, 40-yard plays, long touchdowns, catches by length or yardage bonuses (a third of 1,003 public leagues) | Next week: Sleeper's own first downs (2.2-2.6 times too many, every season since 2018) and no yardage bonuses. Later weeks (since the audit fixes): this season's first downs a yard by position, touchdowns included, about 15% too many; no bonuses | Worked out from projected yards, catches, carries and touchdowns, every week, on Stats too | Squared error 87.1 -> 84.4, 5 of 5 seasons; leagues with first downs 145.6 -> 137.2; 2026, looked at once, 138.8 -> 132.9 |
| Weeks after next, everywhere they're used (Waivers, Trade Calc and Trade Chart values, League, Cheat Sheet, Keepers) | The rest-of-season rate alone. A player ruled out next week had the games he misses added to the weeks after | The rate moved 15-35% of the way to next week's number. A player who's out comes down | Squared error -0.80 [-0.98, -0.62] of 17.6, 4 of 4 seasons. Out next week: said 6.5 before and 3.9 now, scored 4.2 |
| The same weeks | No matchup | A player's share of the Stats page's Schedule Edge; half a point as a rule | -0.38 [-0.55, -0.21] of 62.4 on top, 3 of 4 seasons |
| League page, Playoff % and Bye % | Past scores only | Also the lineup each team can field from here on, projected | Brier score -0.0036 [-0.0053, -0.0018] of 0.122, 1,278 leagues over two seasons, better in 8 of 8 weeks; -0.0020 without the week's late news |
| **New:** League page, Title % during the playoffs | - | This round as it stands, then each team's projected lineup through the bracket | 612 brackets of 2025: better than an even split in every round; said and did within 3 points, one group right at that bar |
| **New:** League page, the lineup you have set against the best one | The best lineup only | Who to start, who to sit, the points between them and the chance to win before and after. Under a point: "about as good". Among the same players, the latest game goes in the FLEX, so a late scratch leaves more of the bench to choose from; if yours are the other way round (32% of 169,896 real lineups were), it says which two spots to swap | 171,468 real lineups over two seasons: changes of a point or more got nine tenths of the points they promised; under a point, a coin flip |
| **New:** League page, Week N games | - | Every game of the week: both teams' points and the chance to win, updated as games are played | 68,900 games of 1,395 leagues over two seasons, at five moments of the week: said and did within 3 points in every group |
| **New:** Trade Calc, Find a trade | - | The best fair swap with each other team that lifts both lineups, five shown | 696 leagues over two seasons: said +1.9 points a week, did +1.2 [1.0, 1.5], and +0.9 [0.5, 1.2] without the week's late news; the other side +0.8 and +0.5. Above 0 in 6 of 6 weeks. Any one swap helped 55-58% of the time. Past the league's trade deadline (96% of public leagues have one before the playoffs) it says so instead of searching |
| Trade Calc, under the verdict | Nothing about how often it's right | Its record for a gap that size | 1,822 real trades over two seasons: with a gap under 30% the side called ahead gained more half the time, 30-50% 6 in 10, over 50% 2 in 3. Values and bands unchanged |
| Waivers, who to drop from a full roster | The player your projected lineup misses least, often the backup quarterback | The same, but your last backup quarterback counts as a point dearer, unless the pickup is one | 32,000 real drops over two seasons: +0.15 points over four weeks [0.08, 0.22] and +0.30 by Week 15 [0.17, 0.43], 18 of 18 weeks. Changes 1 drop in 40 |
| Waivers, under the kicker and defense streamers | Nothing about how they do | A defense by this number: about a point a week more than the one managers started. A kicker: no gain | +0.86 [-0.06, 1.77] and -0.42 [-1.77, 0.93], 20 weeks of two seasons. Lists unchanged |
| Draft, auction prices, one-QB leagues | Value over replacement to the power 1.20; 39% of the money on the 12 dearest | What players drafted there went for in 176 real 2026 auctions; 29% | Average miss per player, of $200: $6.47 -> $3.77 (149 other 2026 auctions), $6.60 -> $3.66 (249 from 2025) |
| Six tabs, first load on a slow phone | 519 KB, ready in 4.6 seconds | 361 KB, 3.7 seconds | Emulated: 1.4 Mbit/s, a phone four times slower than this machine, two runs a tab, all within 0.2 seconds of each other. The tabs read 7 KB of kicker and defense rows instead of the season's 167 KB |
| Colors and labels | Pale grey and green text on Keepers, Draft, Pre-Season, Buy & Sell | Darker, and lighter in dark mode; labels a screen reader can use | axe, WCAG 2 AA: nothing left on any tab, light or dark. The Stats page and the Weekly Report have a few small labels left |

Not touched: next week's numbers and lineups in leagues without those scoring rules, Buy & Sell's method, Pre-Season, superflex and two-QB auction prices.

**An example of the scoring fix.** A 12-team league with 1 point a rushing or receiving first down, half a point a passing one and 2 for 100 yards. The top 12 at each position, points a game, Week 16 and then Week 17,
the live site against this: QB 34.3 / 25.1 and 26.0 / 24.4; RB 28.3 / 21.2 and 23.0 / 21.6; WR 25.5 / 19.6 and 20.7 / 19.8; TE 17.5 / 13.3 and 14.6 / 13.6. In full PPR without those rules Week 16 doesn't move, and Week
17's top 12 go up 0.2 to 0.6 with the later-weeks change.

## Files

- `engines/extras.js` (new): rates for first downs and long plays, odds of the yardage bonuses. `vorp.js` uses it in `scoreLine` (rest-of-season lines) and `statPts` (Sleeper's weekly line, whose own columns for these are
  skipped). `stats.html` gets it through a small module script (`setExtras`, `projOff`); the projections table waits for it (`extrasPending`), and if it can't load, the page shows Sleeper's own numbers.
- `stats.html` `statsPoints` and `engines/mispricing.js` `boxPoints`: first downs minus touchdowns; bonuses a first down by position, 20-carry and 25-completion games, a quarterback's rushing touchdowns.
- `engines/vorp.js`: `LATER_W`, `laterRate`, the matchup share; `ROS_THROUGH` and the make-up games are gone. The gap uses only scoring both numbers cover.
- `scripts/build_edges.mjs` -> `data/edges.json`, a new daily step: runs `stats.html`'s own `seEdges`, so the formula lives in one place. Without the file, later weeks have no matchup and all else works.
- `engines/leagueMath.js`: `projectedStrength`, `STRENGTH` (without a projection for every team it's the old odds); `weekGames`, `winChance`, `WIN_V`, `LIVE_SHARE`; `titleOdds`. Drawn in `views/leagueDash.js`.
- `engines/lineup.js`: `lineupMoves`, `MOVE_MIN`; the card is `movesCard` in `views/leagueDash.js`. `lateFlex` swaps spots, never players or points (logic, not a test: how often it saves a lineup wasn't measured). It reads the lineups the site already keeps (`state.lineups`) and shows nothing for a best-ball league, a week whose lineups
  aren't read, or a week without Sleeper's projections.
- `engines/waivers.js`: `QB_KEEP`, `lastBackup`.
- `engines/finder.js` (new) and the Find a trade card in `views/calc.js`. `leagueMath.js` `tradeWindow` reads the league's deadline, `settings.trades` in the saved league (`adapters/sleeper.js`, `adapters/espn.js`,
  `state/schema.json`): Sleeper's week, trades going through until its Monday's over (3,407 real trades, 3 later), or ESPN's time. It takes the place of the audit's `settings.tradeDeadline`; `deadlinePassed` reads it too, so ESPN leagues get the sentence as well. A league saved earlier has none until its next sync, and the card says it doesn't know.
- `engines/auction.js`: `PRICE`, `marketDollars`, `oneQb`; `views/draft.js` uses it with the Pre-Season board's ADP. The slider runs 0.85-1.15 around "as real rooms pay" in one-QB leagues.
- `scripts/slim_stats.py` -> `data/stats/kdst-<season>.json`, a line in the daily build after the season's stats. `model.js` reads it first and the whole file if it isn't there.
- `assets/css/tailwind.css` rebuilt for the new cards.
- Backtests with their own notes: `scripts/backtests/` `scoring_extras/`, `later_weeks/`, `playoff_odds/`, `win_chance/`, `trade_finder/`, `auction_prices/`; and `season_replay/`: what following the site would have
  done in 1,400 public leagues over two seasons.

## What it takes the place of in the audit fixes

- `vorp.js` `EXTRA`, `needsExtras`, `extraRates` and `firstDownNote` are gone, and so is reading `usage.json` for them on every tab. `extras.js` covers the same six kinds of scoring, the coming week too, so the sentence about first
  downs that read high has nothing left to warn about. The Trade Chart's note says where the points come from.
- `settings.tradeDeadline`: see `finder.js` above.

## Tests that changed meaning

Old checks that held the old rules were replaced, on purpose. Drops: two in `check_moments_engine.mjs` settled a tie by naming the backup quarterback; they now use two spare backs, with new checks for the quarterback. Make-up games: `check_phase2.mjs` ("the games he is expected to play fall in the later weeks") and `check_moments_engine.mjs` ("... fall in the weeks after
tonight's"). First downs: three checks in `check_phase2.mjs` took Sleeper's own first-down column at face value, one listed first downs and yardage bonuses as not projected, and one in `check_phase3.mjs` counted touchdowns
as first downs.

## Two mistakes in tonight's own testing, found and corrected

- **Ranges.** All public leagues share the same players' games, so resampling leagues gives ranges three to ten times too narrow. Every range above from leagues counts weeks. Projection tests were ranged by season-week from the start.
- **Late news.** The replays used Sleeper's archived number for the coming week, which is its last one and knows who was ruled out on Friday. They were rerun without any number for the coming week; the truth for a Tuesday lies between.
  Waivers lean on it most (`season_replay/`).

## Tried and not used

| Idea | Result |
| --- | --- |
| Players back from injury follow next week's number more | -0.50 [-1.55, +0.60], 2 of 4 seasons |
| First-read target share, catchable targets, drops, contested balls (free charting, 2022-2025), next week and later weeks | Nothing at WR or TE; the expert ranks already hold it |
| Pass-catching backs get more in later weeks | 2022 worse, 2026 unclear |
| Lineups set for the best chance to win instead of the most points | Changes 1% of lineups, no gain |
| A weight by position on the Waivers order (backs deliver the most over their promise) | Fit on one season, no gain on the other: -0.06 [-0.18, 0.06]; the seasons disagree on backs |
| Pickups valued for what they could become | Worse: -1.36 points over four weeks |
| First-down rates of a player's own | Under 1% either way |
| Title odds before the playoffs | Too sure of the best teams: said 34%, did 28% |
| Trade Calc led by the lineup change instead of value | 1 to 2 more in 100 trades called right, not clear over two seasons |
| Next-season values at 0.5 / 0.5 instead of 0.6 / 0.4 | Same misses |

## Gemini's points on this report (Dec 24), before the code

| Point | What came of it |
| --- | --- |
| Two trade-deadline fields | Right. One now, `settings.trades` |
| `extraRates` and `firstDownNote` side by side with `extras.js` | Right. Both removed |
| ESPN counts touchdowns as first downs | Likely right: a scoring guide says so, and it's the NFL's own rule. Handled where ESPN's rules are read (`scoringMap.js`), so every page and projection agrees. Not checked against a real ESPN box score |
| Stats page shows the old numbers for a moment | Right. The table waits |
| Hold Weeks 1-3 (`early_ros.py`) for the summer | Agreed, taken out |
| Do the auction prices still add up with other budgets, keepers and mid-draft? | Yes: a new test in `check_phase4.mjs`, 300 made-up leagues of 8 to 14 teams with uneven budgets, minimum bids of 0 to 2, up to 3 keepers a team and half a draft done |
| Does the backup-quarterback rule cover superflex? | Yes: the spare is whoever is left once the QB and superflex spots are filled, so the third one there. It helps more in those leagues: by Week 15, +0.50 [0.20, 0.81] a move against +0.21 [0.10, 0.32] in one-QB ones. New test |

## Gemini's pass on the code (Dec 24): approved, four findings

| Finding | What came of it |
| --- | --- |
| Medium: all 64 kickers and defenses could reach `marketDollars` and push skill players out of the pool | Doesn't happen: `draftVorp` stops at the spots a league starts, and none where it starts none. 151 real one-QB leagues, no extra row in any. A test now holds it |
| ... and prices under the minimum bid when the money can't cover one for every spot | Right, in the older rule too. Both stop at the minimum |
| Low: an ESPN league with 4 a passing touchdown and 1 a passing first down reads as a 5-point league | True, and left: a passing touchdown pays 5 there, which is what that rule asks. It moves a quarterback 0.07 points on average, 0.25 at most |
| Low: the chance to win before and after is missing when the change is all that's left to play | Right. `leagueMath.js` `chanceWithout` |
| Low: a league with trades turned off and no deadline sent | Right. Fixed in `adapters/sleeper.js` |
| Note: `bonus_rush_td_qb` isn't in Sleeper's weekly numbers | It is, so both sides of the gap have it |
| Note: `kdst-<season>.json` stays behind if its step fails after the season's file was written | Right. The daily build now removes it then, and the pages read the whole file |
| Follow-up: soften "wins this trade" at gaps of 15-30% | Not in this push; the owner's call |

## Fitted with the Weather page

Two changes met in one spot. The Weather page moves a player's number for this week by what the forecast does to his position. Here the weeks after follow this week's number, so a storm this Sunday would have lowered next week too: by 0.6 points for a quarterback at 22 in today's worst game (-9.4%). `weekPts` in `engines/vorp.js` now hands back his number without the weather as well (`dry`), and the later weeks follow that one. The number for this week has the weather in it, as on the Weather page. A test holds both.
