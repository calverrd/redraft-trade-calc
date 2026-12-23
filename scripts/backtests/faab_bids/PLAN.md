# What a waiver claim costs: real bids against the 4% rule (plan, drafted Dec 23 2026)

**Status: a draft.** The scoring code isn't written. Plan and code go in one commit, after Fable's review, before the first run. Gemini reviewed it Dec 23 (last section). January at the earliest.

**Why.** The Waivers tab suggests 4% of the money you have left per point a week your lineup gains (`FAAB_PCT_PER_POINT`). That number was a judgment call and the page says so. Sleeper keeps every claim, the losing ones too, so the price of a player can be counted.

**Question.** For a free agent who would help this much, with this many weeks left, how much money wins him two times in three?

**Rows.** Sleeper redraft and keeper leagues with FAAB, 8 to 14 teams, a budget over $0; Weeks 1–16; seasons 2023–2026 by following each league back (earlier ones are added if 100+ leagues reach them). At least 400 leagues. Bids are a share of the league's **starting** budget. A row is a league, a week and a player somebody claimed, plus the ten best-projected free agents nobody
claimed (price $0). The price is the winning bid. It is what an extra bidder has to beat, so for a manager who was the winner himself it is too high; the highest losing bid is reported beside it.
Claims that failed for a full roster or an empty budget still count as bids.

**Inputs, as known when claims ran.** The free agent's projected points a week over the best other free agent at his position (rebuilt walk-forward with scripts/proj for that week), his position, weeks left in the league's season. Step 0: for the weeks of December 2026 the rebuild has to match the site's saved snapshot.

**Form (k = 1).** A quantile fit of the price at 50, 67 and 85%, fit on other seasons, scored on the season left out. **Against today's rule:** 4% of the winner's money left × his lineup's gain a week, from his real roster that week.
**One unit.** Both are turned into dollars and divided by the league's starting budget before anything is scored. A bid wins if it is above the price; a tie counts half.

**Pass, all of these:**
1. Pinball loss at 67% lower than the rule's, range below 0 (3,000 draws by league), better in at least 3 of 4 seasons.
2. The "67%" bid wins 62 to 72% of the time in leagues it never saw, **among the players it prices above $0**, and again in each half of those by price. Not over the whole table: with ten unclaimed players a week in it, about three rows in four cost $0, so a $0 bid would "win" there and the check would pass without a price in it.

Reported beside it: the win rate on players somebody claimed, and on those with two or more bids. Not a bar, because whether anybody claims him is only known afterwards: a bid that is right two times in three over the players it prices is bound to win less often among the ones others wanted too.

Then the page shows a price ("about $X wins him two times in three") beside what he adds. The owner decides.

**What it can't say.** The fit knows what a league pays, not what he's worth to you; the 4% rule is the other way round. Scored on winning bids, the fit starts ahead, so a pass means "a better guess at the price", never "a better bid". That is why the page would keep the lineup gain first and the price second, and why a pass doesn't make the price the suggested bid.
**If it fails:** the percent goes, the lineup gain and the table of real prices stay.

**Chance to pass: 80%.** The rule has never seen a bid.

**Seen, with no plan filed (Dec 23).** 39 leagues of 2026, 7,443 claims, 3,371 of them lost (2,250 to another owner). A third of the players won had two or more bids. Winning bids: 38% were $0, the middle one 1% of the starting budget, 7% at the 75th percentile, 16% at the 90th, 53% at the 99th. In contested claims the winner paid 2.5% of the budget more than he had to in the middle
case, 16% at the 90th. The average by week peaks in Week 3 (12%) and stays at 4 to 6% through Week 15. Nothing was scored against a projection. Those leagues are kept out of what decides; the crawl keeps a hash of each league's ID outside the repo to do that.

**Checks.** No bid, status or roster from after the claims ran. A league with a $1,000 budget and its copy at $100 must give the same shares. Names, league and manager IDs never reach a file.

**Hand-set.** Two times in three; 8–14 teams; ten unclaimed free agents; 400 leagues; 62 to 72%.

**Where I'd look hardest for my own error.** The leagues are reached from a few seeds, so they may bid alike: check by seed and by size. And a price is what other people paid, not what he's worth; the page has to keep both on screen, or it teaches people to overpay with the crowd.

## Gemini's review (Dec 23), each point checked first

| Point | Checked | Done |
|---|---|---|
| Starting against remaining budget | fair: the text left the step out | one unit, before scoring |
| Ten $0 rows a week hide under-bidding | right. In the 39 leagues already seen: 38% of claimed players went for $0, 74% of rows once the ten are in; the 67th percentile goes from 5% of the budget to $0 | win rate checked where the price is above $0. The same bar on *claimed* players isn't used: being claimed is only known afterwards. It's reported |
| The fit isn't about your roster, the rule is | right | said, and what a pass may be called |

Second pass, the same day: the bar on players priced above $0 agreed.
