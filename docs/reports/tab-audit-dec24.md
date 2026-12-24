# Change report: every tab walked with real leagues (Dec 24, 2026)

Status: live Dec 24, 2026 (`1d9e94e`), after Gemini's pass and the owner's "push". Fable hasn't read it yet. The audit began on main `a501b8b`; the Draft Board's Players and Odds views went live during it, so the branch was moved onto `9e5e603`
(the same changes, line for line, apart from the `?v=` stamps) and those two views were walked too.

**Owner's ask (Dec 24):** "Audit the redraft website. Walk every tab with my real leagues on phone and desktop. Fix bugs only, on your own branch. Leave the branch dec24-same-numbers alone, don't change any models, and don't push. Double check your work. Backtest what needs to be done."

**Gemini's pass (Dec 24):** no blockers, six questions answered, nothing to change. One line in it is too broad: it says fixes 1 and 3 both leave trade values and replacement levels alone. Fix 1 does. Fix 3 moves them a little, see "Numbers that moved".

## What was walked

All 12 tabs at 390 px and 1280 px in the owner's two Sleeper leagues this site can sync (a 10-team keeper league that plays the median, a 12-team superflex redraft league with yardage and first-down bonuses), and in a third
one, a dynasty league with four divisions, kickers and defenses, read as if it were a redraft league. Real answers from Sleeper, saved so that two versions of the site see the same ones. Every kind of button and menu was pressed (two of each kind, up to 20 choices of a menu, about 70 controls a tab at most): 2,307 looks at a
page, plus every fold opened and every tab at 320, 360, 430 and 820 px. Then the two leagues again tonight during the game, on Friday, Sunday, Monday night and Tuesday, in Weeks 17 and 18, after the season and in the spring, with the clock and Sleeper's schedule moved on.

The weather forecast and the web fonts couldn't be reached from the workspace, and ESPN neither, so the live forecast and the owner's ESPN league are not covered.

## Fixed

| # | What a visitor saw | Why | Now | Commit |
| --- | --- | --- | --- | --- |
| **1** | A player with no game yet this season was nobody: "no projection" in a lineup, not on Waivers or the Cheat Sheet, while Stats > Projections had him. This week Pittsburgh's starting quarterback, 11.8 to 15.9 points depending on the league; in Week 7 it was Josh Jacobs' first game back | The league pages read players from the rest-of-season file, which starts with a player's first game | This week's number by the rule everyone else's follows, the same as on Stats. Nothing for later weeks (there's no rate to go on), so the rest-of-season Cheat Sheet and the trade finder leave him out. No value, rank or replacement level moves | 4 |
| **2** | The wrong NFL team beside 29 players' names: a quarterback traded to Atlanta read IND on Waivers and the Cheat Sheet. And the Rams were "LA" beside players, "LAR" beside their defense | The file has the last team he played for | Sleeper's team as of today; none = "FA" | 2 |
| **3** | The same players kept their old team's bye, games and later matchups | As above. The weather and the kickoff locks already used today's team | Today's team everywhere. The Rams' bye is found under both codes | 3 |
| **4** | "won" beside a team 52 points up while the other still had a man on the field ("<1%"), and the other way round "lost" | The chance rounded to exactly 1, which the page reads as over | A game with points still to come can't reach 0 or 1. ">99%" until it's over | 1 |
| **5** | "No league synced" at the top of 11 of the 12 tabs, with the league loaded, whenever the page was opened or reloaded there | Only the League tab set the label | Every tab does | 1 |
| **6** | "Points for bonus_rec_yd_100, rush_td_50p, pass_int_td...": Sleeper's codes in the notes on My League, the Trade Chart and Stats | Six had names, 30 didn't | "100-yard receiving games, 50+ yard rushing touchdowns, interceptions returned for a touchdown" | 1 |
| **7** | "-0", "-0.0", "−0.0" (Waivers, Stats, the 2026 look-back, "if you wait" on the new Draft Board) | A sign on a number that rounds to nothing | No sign on a zero | 1, 10 |
| **8** | A mistyped league ID: "Sleeper /league/123: HTTP 404" | Sleeper answers with a 404, not with nothing | "Sleeper found no league with that ID." | 5 |
| **9** | A name tapped in the Weekly Report opened an empty Trade Chart, for seven players | "Oronde Gadsden II" there, "Oronde Gadsden" on Sleeper | Without the II, then by last name | 5 |
| **10** | "on Mr. Smith , not ..." | A team name typed with a space at the end | Trimmed when the league is read | 1 |
| **11** | The Trade Calc's settings ran off the side of a phone narrower than 385 px (an iPhone 13 mini is 375) and the page slid sideways | A slider has a least width of its own | It shrinks with the row | 6 |
| **12** | "12-" on one line and "2" on the next, beside long division names | The record could wrap | One line | 1 |

## Numbers that moved

The whole value table of each league from both versions, on the same data at the same minute:

