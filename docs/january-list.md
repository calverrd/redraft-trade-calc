# January list (after Week 18)

Status: Dec 24, 2026, 8 am. Two audits on Dec 23 (Fable's and Claude Opus's, merged) found bugs and possible model changes. The bugs are fixed and live, see
`docs/reports/audit-fixes-dec23.md`. This is the rest. The owner's word (Dec 23): "Hold model upgrades and auction prices until after Week 18." As always: a change report,
Gemini's pass, and nothing goes up until the owner types "push".

**Read this first: part of the list is built or tested, in two other chats.** The night work went live later that day; the upgrade tests aren't built. Check `git log` and `docs/reports/` before you start.

- **The night work** (Dec 24, reviewed by Gemini, live): item 3 for one-QB leagues, items 5 and 6, the playoff odds of item 11, and ESPN's trade deadline. Its change report: `docs/reports/later-weeks-auction.md`.
- **"Upgrade tests"** (Dec 24, pass rules written first, findings only): items 2, 3, 4 and 6 again, on more data than the audits had. Its numbers are the ones below. The report, its plan, a patch and the auction
  curve's numbers (`Upgrade tests.md`, `Upgrade test plan.md`, `Schedule Edge change on top of the weather.patch`, `Auction curve kit.zip`) are the owner's files, not in the repo. Ask for them.

| # | What | On Dec 24 | Needed |
| --- | --- | --- | --- |
| 1 | The Trade Calc between a renewal and the draft | Built Dec 31, held (`docs/reports/keeper-calc.md`) | Before the keeper league is renewed for 2027 |
| 2 | Next season's values | Built Dec 31 for one-QB leagues, held (`docs/reports/keeper-calc.md`, point 10; checked again as J121). Superflex: open | Right after Week 18: the experts' new draft list has come between Jan 10 and 27 |
| 3 | Auction prices | One-QB: live. Superflex and keeper auctions: tested, passed, not built | Before August 2027 |
| 4 | Projections for Weeks 1 to 3 | Tested, passed. Held for the summer | Before September 2027 |
| 5 | First downs at the real rate | Live here, not on the dynasty site | |
| 6 | The Schedule Edge in later weeks | Live (the night work's version) | |
| 7 | Sleeper's next game in the Role Forecast | Open | Any time |
| 8 | Grade what's live | Open | Any time |
| 9 | The last game nudges Tuesday-to-Thursday numbers | Open | Any time |
| 10 | Expert ranks in the weekly number | Open, needs permission | |
| 11 | Untested ideas | Playoff odds: live. The other two open | Any time |
| 12 | The weather shares | Open | January, with the dynasty site |
| 13 | Draft Board: Players and Odds | Live | |
| 14 | One engine for both sites | Planned, not built (`docs/one-engine-plan.md`) | The dynasty site's January merge |

**Before you build**

- **2026 Weeks 16 to 18 are the one clean check left.** No test below has seen them. Finish a change first, then grade it on them once.
- **The Stats page's models are shared with the dynasty site.** "Both sites" below means: change one, change both; `tests/site/check_models.mjs` holds the numbers together.
- "Miss" = how far off on average, in PPR points a game (dollars for auctions). [Brackets] = 95% range; one that doesn't cross 0 is a real difference.
- F-numbers are Fable's findings. The audits themselves aren't in the repo.

## The list

**1. The Trade Calc between a league's renewal and its draft.** It counts a player's whole season on top of what keeping him saves, though he's only his team's if he's kept. In the owner's keeper league Jahmyr Gibbs
can't be kept, so he'd be worth nothing to anybody then, and he'd show 10,374. Nobody can see it before the league is renewed. It needs a rule for leagues that draft somewhere else. (Found while checking Gemini's second
finding; Gemini agrees that it can wait.)

