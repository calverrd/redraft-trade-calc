# When everybody picks a man up and our number doesn't like him, who's right? (J128, filed with its code Dec 31, 2026, before the run)

**Why.** J126 found that what leagues pay on the wire hardly goes with what we say a man adds. Either managers chase news that means little, or our Tuesday number misses something they see. The Waivers page is read on Tuesday night, so it matters which.
The dynasty site's waiver list also has a "Trending" sort (Sleeper's count of adds), which its notes call untestable for want of a history. These claims are one.

**Question.** For a man won on the wire in week w: is our number of the Tuesday before closer to what he scores from then on once it's lifted by how many leagues won him that week?

**Rows.** 2023 to 2025, Weeks 5 to 14: every quarterback, back, receiver and tight end won by a claim in at least 2% of the leagues that week, who has a number of ours. The leagues are J126's (public Sleeper redraft and keeper leagues with a bid budget: 98, 447 and 338 league-seasons). Three seasons, because
Sleeper keeps claims for every season but J126's crawl starts with 2023. **2026 (504 league-seasons) is kept back:** the waiver sets have used their looks at it, and if this passes it's the unseen season for one more look after Week 18.

**Our number:** the live rest-of-season model rebuilt for that Tuesday (`faab_bids/project.py`: trained on earlier seasons, the experts' list from before the week ended). **What he scored:** PPR points a team game from week w through Week 17, missed games 0.

**Form (one).** His number + his position's own rate x log(1 + the percent of leagues that won him). The four rates come from the other two seasons.

**Pass, all of these:**
1. The miss is at least 0.10 points a team game smaller than our number's, 95% range below 0 (10,000 draws by player-season).
2. Smaller in all three seasons.
3. Still smaller counting only the weeks after w: a claim can be made late in the week, on news our Tuesday number couldn't have.

**Reported beside it, no bar:** the same lift for anybody added at all; by position; what we said and what they scored by how many leagues won them; our number a week later; how many had no number.

**If it passes:** the Waivers page names the men the crowd is on (Sleeper's public count of adds), saying they beat our number; the number itself is lifted only after the look at 2026, because a share of these leagues isn't Sleeper's count. The owner decides. **If it fails:** nothing is added, and the page may say that the crowd's favorites do no better than our number for them.

**Chance to pass: 45%.** The live number already has the experts' list, and most ideas of this kind were in it already.

**Hand-set.** 2% of the leagues; 0.10 points (J124's); Weeks 5 to 14 (four finished weeks before, three left after); the log.

**Where I'd look hardest for my own error.** Men won on the wire were free, so they come after a bad or short stretch, or after a big game; a lift for anybody added would look like the crowd's knowledge (it's reported beside it). Only the week of a claim is known, not the day (bar 3). In 2023 one league is 1% of the sample.

**Seen before filing (sizes only, nobody's points):** 2,123 rows, 2,037 of them with a number of ours; the middle man was won in 4% of the leagues, the top tenth in 13% or more. The self-test passes on made-up points (6 checks). Its first try found no number for anybody (the wrong names file): fixed.

Run: `lab.py CLAIMS PROJ DATA PLAYERS --count`, `--selftest` (made-up points), then once without. No other cutoffs, forms or weeks on these seasons.

## Run 1 (Dec 31, 2026, 4:52 pm; `out/run.txt`): VOID

It passed (miss 3.245 to 3.056, -0.189 [95% -0.325, -0.054], three of three seasons; from the week after on only -0.025), and that was too good: men won in 10% of the leagues or more scored 14 points in the very week they were claimed. Many of those claims had run *after* that week's games.
Sleeper's week label turns over between Tuesday night and Thursday; J126's collector took it for the week to come (`../faab_bids/PLAN.md`, "Run 1 is void").

**Run 2, filed before its claims are in:** the week comes from the claim's own time, and only claims that ran from Tuesday to Thursday of that week count (days 1 to 3 after the last game; a day starts at 3 in the morning, New York): what's known before the week's Sunday. The form, the bars, the seasons and the weeks stay as filed.
Run 1's numbers were known when this was written.

## Run 2 (Dec 31, 2026, 5:51 pm; `out/run_2.txt`): the one that counts. It doesn't pass

1,503 rows of 561 player-seasons, 2023 to 2025, men won in 2% of the leagues or more by claims that ran from Tuesday to Thursday.

| | Miss, points a team game |
|---|---|
| Our Tuesday number | 3.215 |
| The same lift for anybody added | 3.171 |
| Our number lifted by how many leagues won him | 3.129 |

1. **Fails.** -0.086 [95% -0.191, +0.021]; it needed 0.10 and a range below 0.
2. Holds: smaller in all three seasons (-0.074, -0.100, -0.088).
3. Holds, barely: -0.012 from the week after on.

**What it says.** Men people pick up do score more than our Tuesday number: 7.5 points against 6.4, whoever adds them. How *many* leagues add them says little more than that, and nearly all of the gain is in the week of the claim itself: news of the week that our Tuesday number couldn't have. Half of it is quarterbacks (-0.37).
Run 1's gain, twice as large, came from claims that ran after the games.

**What follows, as filed:** nothing is added to the Waivers page, and 2026 isn't looked at. The sentence the plan allowed for this case ("the crowd's favorites do no better than our number for them") isn't used: they did a point better, all of them, so it would be wrong. No other cutoffs, forms or weeks on these seasons.

**After Fable's check (Dec 31, 2026):** when run 2's plan was committed the second crawl was under way, not yet in; no result of it had been read. Claims that ran on days 1 to 3 were 86.2% of them. This run's printout has the middle prices by how many leagues picked a man up, and it was printed before J126's own fit was mended, so J126's run 2 can't be called blind to it.
