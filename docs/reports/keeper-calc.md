# The keeper Trade Calc: before the draft, and what a pick buys (Dec 31, 2026)

Held on `guide-editions`; not live. It goes up with the move into the dynasty site, after Week 18.

**The owner (Dec 31):** "I'm assuming the keeper Calc will largely be redraft based, with not a ton of keeper value. But things to consider are draft pick trading and how draft picks would change with a bunch of people having keepers. Also the
value of a keeper at a particular draft spot when taking into account startup draft values."

## What changed

1. **Between a league's renewal and its draft** (January list, item 1) a player counts only for what keeping him saves: his value less the pick (or dollars) he costs. One who can't be kept counts 0; he used to show his whole season
   (the best back 10,374). The page says so. A league that drafts somewhere else says that with one button, kept on the device for that season, and gets whole seasons back.
2. **There, in place of the projected lineups,** what the trade does to each team's keepers: their worth over their cost before and after, and who they'd be. A team keeps 3, so a fourth good keeper adds nothing.
3. **A pick is priced at its own spot once the draft order is set** (a 1.02 isn't a 1.10). Before that, and in season, it stays the average of its round. Linear drafts and third-round reversals are counted their own way; the Keepers tab took
   every draft for a plain snake.
4. **"What a 2027 pick buys"** (folded): each round, how far down a full draft its picks reach when nobody is kept and with this league's likely keepers gone, and what it's worth.
5. **A keeper's badge says where he'd go in a full draft:** "costs a 9th, goes in the 2nd of a full draft".
6. **Auction leagues:** a dollar is priced again once the keepers' prices and the keepers are gone. Cheap keepers leave more money for fewer good players, so $10 buys less than in an auction with no keepers, and a keeper's price costs
   a little less too. It was priced as if nobody were kept. The Keepers tab follows.

7. **The auction league's own rules (owner, Dec 31):** "I'm also in a 2 keeper auction league where each year kept is a $5 penalty. Can keep for up to 2 years. Minimum $15 for wr, qb, and te. $20 for rb." and "That's what a waiver wire
   player would cost. And that's what a player drafted for $3 the year before would cost." The $15 and $20 were charged to waiver adds only; a $3 receiver counted as an $8 keeper. Now nobody costs less, on the Keepers tab and in the Trade Calc.
   The two rules in the Keepers tab's editor are called "Least a keeper can cost" and "Least an RB can cost".
8. **ESPN leagues: years kept, pickups and a renewed league.** Only this season's draft was read. A player kept two years running counted as kept once (so he looked keepable a third time), nobody was ever known to have been dropped, and a league
   renewed for next season would have had no prices until it drafted again, which is when keepers are picked. Now the season before is read as well (one request, two after a renewal), and ESPN's own word on how a team got a player
   (`acquisitionType`) marks a pickup. A trade after the pickup hides it, and the page says so. A season that can't be read leaves things as they were, and the page says that too.

9. **Auction prices: what he'd go for, less what he costs** (J120, `scripts/backtests/auction_keepers`). Both keeper pages turned dollars into value with a straight line, while the Draft tab prices the same auction with a curve from 176 real ones.
   The line had stars far too cheap and middling players too dear, so a star looked not worth keeping. Now both use the Draft tab's prices, moved by the likely keepers. On one real league's eight auctions the miss a player went from $5.59 to
   $4.47, better in all eight. A dollar is worth the value it buys above the last player drafted. The Keepers tab shows both numbers ("$15 → $24"), the calc's badge says "costs $15, goes for about $24", and a folded table says how far down the
   list $60, $50 ... $5 reach with nobody kept and in this league.

10. **Next season's order in one-quarterback leagues** (January list, item 2; J121, `scripts/backtests/next_values`). A keeper's price hangs on his place in next summer's draft. That was his place in 0.6 x redraft + 0.4 x dynasty value, by
   judgement. Now each position is ordered by 0.2 / 0.8 and its nth man goes where the nth usually goes in August (five summers, rookies left out). From February the daily build averages that order with the experts' new draft list, by itself. Over seven winters the miss
   on a player's price the August after fell from $6.01 to $5.50 in December, lower in all seven, and in late January from $5.45 to $4.56 with the experts' list averaged in, lower in all seven (J156; `next_values/OWN_PLAN.md`; the list alone: $4.54). (On the values file of Dec 31, as the checker ran it: $6.03 to $5.49, lower in six of seven, which still passes.) The second year ahead was tested too and nothing did better, so it stays, and it is
   a weak guess either way ($9.50 a player). Superflex leagues keep the blend: they have no draft places to test on. Both keeper pages, the Draft tab of a keeper league and the Waiver Wire's keeper values follow.
   - `assets/js/engines/nextSeason.js`; `data/preseason/next_season.json`: the usual places (the yearly refit writes them) and our own order with the experts in it (`own`; the daily build does; `scripts/preseason/next_season.py`). The experts' list itself is read and never saved: the repo is public (the owner, January 1, 2027). Our order is used while the synced league is still last season's: once a league is renewed, this season's values are next August's already, and with no league synced there is nothing to keep.
   - **The guard:** in January the experts' page first shows last summer's list again, and no list is kept to hold it against. So a list counts from February 1 (in six winters of six the new one was up by January 31) and only if it is like our own order:
     a rank correlation over 0.776 in its top 100. Over six winters last summer's list never had more than 0.754 and a new one never less than 0.798 (`out/own_guard.txt`). It needs 250 players with a Sleeper id, and at most 5 of the page's top
     100 without one. The usual places stay those of 2022 to 2026 until `TEST` is moved by hand.

11. **A league that moves from ESPN to Sleeper** (the owner, Dec 31: the auction league probably will). Sleeper has nothing of the seasons before, so everybody would cost the minimum and somebody kept twice already could be kept again. "League
   keeper rules" on the Keepers tab now asks a Sleeper league with that gap for its ESPN league number, reads last season once and keeps it on the device (`assets/js/state/earlierSeason.js`). Every tab goes by it. On the owner's own league, as
   if it had moved: 55 of 189 rostered players would have had a wrong cost, none does with the season brought over, and none of the 16 men kept in 2026 could be kept a third year. A private ESPN league can't be read this way; the box says what to do.

12. **What's left of the season counts (J123).** In a keeper league the calc set a player's whole season against next year's picks in every week, also in Week 12. Now his season counts by the weeks left (`trade.js` `seasonLeft`): whole before
   the season, 47% with 8 of 17 weeks left, nothing once it's over. What keeping him saves is not touched, nor the picks. The test (`scripts/backtests/pick_season/PLAN_POINTS.md`, filed first, one run): on 78 weekly lists of 2020 to 2025 the 100 best
   players brought, from that week on, 0.78 of what picks of the same price bring over a season in Week 5, 0.49 in Week 10, 0.27 in Week 14; the weeks left say 0.76, 0.47, 0.24, the calc said 1.00. Closer in all six seasons, and 1.05 times the weeks'
   share on average (0.93 in Week 1, 1.04 in Week 10, 1.15 in Week 14). Prices in the test are before the calc's 20% off a pick for the year's wait: that is a setting, not a finding, and comes on top. A kicker or defense, whose
   value is points alone and fades by itself, isn't cut a second time. The page says how much of a season counts. Redraft mode is as it was. **What managers really pay (J122, 941 trades of rentals in 285 keeper leagues, 2020 to 2026; its second run counts, the first had one
   trade in six a week early):** they count the weeks somewhat. A player's price falls about 5% a week, and the middle trade gave 0.64 of players for picks priced 1.00 in Weeks 1 to 3, 0.91, 0.84 and 1.16 by Weeks 10 to 12, and 1.14 in Weeks 13 and 14. If managers paid all year as they do on average and took off only the weeks gone, those would be
   0.56, 0.65, 0.84, 1.20 and 1.68. So a team selling a rental in Weeks 10 to 12 gets about 1.6 to 1.7 times what he'll bring, but most of that is there in every week of the season; only about 1.25 of it belongs to the late weeks. "Wait for the deadline to sell" is weaker than it sounds. None of the three forms of what managers pay passed its bar
   (weeks left against a whole season +0.080 [98.33% +0.008, +0.151], worse), so no price comes from it and the calc goes by the points. J123 was built before J122's result was in, though J122's plan said nothing would change until it was: whether the calc should say what managers pay instead is the owner's call, knowing both.
