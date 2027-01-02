# J173: who is worth more than his draft price when titles are decided?

Filed Jan 1 2027 with its code (`lab.py`), before its one run. The owner: "if we are going to build out a preseason/draft section, with an entire season on the line, what do we need to do to get better." One answer given: aim for
first place and not only for points. December found rookies, second-year men and age level with their price **over a whole season**. A title is won in the last weeks. Draft guides say rookies grow into the job and older men wear
down; if that is so the whole-season number hides it. Builder: Opus. Fable checks it with its own code; Neon after Jan 5.

## What is done

Every drafted RB, WR and TE at picks 1-200, 2012-2025 (2026 left out: Weeks 16 and 17 stay shut until the season is final). His roster spot's points a week in Weeks 10 to the end of the fantasy season (16 through 2020, 17 since),
a missed week counted as the waiver man's points, against what that season's draft price paid at his position in the same weeks. Three groups against everybody else, one number a season:

- **rookies** and **second-year men**, expected to be worth more;
- **older men** (28 and up at running back, 30 at receiver, 31 at tight end, on September 1), expected to be worth less.

**The rule (three questions: 98.3% ranges by season):** a group passes if its range is on the expected side of 0 and it goes the expected way in 10 or more of 14 seasons.

**Titles, only for a group that passes:** the drafts of J171, ADP with that group moved twelve picks the expected way, against plain ADP, 8 to 16 teams. Passes if the share of titles is up with its 95% range above 0, in 10 or more of 14.

What follows: a group that passes both gets a line in the guide and moves in the board's order at the spring refit, under that refit's plan. One that passes only the first gets a line ("worth more late") and doesn't move. None: the guide
says nothing about it, and "rookies get better late" isn't written anywhere as if we had shown it.

Printed beside it, deciding nothing: Weeks 1-9, late less early, the last three weeks, each position.

## Before the run

- **Self-test, all passed:** every group has 12 or more men every season; everybody together is level with the price in both parts of the season; five points a week planted on rookies from Week 10 pass and the other groups don't.
- **Power (20 made-up histories each):** nothing planted: no group passes in any. Rookies worth 1 point a week more from Week 10: they pass in 16; 2 points: 20.

## Hand-set

Week 10 as "late" (half of a 17- or 18-week season is Week 9), the three ages, twelve picks: judgement, set before any result.

## Where I'd look hardest for my own error

- **The price is the summer's.** A rookie who is worth more in November may have been dropped in October by a real manager; here he is kept.
- **The waiver man is the season's average one.** Late in the year a waiver wire is thinner in some leagues and better in others.
- A group's result leans on a few men: about 17 rookies a season are drafted in the top 200.
- The ages are mine, not taken from a guide; a different line could read differently, and there is no second try with another.

## Result (Jan 1 2027, one run on d58e8dc; the printout is `out/lab.txt`)

**No group passes; the titles part was not run.** 2,386 drafted men, 2012-2025.

| from Week 10 on, points a week against the price | | expected way |
| --- | --- | --- |
| rookies (242) | +0.42 [98.3% -0.23, +1.07] | 10 of 14 |
| second-year men (302) | +0.03 [-0.91, +0.97] | 7 of 14 |
| older men (341) | -0.37 [-1.11, +0.37] | 9 of 14 |

- **Seen beside it, not asked:** rookies are worth 0.51 *less* than their price in Weeks 1-9 [95% -0.89, -0.12] and 0.42 more after: late less early **+0.93 [+0.65, +1.21]**. Backs -0.44 then +0.49, receivers -0.65 then +0.09. So the
  draft price is about right over the season and the points come late. That isn't a reason to draft them sooner. It could be one to hold them through a slow start, or to trade for one in October. It was printed as a description, so it
  needs its own plan before the site says it: 2026's Weeks 1-15 are unread for it.
- Spent: no other ages, weeks or groups on 2012-2025.
