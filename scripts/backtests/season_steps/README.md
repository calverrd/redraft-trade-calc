# J168: a whole season projected from the ground up, for the pre-season guide (Jan 1 2027). Tried on the early seasons, stopped there

**The owner:** "have we tried building ground up seasons long projections for our pre-season guide to help? How are we deciding the order of players." We hadn't. Other sites' old season projections can't be tested (their files were changed after the seasons were played), so this one is our own.

**The build (`season.py`).** From past seasons only: his team's throws, runs and touchdowns (its last three seasons, the coach's own last three, the Week 1 starter); his share of them (his last three seasons, his last six games, who left, who came, rookies at his position, age, the NFL draft); what he does with a target, a carry or a throw, pulled toward the average man; the games he plays. Beside it a fit straight
on his points a game from the same inputs; the number is the average of the two. No draft price and no expert is in it. Each season is learned on the seasons before it, from 2012. Most top analysts' public write-ups describe the same steps.

**Read on 2014-2019 only. 2020-2025 and 2026 weren't looked at.**
- **By itself** (856 men drafted in the top 200, 2015-2019): the better of two men at the same position picked 67.0% of the time; draft position alone 69.9% (QB 59.9 and 62.2, RB 63.4 and 70.0, WR 71.1 and 71.2, TE 65.3 and 68.2).
- **What it knows beyond the price** (correlation with the result against his price): 0.03 over all, receivers 0.12, backs -0.07. Learned on its own with each season of 2014-2019 left out: -0.01.
- **Put into the guide's model as a twelfth signal** (`fit_model.py`'s own functions): called from the seasons before, 2016-2019: +0.187 now, +0.173 with it, higher in none of four seasons; with his projected games in too +0.169. Each season of 2014-2019 left out: +0.209 now, +0.195 with it, lower in five of six and level in one.

**So it stops.** An idea that makes the early seasons worse doesn't get a look at the later ones. Drafters already know nearly all that last season's numbers say; what the guide's own signals add is in them one by one, and one blended number drowns it.

**Where I'd look hardest for my own error.** (a) Settings were hand-set once and not tuned. (b) Changes nobody can read from past stats (a camp battle, a new role) are what the price knows and this doesn't; no setting fixes that. (c) 22 drafted men have no projection (not on a Week 1 roster) and sit out the first reading. In the guide's model they count as unknown.

**Checked.** `season.py --leak`: every stat from 2019 on changed; no projection up to 2019 moves at any of the four positions, all of 2020's do.

**After the check (Jan 2 2027, check 49).** This was a try, not a test: code and result went in together, without a plan, a pass rule or a range. 2014-2019 also leaned against it, since a build learned from 2012 on has only 2 to 7 seasons behind it there. Stopping was right and cost nothing (2020-2025 are unread), but don't quote it as "tested and lost to ADP". The one lead is receivers (0.12 beyond the price).
