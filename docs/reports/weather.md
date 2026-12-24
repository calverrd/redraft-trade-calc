# Change report: the dynasty site's Weather page here too, and the weather in this week's numbers (Dec 23, 2026)

Status: built and tested on a copy Dec 23, reviewed by Gemini Dec 24 (no blockers; see "Gemini's review"), then fitted onto the audit fixes that went live that morning (`e4d54a5`, `2b5e07d`) and tested again. The owner asked for the push at 7:21 am.

**Owner's ask (Dec 23):** "We added a weather page to the dynasty website. Can that be largely directly copied over to the redraft website?"

The page says what is already in Proj ("In Proj already: QB −16% …, don't take it off again"), so it can't come alone: the weather has to be in this site's weekly numbers too. That is also the standing rule for the Stats tab
("both sites are using the same thing"). The dynasty site has had both since Dec 23 (6c05060), reviewed by Gemini there with no blockers.

## What a visitor sees change

| Page | Before | Now |
| --- | --- | --- |
| Weekly → Weather (new) | nothing | The live forecast for every outdoor game, hour by hour from kickoff; what that kind of weather has done to fantasy points at each position since 2000; which of your players are in it; whether it is in the numbers yet |
| Stats → Projections; Schedule Edge's kickers | no weather | From 36 hours before kickoff, rain, snow, wind, heat and cold in the forecast move QBs, RBs, WRs, TEs and kickers by a percent. A chip on the player says how much, from 2% on. D/ST never moves |
| My League (lineup, power rankings, playoff odds), Cheat Sheet, Waivers, Trade Calc's lineups | no weather | The same percent on this week's points. My League's lineup says it beside the player ("weather −12%") |
| Trade values | no weather | This week is part of "points left", so they move a little: 56 points on a value of 5,000 for the receivers below |

Later weeks, next season's values, the draft tabs and the Weekly Report don't change. With no forecast in the file, every number is what it was.

## This week's numbers, before and after

Dec 24, 7:20 am, full PPR, 12 teams: this morning's build, Sleeper's numbers of the moment (every tab reads them live since the audit fixes), and the forecast of the night before. Two games have weather in them. **Texans at Eagles** (Thursday 7:15 pm Central): 0.6 inch
of rain, 14 mph wind. From 12 hours before kickoff the game-day share applies (−19% for QBs; the night before it was −16%). **Packers at Bears** (Friday noon): 28 degrees, 15 mph wind, at the day-ahead share.

| Player | Week 16 before | now | Trade value before | now |
| --- | --- | --- | --- | --- |
| C.J. Stroud, QB | 14.0 | 11.3 (−19%) | 2,172 | 2,157 |
| DeVonta Smith, WR | 12.1 | 10.3 (−15%) | 4,230 | 4,174 |
| Nico Collins, WR | 11.9 | 10.2 (−15%) | 5,061 | 5,005 |
| Tank Bigsby, RB | 10.8 | 10.5 (−3%) | 1,099 | 1,099 |
| Ka'imi Fairbairn, K | 8.6 | 7.8 (−8%) | | |
| Tanner McKee, QB | 7.7 | 6.2 (−19%) | 248 | 248 |
| Dalton Schultz, TE | 6.5 | 5.7 (−13%) | 80 | 80 |
| Caleb Williams, QB | 18.7 | 17.9 (−5%) | 2,721 | 2,704 |
| Jordan Love, QB | 17.4 | 16.6 (−5%) | 2,275 | 2,260 |
| Christian Watson, WR | 15.4 | 15.0 (−3%) | 5,790 | 5,779 |
| Josh Jacobs, RB | 15.3 | 15.4 (+1%) | 3,417 | 3,423 |
| Cairo Santos, K | 8.4 | 7.8 (−7%) | 18 | 3 |

Nobody outside those games changes by more than 12 trade-value points (values are relative). The weekend's games come in as they get within 36 hours.

## How much to trust it

