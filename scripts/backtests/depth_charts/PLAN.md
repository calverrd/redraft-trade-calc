# J172: do August's depth charts know something the draft price doesn't?

Filed Jan 1 2027 with its code (`charts.py`, `lab.py`), before its one run. The owner liked "who can break out" as a next step ("I like 2 and 3 a lot"). Our dart throws have no edge: four ways of picking them on last season's numbers came
out level with simply taking the next man by ADP. Last season's numbers are in the price. What a team says about this season might not be. Builder: Opus. Fable checks it with its own code; Neon after Jan 5.

## What is done

- **The chart:** the last depth chart before Week 1, by NFL id. 2013-2024: nflverse's weekly file, each team's first chart (2014's is the one for the game itself; the others stood a few days earlier). 2025 and 2026: ESPN's daily chart,
  the last one before the season's first game.
- **Two signals:** *first string* or not, and *listed against drafted*: how many lines higher he is on the chart than his price puts him among his own team's men at his position (+1: drafted as a backup, listed as the starter; two lines at
  most; a receiver's line is three men wide). A man on no chart gets no push.
- **Question 1, the calls:** do the two signals added to the guide's ten (no experts' ranks) make the calls of picks 1-200 better? Graded as the guide is: how the call and the result against the price move together, each season from the
  others (2013-2026) and from earlier seasons only (2017-2026).
- **Question 2, dart throws (picks 121-250):** do late men listed first string become weekly starters (top 12 QB, 24 RB, 30 WR, 12 TE, as in the guide) more often than their price says, against late men listed lower? And do the 16 throws
  a season picked by price and chart hit more often than the 16 picked by price?

## The rule (two questions, so each range is 97.5%)

1. **Passes** if what the chart adds has its range above 0 from the others, in 10 or more of 14 seasons, and is above 0 on average from earlier seasons only.
2. **Passes** if first-string men's hits over their price, less the others', have their range above 0 from the others, in 10 or more of 14, the same sign from earlier seasons only, and the chart's throws hit more often than the price's both ways.

What follows, decided now:

- 1 passes: the two signals go into the spring refit's pool, under that refit's own plan. The board doesn't move before July.
- 2 passes: dart throws come back to the guide, picked by price and chart, with this record beside them, filled in only once the preseason charts are out.
- **2 doesn't: the dart throw list comes out of the guide.** The owner was told so: "If that fails too, I'd cut the list rather than show you guesses."

## Before the run

- **Self-test, all passed:** 93% or more of the men at picks 1-200 and 70% or more of the late ones are on a chart every season; 32 teams a season; without the chart the calls are the guide's own; each signal by itself changes calls; 2020's
  chances don't change when results from 2020 on are turned round.
- **Power (20 made-up histories each, real prices and charts).** Nothing planted: question 1 passes in 1, question 2 in 0. First string worth 0.75 points a week more and 1.8 times the odds of a late hit: 8 and 4. Worth 1.5 points and
  3.3 times the odds: 20 and 15. So a big edge would be seen and a small one probably not.
- Changed while only made-up results had been used: question 2 was first judged by log loss with a weight per position (2 of 20 at the biggest plant), then with one weight for all (5 of 20), then by the count above (15 of 20).

## Where I'd look hardest for my own error

- **The chart is the one before Week 1; most people draft one to three weeks sooner.** What passes here is the best case. 2025's and 2026's daily charts could say how much earlier it holds, on two seasons.
- **Teams' charts are often out of date or for show,** and the two sources differ: the weekly file lists two or three receivers first string, ESPN's is cut at three here.
- **A man who is hurt is dropped from a chart or listed low.** The rows leave out the men a drafter could see would miss Week 1, as the guide does; some are left.
- 2026 has 172 late men where other seasons have about 100 (Sleeper gives more men a price now), and three in ten of them are on no chart.
- Late men at picks 201-250 weren't in the guide's throws before; the price's own record here (the next men by price) is the yardstick, not December's 42 of 176.

## Result (Jan 1 2027, one run on 0791dc0; the printout is `out/lab.txt`)

**Neither question passes.** 2,371 drafted men at picks 1-200 and 1,391 at picks 121-250, 2013-2026, Weeks 1-15.

- **The calls (1):** the chart adds +0.007 [97.5% -0.026, +0.040] from the others, better in 9 of 14 seasons, and -0.002 from earlier seasons only. The price already knows who starts.
- **Dart throws (2):** late men listed first string did hit more often than their price said, +4.6 in 100 over the others [-0.4, +9.6], 11 of 14 seasons (from earlier seasons only +6.1 [+1.6, +10.5], 8 of 10). But picking the 16 throws with it
  hit no more often: 58 of 224 (25.9%) against 59 by the price alone (26.3%). Both had to hold.
- Not corrected for the price: late backs listed first hit 10 of 48 (picked 154th on average), lower ones 27 of 327 (188th); receivers 41 of 289 and 11 of 174; tight ends 35 of 153 and 9 of 60; quarterbacks 47 of 186 and 2 of 26.
- Listed above his price: +0.47 a week against it (112 men); below it: -0.72 (239 men).

**What follows, by the rule:** the two signals don't join the spring refit's pool, and the dart throw list comes out of the guide, unless the owner would rather keep it under a plain name. The owner asked for the list on Dec 30, so it isn't
taken out before they have read this. Spent: no other form of the Week 1 chart on 2013-2026.
