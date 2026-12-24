# Change report: one fix list from the two audits of Dec 23, 2026

Status: built locally Dec 23, 2026 (branch `audit-fixes-dec23`, ten commits on main `1828342`); pushed Dec 24 (the owner typed it). Gemini's pass the same evening: confirmed with fixes, and it would ship fixes 2, 4 and 8 now. What held up is fixed in commit 10 (see "Gemini's pass"), and Gemini confirmed that too, with nothing new.

**Owner's ask (Dec 23):** "Merge these two audits into one fix list. Re-check each finding before fixing it." Fix L1, L4, S1, T1/B11, B1, N12, then D1 and K1, in that order. "Then the rest of the bugs, highest impact first. Show before and after for any number that changes. Hold model upgrades and auction prices until after Week 18."

Two audits read this site on Dec 23. The page audit went through every tab (its findings: L, T, C, K, B, S, V, D, W). Fable's went through the models (F-B1 to F-B12, F-N1 to F-N16, F-U1 to F-U9 and more). Every finding was checked against the code and data before anything was changed.

## The fixes, in the owner's order

| # | What a visitor saw | Why | Now |
| --- | --- | --- | --- |
| **1** (L1, V2) | Every Sleeper redraft league was a keeper league: keeper surplus in its trades, a 2027 keeper board, a "next draft" plan, waiver drops picked by next season's value | The mode went by `max_keepers > 0`. Sleeper sends 1 or more for redraft leagues too: all 4,951 real ones checked | `settings.type` alone, as `CLAUDE.md` §2 says |
| **2** (L4) | In a league that pays for first downs, the top 24 backs averaged 26.7 this week and 15.1 the next | Sleeper's line for the coming week has first downs, the rest-of-season model doesn't, so every later week left them out | Later weeks: his projected yards × his position's first downs a yard this season. The same for completions and incompletions (attempts) and fumbles (lost ones). Tested below |
| **3** (S1) | One player, two projections. On Dec 23 at 8:10 pm the best lineup of one team in the owner's redraft league started Bucky Irving at 28.4 and Davante Adams at 22.0. Sleeper had both at 0, and so did the Stats tab | Stats reads Sleeper's projections live. Every other tab read `data/sleeper_week.json`, written at 3:55 am (and from an hour or so before kickoffs) | Every tab reads them live for the week the site is on (`liveLines` in `model.js`). The file stands in when Sleeper doesn't answer within 4 seconds. Stats falls back on it too now: with Sleeper down it showed our own number in full PPR and called it the league's |
| **4** (T1, T4; F-B11) | The Trade Calc priced a 2027 1st at 3,100 in the owner's keeper league. The Keepers tab, two taps away, had it at 8,177 (6,542 with the same 20% discount) | A flat shift: every pick moves down by teams × keepers, as if the players kept were always the best ones | One price for both tabs: the Keepers tab's curve (`pickCurve`), with its rules, locks and keepers per team. What a keeper costs is priced the same way. Tested below |
| **5** (F-B1) | Travis Hunter had 0 catches here and 12 for 123 on the dynasty site | This site's `build_stats.py` was a day behind the dynasty site's fix for two-way players (`5db8d2b`) | Copied over, with its test |
| **6** (F-N12) | Nothing on a page. What the site builds on FantasyCalc's values has never been tested against them, because nobody keeps an archive | Checked first: the daily build commits the file, so every day since Dec 19 is in git's history and nothing was lost | One copy a week on purpose, where a script can read it whatever happens to that history: `scripts/snapshot_values.py` in the daily build, into `data/snapshots/values/`. No extra request to FantasyCalc. It starts with Dec 19 and Dec 23 |
| **7** (D1, D2) | A live draft could lose picks, never said "drafting now", and kept the order it had at the sync | Only picks after the last one seen were read. A keeper placed in round 9 hid every pick before it | Every pick number not on the board yet is added, a changed one corrected; status and order come with each poll |
| **7** (K1) | Once a league is renewed for next season, Keepers and the Trade Calc planned the season after it, in last season's order | `season + 1`, always | The league's own draft until it's held: its season, its traded picks, its order. Also found: before a league sets an order Sleeper sends slot 1 = roster 1 and so on (519 of 519 real drafts in that state), which no longer counts as one |

