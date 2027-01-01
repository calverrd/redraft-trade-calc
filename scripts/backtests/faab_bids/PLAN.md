# What a waiver claim costs: real bids against the 4% rule (plan, drafted Dec 23 2026)

**Status: J126, run 1 of Dec 31, 2026 is VOID (its claims were compared with the wrong week's projections: "Run 1 is void", at the end); run 2 counts. Filed with its code the same day, before any claim was collected** ("What was settled when the code was written", at the end). Gemini and Fable reviewed the plan Dec 23. It was set for January; nothing in it needs January but Week 16 of
2026, which is left out.

**Why.** The Waivers tab suggests 4% of the money you have left per point a week your lineup gains (`FAAB_PCT_PER_POINT`). That number was a judgment call and the page says so. Sleeper keeps every claim, the losing ones too, so the price of a player can be counted.

**Question.** For a free agent who would help this much, with this many weeks left, how much money wins him two times in three?

**Rows.** Sleeper redraft and keeper leagues with FAAB, 8 to 14 teams, a budget over $0; **Weeks 5–16** (the page has no bids before that: its rest-of-season model needs four finished weeks, `MIN_WEEK` in build_ros.py); seasons 2023–2026 by following each league back (earlier ones are added if 100+ leagues reach them). At least 400 leagues. Bids are a share of the league's **starting** budget. A row is a league, a week and a player somebody claimed, plus the ten best-projected free agents nobody
claimed (price $0). The price is the winning bid. It is what an extra bidder has to beat, so for a manager who was the winner himself it is too high; the highest losing bid is reported beside it.
Claims that failed for a full roster or an empty budget still count as bids.

**Inputs, strictly as of Tuesday.** Everything comes from games finished by Monday night and what was public on Tuesday. The final injury report for the week ahead comes out Friday and is never used; nor is a Wednesday-to-Sunday status, a line posted later, or a stats correction from after. The free agent's projected points a week over the best other free agent at his position (rebuilt walk-forward with scripts/proj for that week), his position, weeks left in the league's season. Step 0: for the weeks of December 2026 the rebuild has to match the site's saved snapshot.

**Form (k = 1).** A quantile fit of the price at **67%, the only one the page would show.** No 50% or 85% is fit or displayed; if either is ever wanted, it gets the same test first.
**Held out twice:** leagues are split into five groups; each season's price is predicted by a fit that has seen neither that season nor that group of leagues in any season.
**Against a plain table:** the 67th percentile of prices by week and position, from the same training leagues. That is what a page could print with no model at all, so it is the bar. The 4% rule is scored beside it and reported: it was never fit to a bid, so beating it says little.
**One unit.** Both are turned into dollars and divided by the league's starting budget before anything is scored. A bid wins if it is above the price; a tie counts half.

**Pass, all of these:**
1. Pinball loss at 67% lower than the week-by-position table's, range below 0 (3,000 draws by league), better in at least 3 of 4 seasons.
2. The "67%" bid wins 62 to 72% of the time in leagues it never saw, **among the players it prices above $0**, and again in each half of those by price. Not over the whole table: with ten unclaimed players a week in it, about three rows in four cost $0, so a $0 bid would "win" there and the check would pass without a price in it.

3. **By league spending, a bar:** leagues split in thirds by what they had spent a week before that week; the 67% bid wins 57 to 77% in each third. (Fable asked for a bar or a report, named now. It's a bar because a price that only fits a middling league shouldn't be shown to all of them. If this one alone fails, the price may still be shown, worded "in a typical league", and only if the owner says so.)

Reported beside it: the share of rows priced above $0, first of all, since bar 2 speaks only for those; the 4% rule's loss; the win rate on players somebody claimed, and on those with two or more bids. The last two aren't bars, because whether anybody claims him is only known afterwards: a bid that is right two times in three over the players it prices is bound to win less often among the ones others wanted too.

Then the page shows a price ("about $X wins him two times in three") beside what he adds. The owner decides.

**What it can't say.** The fit knows what a league pays, not what he's worth to you; the 4% rule is the other way round. Scored on winning bids, the fit starts ahead, so a pass means "a better guess at the price", never "a better bid". That is why the page would keep the lineup gain first and the price second, and why a pass doesn't make the price the suggested bid.
**If it fails:** the 4% goes, and the lineup gain stays with the plain week-by-position table beside it.

**Chance to pass: 50%.** It was 80% against the 4% rule, which has never seen a bid. A table of real prices is a much harder thing to beat.

**Seen, with no plan filed (Dec 23).** 39 leagues of 2026, 7,443 claims, 3,371 of them lost (2,250 to another owner). A third of the players won had two or more bids. Winning bids: 38% were $0, the middle one 1% of the starting budget, 7% at the 75th percentile, 16% at the 90th, 53% at the 99th. In contested claims the winner paid 2.5% of the budget more than he had to in the middle
case, 16% at the 90th. The average by week peaks in Week 3 (12%) and stays at 4 to 6% through Week 15. Nothing was scored against a projection. Those leagues are kept out of what decides; the crawl keeps a hash of each league's ID outside the repo to do that.

**Seen again (Dec 23, sizes only, the same 39 leagues; no projection).** One price for every league, Weeks 4 on, players won for more than $0: it wins 65%, 67% and 65% of the time in the low, middle and high third by spending so far, so the third bar isn't out of reach. How much a league has spent says something about the rest of its season, but not much: rank agreement 0.29 before Week 2, 0.51 before Week 4,
0.41 before Week 6, 0.54 before Week 8. **When it settles is open:** one season of 39 leagues. The lab prints it by week, and thirds start in Week 5, with the rows. Weeks 1–3 hold 22% of won claims; what they cost stays untested here.

**Checks.** No bid, status or roster from after the claims ran. A league with a $1,000 budget and its copy at $100 must give the same shares. Names, league and manager IDs never reach a file.

**Hand-set.** Two times in three; 8–14 teams; ten unclaimed free agents; 400 leagues; five groups; 62 to 72%; thirds and 57 to 77%.

**Where I'd look hardest for my own error.** The leagues are reached from a few seeds, so they may bid alike: check by seed and by size. And a price is what other people paid, not what he's worth; the page has to keep both on screen, or it teaches people to overpay with the crowd.

## Gemini's review (Dec 23), each point checked first

| Point | Checked | Done |
|---|---|---|
| Starting against remaining budget | fair: the text left the step out | one unit, before scoring |
| Ten $0 rows a week hide under-bidding | right. In the 39 leagues already seen: 38% of claimed players went for $0, 74% of rows once the ten are in; the 67th percentile goes from 5% of the budget to $0 | win rate checked where the price is above $0. The same bar on *claimed* players isn't used: being claimed is only known afterwards. It's reported |
| The fit isn't about your roster, the rule is | right | said, and what a pass may be called |

Second pass, the same day: the bar on players priced above $0 agreed.

## Fable's review (Dec 23, Gemini agreeing), adopted by the owner

| Point | Checked | Done |
|---|---|---|
| The bar is a plain week-by-position table, not the 4% rule | agreed | odds 80% → 50% |
| Inputs as of Tuesday | agreed | said, with what's shut out |
| Hold out leagues as well as seasons | agreed: a league bids alike year after year | five groups |
| Weeks 1–3 | the page has no bids until four weeks are finished, so Week 4 is out as well | Weeks 5–16 |
| Share of rows above $0 | agreed | reported first |
| Spending thirds: a bar or a report | one price already lands within 2 points across thirds in the leagues seen | a bar, 57 to 77% |
| Every quantile shown gets tested | agreed | only 67% is fit or shown |

## What was settled when the code was written (Dec 31, 2026, before the crawl)

- **The form, one:** a quantile fit (67%) by boosted trees (`score.py` `fit`: 200 trees of 15 leaves, 200 rows a leaf, step 0.05) on the gain over the best other free agent at his position, the position and the weeks left. More gain never costs
  less. A quarterback in a superflex or two-QB league is a position of his own, in the table too. Both prices are rounded to whole dollars of that league's budget before they are scored.
- **Projections** (`project.py`): the live rest-of-season model rebuilt for each Tuesday, trained on earlier seasons from 2011 on, with the live weights, the last experts' list from before the week ended, and that week's own injury report and reserve
  list. In each league's scoring for the stats the model has. Step 0's bar: against the file saved on Tuesday, Dec 22, 2026, over the 192 highest players, r at least 0.97 and at most 0.75 points a game apart.
- **2026 through Week 15** (Weeks 16 to 18 stay shut), so its rows end a week earlier than the others'.
- **Left out:** kickers and defenses (no projection of ours that far back); a player claimed whom nobody got (a full roster, the player gone): he has no price; league-seasons with under ten claims from Week 5 on, or with rosters that can't be read.
- A claimed player with no game yet that season has no projection, as on the page: 0 points.
- **The 39 leagues already seen can't be told apart:** the file with their hashes isn't on this Mac. They were seasons of 2026, and only sizes of bids were seen, no projection beside them. At most 39 of the 400 or more.
- **The 4% rule** is scored on the gain over the best other free agent, not on a team's own lineup gain, which this data can't give; it's reported, not a bar.
- Weeks 1 to 4 aren't in it, though the page will show bids from Week 2 on (J124): untested there.
- Whole leagues are drawn at random until there are 1,400 league-seasons; fewer than 400 leagues or fewer than four seasons: it isn't run.

Before filing: step 0 passes (605 players in both files; over the 192 highest r 0.991 and 0.28 points a game apart), and the self-test passes on 110 made-up leagues. No real claim had been read.

Run: `collect.py` (about an hour), `project.py`, its `--check`, `score.py --selftest`, `--count`, then once without. The claims stay outside the repo.
The collector drops the hour of a claim (Fable, Dec 31): in a league whose waivers run late on a Thursday evening a claim counts as made before that night's game. Thursdays are 11% of won claims.

## Before the run (Dec 31, 2026, afternoon): the crawl, and one thing the self-test showed

- **The crawl:** 1,387 league-seasons of 779 leagues (2023: 98, 2024: 447, 2025: 338, 2026: 504), no failed call. 2023 comes from leagues followed back, so it's the thinnest.
- **The self-test failed on the real leagues' shapes** (made-up prices, no real one read): prices that follow the gain exactly win 57% in the cheaper half and 66% in the dearer one, where bar 2 asks for 62 to 72. With every budget at $1,000
  they win 62% and 66%. So whole dollars are the reason: most leagues have $100, a cheap player's price is a dollar or two, and a bid can't be 1.4 of them.
- **The bars stay as filed.** The page would show whole dollars too, so a price that says "two times in three" and wins 57% would be wrong there as well. But it's written down before the run: missing bar 2 by up to 5 points in the cheaper half alone
  is what whole dollars do to a right price, not proof that the gain says nothing.
- **Changed:** only the self-test, which now makes up its prices in $1,000 budgets.

## Run 1 (Dec 31, 2026, 4:43 pm; `out/run.txt`): VOID, kept for the record

244,767 rows: 1,387 league-seasons of 779 leagues, Weeks 5 to 16 of 2023 to 2026 (2026 to 15). 34% of the men in them were claimed and won.

| | Loss at 67% (x100) |
|---|---|
| The plain table: week by position | **1.459** |
| The price from what a man adds | 1.486 |
| The page's 4% rule | 1.578 |

1. **Fails.** The price from the gain is worse than the table: +0.0275 [95% +0.0210, +0.0337], better in 1 of 4 seasons.
2. Holds: where it's above $0 it wins 68% (cheaper half 65%, dearer half 72%).
3. Holds: 67%, 67% and 70% by what the league had spent.

Bars 2 and 3 say a bid can be right two times in three on average and still not know who costs money. It prices only 10% of the men above $0; among those somebody won it wins 30%, and 19% where two or more bid.

**Why, looked at afterwards (sizes only, no second form):** among the men somebody won, what he paid and what we say the man adds hardly go together: rank agreement 0.05 at quarterback, -0.06 at running back, -0.02 at receiver, 0.04 at tight end. A man we have two points
under the next free agent went for as much as one we have level with him. Only above three points a week does the middle price move (4% of the budget against 1%), and that's 1 man in 100. Managers pay for the week's news, and on a Tuesday our number doesn't have all of it.

**What follows, as filed:** the 4% goes, and the lineup gain stays with a plain table by week and position beside it. The table on the page is counts, not a forecast: what the winners paid for men somebody won (`prices.py`, 127,670 of them, Weeks 1 to 16): the middle price, the one
1 in 4 went above, the one 1 in 10 went above. The table scored here also held the ten men a week nobody claimed; a page that asks "what does it take to win him" should leave them out.
**Not done:** no other form of the price from a gain on these leagues.

## Run 1 is void, and what run 2 changes (written Dec 31, 2026, about 5 pm, before the second crawl ended)

**The fault.** The collector took Sleeper's week label for the week to come. Sleeper's week turns over between Tuesday night and Thursday, so a claim put in on the Tuesday after Week 5's games and run on Wednesday often says week 5. Run 1 compared many of those claims with the numbers from *before* Week 5. That alone
could make prices look as if they had nothing to do with what a man adds. It came to light in J128: men "won in week w" scored 14 points a game in week w itself. In one owner's four leagues, dates only: about a third of the claims labelled weeks 5 to 12 ran after that week's last game.

**Run 2, filed before its claims are in:**
- `collect.py` takes the week from the claim's own time (the week whose games come next; a day starts at 3 in the morning, New York) and keeps the day of the week, no more. A new crawl from the same seeds.
- `score.py` `table`: the pool a man is compared with is who was free *before* the run: everybody not on a roster at the end of the week before, plus the men won in this one. (The roster list of the week before may already hold them.)
- Nothing else: the form, the bars, the seasons, Weeks 5 to 16 (2026 to 15) as filed.
- Run 1's numbers were known when this was written. "What follows" stands as filed, whichever way run 2 falls. The page's table of prices (`prices.py`) is made again from the new claims.

## Before run 2 (Dec 31, 2026, about 6 pm; no real price scored since run 1): the fitting tool couldn't get off $0

- **The crawl:** 1,387 league-seasons of the same 779 leagues, no failed call; 134,508 claims won, 7 in 10 of them on the Wednesday run.
- **The self-test failed on the new claims' shapes** (made-up prices that follow the gain: they won 57% and not two in three; at gains over two points a week, 21%). The reason isn't the claims. The trees start from the 67% price of everybody, which is $0 when more than 67% of the prices are $0.
  From there every price is "not below it", all rows pull the same way, no split helps, and the fit stays at $0: in 4 of the 20 folds altogether or nearly. **Of the real prices 79% are $0** (their share is all that was read), so run 1's fit had this fault as well as the wrong weeks.
- **Mended in `fit`:** each $0 goes in as its own hair under $0 (at most 0.001 of the budget), and a price that comes out under $0 is $0. The usual cure for level values in a quantile fit; nothing else in the form moves. On made-up prices that follow the gain it now wins 67% (66 and 67 by half; 66, 67, 67 by spending),
  and the same with eight in ten at $0, which is now a self-test of its own. On prices that follow only the week and position it still doesn't beat the table.
- Bars, seasons, weeks and what follows stay as filed. Run 1's numbers were known; run 2's weren't.

## Run 2 (Dec 31, 2026, 6:05 pm; `out/run_2.txt`): the one that counts. It doesn't pass

249,796 rows: 1,387 league-seasons of 779 leagues, Weeks 5 to 16 of 2023 to 2026 (2026 to 15). 35% of the men in them were claimed and won.

| | Loss at 67% (x100) |
|---|---|
| The plain table: week by position | **1.599** |
| The price from what a man adds | 1.600 |
| The page's 4% rule | 1.734 |

1. **Fails.** The price from the gain is level with the table: +0.0001 [95% -0.0013, +0.0015], better in 2 of 4 seasons.
2. Holds: where it's above $0 it wins 67% (cheaper half 64%, dearer half 71%).
3. Holds: 66%, 66% and 70% by what the league had spent.

Bars 2 and 3 say the tool works now. Bar 1 says what a man adds, by our Tuesday number, tells nothing about his price that the week and the position don't. Among the men somebody won, price and gain hardly go together: rank agreement 0.10 at quarterback (0.07 in leagues that start two), -0.01 at running back,
0.07 at receiver, 0.08 at tight end. Above three points a week the middle price is 5% of the budget, against 2%; that's 1 man in 100.

**What follows, as filed (the same as after run 1):** no bid beside a player; the lineup gain says who helps, the table what it usually took. The table is made again from the new claims (125,003 men won, Weeks 1 to 16). With the claims in their right weeks it changed most early on: in Week 2 the middle price of a quarterback is 4% of the
budget and not 8.5%. **No other form of a price from the gain on these leagues.**

**After Fable's check (Dec 31, 2026):** the crowd lab's run 2 (`../crowd/PLAN.md`) had printed middle prices from the same claims before this lab's fit was mended; the mend itself was to the week a claim belongs to and read no price.
