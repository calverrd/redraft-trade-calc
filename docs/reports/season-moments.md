# Change report: every tab at the odd moments of a season (Dec 22, 2026)

Status: **live since Dec 23**, on the owner's OK. Reviewed once (Gemini, Dec 22); this is the version after that review.
**Follow-up of Dec 23, injury status (its own section below): live since Dec 23, on the owner's OK. Gemini confirmed it the same day, no blockers.**

**Owner's ask (Dec 22):** "Normal audits read the site on an ordinary day. The bugs we keep missing only show up at odd moments: games in progress, playoff weeks, ties, missing data." Run this site through a check like the
dynasty site's, fix what it finds, wrong numbers and wrong start / sit advice first. Bug fixes only: no new features, no model, projection or ranking changes.

## The check

`node tests/site/check_moments.mjs` (adapted from the dynasty site's; `tests/site/moments.mjs` builds the made-up league, `tests/site/fixtures/sched-2026.json` has the real 2026 schedule with kickoff times). It opens the real pages with
the clock set to a moment, answers for Sleeper, ESPN and every data file as of then, and reads all 19 views at 1280 px, and at 390 px for fourteen of the cases. No network. Two halves, about ten minutes each (`SHARD=1/2`, `2/2`); a job
of its own in `checks.yml`.

- **69 moments** (65 until Dec 23, see the second follow-up): Thursday night to Tuesday morning of a playoff week, 8 minutes after a kickoff, Weeks 1-4, a bye week, the last regular week, every playoff week, championship week to its last kickoff, a Week 18 final, January to August;
  ties, a commissioner's change, re-seeded brackets, two-week rounds and finals, byes, divisions before and after the bracket, a median game, superflex, kickers and D/ST in two scorings, an auction, ESPN; a starter ruled out, one hurt mid-game;
  players on IR whom Sleeper projects to return, on a Wednesday, a Saturday with games on and a Monday; a starter ruled out of Monday night's game (Dec 23).
- **54 kinds of missing data:** Sleeper down in part or in full, its projections cut short, no bracket, lineups or their points never read, and each data file missing, empty or a week old; since the Weather tab (Dec 23), the forecast service, the stadiums and the table of what weather has done. Plus a league saved days ago, the same with Sleeper down, an ESPN league last synced
  on Tuesday or the week before, a page left open overnight, one failed request, half a sync.
- **At each one:** no page errors, junk values, endless "Loading" or endless requests; the right week; nobody whose game has started is offered, moved or shown without his points; each number is the data file's in the league's scoring, kickers and defenses included;
  lineups, bids, trades and power rankings recomputed a second way; odds add up, and 100% / 0% only when settled; old or missing data is said, on every tab that uses it, and today's data gets no warning.

**Result, Dec 23:** the live version failed 1,053 of 13,169 checks; this change passes all 13,254 (some checks only run when a page shows the thing they check). The version reviewed on Dec 22 failed 90 of the same 13,254, all in cases and questions added since.

`tests/engines/check_moments_engine.mjs` (91) tests the rules themselves; `tests/site/check_models.mjs` has eighteen more that hold kickers and defenses in a league's scoring to the Stats page, to nine decimals; `tests/report/test_report_redraft.py` has eight more for the Weekly Report's week.

This site shows no win chance for a single game, so "two teams add up to 100%" was checked as: playoff chances add up to the league's playoff spots, and bye chances to its byes.

## What was broken, and the fix

Worst first. "Before" is the live version on Dec 22.

| # | What a visitor saw | Why | Now |
| --- | --- | --- | --- |
| 1 | During games: lineup and weekly Cheat Sheet kept offering players whose games had started | Pages read only the morning's file | Sleeper's schedule says who has kicked off (`engines/gameClock.js`). Starters who have started keep their spot and real points; nobody else who has can go in (`engines/lineup.js`) |
| 2 | The morning after a game, a starter who had played read "0.0 · bye" and was swapped out; the week's total dropped his points | The file has no game left for him, and that was read as a bye | As above: he shows his points, "bye" only for a bye |
| 3 | Waivers offered streamers who had already played, and bids counted points they can't score. The Trade Calc's "projected starting lineup" had the same fault | As 1 | Streamers: only games still to come. Bids and trades count a player who has started from next week |
| 4 | In a league with its own kicker or D/ST scoring, My League, Cheat Sheet, Waivers and trade values used standard scoring, any day of the week. The Stats page had it right (one defense: 14.8 there, 10.2 elsewhere) | The daily file has them in standard scoring only | `engines/kdst.js` gives them in the league's scoring: the Stats page's formulas on the same files. If those files don't load, the standard numbers stay and the page says so |
| 5 | Late scratches could stay in the lineup. Friday's and Saturday's weren't caught at all | The refresh was set 7 to 27 minutes before the inactives lists come out, so it worked only when GitHub ran late; none on Fridays and Saturdays | A refresh between the list and every kickoff from Week 4 on, even if GitHub starts it 50 minutes late |
| 6 | From Friday, the Weekly Report became an edition on one or two games of the new week | It took the newest week in the stats as finished | It recaps the last week with every game final |
| 7 | Rest of season: Monday's partial scores stood as final; from Friday a team's number left out everyone who had played | As 2 | Points so far plus the best lineup still to play, and the page says the week isn't over |
| 8 | A week-old file, a file that didn't load, or a league saved days ago looked like today's. On championship Sunday one failed file read "No fantasy weeks left" | Nothing compared dates; a failed read was remembered for the whole visit | Each page says what is old or missing and since when; a failed file is asked for again; every tab reads an old Sleeper league again first |
| 9 | A sync that half failed replaced a good saved league with one missing weeks | Failed weeks were stored as empty | Asked for once more, then the last sync's rows stay; if there are none, the page says which weeks are missing |
| 10 | Playoff chance 100% (or 0%) weeks before it was settled; the same for byes | 10,000 simulations agreeing was read as certain | 100% and 0% only when no result left can change it; else >99% and <1%. With divisions, only once the bracket is set (next section) |
| 11 | Two-week rounds and two-week finals ended the season early, so no lineup in the semifinal | One week per round was assumed | The league's own setting |
| 12 | Wrong seeds after the season in leagues with divisions or seeds set by hand | Seeds were worked out from the table | The league's own bracket |
| 13 | January's and August's NFL weeks read as league weeks; Weeks 1-3 showed an empty lineup for the week after | Sleeper counts the NFL playoffs and preseason from Week 1 again | Season over / not started is said; Weeks 1-3 say when projections start |
| 14 | On the Tuesday after the last regular week, odds were still simulated | Records move on before Sleeper's week number does | A week that's over counts its real scores |
| 15 | A schedule up to 20 minutes behind right after a kickoff | Sleeper's servers hand out saved copies | The current one is asked for (`?t=`), also for rosters and this week's scores |
| 16 | Small: "94% to play" beside a matchup projection, "tier undefined" (Pre-Season), K and D/ST streamers in leagues that start none, Stats asking for a file without pause when it was empty, "Loading" for good when stats failed, the Keeper board 10 px too wide on a phone, a long league ID outside its box | | Fixed |

### After the first review (Gemini, Dec 22)

Both points held. Each was made to fail in the check first, on the reviewed version.

| Point | What was wrong there | Now |
| --- | --- | --- |
| Leagues with divisions could read 100% or 0% too early | "Settled" went by record alone. Sleeper and ESPN put division winners in first, and leagues have rules of their own | Such a league shows >99% and <1% until its bracket is set. Between its last game and the bracket: "—", and the page says why |
| Only one view said that this week's lineups hadn't been read | Waivers, the Trade Calc and the power rankings counted every spot as open. In a championship week with an unread lineup, Waivers offered a quarterback for +13.1 points to a team that may have played one | The week is left out of bids, trade totals and power rankings, and each page says so; in the league's last week there are none |
| Found on the way: the lineup known, its points not (an ESPN league synced on Tuesday and opened on Saturday) | Power rankings and trade totals were too low by what those starters had scored, without a word | No number for that team's week, and nobody's average counts it; the Trade Calc says what its totals leave out |
| Found on the way: the Trade Calc and the rest-of-season view have this week's points in them too, but didn't say when the files behind those points, or Sleeper's schedule, were old or missing | The check had asked only some of the tabs that use a file | Both say it, and the check asks every tab |
| Found on the way: "in your league's scoring" for a league that also scores fourth-down stops | No data file has them, so they were never in it | The pages name what a league's K and D/ST scoring gives points for and the numbers don't count |

Why wait for the bracket, and not "100% when both ways of seeding agree" (the review's other option): on six real seasons of leagues with divisions, by record and division winners first picked the same teams all 120 times, and the real brackets differed on 12
of them, in five of the six seasons (the top two of each division, places by quota).

Found while testing the fixes, before anything was pushed: new files were imported with a hand-typed `?v=0`, which `stamp_versions.mjs` skipped without a word (browsers could have kept old code). The script now replaces any stamp, and
`check_stamps.mjs` tests it.

### Follow-up, Dec 23: injury status

Found with the owner's two real leagues, while getting a live check of Thursday's game ready. A player on IR whom Sleeper projects to return this week keeps his full projection (the rule of Dec 21, `accuracy.md`: "with his IR badge"). Only the
Cheat Sheet had the badge.

| What a visitor saw | Now |
| --- | --- |
| "Best lineup" could start a player on IR without a word. On Dec 23 a real superflex team had Davante Adams at FLEX, 22.0 points: on IR, not activated | The Cheat Sheet's badge (IR, PUP, NFI, SUS, DNP) beside his name, and a line under the lineup: not cleared as of (the time of the tags, which come once a day), he counts in full, check that he's active |
| Waivers named players on IR as stashes, streamers and bids without a word; in a real keeper league the first stash on the list was one | The badge (also O and D for this week, DNP when the tag is about last week's game), and what the badges mean, with their date, at the end of the page |
| The Cheat Sheet's note said that "Out, IR and Doubtful players score 0" above ranked players marked IR | It says when a player on IR counts |
| On a phone nothing in the lineup said that a starter had missed his last game (that column is hidden there) | The DNP badge |

The same check on the live version: 135 of 14,181 fail, every one of them a bug in this section; this change passes all 14,251 (some checks only run when a page shows the thing they check).

**These four change no number, order or pick:** every tab of two real leagues, 13,159 lines, reads the same before and after apart from the badges and those sentences.

**A fifth one, found with the new cases, does change numbers, on Mondays only.** On a Monday the site is on the next week already. A player ruled out of Monday night's game read "0.0 · Out" for that next week too, so he was benched for it, left off the
weekly Cheat Sheet, and his rest of season left the week out; Tuesday's build put it right. His tag is about tonight. Now it counts for tonight's game only (`injuryStatus` in `vorp.js`, one rule for the numbers and the badge), his projection for
the next week stands, and he's marked DNP. In the made-up league, Monday noon of Week 16: a wide receiver's Week 17 goes 0.0 -> 14.5 and the lineup 133.9 -> 139.2.
The weeks after that come down a little for him (by a quarter at most, late in the season), since he's no longer taken to miss the next week too. Every projection on every day from Week 8 to Week 17, in three scorings and three playoff formats: 7,055,421 of 7,056,612 are the
same, and the other 1,191 are Mondays, players ruled out of or doubtful for that night's game. The same fault for Sunday's teams was fixed on Dec 21 (`accuracy.md`); Monday's were missed.

Why the check had missed these: its made-up league never had anyone on IR on a roster, and it skipped the numbers of anyone with an injury tag. Now four moments put players on IR or listed Out into the lineup, the bench and the free agents, and at every
moment whoever is on IR has to be marked, nobody else, and an Out or Doubtful tag has to count for the right week.

### Second follow-up, Dec 23: two audits

The fixes are in `audit-fixes-dec23.md` (live since Dec 24, on the owner's OK). **Result:** all 15,653 checks pass with them; on the version before, 31 of 650 fail in the five moments run on it. What's new in this check:

- **Four moments:** a league without playoffs in Week 10, in Week 16 and after the season; two flexes that only overlap (RB/WR beside WR/TE) in a league that pays for first downs.
- **The made-up leagues send what Sleeper really sends:** `max_keepers` 1 for a redraft league, no `draft_order` before a draft.
- **Sleeper's projections have moved since the morning's file** (one player in five is up a quarter), and every tab has to show the number as it is now, the same as on Stats. With the file missing, empty or a week old everything still has to be right; with the
  feed gone too, the pages have to say so (the 50th case). When Sleeper sends only its first 15 players, no tab goes by them, Stats included (the 51st, from Gemini's pass).
- **"Playoffs" on the Schedule Edge** is the playoff weeks still to play, and "Next 4" stops at the league's last week; **stashes** are in order of their forecast; a **redraft league** is called one.

## Numbers that change, and when

On a day with no games, one thing moves: kickers and defenses in a league that scores them its own way. The rest is the same: 61,380 projections and values are identical in five scorings and three playoff formats, and so are odds, all-play, schedules,
power rankings, bids, streamers, stashes, the Cheat Sheet and trades in 18 made-up league-days. What moves is what was wrong:

| When | Number | Before -> after, in the made-up leagues |
| --- | --- | --- |
| Any day, a league with its own K or D/ST scoring | K and D/ST points, and what follows from them (lineup total, bids and claims, their trade value) | A real superflex league: its D/ST 6.6 -> 9.8, lineup total 241.6 -> 244.8, best defense to claim +7.7 -> +11.0 over two weeks; a top defense's trade value 61 -> 87, everyone else's by under 5 (of 10,000) |
| Once a week's games are on | Lineup total: points so far plus the best of who's left | Saturday noon, two starters done: 105.3 -> 99.5 (9.8 scored). Thursday night, four on the field: 123.2 -> 92.6 (25.9 so far) |
| | Lineup gain and bid, counting a week he can't play for you | A QB on the field: +3.7 points, 7% -> not offered |
| | Bid on a player who has started: a week = one he can still play | +5.4 points over 2 weeks, 11% -> over 1 week, 22% (what the old page said by Monday) |
| | Trade impact, power rankings' week in progress | As the lineup total |
| League with a median game | Playoff and bye odds: each simulated week now has both results | A bubble team 27% -> 41%; second place's bye 100% -> 98% |
| Any league | 100% / 0% before it's settled | >99% / <1% |
| Two or more divisions, no bracket yet | Any 100% / 0%; the playoff column once the last game is over | >99% / <1%; "—" |
| Mondays, a player ruled out of Monday night's game (Dec 23) | His next week, and what follows from it (lineup, Cheat Sheet, bids, rest of season, trade value) | 0.0 -> his projection (14.5 for one receiver); the weeks after it a little lower |
| This week's lineups not read | Bids, trade totals, power rankings | Count from next week: a trade read 210.3 -> 220.4 over two weeks, now 105.0 -> 107.9 over the one that can be counted |

The lineup itself changes only where the old one used someone who had played. Players on the field count what they have so far, not what they may still score; the page says so.

## Hand-set numbers

| Number | Where | Why |
| --- | --- | --- |
| 90 minutes | `week-refresh.yml` | When NFL teams name their inactives before a kickoff |
| 50 minutes late | `week-refresh.yml`, `check_moments.mjs` | GitHub started this repo's first six scheduled runs 24 to 47 minutes late |
| 30 hours = an old file | `freshness.js` | New files are up by about 10:10 UTC each day, so past 30 hours a morning's update didn't run |
| 10 minutes = an old league on a game day | `sync.js` | Long enough to go from tab to tab without reading it again, short enough to have the last kickoff |
| 8 seconds, then 1 minute | `sync.js` | A full read takes 1 to 3 seconds; past 8 the page goes on with the saved league and says so, and asks again after a minute |
| 10 minutes, 1 minute, 15 minutes | `model.js` | Files: GitHub Pages' own cache time. Schedule: asked for each minute; if Sleeper stops answering, the last one counts for 15 |
| 10 minutes | `app.js` | League, Waivers and Cheat Sheet draw again when you come back after that long |

## Left as it is

- **Monday.** Once fewer than half the teams have a game left, the site is on the coming week (the owner's rule), so Monday's lineup is already next week's.
- **Rest-of-season totals and trade values** drop a game the morning after it's played, not at kickoff. Taking it out at kickoff would move every trade value several times each Sunday.
- **ESPN leagues' K and D/ST scoring** isn't read from ESPN, so those stay in standard scoring, and the pages say so.
- **Players who missed last week** show 0 on the Stats page and a projection elsewhere until Thursday: already parked for January (`weekly-models.md`). **The same goes for players on IR whom Sleeper projects,** until they're activated. For that test, from the
  dynasty site's projection log, midweek, Weeks 13-15: 13 times a player on IR had a point or more from Sleeper, and 8 times he played; 90 points projected, 56 scored. Dec 23's three (Adams, Jeremiyah Love, TreVeyon Henderson) were projected a week earlier too, and none played.
- **The trade pages** (Trade Calc, Trade Chart, Buy & Sell) don't show injury status; the market values in them already take injuries in.
- **After a bye,** an Out tag left from the game before it counts as new on the Tuesday and Wednesday of the next week (`tagsFreshFrom` goes by the team's last game). No byes are left this season; for January with the tag test.
- **Power rankings count a player in a team's IR spot,** the weekly lineup doesn't (its note says so), so a week's total can differ between the two views: by 0.4 and 3.8 points for two real teams on Dec 23.
- **First downs, long-touchdown and yardage bonuses** aren't in any projection; the pages list the keys left out. The same now goes for a D/ST's fourth-down stops: at 2 points each about 1.3 a game (0.6 to 2.6 by team, Weeks 1-15), much the same
  for every defense. Counting them needs a new column in the stats file and a change on both sites' Stats pages, so it's a projection change.
- **Division winners** still get no automatic spot in the simulated odds (the page says so, and nobody reads 100% or 0% there). After the season the bracket decides.
- **Without divisions, 100% and 0% go by the platform's rule** (wins, then points for). In 13 real seasons the bracket agreed 12 times; once a commissioner gave the last spot to a team with more points and a worse record.
- **Kickoffs come from Sleeper's schedule**, which has no kickoff times: for a minute or so after one, a player can still look available.
- **A player who has changed teams** keeps his old team's name and schedule in the projections until he plays for the new one; which game locks him goes by the new one. Sixteen players on Dec 23, one of them (a quarterback, 9.7 points) projected above 2 a week.
- **Best-ball leagues** aren't handled: the site would hold the lineup Sleeper shows at that moment.

## Where I'd look hardest for my own error

1. **The check's Sleeper is my own model of Sleeper.** Where code and check share an assumption, both can be wrong: a game's status turning at kickoff, the week number moving on Tuesday evening after the records do, lineup spots in the order
   of the league's roster positions, the two round-type codes.
2. **Which game locks a player:** the one of his team on this morning's player list. A player signed or cut during a game day is locked by the wrong game until the next morning.
3. **The league is read again by itself** on any tab (`sync.js`): a slow or half-broken answer, two reads at once, another league synced meanwhile.
4. **What the records already count** (`recorded` in `leagueMath.js`) is worked out from the middle team's number of results. Late-starting leagues and doubleheaders are the odd cases.
5. **Seeds** come from the bracket's first round and the table: by record, or division winners first. Any other rule falls back to "in", without a number. On 19 real seasons the teams and byes were right every time; six had seeds set by hand.
6. **`engines/kdst.js` is a third copy** of the K and D/ST formulas (page, daily script, app). The tests hold them together; a change to one needs all three. Its scoring was held against Sleeper's official points, Weeks 1-15 of 2026: 219 of 224 defenses
   and 182 of 187 kickers the same in one real league, 195 of 198 defenses in another once fourth-down stops were added. The rest: small stat corrections, and one kicker who didn't play.
7. **The refresh times** rest on six runs' delays. About an hour late (57 minutes for the 4:05 games), a run comes after kickoff.
8. **`certain` is cautious:** it ignores the schedule, so a spot that is settled can still read >99%.
9. **Which weeks a total covers** (`countedWeeks`, `powerRankings`): one team's unread points take the week out of every team's average. If ESPN sends nothing about teams on a bye, that's its normal state in the playoffs.

## Not confirmed on a real league

- Sleeper's `playoff_round_type`: 1 = a two-week final, 2 = two weeks a round (as on the dynasty site; no league here uses them).
- ESPN: `matchupPeriods`, `pointsByScoringPeriod` and `playoffSeed` are read as the open-source espn-api client does; ESPN wasn't reachable from here.
- How soon Sleeper's live draft picks reach a browser: its saved copy of a finished draft lasts a day. Worth a look at the first live draft.
