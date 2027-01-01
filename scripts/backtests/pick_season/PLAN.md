# J122: a player now for a pick next year, by week

Filed Dec 31, 2026, with its code, before any price of these trades was looked at. (Seen before filing: how many keeper leagues the first 555 people had.)

**The owner's question (Dec 31):** "Have you taken a look at trading draft picks in a keeper league?" and "this kind of league will be on sleeper."

**What is known.** Pick for pick is tested: the calc's prices match what draft spots returned over 14 summers (J119). A player for a pick isn't. The Trade Calc counts a player's season at his whole FantasyCalc redraft value and next year's pick at 0.8 of its price,
**whatever the week**. FantasyCalc's redraft values say who is worth more than whom, not how much of the season is left: the best back is about 10,400 in September and in December. In Week 11 seven of 17 weeks are left, and the calc still sets him against a
whole season of next year's 1st. If that is wrong, it is wrong by a factor of two when most of these trades are made.

**Data.** Real trades of public Sleeper keeper leagues (`collect.py`: from the managers of a few seed leagues outward, seasons 2020 to 2026, every season the experts' weekly lists exist for). One quarterback, 8 to 14 teams, snake drafts, 1 to 5
keepers a team; two teams, no waiver money, picks of the next season's draft only, Weeks 1 to 14. No name or id of a league, manager or trade is kept.
- **A player's worth on the day:** his place at his position on the experts' rest-of-season PPR list of that week (nflverse's copy; at most 14 days old), at what FantasyCalc puts on that place today, for the league's points per catch.
- **A pick's price:** the Trade Calc's own (`keeper.js pickCurve`) for a league of that size and that many keepers (`prices.mjs`).
- **The trade:** the team that comes out ahead in players against the team that comes out ahead in picks. A trade where one team gets both is left out and counted.
- **Rentals only, for the test:** nobody in the trade is worth more than the round he was drafted in. Others may be keepers too, and what they'd cost in these leagues isn't known. All trades are printed beside it, without a pass rule.

**Forms.** Fair is when players' value x f(week) = 0.8 x the picks' price.
- *today*: f = 1. *weeks*: f = the share of the fantasy season left, (18 - week) / 17 (Week 16 the last one in 2020). Nothing is fitted in either.
- *level*: f a constant. *slope*: f = exp(a + b x (week - 1)). Both fitted to the other seasons by least absolute error, never to the one they are judged on.

**The measure.** A trade that was made is taken as fair to both. Miss = |ln(what was paid / what the form calls fair)|, averaged over the trades.

**Pass rule, k = 3 (98.33% ranges, 10,000 draws of whole leagues).** Lower miss, the range all below 0, at least 5% lower, and lower in five of every seven seasons with 20 trades or more.
1. *weeks* against *today*. 2. *slope* against *level* (do managers count the weeks at all?). 3. *level* against *today*.

**What follows.** 1 and 2 pass: *weeks* goes into the keeper Trade Calc, unless *slope* beats it by the same rule; then *slope*. Only 2: *slope*. Only 3: *level*. None: nothing changes. With 1 alone: nothing changes, and it's shown to the owner. Held until after
Week 18 either way. Only trades with a pick, a keeper's saving or dollars in them move: between players alone both sides shrink alike.

**One run.** No other lists, filters or forms on these trades afterwards.

**Where I'd look hardest for my own error.**
- What managers pay isn't what is right. If they don't count the weeks, that would be an edge for the team that sells the player, not proof that the calc is right. The points each side got are a second look, not in this test.
- Today's FantasyCalc values and this summer's draft stand in for seven seasons of them.
- Trades that are made favor whoever overrates what he gets, on both sides; the middle of them is taken as the price.
- A contender pays for his chance at a title and a team out of it gives a player away: the record of both is printed.
- A league's keeper rules aren't known; "worth no more than his round" is this site's rule of one round less.
- Leagues reached from a few managers aren't all leagues.

Run: `SEED_LEAGUES=... python3 collect.py TRADES.json`, `node prices.mjs PRICES.json`, `python3 score.py TRADES.json PRICES.json RAW --selftest`, `--count`, then without.

## Result (Dec 31, 2026, one run; `out/run.txt`): none of the three passes

6,765 keeper league-seasons of 2020 to 2026, 28,809 trades, no failed call. The test's rentals: 941 trades in 285 leagues.

| Weeks | trades | players' value paid for picks priced 1.00 (middle trade) | if the weeks left were counted, no other cut |
|---|---|---|---|
| 1-3 | 44 | 0.64 | 1.06 |
| 4-6 | 170 | 0.91 | 1.31 |
| 7-9 | 254 | 0.86 | 1.70 |
| 10-12 | 402 | 1.19 | 2.43 |
| 13-14 | 71 | 1.13 | 3.78 |

(The last column: 17 over the weeks left in the middle week of the row: 2, 5, 8, 11 and 13.5. With the calc's 20% off a pick for the year's wait, take a fifth off it. The calc before J123 said 0.80 in every row.)

1. *weeks* against *today*: +0.066 in miss [98.33% -0.002, +0.135], lower in 2 of 7 seasons: no. 2. *slope* against *level*: -0.011 [-0.023, +0.001], 7 of 7 seasons but 1% (needs 5%): no. 3. *level* against *today*: -0.021 [-0.042, +0.000]: no.

So managers count the weeks a little (the price of a player falls about 5% a week in the fit, where the season left falls 6% of a whole one a week, 12% of what's left at Week 10), and the middle trade of Weeks 10 to 12 pays for a player about twice what the weeks
left say (1.6 times with the 20% off). The trades scatter widely: the middle miss is a factor of about two either way, whatever the form. The team that takes the players finished above 66% of its league on average, 72% of them in the top half.

**What follows, by PLAN_POINTS.md's rule:** J123 passed and managers don't count the weeks, so the calc goes by the points, as built. Whether it also says what managers tend to pay is the owner's call. What it means for a manager: a team out of it gets more than a
player is worth when it sells him for picks in Weeks 10 to 12; the team that buys pays for a chance at a title, which isn't in either test. No other lists, filters or forms on these trades.

## Repair (Dec 31, 2026, evening): run 1 had the week of one trade in six one too early; run 2 counts

Sleeper's week turns over between Tuesday night and Thursday, so a trade made right after Week 5's games can still say week 5 (seen in four leagues' own dates while J126 and J128 were checked). Run 1 took that label for the week to come. `score.py --games GAMES.csv` now takes the week from each trade's own time
(`own_weeks`): 4,626 of the 28,809 trades in the file move a week. Prices were never touched by it: they always went by the date.

A first try at run 2 changed nothing because the weeks were mended after the rows had been made; it printed run 1's numbers again (kept nowhere).

Filed before run 2: the same three forms, bars, lists and trades; nothing else changes. Run 1's numbers were known when this was written (none of the three passed). J123 doesn't use trades.

**Run 2 (`out/run_2.txt`): the same answer, none of the three passes.** Weeks against a whole season +0.080 [98.33% +0.008, +0.151], 2 of 7 seasons; slope against level -0.011 [-0.023, +0.001], 7 of 7; level against today -0.021 [-0.042, +0.000], 4 of 7.
The middle trade's players for picks priced at 1.00, Weeks 1-3 to 13-14: 0.64, 0.91, 0.84, 1.16, 1.14. The calc goes by the points, as before.

**After the checker's read (Dec 31).** The line above, "managers don't count the weeks", is too strong, and so is what it means for a manager. In run 2 the price of a player falls about 5% a week. Set against the level managers pay over the whole season, the middle trade should have read 0.56, 0.65, 0.84, 1.20 and 1.68 if the weeks left were counted in full; it read 0.64, 0.91, 0.84,
1.16 and 1.14. So they count them somewhat, and stop after Week 12. Of the 1.6 to 1.7 times a team out of it gets for a rental in Weeks 10 to 12, only about 1.25 belongs to the late season; the rest is there from Week 1 (where a player fetched 0.64 of his price in picks against a fair 0.85). And J123 was built before this result was in, though the plan said "None: nothing changes" until it was. Nothing in the run changes; the
report (docs/reports/keeper-calc.md, point 12) says it this way now.