13. **Find a trade, with next season's picks (or dollars) in it.** Keeper leagues get two more kinds beside players for players. *Win now*: a player of a bottom-half team for one or two of yours, alone or with one of your players; the one that lifts
   your lineup most, by team. *Next season*: one of your players to a top-half team he helps by half a point a week, for its picks; best for your next season first, each player once, with a different team where there is one. Only prices the page calls fair (within
   5%), and still fair to each team once only the keepers it would really have are counted (`finder.js` `reallyKept`: a team with three better keepers, or without the pick he costs, gets nothing from keeping him); never a pick a likely keeper of the paying team uses, never a player for less than keeping him saves. "Next season" value is the picks plus what the trade really does to your keepers. It opens in the calc, which now says when a team probably wouldn't keep a man it gets. The lineup points are the tested finder's; **deals with picks in them haven't been tested**, and the page says so.
   Players for players in a keeper league now counts keeper value too, as the calc on the same page does (it didn't), with the same check on who'd be kept; the page says the finder's test went by this season's values alone.

14. **What a trade does to the chance of the playoffs** (`leagueMath.js` `tradeOdds`), under the projected lineups, in every league with regular-season weeks left: the League tab's own simulated seasons, with the rosters as they are and as they'd be.
   That is what a "win now" trade is for. The odds were graded on 1,278 leagues (`scripts/backtests/playoff_odds`): of the teams given 25 to 50%, 37% made it, and a projected point counts 0.57 of a point in them, beside the points scored so far. What a trade adds counts in full since Jan 1, 2027: in 1,179 finished seasons of public dynasty leagues a projected point a week gained by trade brought about a point (1.10; 0.98 to 1.42 by season; the dynasty repo's `scripts/backtests/fresh_leagues`). So the card shows a bigger change than the League tab will the day after the trade: that tab weighs the new lineup at 0.57 until the new players have scored. Waiver pickups were a third of that in the same leagues: don't count them in full.

Points 4 to 6 above are for rounds; point 6's flat dollar was replaced the same day by point 9.

New hand-set numbers, all in point 10: 0.2 / 0.8 (picked by the January list's earlier test, checked in J121), five summers of usual places (the test's), the guard's 0.85, 250 and 5 (judgement, set with the six winters'
lists in view). The $15 and $20 were there, and the auction curve is the
Draft tab's. The discount and the value adjustment are as they were.

## What an early reader found (Dec 31), and what was done

A reader who isn't the project's checker went over the pages. It found the plans filed before their results, the two pages' next seasons equal over about 400 players, and the auction prices adding up to the money left. And these faults, all mended:

- **The guard above took last summer's last list for next year's.** The first form counted men in the same place, 40 of 100. Late-summer lists a week apart differ more than that: four of the last five Septembers would have fooled it, five of six
  Januaries too, and so would one man missing near the top. The new form is the one described in point 10. The thin lists of January (281 players and up) were refused by the guide's floor of 300; they now count here.
- **Free agents in an auction league.** Someone drafted for $54 and then dropped was priced as a waiver add, $15 or $20; he costs $59 by the owner's rule. Drafted players on nobody's roster are now in the league's history, as dropped. A back the
  league's own list doesn't have was charged a receiver's $15.
- **Reads that failed.** Only the Keepers tab said so, and never for a Sleeper league. Now both pages say the same words (`keeper.js` `priceFaults`), for a missing draft, a missing season before it, and pickups that couldn't be read.
- **"We have drafted somewhere else"** was heard by the Trade Calc only, so the two pages planned different seasons. The Keepers tab follows now, and both say that the prices are those of the last draft the league has.
- **A line in the calc's Settings** said picks are priced on average over the round, also once the order is set and each has its own spot's price.
- **Two planted faults no test caught** (this season's list asked for instead of next's; a dollar's worth over all the money). Both are caught now, and 15 more planted in the mended places.

## What a second early reader found (Dec 31, points 12 and 13), and what was done

Eight faults, all right, all mended the same day:

- **A win-now team paid for keeping a man it couldn't keep**: it had better keepers, or paid with the very pick he costs. The finder now counts what each team would really keep, and the calc says so under the verdict.
- **"At a price this page calls fair"** let 10% through, where the page says 5% (one deal in four opened as somebody's slight edge). Deals with picks or dollars now stay within 5%; the swaps keep the 10% they were tested with, and the page says 10%.
- **The swaps' test** (696 leagues) went by this season's values alone; in a keeper league the page now says that what keeping saves wasn't in it.
- **With no league synced the calc said "This season is over" all summer**, because last season's projections are the newest there are: a player now counts whole.
- **Kickers, defenses and unlisted players lost the weeks twice** (point 12).
- **A changed setting left the trades found standing**; it takes them down now. "Next season" lists could be out of order; they aren't.
- **The 1.05 is an average**, and the test's prices are before the 20% off a pick (point 12, and the plan's result).
- **Three planted faults in the page went uncaught** (the weeks' share in redraft mode, the seller's own picks, the halves of the standings swapped). They are caught now, with 16 more; one of 20 isn't, a last guard the new check already covers.

## What was looked at

- **"Not a ton of keeper value": right.** Ten teams keeping three, this summer's draft by ADP and today's values: keeper value is 9% of all the value on rosters, 47 of 150 players have any, and the best one left unkept has 793 points of it.
  So nothing was scaled down.
- **Is a pick priced as picks have paid off?** Yes, closely, over 14 summers (`scripts/backtests/pick_prices`, J119). A curve from results did no better, so the prices stay. It ran before summer 2020's draft
  positions were mended (21 of the top 150 were missing); the same test on the whole table says the same: 2nds 78% and 3rds 64% of a 1st (75% and 61% before), fair swaps 0.20 points a week off (0.20), the curve from results still fails.
- **Not graded on real trades or real auctions.** The dollar's new price follows from one fact: the money left buys the players left.

## Where I'd look hardest for my own error

- The ESPN reads were checked against one real league's nine seasons (the owner's; private): keeper marks, prices and `acquisitionType` are there for seasons that are over, and all 79 keepers since 2023 cost what these rules say. A league renewed
  but not drafted hasn't been seen.
- A player drafted, dropped and picked up again keeps his price in an auction league: the owner, asked about one drafted for $54, "would cost $59 I think". It was the $20 of a waiver add until then. The league's own past can't settle it: the five
  such men it kept (2020 to 2026) had been drafted for $2 to $11, so both rules charge the minimum. The Keepers tab's box "Dropped and re-added costs the minimum" is off for auction leagues and on for round leagues, as before.
- Point 10 rests on seven winters, and today's FantasyCalc values stood in for those winters' (none are kept). Rookies take August places nobody can fill in yet, so everybody is said a little too dear until they are drafted.
- A league that drafts somewhere else and doesn't say so sees keeper values only, until Week 2.
- Before the draft the plan's keepers come from the board's guess at each team's choices; a league may choose otherwise.
- `keeperChange` keeps the picks' prices as they were before the trade.