Tested by the dynasty site before it shipped there, by a rule filed first, on seasons the numbers had never seen (that repo's `scripts/backtests/weather_proj`); not run again here, because it is the same number.

- **A small, real step.** With game-day forecasts for 2022-2026, squared error fell in 5 of 5 seasons on the older blend (−0.062 [−0.119, −0.006]) and in 4 of 5 on the number the page shows (−0.036 [−0.089, +0.022]); kickers 4 of 5 (−0.080
  [−0.136, −0.024]). In ordinary weather nothing moves.
- **In the games it touches** the old number ran 0.41 points too high; with the weather, 0.11.
- **It rarely changes who to start.** Pairs of players put in the right order: 66.96% against 66.92%.
- **Defenses didn't pass** and get nothing: their projection reads the other team's betting line, and the weather is in that.

## How it was carried over

Copied from the dynasty repo at 6c05060, and its "Early look" label for a game more than 36 hours out from cdb9c8a (Dec 24). Untouched: `scripts/proj/wx.py` (the forecast and the percents), `build_venues.py`, `build_proj.py`, `kdst_log.py`, `weather.py`, `data/weather-effect.json` (each kind of weather's change; by hand, once a
year), `data/venues.json` (kickoffs and stadiums; daily). `stats.html` has the tab's code (dynasty `index.html` lines 8835-9013) and that version's changes to Proj; every added line was compared with the dynasty's by script.

What is this site's own, and why:

1. **The tab is the Stats page showing another part of itself** (`stats.html?view=weather`, in a frame, as the Stats tab is), so there is one copy of Proj, the names and the league. `views/stats.js` now also sends who is on IR.
2. **`engines/vorp.js`** multiplies next week by the same percent, by position and by today's team, wherever a week has its own number; kickers in `data/kdst.json` too (the file has no weather in it). Not the flat rest-of-season rate.
3. **The forecast is asked for again before kickoffs** (`scripts/proj/refresh_wx.py`, in `week-refresh.yml`). The dynasty site rebuilds its projections on game days; here they are built once a day at 3 am Central, so a night game would have had a
   16-hour-old forecast at the day-ahead share. This changes only "wx" in `data/proj.json`. A game that has kicked off keeps what it had. A page left open takes the new forecast at the next tab (`model.js`).
4. **Five tabs in the Weekly section** are wider than a phone, so the open one scrolls into view (`app.js`); the Weather tab is drawn again when you come back to it after 10 minutes, as My League is.
5. **A game's button on the tab** scrolls the app's page, not the frame (`wxShow`): the browser stopped at the top of the frame.

If the forecast service doesn't answer: the last forecast stands in for a day, then the weather comes out, and the tab says so. Nothing else waits for it.

**Fitted onto the audit fixes (Dec 24).** They went live at 6:36 am and touch some of the same lines: 15 places in 9 files, none of them in the weather's own rules.

- `engines/vorp.js`: the weather's helpers stand in front of `siteWeeks`, and the result has both new fields. The percent is applied where it was, now on Sleeper's live line.
- `model.js`: the table is made again for a new forecast and for a new usage file.
- `views/stats.js`: "Open full page" on the Weather tab gets the league as the Stats tab's does, and says "Open the Weather tab to read it again".
- `stats.html`: the note under Projections has both new sentences.
- The rest is tests, counts and notes. The season check reckons this week with Sleeper's live line and the weather.

Two more commits went live at 7:37 am (the keeper rules box, the notes on the stash list, the checks that go by this morning's stats file). Nothing in them met the weather: every other suite and 30 of the season check's cases (3,804 checks) were run again on the two together, and GitHub runs all of it on the push.

## Hand-set numbers

All the dynasty site's, unchanged; its NUMBERS N202 to N206 say where each comes from. In the numbers: 36 and 12 hours, four hours from kickoff, 24 hours for an old forecast, and the shares by kind of weather (fitted) are in `wx.py`. On the page: 2%
before a change is shown (`WX_CHIP` in `stats.html`, `WX_SHOWN` in `vorp.js`), 10 / 5 / 2% for the levels. New here: none.

## Checks

| | |
| --- | --- |
| `tests/site/check_weather.mjs` (new, 113) | The tab in the app with a synced league: 740 games read by the rule, the hours in three time zones, one request an hour, your players and not your IR, 1280 / 390 / 360 px, dark. **Next week's points are the same on My League, the Cheat Sheet, Waivers and Stats → Projections for every player, in three scorings, with the weather and without** |
| `tests/site/check_models.mjs` (50, 11 new) | The engine against the page with weather in the file: every scoring, no mix, another team's game, last week's file, kickers, defenses |
| `tests/proj/test_wx.py` (19), `test_venues.py` (19) | The dynasty site's own tests of the scripts, less two that need files that aren't here |
| `tests/proj/test_refresh_wx.py` (new, 7) | The refresh gives what a build would, for every week of 2026; touches nothing else; a dead service, an old forecast, another season's schedule do no harm; the build of the morning after keeps what a played game had |
| `tests/site/check_moments.mjs` (17,170) | The tab at all 69 moments, with made-up weather in every one's numbers and in the test's own reckoning of them; three new kinds of missing data (forecast service, schedule, table) |
| The rest | phases 1-4, keepers, preseason, shell, draft, stats page, audit page, stamps, syntax, style sheet, every Python suite: all pass |

**On the real forecast.** The service was asked from a browser late on Dec 23, for all nine outdoor games of Week 16, and its answers were put through both pieces of code. This site's refresh script writes the dynasty site's live block for Texans at Eagles
to the last digit (0.6 inch, 14 mph, QB −15.9, RB −2.6, WR −12.3, TE −10.3, K −6.9). The tab reads all nine: Texans at Eagles and Chargers at Dolphins big, Packers at Bears and Browns at Ravens some, Panthers at Steelers and 49ers at Chiefs slight, three with no effect.
One of the four requests failed the first time (a connection timeout); the tab has a Try again for that, and the script tries three times. On GitHub the checks also ask the service once.

Broken on purpose, 18 ways, each caught: the weather counted twice, taken from another week, missed for the Rams, for kickers, given to defenses, to the flat rate, left out of the page; a refreshed forecast not noticed; a player on IR in "Your
players"; the build's time shown for a refreshed forecast; the game buttons and the header on a phone; no redraw; My League silent about it; rain read an hour early; the refresh in the wrong time zone, changing the build's date, or emptying the
weather when it has no schedule.

**Found on the way, and fixed here:** with no projections file, the tab said "the last projections run (Invalid Date Invalid Date) had no forecast". The dynasty site's tab says the same when its file doesn't load; not touched there.

## Gemini's review, Dec 24

No blockers, on the version before the fit. Each of the seven questions, as answered:

| | Answer | Then |
| --- | --- | --- |
| Once, never twice | Confirmed | |
| The refresh | Confirmed: games to come are asked for again, a game that has kicked off keeps its forecast and its time | |
| **The next morning** | "Verify one line before pushing": the build reads the last file from where it writes the new one, so `build-data.yml` has to copy it there first | **It does**, three lines above the build (`cp data/proj.json data/lines.json /tmp/projout/`), since Dec 22. Two checks now hold it: the workflow has the copy before the build, and a build made from a refreshed file keeps the played game's forecast and its time. Each fails with its half taken out |
| The two pages agree | Confirmed. What is left: a player who changes teams during the day, until the 3 am build | |
| One page, two tabs | Confirmed. `depth.json` is still read on the Weather tab, for nothing | Left: small, and harmless |
| The jobs | Confirmed: a crash can't commit a broken file | |
| Wording | Confirmed | |

## After it goes live

Run **Refresh weekly projections** by hand once: it puts the current forecast in within a minute. (The nightly build of Dec 24 never started and was run by hand at 7:01 am, so the rest is today's.) After that the forecast is asked for again before each group of kickoffs (Thursday
10:47 am, 2:17 pm and 5:55 pm Central) and in every nightly build.

## Where I'd look hardest for my own error

- **The real service was read once.** Its answers were copied into a test copy of the site, not fetched by it, because the site can't reach the service from where this was written. Look at the tab once live.
- **The service turns an address away once it has asked too much in a day.** The browser I used on Dec 24 got that answer. GitHub's machines share their addresses, so a refresh could get it too: then the last forecast stands in for a day, and the job's log has a warning. The dynasty
  site runs the same risk. Visitors ask from their own address.
- **The two sites can differ for a few hours**, because they ask for the forecast at different times.
- **A player who changed teams this week** gets the weather of his new team's game on both pages, but My League still counts his old team's games (older than this change).
- **Two copies of the code.** A change to the weather on one site has to be made on the other. In January the dynasty site refits the shares and looks at heat by itself (its J45); copy `wx.py` and `weather-effect.json` then.