**Then the rest, highest impact first:**

| # | What a visitor saw | Why | Now |
| --- | --- | --- | --- |
| **8** (V1; F-B6, F-U6) | The stash list was filled by rising roles, whatever their forecast, and hid everybody with under 4 games | Risers sorted first; and a 4-game floor left over from the second version of the Role Forecast. The third was built and graded from a player's first game | Best forecast first; no floor for the third version. The best of those expected to miss more than half of what's left are named under the list, not on it. Tested below |
| **9** (B1 to B4; F-B7) | Sell High listed players on IR without a word, and free agents. Cards hid the flags that spoke against them and worded the rest as calls ("TD-unlucky" to buy), though two of those reads tested as noise or backwards. Trades were suggested after the league's deadline | The boards never read injury status, ownership or the deadline | Injury tags on the cards, and "expected to play about N% of the games left" where that is part of why his points are low; no free agents on Sell High unless asked for; every flag, worded as a fact; a line once the deadline or the season is over |
| **10** (F-B2, F-N8) | Defenses read 1.3 points a game too low where fourth-down stops pay 2 | The stats file had no column for them | The column (`stop4`) from the dynasty builder; the engine and the Stats page score it. From the first build after a push |
| **11** (L2, L3) | An ESPN league that pays "every 25 passing yards" got no points for yards; a running back's own catch value was dropped without a word | Those rules weren't in the map | Mapped (points ÷ N a yard), with rush attempts, fumbles, first downs and catch values by position; anything else that pays by position is named after the sync |
| **12** (T2, T3) | A team could win a trade by getting a player it already had. A typed name did nothing unless it matched the list's label to the letter | No check; exact match | Refused, with a line saying why; a player who isn't the other team's is marked; a full name, or a part only one player has, works |
| **13** (L5) | A league without playoffs had its season end in Week 14, with playoff odds | `playoff_week_start: 0` was read as "missing", so 15 | Regular season through Week 18; no odds, byes or playoff weeks |
| **14** (L7) | With an RB/WR flex beside a WR/TE flex, "best lineup" wasn't | Slots were filled narrowest first, which is only right when they nest | Such leagues get the best assignment (`exactStarts`), in lineups and in replacement level. Leagues whose slots nest go through the old code, unchanged |
| **15** (L6) | "3 scoring rules not mapped" was gone on the next visit | Warnings weren't saved | Kept with the league |
| **16** (C1) | "Ja’Marr" with a phone's apostrophe, "CJ Stroud", "Amon Ra": nobody found | Exact characters | Letters and digits only, in all three searches |
| **17** (S2; dynasty `1137fdc`) | Schedule Edge: "Playoffs" counted weeks already played; "Next 3" and "Next 4" ran past the league's final | The ranges didn't look at the week or the final | "Playoffs" = the weeks still to play; the other two stop at the final (the dynasty site's own fix of Dec 23) |
| **18** (D4, K3, W1, L8, new) | Small: a finished auction's "live" prices; a keeper rules box that closed at every change; "Open full page" without the league; no reason on a phone for a starter at 0; notes on kickers in leagues without them; ESPN's spots out of order and a "Div" column for one division; guillotine leagues read as redraft without a word | | Base prices; the box stays open; the full pages have the league the tab last sent them, and say when it was read; the reason is beside his name; notes only for what the league starts; the usual order; a guillotine league says what the numbers are |

## Before and after

The owner's two leagues, Dec 23, 9:29 pm. What each fix changes by itself.

| # | Number | Before | After |
| --- | --- | --- | --- |
| 1 | Trade Calc totals in the redraft league (they had keeper surplus in them) | Brock Purdy 10,953; Chuba Hubbard 10,138; Puka Nacua 9,552 | 7,962; 6,997; 5,804 |
| | Joe Burrow (9,693) for Purdy | A win by 1,260 | A loss by 1,731 |
| | One-for-one trades in that league, 1,651 of them | | 85 verdicts change, 45 of them the winner |
| 2 | Week 17 in that league (a point a first down) | Gibbs 23.0, McCaffrey 21.6, Smith-Njigba 18.1, Bowers 15.6, Allen 19.9 | 28.9, 26.4, 22.1, 18.8, 21.9 |
| | Week 17 of the 24 best this week at each position | RB 15.1, WR 14.2, TE 10.7, QB 17.6 | 19.1, 17.4, 12.7, 18.3 |
| | Best lineups there, Week 17 | The owner's 150.9, all twelve 143.3 on average | 176.7, 168.1 |
| | The keeper league too: it takes a point off for each fumble, and later weeks left that out | The owner's best lineup in Week 17 105.1, all ten 103.9 on average | 104.0, 102.8 |
| | Trade values (6% points, 94% market by now): nobody by more than 46 | Gibbs 10,341, Burrow 9,693 | 10,341, 9,647 |
| 3 | This week, outside Stats, redraft league: 39 of 258 players moved by more than half a point since the morning | Irving 28.4, Adams 22.0, Barkley 14.8, Ferguson 13.2, Tucker 13.0 | 0, 0, 0, 0, 28.4 |
| | Best lineups there | One team 240.2, another 199.3, the owner's 243.2 | 208.6, 193.9, 241.6 |
| | Keeper league: 21 of 196 players; best lineups | Two teams 129.5 and 125.3, the owner's 116.3 | 137.2 and 119.7, 115.8 |
| | Trade values that move with them, keeper and redraft league. Nobody else by more than 70 | Irving 3,020 and 2,844, Tucker 842 and 599 | 2,601 and 2,427, 1,008 and 786 |
| 4 | 2027 picks in the keeper league's Trade Calc, rounds 1 to 5 | 3,100, 2,622, 2,299, 2,004, 1,816 | 6,542, 4,231, 3,054, 2,478, 2,062 |
| | Rounds 6 to 10 | 1,583, 1,404, 1,193, 1,069, 982 | 1,879, 1,754, 1,580, 1,492, 1,388 |
| | Players with their keeper surplus (a round costs more, so it falls): 61 of 148 move by 50 or more | George Pickens 5,022, Luther Burden III 4,401, Jordan Love 3,117 | 4,360, 3,974, 2,649 |
| 5 | Travis Hunter's season, full PPR | -2.0 points (a lost fumble) | 32.8 (12 catches, 123 yards, a touchdown, 45 rushing yards) |
| 6 | None | | |
| 7 | None today. The season Keepers plans once the league is renewed for 2027 | 2028 | 2027 |
| 8 | The keeper league's stash list, top five | Chimere Dike (on IR) 9.0, Marvin Harrison Jr. 8.7, Michael Mayer 8.6, Tommy Tremble 8.2, Tyrone Tracy Jr. 8.1 | Makai Lemon 10.0, Dylan Sampson 9.8, Mack Hollins 9.8, AJ Barner 9.1, Germie Bernard 8.8 |
| | Players with a Role Forecast the site hid | 93 of 533 | 0 |
| 9 | Sell High, redraft and keeper league | 25 and 25 players, 2 and 7 of them free agents, 3 and 3 hurt without a word | 22 and 18, no free agents, all marked |
| 10 | Defenses this week, redraft league (2 a stop) | HOU 14.8, MIN 13.1, LAC 12.4; average 9.4 | 16.9, 14.8, 14.0; average 10.7. The order changes too |
| 11 | 250 passing yards at "1 point every 25" | 0 | 10 |
| 13 | Regular season without playoffs | ends Week 14 | ends Week 18 |
| 14 | Best lineups with both flexes, 44 real rosters | 9 too low, by 3.1 on average, 10.9 at most | 0 |
| 17 | "Playoffs" and "Next 4" in Week 16, final in Week 17 | Weeks 15-17 and 16-18 | 16-17 and 16-17 |
| 18 | A finished auction with cash left over | up to 7.6 times base | base |

12, 15 and 16 change no number. Nothing else moves: in a league that keeps players, scores no first downs, completions or fumbles and has nested slots, while Sleeper hasn't changed anything since the morning, only the pick prices, keeper surplus and the stash list are different.

## The three that change a rule, tested

Fixes 2, 4 and 8 change a rule, not only a mistake.

**2. First downs in later weeks.** 2021-2025, after Weeks 4 to 14, season-to-date yards standing in for the projection. Average miss, first downs a game:

| | Real average | Left out (before) | Position's rate × yards (now) | His own rate × yards |
| --- | --- | --- | --- | --- |
| RB rushing | 2.48 | 2.48 | **0.84** | 0.87 |
| RB receiving | 0.74 | 0.74 | **0.41** | 0.45 |
| WR receiving | 2.49 | 2.49 | **0.80** | 0.80 |
| TE receiving | 2.00 | 2.00 | **0.61** | 0.63 |
| QB passing | 10.97 | 10.97 | **1.86** | 1.88 |
| QB rushing | 1.43 | 1.43 | 0.63 | **0.56** |

**4. What a pick buys in a keeper league.** 83 real 2026 snake keeper drafts on Sleeper (8 to 14 teams, median 2 keepers a team; league shape and picks only, no names or ids kept). ADP rank of the player taken, median:

| Open picks in | Player taken | Flat shift (before) | Best player left at that point (the Keepers tab's way) |
| --- | --- | --- | --- |
| Round 1 | 10th | 30th | 9th |
| Round 2 | 24th | 41st | 22nd |
| Round 3 | 38th | 52nd | 36th |
| Round 5 | 63rd | 75th | 61st |
| Round 10 | 117th | 132nd | 118th |
| Average miss, rounds 1-10 | | 19.0 | **10.7** |

Only 21% of the keepers were top-12 players. Fable's own 72 drafts say the same (10th against 29th). The last column uses the keepers as they turned out; before a draft the tab has to guess them. **`CLAUDE.md` §3C asked for the flat shift, so this changes the spec.**

**8. The stash list.** 2020-2025, each season by a fit that never saw it. Players flagged rising didn't beat their own forecast at any position (22,867 forecasts with 4+ games). Free agents (everybody outside the week's top 150 by points a game), points a game over their next four:

| | Old order | By forecast | Difference [95% range] |
| --- | --- | --- | --- |
| First 15 on the list | 5.54 | 5.96 | +0.42 [+0.28, +0.58] |
| First 5 | 6.36 | 7.14 | +0.78 [+0.37, +1.21] |

After 1 to 3 games the forecast misses by 3.2 (RB), 2.7 (WR) and 1.9 (TE) points a game, against 3.2, 2.9 and 2.0 over all forecasts: no reason for a floor. Buy & Sell keeps its own 4-game cut, because its backtest asked for 4 or more.

## What changed

| Commit | Files |
| --- | --- |
| 1 (fix 1) | `adapters/sleeper.js` |
| 2 (fix 2) | `engines/vorp.js` (`needsExtras`, `extraRates`, `firstDownNote`), `model.js` (loads the season's usage when it's needed), the notes on Trade Chart, Cheat Sheet and League |
| 3 (fix 3) | `model.js` (`liveLines`), `engines/vorp.js` (`siteWeeks`, split out of `buildProjections`; `sleeperLines`) |
| 4 (fix 4) | `engines/trade.js` (`plan` = {ctx, curve} in `keeperSurplus` and `itemValue`), `views/calc.js` |
| 5 (fix 5) | `scripts/build_stats.py` (`offense_pos`) |
| 6 (fix 6) | `scripts/snapshot_values.py`, `build-data.yml`, `data/snapshots/values/` |
| 7 (fix 7) | `adapters/sleeper.js` (`pollSleeperDraft`, `sleeperDraftNow`, no order until one is set), `adapters/espn.js`, `engines/draft.js`, `engines/keeper.js` (`planningOwnDraft`, `planSeason`), `views/draft.js`, `views/keepers.js`, `views/calc.js` |
| 8 (fix 8) | `engines/waivers.js`, `engines/mispricing.js` (the floor, `MOSTLY_OUT`), `views/waivers.js` |
| 9 (the rest) | `engines/lineup.js` (`nestedSlots`, `exactStarts`), `leagueMath.js`, `kdst.js`, `mispricing.js` (flags), `adapters/espn.js` and `scoringMap.js`, `schema.json` (optional `tradeDeadline` and `warnings`), `sync.js`, the views, `stats.html` (Stats' own fallback of fix 3 too), `report.html`, `build_stats.py` (`stop4`), the page tests, `CLAUDE.md` and the reports |
| 10 (Gemini's pass) | `engines/keeper.js` (`pickCurve`), `engines/trade.js` (`futureDiscount`, auction prices), `views/calc.js`, `engines/vorp.js` (`firstDownNote`), `stats.html`, `state/leagueState.js` (`save`, `clear`), the tests and the reports |

**Wording only** (F-N4, F-B9, F-B12): `accuracy.md` said the rest-of-season blend beats the experts' ranks it's built on. Checked again, it's level with them at QB, RB and WR and better only at TE. The page now says so, says that the model was never graded after Week 14, and lists the numbers it quotes that have no script in the repo.

## Hand-set numbers

| Number | Where | Why |
| --- | --- | --- |
| 4 seconds | `model.js` `LINES_WAIT` | An answer takes well under a second; past 4 the tab goes ahead with the file. A failed request isn't repeated for a minute (`SCHED_TTL`, as for the schedule) |
| 200 players | `vorp.js` `LINES_MIN`, and the same in `stats.html` | The same floor as `build_sleeper_week.py`: a normal week has 400 or more |
| Wednesday to Tuesday | `snapshot_values.py` | A week's first good build from Wednesday on: after Monday night's game, before the next Thursday's. A failed Wednesday is made up on Thursday |
| 150 and 200 players a list | `snapshot_values.py` `MIN_ROWS` | The floors `build_redraft_data.py` has for the same lists |
| Half of the games left | `mispricing.js` `MOSTLY_OUT` | Judgement, a display cut: said on a Sell High card, and off the stash list |
| 5 named under the stash list | `waivers.js` `AWAY_SIZE` | Display |
| Under 4 games, or not seen for 2 finished weeks | `views/waivers.js` | When a stash line says how thin or old his season is. Display |
| Week 1 | `keeper.js` `planningOwnDraft` | Judgement: a draft that hasn't run on the platform by the end of Week 1 was held somewhere else |

## Checks

- **Every suite passes on the branch.** Phase 1 178, Phase 2 181, Phase 3 63, Phase 4 74, Keepers 67, moments engine 104, Pre-Season engine 123; shell 244, Stats 30, Draft 63, Pre-Season page 212, the new audit page 71; models 39, stamps 8, styles 6, syntax; all the Python suites (Weekly Report 31, Pre-Season 92, the weekly copy 6).
- **Season moments, both halves, after the last change:** 15,653 passed, 0 failed (69 moments, 51 kinds of missing data).
- **100 of the checks written with fixes 1 to 18 fail on today's code:** Phase 1 21, Phase 2 20, Phase 3 8, Phase 4 2, Keepers 6, models 2, builders 9, audit page 32. So do 31 of 650 season-moment checks in the five moments run on it. **15 of those added after Gemini's pass fail on the version it read:** Phase 1 2, Phase 2 1, Keepers 5, audit page 5, season moments 2.
- **Deliberate breaks:** 57 lines of the fixes (11 of them commit 10's) put back the old way, one at a time, in a scratch copy. A check noticed every one.
- **After each commit,** the engine and page suites pass, so the branch can stop at any of the first nine. Fixes 2, 4 and 8 were also taken out one at a time, and all three: the rest passes every suite. The season moments were run on the finished branch only.
- **Two real leagues** (the owner's keeper and redraft leagues, read from Sleeper), every tab before and after: what moved is what's listed above. Keepers, Draft, Pre-Season and Weekly are the same to the letter in the keeper league.
- **On GitHub, Dec 24:** the first run after the push failed one page check, "the rules box stays open when a number in it changes" (fix 18, K3); the same code passed everything on the second. The box learned that it's open from a browser event that comes a moment after the click, so a change in that very instant closed it. Nobody is that fast by hand. It now looks at itself when the tab redraws, with a check for that instant (audit page 72).
- **The first data build with the new builder, Dec 24, 7:05 am:** Travis Hunter counts (13 games: 16 targets, 12 catches, 123 yards, a touchdown and 45 rushing yards, 32.8 points in full PPR; the file from the day before had him at −2.0), and all 32 defenses have their fourth-down stops (0.66 a game). So the D/ST numbers of a league that pays for them count them, and the pages have stopped saying they don't. The checks that still expected the file from before failed on the new one; they go by the file's own columns now.
- **Found by that run:** the small print on the stash list, "last played week 14" (fix 8), counted the week being played. From Friday to Monday one missed game, or a bye, was enough for it, not two. It counts finished weeks now, and the season moments work the line out from the stats file for every stash (that check fails on the old rule). One rule in the test was short as well: in the league's last week, once a player's team has played, "DNP" is the right mark for a Doubtful tag, not "D". On the new data the season moments pass (15,858 checks, two of them after that correction), and so does every other suite.
- **Phone width (390 px):** Waivers, Buy & Sell, Trade Calc and Cheat Sheet looked at. No sideways scroll, no page errors.

## Gemini's pass, Dec 23

Each of its five findings, checked against the code before anything was changed:

| | Finding | Checked | Now |
| --- | --- | --- | --- |
| **1** (medium) | A keeper round with no open pick is priced at 0, in the Trade Calc and for what a keeper costs | **Not in the case it gives.** A round's price is what the best player left is worth there, whoever holds its picks. With every 9th in the owner's league taken by a keeper it's 1,991, between 2,166 for an 8th and 1,865 for a 10th. That does happen: 18 of 98 real keeper drafts had such a round. **It was 0 for a round the draft doesn't have:** a waiver add costs a 9th, also in a draft of 8 rounds (2 of 149 real snake keeper drafts have fewer than 9) | The price of the last round, on both tabs: that's the pick he'd take. Not the flat shift again, as suggested: that would be two prices for one pick |
| **2** | A renewed league's own draft was still discounted by 20% as if it were a year away, and an auction league's dollars were priced on the season after | Yes. It came with fix 7, which made those picks this season's | No discount before a renewed league's own draft, and none to set. Auction leagues take the Keepers tab's prices too; in season that's the same number as before |
| **3** | The sentence about this week's first downs goes away when `usage.json` doesn't load | Yes | It stays: it's about Sleeper's number, not about the file |
| **4** | Stats takes a short answer from Sleeper that the other tabs turn down | Yes. In the test league, with 15 players in the answer, one quarterback was 22.1 on the Cheat Sheet and 20.8 on Stats | Under 200 players counts as no answer there too |
| **5** | "Forget this league" leaves the league on the full pages | Yes, and so did syncing another one in its place | Both clear it |

What it couldn't check: `scoreLine` reads all four catch bonuses; Stats reads the RB, WR and TE ones and names a QB's as not counted. `max_keepers` is read in one place, for how many a team keeps; nothing takes the league's type from it.

These five change no number in the owner's two leagues today: every tab says the same as before them.

**Confirmation pass, Dec 23:** all five resolved, no new findings. It agrees that the Trade Calc between a renewal and the draft (below) can wait for January.

## Left as it is

- **Held until after Week 18, on the owner's word:** every model upgrade and the auction prices. The list, with the tests behind it: `docs/january-list.md`. With them: projections for Weeks 1 to 3 (F-B4, F-B8), grading (F-B5, F-B9), one build for both sites (F-B3), 2020's lost rank snapshots (F-B10, no effect).
- **This week's first downs are Sleeper's own, and those aren't a projection.** Found while checking fix 2; neither audit had it. Sleeper sends a tenth of the projected yards for every player, every season since 2018 (`rush_fd` = `rush_yd` / 10, the same for receiving and passing). Really it's about half: a back's rushes 2.6 a game against 5.0, 2021-2026; its other stats are all close. At a point a first down that is 3.3 points too many for a back, 2.7 for a receiver and 1.9 for a tight end. In the owner's redraft league this week's best lineups average 221 points; its teams have scored 181 a week this season, and with real rates it would be 193. Nobody's lineup changes, and it doesn't cost start / sit accuracy (56.05% of close pairs right as it is, 56.02% with real rates, 202,431 pairs). The number is the Stats page's on both sites, so it's a model change for both, held with the others. Until then the League and Cheat Sheet pages say it in a sentence, in leagues that pay for first downs (`firstDownNote`).
- **Dark mode** never turns on: the styles are there, nothing sets the class. Whether it should follow the phone or be a switch is the owner's pick, and every tab needs a look first.
- **ESPN:** a pick traded there shows its old owner until it's made, and the trade deadline isn't read. Neither can be checked from here.
- **Found while checking Gemini's second finding: the Trade Calc between a league's renewal and its draft.** It counts a player's whole season on top of what keeping him saves, though he's only his team's if he's kept. Jahmyr Gibbs, who can't be kept in the owner's league, would show 10,374 then and is worth nothing to anybody. The live site does the same. Nobody can see it before the league is renewed for 2027, and it needs a rule for leagues that draft somewhere else, so it's on the January list.
- **A league saved in the browser before this goes up** keeps its old type until it's read again: with Sync, or by itself once the last read is 6 hours old.
- **Up to 10 minutes between two tabs.** A tab keeps Sleeper's projections for 10 minutes and the Stats page keeps them until it's opened again, so after Sleeper changes a number two tabs can differ for that long.
- **Half a step on ESPN's "every N yards".** ESPN pays whole steps only, so a projection reads up to half a step high for each kind of yardage, much the same for everybody who gets that yardage.
- **Long plays and yardage bonuses** (40+ yard catches, 100-yard games) still count for the coming week only, and the page lists them.
- **A pick undone by the commissioner** stays on the live board until it's made again or the league is synced.
- **Past seasons' stats files** have no fourth-down stops until they're rebuilt; the Stats page counts 0 for them there.
- **The other trade pages** still show no injury status, as `season-moments.md` decided. Buy & Sell does now, because half of its score is points that injuries hold down.
- **The dynasty site** has the same "Playoffs" range that fix 17 replaces. Its change to the Weekly Report's small risers (`807bd86`) isn't brought over, since nothing it fixes is wrong here.

## Where I'd look hardest for my own error

- **Fix 4, the size.** A 1st more than doubles. The tests say the direction is right, but the Keepers tab guesses who'll be kept from today's values, and a 1st is only as good as that guess. In the owner's league Round 1 picks can't be kept, which is most of the jump.
- **Fix 3, a mix of two times.** Sleeper's number is live, our correction to it is from the morning. Stats has always done the same, so the tabs now agree, but if Sleeper moves a player a lot the correction was made for his old number.
- **Fix 2, early in a season.** The rates come from this season's box scores. After three weeks that is about 100 team-games, enough for a rate, but it was tested from Week 4 on.
- **Fix 7, the keeper case itself.** No keeper draft in progress was found to watch. Of 98 real drafts caught half way, 6 had picks out of order, which the old rule loses; none had keepers. `planningOwnDraft` turns on `currentWeek <= 1` for a league whose draft never ran on the platform, so one that drafts after Week 1 would plan next season for a few days.
- **Fix 14.** `exactStarts` decides who starts by Hall's condition over groups of positions, then places them. It was compared with every assignment tried by hand on 400 made-up rosters; ties go to the lower id.

## Not confirmed on a real league

ESPN, all of it (it can't be reached from here: ids are from the open-source client the adapter cites). A live keeper draft. A renewed league with traded picks and a set order (one renewed 2027 keeper league was found, with neither). Overlapping flexes: real rosters, made-up slots.