**2. Next season's values.** Next year = 0.6 x redraft + 0.4 x dynasty value (`keeper.js` `VALUE_BLEND`), set by judgement. In the owner's one-QB league it puts quarterbacks 11 places too high on average (Brock Purdy
by far the most). Tested, passed in two steps: now, 0.2 / 0.8 for the order and the usual August places for the price; from late January, the experts' new draft list. Early each January the feed shows last season's list
again, so the switch needs a guard. Superflex is a judgement call. The weekly copies of FantasyCalc's values (`scripts/snapshot_values.py`) are for checking this too.

**3. Auction prices from real auctions** (F-A1, F-U9). The formula spreads the money by value over replacement to the power 1.2 (`auction.js` `ALPHA`), a hand-set number. Tested on 2026's real Sleeper auctions, with
prices that only knew 2022-2025:

| Miss a player, $200 budget | One-QB (90 auctions) | Superflex (159) |
| --- | --- | --- |
| Today's formula | $5.74 | $6.18 |
| The same formula at 0.7 | $4.90 | $3.89 |
| A plain table: the usual price at his ADP | $4.18 | $3.74 |
| **A curve: place in ADP, position, league shape** | **$3.55** | **$2.95** |

In keeper auctions the curve misses by $3.41, the formula by $6.58, and Flat should be the default there, not Top-Heavy. One-QB missed one part of its own rule: the top 12 went for $3.40 more each than the curve says,
and the limit was $3. The night work has its own curve for one-QB leagues (`marketDollars`). Keep one version. The audits' smaller test (17 and 89 auctions) pointed the same way.

**4. Projections for Weeks 1 to 3** (F-B4, F-B8, F-S3). **Tested and built Dec 31, 2026 (J124); held, live by September 2027.** The site's own model trained on those weeks, with his August draft place (and the experts' place once
the week's list is out), misses by 3.26 points a game against 3.50 for the draft place, better in nine of nine seasons (4.06 for points so far, a weak rival: see the plan); on a Tuesday, before the injury report, 3.30. Plan, result and what the pages do:
`scripts/backtests/early_weeks/PLAN.md`. Left over:

- Trade values, the trade finder, the calc's record and the playoff odds don't use these numbers before Week 4: none of them was tested that early.
- The weights are fit through Week 15 of 2026; `weights.py` is run again in the spring refit.
- `build_sleeper_week.py` goes on asking Sleeper for last season's Week 18 until the first build of a season (now the morning after Week 1), because it takes season and week from the old rest-of-season file.
- A player with no game yet still has no rest-of-season number, as later in the season: 2 to 7 of the first ten rounds' 120 picks a year.

**5. First downs at the real rate. Both sites.** Sleeper sends a tenth of the projected yards for every player, every season since 2018; really it's about half that (a back's rushes 2.6 a game against 5.0). In the owner's
redraft league, a point a first down, best lineups read 221 points in Week 16 where real rates say 193. The night work replaces them, long plays and yardage bonuses too (`engines/extras.js`), and takes out the sentence
that says so now (`vorp.js` `firstDownNote`). The dynasty site has the same thing.

**6. The Schedule Edge in the later weeks** (F-U8). Today only the coming week knows the opponent. Tested twice on the site's own later-week numbers: squared error -0.41 [-0.71, -0.10] and -0.31 [-0.60, -0.01], better in
4 of 5 seasons both times. Nearly all of it is quarterbacks (-1.74 [-2.59, -0.91], 5 of 5). There are two versions, the night work's and the patch in the owner's files. Keep one.

