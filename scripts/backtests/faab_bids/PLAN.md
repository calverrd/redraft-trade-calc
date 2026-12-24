# What a waiver claim costs: real bids against the 4% rule (plan, drafted Dec 23 2026)

**Status: a draft.** The scoring code isn't written. Plan and code go in one commit, before the first run. Gemini and Fable reviewed it Dec 23 (last sections). January at the earliest.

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
