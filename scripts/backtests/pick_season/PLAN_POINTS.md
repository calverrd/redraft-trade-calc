# J123: the points a player still brings against the points next year's pick brings

Filed Dec 31, 2026, with its code (`points.py`), before the first run. Seen before filing: how many weekly lists there are and on which day they came out; no points.

**Why.** J122 (PLAN.md) asks what managers pay. This asks what is right: if players and a pick have the same price in the Trade Calc, do they bring the same points when the season is five or ten weeks old? The calc says yes in every week.

**Data.** PPR, one quarterback.
- **The players:** the 100 most valuable men on the experts' rest-of-season list, Weeks 1 to 14 of 2020 to 2025 (six seasons; the lists start in 2020, and 2026 isn't over). One list a week, the first from Thursday to Saturday, so none has seen that week's Sunday
  games. A man's value is the calc's for his place at his position. His points: over the weeks left (that week to Week 17, Week 16 in 2020), points above a waiver player of his position, a missed week counting as 0. All 100, also those with no stats.
- **The picks:** for each man the draft spot of the same price, nobody kept. Its points: what that spot returned over the 14 summers 2012 to 2025 (`history.py`'s table with 2020 whole, points above a waiver player, evened out so it never rises), times a season's weeks.
- **The ratio** in a week: the men's points added up, over the picks' points added up.

**Forms, nothing fitted.** *today*: the ratio is 1 in every week. *weeks*: the ratio is the share of the season left, (18 - week) / 17.
**Miss:** |ln(ratio / form)|, averaged over a season's weeks.

**Pass rule (one comparison).** *weeks* misses by less than *today*: the 95% range over the six seasons (10,000 draws) all below 0, and lower in at least five of six.

**What follows.** It doesn't change the calc alone. With J122:
- both say *weeks*: it goes into the keeper Trade Calc.
- J123 passes and managers don't count the weeks: the calc still goes by the points, and says what managers tend to pay, if the owner wants it so. That is their call, shown with both results.
- J123 fails: nothing changes, whatever J122 says, until the two are understood.

The average ratio over *weeks* is printed too. If it is well above 1, a man on a December list is a surer thing than a draft spot of the same price; it's a fact to show, and no third form is tried on these seasons.

**One run.** No other number of men, scale or weeks afterwards.

**Where I'd look hardest for my own error.**
- The result is half built in: fewer weeks left bring fewer points. What isn't built in is how much more a week a man known to be good in Week 10 brings than a draft spot does. If that were enough to make up for the weeks, *today* would be right.
- Points above a waiver player added up aren't a title. Weeks 15 to 17 are worth more to a team that's in the playoffs; that isn't in here and would favor the player.
- Today's values stand in for every week of six seasons.
- A list from Friday has seen Thursday's game.
- Summers 2020 to 2025 are on both sides, as the players' seasons and as 6 of the picks' 14 summers.

Run: `python3 points.py ROWS.pkl STATS_DIR RAW PRICES.json --selftest`, then without. STATS_DIR holds the season files 2009 to 2025 of the dynasty site.

## Result (Dec 31, 2026, one run; `out/points.txt`): passes

What 100 men still bring, as a share of what picks of the same price bring over the next season (78 lists, six seasons): Week 1 0.93, Week 5 0.78, Week 8 0.61, Week 10 0.49, Week 12 0.38, Week 14 0.27. The share of the season left in those
weeks: 1.00, 0.76, 0.59, 0.47, 0.35, 0.24. The calc says 1.00 in all of them. *weeks* against *today*: -0.47 in miss [95% -0.56, -0.37], lower in six of six seasons. Over all weeks the men bring 1.05 times what *weeks* says, so nothing is
missing from it but a trifle.

So the calc asks about twice too much of next year's picks for a player at midseason, by points. What managers pay is J122.

Added the same day, after an early reader: the prices here are before the calc's 20% off a pick for the year's wait, so against the discounted pick the old calc asked for 1.25 times "1.00". The discount is a setting the page shows, not part of this
test. And 1.05 is the average of all weeks: 0.93 in Week 1, 1.04 in Week 10, 1.15 in Week 14, so the weeks say a little too much early and a little too little late.

**After the checker's read (Dec 31).** The two sides aren't counted quite alike: a pick's points a week come from Weeks 1 to 15 and are stretched to 17, and a man listed as out is left off the players' side. Neither moves with the week of the trade, so they shift the level (1.05 times the weeks' share on average) and not the shape. J122's second run says managers count the weeks somewhat, not "hardly".