- **This week (16):** two players, both from fix 1. Pittsburgh's quarterback 0 to 12.3, 14.0 and 15.9 in the three leagues, a Baltimore tight end 0 to 2.9, 4.9 and 3.6. Nobody else.
- **Week 17, from fix 3:** 150 players by a little. The most: the quarterback now in Atlanta, 6.0 to 7.0, 6.9 to 8.1 and 7.9 to 9.2; the one he left behind in Indianapolis, 11.1 to 10.5, 13.4 to 12.6 and 13.8 to 13.0. Everyone else under 0.4.
- **Trade values, from fix 3:** none by more than 14 on the 10,000 scale in the three leagues (2,477 to 2,463).
- **Again on the day's later data** (`b661619`): the same two players in Week 16, the same sizes in Week 17, 14 at most in the leagues. With no league synced (12 teams, the site's own settings) up to 42 (Breece Hall 2,792 to 2,834):
  a receiver's rest-of-season points moved by 0.01, just below a back's, so the last flex starter became a back and the backs' replacement level fell from 20.7 to 19.4. That step was always in the rule; any 0.01 can set it off.
- **No advice changed** for the owner's teams: same best lineups, same claims in the same order, same chances to win, on both sets of data. The Stats page's own numbers are the same to the last digit.

## Backtests

`scripts/backtests/tab_audit/`: Sleeper's archived projections and results, nflverse's weekly rosters, 2021-2025 and 2026 to Week 15. Weeks 16 to 18 of 2026 weren't opened.

**Fix 1.** From Week 4 on, players with no game yet that season whom Sleeper projects:

| Projected | Cases | Projected, on average | Scored | Miss with his number | Miss with nothing |
| --- | --- | --- | --- | --- | --- |
| 1 to 5 | 141 | 2.4 | 3.1 | 3.02 | 3.19 |
| 5 to 10 | 24 | 7.4 | 5.2 | 4.16 | 5.21 |
| 10 or more | 48 | 15.0 | 12.8 | 5.26 | 12.81 |

Squared error is lower with his number in all 6 seasons (5 points and up). About 12 such players a season, 38 of the 72 quarterbacks. They score about 2 points less than projected, so read the number as a little high. The
archive holds Sleeper's last number before kickoff, and 71 of the 72 played: a number read on Wednesday knows less, and that part isn't measured.

**Fix 3.** About 105 player-weeks a season belong to somebody whose team isn't the one he last played for. That week the old team was off and the new one played 52 times in 633, and 17 of those men played; the other way round
twice. It's about being right, not about points: they average 2.

## Double-checked

- **Every fix has a check that fails on the old version:** `tests/engines/check_tab_audit.mjs` (new; 34 pass here, 21 fail on the live version) and the last section of `tests/site/check_audit_page.mjs` (95 pass, 13 fail there). Both take a folder: run them on a copy of main to see the failures. One line has no check of its own: the zero without a sign in `report.html` (part of fix 7).
- **The numbers behind the pages, worked out again without the site's code:** standings, points and all-play records; who is alive in each bracket; pick ownership; the keeper cost and years left of all 159 rostered players in the
  keeper league (four are "collisions", bumped as the page says); all 414 draft picks on the boards; every best lineup by a different method (an assignment solver), every win chance, the power rankings, and the waiver claims with
  their drops by brute force. No differences.
- **Points a player really scored,** the Stats page against Sleeper, Weeks 1 to 15: 1,947 of 1,950 player-weeks the same in the keeper league, 2,647 of 2,653 in the third one. In the redraft league 2,135 of 2,342: nearly all the rest are 40-yard
  plays and interceptions returned for a touchdown, which the page says it doesn't count. Defenses 413 of 422.
- **The whole test suite on the finished code** (commit 10): all 39 files pass. The season moments (145 runs: moments of a season, odd leagues, missing or old data, some at phone width): 17,382 checks, 0 failed.
- **The walk again on the finished code,** with the day's later data and fresh answers from Sleeper: the same way, in all three leagues on phone and desktop, 2,325 looks. No page errors, no sideways scroll, no odd words.
- **The Draft Board's new views** at 320, 360, 390 and 1280 px in all three leagues: every tile's pick or "keeper" against Sleeper's own picks, 448 of 448; no player's odds go up from one pick to a later one; nothing past the edge.
- **Re-reading the change** found one slip of its own: on the Tuesday after a player's first start he read "no game left this week". Fixed in commit 8, with a check.

## Found and left alone

- **Replacement level moves in steps** with two weeks left: see the 42 points above. A model question, so it isn't touched here.
- **Stats and the league pages still disagree on 135 players this week.** By its name that's what the branch `dec24-same-numbers` is for, so nothing here touches it. 132 are players Sleeper has under a point, mostly backup
  quarterbacks: 0 on the league pages, up to 7.6 on Stats. Two are backs on IR whom Sleeper projects to play: 6.7 to 10.3 for one of them on the league pages, 0 on Stats. If that branch also adds the players of fix 1, drop commit 4 here.
- **Kickers:** the league pages take each team's kicker from its last game, Stats takes Sleeper's. This week they differ for Pittsburgh and Washington. None of the leagues the owner can sync here starts a kicker.
- **Minimum bids:** a league with a $1 minimum still sees "$0" bids on Waivers (`waiver_bid_min` isn't read). The owner's keeper league has none.
- **Four players** whose first name differs between the two sources (Palmer, Knight, Ogletree, Tinsley) would read "FA" in the Weekly Report if someone had them. Nobody in the three leagues does.
