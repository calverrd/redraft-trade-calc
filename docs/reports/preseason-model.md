# Pre-Season tab: a tested order, tested calls (Dec 22)

The owner asked for recommendations he can trust to be predictive when he drafts next fall. So this round started by grading what the tab already said on seasons it had never seen, then rebuilt what didn't hold up. It replaces the model, ranking order and lists in `preseason.md` (rounds 1-3); the page's other parts are unchanged.

## What was wrong

1. **The Overall order lost to plain ADP.** The tab ranked by value over a replacement starter. In simulated drafts and seasons, a team drafting straight down that order scored less than one drafting straight off ADP in 21 of 22 tests (2016-2026, two league shapes), by 4 to 5 points a week. It takes quarterbacks and tight ends too early and leaves running back thin (2 running backs and 7 receivers on an average roster). The Live Draft Board's "Best available" list used the same idea.
2. **The nudge was weaker than its backtest said.** It was built on 2020-2025. On 2012-2019, which it had never seen, its correlation with results was +0.04 (6 of 8 seasons), against +0.12 in its own backtest. Two of its five signals (rookie, last season's scoring against price) ran backwards there.
3. **Targets in rounds 1-5 had no edge on those older seasons** (+0.26 a week, standard error 0.47). Avoids did (-1.22 in rounds 6-10).
4. **One idea was rejected by mistake on Dec 19.** Running backs' receiving share was read from the column holding their *rushing* share. Read correctly, it is one of the better signals.

## What the tab does now

- **Order:** Sleeper's ADP, with each player moved by his call, at most one round. Superflex leagues use Sleeper's superflex ADP.
- **Call:** points a week above or below his price, from eleven signals known before the draft.
- **Odds:** each top-200 player's chance to beat his price, and to flop (2+ points a week short of it).
- **Lists:** Targets and Avoids are the top and bottom fifth of calls in rounds 1-5 and 6-10. Dart throws are the likeliest late picks at each position to give a weekly starter's points.
- **Track record:** on the page, season by season, losing seasons included.
- **2026 look-back:** names everyone the lists would have flagged at kickoff (Targets, Avoids, Dart throws, in the league's own size), each with his price, his result and whether the call came out right, next to how everyone else in those rounds did. Made from 2012-2025 only.
- **Draft plans, tested:** replaces the position-by-round table, which was built on the same value idea that lost.
- **Changes tracker:** also shows who joined and left each list since last week, and why: his price or call then and now, or the list he came from. When a refit or a new signal shifts every call at once, it says so, so that isn't taken for player news.
- **Live Draft Board:** "Best available" in snake drafts uses this order, with the badges and odds. Auction prices get the badges only, with a line saying the badges come from snake drafts and the prices are untested.

## How it was tested

**Seasons:** 2012-2026, about 170 drafted players a season (top 200, known-out players removed). Before 2020 the price is FantasyPros' consensus PPR ADP; from 2020 it is Sleeper's. The two agree 0.97-0.99 in the years both exist. The old files are honest preseason prices: players hurt in Week 1 still have their full price.

**What counts as a result:** a roster spot's points per week over Weeks 1-15. In weeks he missed, he counts as a waiver-level player, because that is who would have started. Then minus what his position at his ADP gave that season.

**Three ways to grade, all without peeking:**

| | PPR | Half PPR |
| --- | --- | --- |
| Each season called from the other 13 | +0.177, right in 14 of 14 | +0.147, 14 of 14 |
| Each season called only from earlier ones (2016-2025) | +0.178, 10 of 10 | +0.139, 10 of 10 |
| 2026, run once at the end | +0.080 | +0.054 |
| The old nudge, earlier seasons only (2017-2025) | +0.034, 5 of 9 | |

(Correlation between the call and the result against price, within position.)

**Size:** results moved 1.05 points for each point called, so a call can be read as points a week.

**Picking bias:** the signals were chosen with all of 2012-2025 in view, so expect somewhat less than these numbers. As a floor, all 65 signals tried, with no picking at all, scored +0.12 (14 of 14) with one weight each and +0.15 (14 of 14) with weights by draft range.

**No peeking** (`fit_model.peek_check`, run with every refit): for each record season, every result from that season on is replaced by noise. Its calls, odds fits, draft orders, waiver levels and expected points come out the same to the last digit, for all 11 seasons in both league shapes. If a result ever reaches its own call, the refit stops. The tests plant four different leaks, and it catches each one.

The 2027 board uses 2012-2026, all past seasons by the time it's drafted from. Its odds are fit on calls made by models that hadn't seen the season being called, 2026 included.

**Luck checks** (run with every refit, `fit_model.py`):

- *The calls.* Past results were dealt out at random among players of the same season, position and draft range, then called and graded the same way, 200 times. The shuffles averaged 0.00 and the best scored 0.076. The real calls scored 0.178. So the grading doesn't flatter calls that know nothing, and no result leaks into its own call.
- *The order.* The same moves were given to other players of the same position and range. Twenty such orders averaged -1.1 a week against plain ADP in the 12-team shape and -1.0 in the 10-team shape (best +1.5 in both). The real order did +2.2 and +1.9. A separate run of 44 found the same: none did as well.

The shuffles can't see the picking of signals. The all-65 floor above covers that. High- or low-scoring seasons can't help the calls either: every result is measured against its own season's average at that position and price.

**Track record on the page (2016-2026, earlier seasons only):**

| | Average, points a week | Seasons right | Beat their price |
| --- | --- | --- | --- |
| Targets, rounds 1-5 | +1.0 | 9 of 11 | 58% |
| Targets, rounds 6-10 | +0.7 | 10 of 11 | 54% |
| Avoids, rounds 1-5 | -0.5 | 9 of 11 | 42% |
| Avoids, rounds 6-10 | -0.8 | 10 of 11 | 34% |
| Any player in rounds 1-10 | 0 | | 47% |

**Odds, said and then happened (2012-2025, each season left out):** flop 16% → 15%, 24% → 26%, 39% → 35%. Beat his price 34% → 38%, 59% → 55%.

**Simulated drafts** (`draft_sim.c`): one team follows an order, the others draft by ADP with their own noise, and the season is played with real weekly scores, sensible lineups and waiver-level fill-ins.

| 2016-2026, earlier seasons only | 12-team PPR, 1 flex | 10-team half PPR, 3 flex |
| --- | --- | --- |
| This order against plain ADP | +2.2 a week, ahead in 7 of 11 | +1.9 a week, ahead in 7 of 11 |
| Finished first: this order / ADP / chance | 18% / 12% / 8% | 21% / 15% / 10% |
| The old order against plain ADP (without its nudge, which didn't help it) | -3.9 a week, ahead in 0 of 11 | -5.0 a week, ahead in 1 of 11 |

2026 was a losing year for this order in both shapes (-1.9 and -4.3).

The old order also lost, and this one won on average, with opponents' noise at 8% or 30% instead of 18%, lineups trusting the draft price for 2 or 12 games instead of 5, a waiver level 2 or 4 points lower, and over Weeks 1-17 or 15-17.

**Against FantasyPros' consensus:** ranking players within a position by season points, this order beat the expert consensus in 7 of 11 seasons (average rank correlation 0.471 against 0.462) and plain ADP in 8 of 11 (0.469). Small margins.

## The eleven signals

Each is measured against what is normal for his position and price.

| Signal | Which way | Where it counts most |
| --- | --- | --- |
| Experts rank him above his price | up | rounds 6 on |
| Share of his team's targets | up | rounds 6 on |
| Catch rate | up | rounds 1-5 |
| New team | down | rounds 6 on |
| Last six games against his season | up | rounds 1-5 |
| A receiver's third to fifth year | up | rounds 1-5 |
| A quarterback's touchdown rate | down | rounds 1-10 |
| Games missed last season | down | rounds 6-10 |
| A quarterback's rushing points | up | rounds 1-10 |
| First downs per route | up early, down late | an efficient player still there late is usually in a small role |
| A running back's receiving points | up | rounds 1-5 |

Where a signal carries real weight, it points the same way in both halves of the history (2012-2018 and 2019-2025). The flips are all in ranges where its weight is close to zero, such as last season's finish in rounds 6-10. The fewest players behind any weight are 51 (tight ends' first downs per route in rounds 1-5) and 59 (running backs' catch rate from round 11); thin ones are pulled toward the position's weight and the shared one.

**Tried and left out** (no steady effect): age, second and third years, rookies, team offense and win totals, targets and carries left behind, teammates drafted ahead, touchdown luck, last season's points against price, yards per carry / target, workload, last year's ADP, Week 1 injury reports, and how much the experts disagree. Disagreement does predict missed games, but not points once a missed week counts as a waiver player.

**The owner's guides:** about 65 of their claims were turned into rules and tested on the same seasons. The ideas that held up are in the signals above. Their text and picks stay out of this repo.

## Draft plans

Each plan was added to this order and compared with simply taking the best player (15 seasons, points a week):

| | 12-team, 1 flex | 10-team, 3 flex |
| --- | --- | --- |
| Hero RB (one in round 1, no more until round 6) | +0.2 | -0.3 |
| RB in rounds 1 and 2 | -1.7 | -1.0 |
| Zero RB | -1.6 | -1.2 |
| WR in rounds 1, 2 and 3 | -2.0 | -1.8 |
| QB in round 3 / 6 / 10 | -0.8 / -0.1 / -0.8 | -0.7 / -1.4 / -1.4 |
| TE in round 3 / 6 / 10 | +0.1 / -1.0 / -0.5 | 0.0 / -0.9 / +0.2 |
| No QB or TE until round 10 | -1.8 | -1.1 |

To have 15 seasons to compare on, each one here was called from all the others, later ones too. The page says so. From earlier seasons only (2016-2026) the answer is the same: hero RB +0.1 (12-team) / -0.8 (10-team), RB in rounds 1 and 2 -1.3 / -0.7, zero RB -2.4 / -2.2, three straight receivers -3.0 / -3.0. The best of the 22 was a tight end in round 3 in the 10-team shape: +0.9 a week with a standard error of 0.5, about what the best of 22 tries gives by luck.

## From now to the 2027 draft

Nothing has to be done by hand for the 2027 board. The daily build does this:

| When | What changes |
| --- | --- |
| Every morning | Sleeper's prices and teams. The page shows the date of its prices |
| January | Weeks 16-18 join last season's stats |
| When nflverse publishes the season's route counts (weeks after it ends) | First downs per route joins the calls |
| June | FantasyPros' expert ranks join the calls |
| August 1 | Injury tags: a player on IR, PUP or suspended goes on no list |
| Once the league itself is on 2027 (sync it again) | The keepers placed in its draft are marked, instead of the Keepers tab's plan |
| Kickoff | The board stops changing |

When the route counts or expert ranks join, every call moves at once; the changes tracker says so.

If the update fails, the run turns red (GitHub emails the owner unless he turned that off), and before kickoff the page itself says so once its prices are more than three days old.

**By hand, once a year:** after Week 15, refit with `fit_model.py` for the season after next (2028's board, after Week 15 of 2027). Until then a new board uses the last model and says so.

Four things would have gone wrong on the way and are fixed (Dec 22):

- `build_stats.py` froze a season's file the day its last game was played, weeks before its route counts exist, so first downs per route would never have reached the 2027 board. A finished season is now built again each day until it has them. Checked with this season's real files, played out to the end.
- The tab kept marking the Keepers tab's plan after the league's real keepers were set.
- Years in the league came from Sleeper's own count, which moves on at a date of its own in the offseason. They now come from the player's rookie year.
- A failed board left the run green and the page silent. And from August to Week 1 every run would have been red anyway, because the new season has no stats yet; those steps now wait quietly.

## Limits

- **One draft is mostly luck.** Two points a week moved the chance of finishing first from 12% to 18% in the 12-team shape. It doesn't decide a season.
- **Dart throws have no edge.** 43 of 176 became weekly starters, the same as the next players by ADP (43). The page says so. Three other ways of picking them did no better.
- **Superflex can't really be tested.** Six seasons of prices exist, and the calls showed no gain over superflex ADP (+0.1 a week, standard error 2.1). The page says so.
- **Before June** there are no FantasyPros draft ranks, so the expert signal is missing. The model without it scored a little lower (0.182 against 0.192 in the research version).
- **First downs per route** for 2026 come out after the season; until then that signal is unknown for everyone.
- **Auction prices are untested.** They still come from market value over replacement, the idea that lost in snake drafts. No past auction prices were found to test against.
- **The daily board uses live ADP;** the backtest used ADP at kickoff.
- **Half-PPR leagues use PPR ADP.** Over 2020-2025 it predicted half-PPR results as well as Sleeper's half-PPR ADP did (rank correlation 0.623 against 0.619).

## Hand-set numbers

| Number | Where from |
| --- | --- |
| Weeks 1-15; top 200; curves to ADP 250 | As before |
| Waiver level: QB / TE 13-20, RB 37-50, WR 49-65 by points per game, last three seasons | Judgement: the players just past a 12-team league's lineups or rosters. 2 or 4 points lower changed nothing |
| Ranges at picks 60 and 120, blended over 15 picks either side | Rounds 5 and 10 of a 12-team draft. Blending over 8 or 25 picks scored the same |
| Ridge 1000, position departure 0.7, range departure 1.5 | Chosen with each season left out; a quarter to twice the ridge, or a range departure of 1 to 2, scored within 0.01 |
| Calls times 1.2 | The ridge shrinks them: results were 1.2 points per point called on seasons left out |
| A weekly starter: top 12 QB, 24 RB, 30 WR, 12 TE by roster-spot points, and more than a waiver player gives | The starting spots of a 12-team league with a flex or so. The second half was added while building the look-back: in 2014, 2017 and 2026 the 12th best tight end was no better than waivers, so tight ends who gave no more than a waiver pickup (or never played) were counted. It changed four graded players in 2012-2026 |
| Three standard deviations | Judgement: no single odd number runs a call |
| Flop = 2+ points a week short | Judgement: about one pick in four |
| A fifth of each pool; 3 QB, 5 RB, 5 WR, 3 TE darts per 12 teams | 15% and 25% lists did about as well; darts are judgement |
| Reasons from 0.10 points a week | Judgement, display only |
| One-round cap | Half a round to no cap scored about the same on average; one round was steadiest in the 10-team shape |
| Simulator: 18% noise, 5 games of prior, 200 drafts a slot, position limits | Judgement; the noise and prior were varied as above |
| Expert ranks from June 1; injury tags from August 1 | When draft ranks appear; Sleeper's tags are last season's until camp |

## Data and code

- `scripts/preseason/history.py`: the training table, from public files that stay out of the repo (sources listed in it).
- `scripts/preseason/preseason.py`: signals, fit, call, odds, reasons. The daily build uses the same code.
- `scripts/preseason/simulate.py`, `draft_sim.c`: the simulated drafts and seasons.
- `scripts/preseason/fit_model.py`: fits, grades, and writes `data/preseason_model.json` and the 2026 look-back. Offline, once a season.
- `scripts/preseason/build_preseason.py`: the daily board. New per player: superflex ADP, and injury tags from August. Weekly snapshots now keep each player's call, so the page can tell who joined or left a list.
- `assets/js/engines/preseason.js`, `views/preseason.js`, `views/draft.js`.

Every number the page gives about how the calls did is read from `data/preseason_model.json`, and the tests check that the page's plain-words claims ("no plan did clearly better", "no edge") are true of that file.

## Tests

- `tests/preseason/test_preseason.py` (85): season totals, every signal's rules, ranges, results with missed weeks, the fit recovering planted effects by position and range, the luck checks (planted effects beat every shuffle, empty calls don't), the peeking check (passes on honest code, catches four planted leaks), odds, reasons, expert ranks, weekly snapshots, and two whole daily builds on made-up answers (June and August).
- `tests/engines/check_preseason.mjs` (113): the data files, the page's claims against them, the order, superflex, tiers, lists, track-record totals, who joined or left a list and why, and that new curves, league size or format alone never look like a change.
- `tests/site/check_preseason_page.mjs` (200): the page on a desktop and a phone (every table column has to fit), the look-back naming exactly the players the lists flag, with no league and with a keeper league.
- `tests/proj/test_build_stats.py`: a finished season is built again until it has its route counts.
- `tests/site/check_draft_page.mjs` (56): the draft board in the tab's order, the fallback when the Pre-Season files can't be read, and an auction league's prices with the note about the badges.
- Checked by hand: games missed and target share against the 2026 game logs for five players; and every player's team at kickoff against his first game, 2012-2026, since the new-team signal would leak if older files held a later team (2 of 2,571 differ, both players who really changed teams after kickoff rosters).