**7. Sleeper's next game in the Role Forecast's points a game. Both sites** (F-U5). Miss -0.18 for backs, -0.08 receivers, -0.07 tight ends, 2021-2025, better in 5, 4 and 5 of 5 seasons and again in 2026. That's with
Sleeper's last number before kickoff; expect about half with Tuesday's (Fable's figure).

**8. Grade what's live** (F-B5, F-B9, F-B3). No number moves. What the site showed each morning is already saved: `proj.json`, `sleeper_week.json` and `lines.json` are committed daily, so never squash the history. A
script that grades them is missing. In Weeks 15 and 16 the rest-of-season model uses Week 14's weights, which was never graded. And the two sites build their projections hours apart: 16 of 472 players differed by more
than 0.05, by 0.34 at most. One build for both, or a daily check that they match.

**9. The last game nudges Tuesday-to-Thursday numbers** (F-S6). Small: miss -0.09 quarterbacks, -0.04 tight ends, -0.03 backs, nothing for receivers.

**10. Expert ranks in the weekly number. Both sites** (F-U3). Doubles that model's gain over Sleeper (squared error -0.276 against -0.136). Off on the owner's choice, and it needs FantasyPros' permission first.

**11. Untested ideas.** Sleeper's own projection for two weeks out (gradable from the weekly copies in 2027); waiver bids from real bids: done Dec 31, 2026 (J126, `scripts/backtests/faab_bids`: a price from what a man adds does no better than a plain table of what leagues paid, so the table is on the page and the 4% is gone; J128, `scripts/backtests/crowd`: how many leagues pick a man up says too little beyond our own number, so nothing was added). Playoff odds from rosters instead of points
scored are live, from the night work.

**12. The weather shares. Both sites.** In January the dynasty site refits them and looks at heat by itself (its J45). Copy `wx.py` and `weather-effect.json` here then (`docs/reports/weather.md`).

**13. Draft Board: Players and Odds** (Dec 24, `docs/reports/draft-views.md`). Players grey out as they're drafted, a heat map of who will still be there, and what waiting a turn costs. Tested, passed, live. The dynasty site has the same
views. In August, look at the first real draft on it.

**14. One engine for both sites** (Dec 24, `docs/one-engine-plan.md`). The weekly models get changed once, on the dynasty site, and copied here. Gemini confirmed the plan and the owner made his calls on Dec 24, and
skipped Fable's read of it; five checks to do before building are near its end. Its order matters: the dynasty site's January merge, then the branch `dec24-same-numbers` goes in here, then the shared data. The owner's word again that day: that branch waits until after Week 18.

## Bugs that are left, and why

- **Players without an NFL team still got projected points** (found and mended Dec 31, held; J125, `scripts/backtests/no_team/`). The rest-of-season file keeps the last team a man played for, so one who has been cut was projected at his old
  chance of playing (14 of them on Dec 31), and Waivers could name one ("QB · FA"). Now he gets 31% of it. The dynasty site's Cheat Sheet has them at 0 already.
- **Dark mode never turns on.** The styles are there, nothing sets the class. Follow the phone, or a switch? The owner's pick, and every tab needs a look first.
- **ESPN:** a pick traded there shows its old owner until it's made. ESPN couldn't be reached to see what it sends. (The trade deadline is read since the night work.)
- **Kickers** (Dec 24, tab audit): the league pages take a team's kicker from its last game, Stats takes the one Sleeper projects. On Dec 24 they differed for two teams.
- **Minimum bids** (Dec 24, tab audit): Waivers can say "$0" in a league whose lowest bid is $1; `waiver_bid_min` isn't read. (Dec 31: the page names no bid any more, but the table of other leagues' prices can still say $0.)

## Never seen live yet

These are fixed and tested on made-up leagues. Look at the first real one:

- **A live draft with keepers on the board** (fix 7). None was running anywhere: 98 drafts were caught half way in about 111,000 leagues, and none of them had keepers.
- **A renewed keeper league** with traded picks and a draft order of its own (fix 7).
- **Anything on ESPN.**

## Looked at, not worth doing

Scaling the weekly correction for other scorings (F-U1: 0.2% at best). A bigger Schedule Edge number (F-U7: no gain for one game, under 0.1% over four weeks). Newer seasons counting more for kickers (F-K1: no gain,
4 of 8 seasons). The seven lost 2020 rank snapshots (F-B10: 0.01 points). Quarterbacks on Buy & Sell: our number adds nothing to the experts' ranks there, and whether experts beat the trade market can't be tested until
there's a season of saved values.
