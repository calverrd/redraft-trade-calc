# J171: which position when, and what VORP is good for in a draft

Filed Jan 1 2027 with its code (`strategy_sim.c`, `lab.py`), before its one run. The owner: "I like 2 and 3 a lot. 2 probably needs to consider draft strategy better. [Guide A] talks about that a lot in his guide."
and "I would think vorp has a part to play in this too". Builder: Opus. Fable checks it with its own code; Neon after Jan 5.

## The question

Getting better at *which player* hasn't been enough: another list of ranks had the best order inside each position and the worst drafts, because of the positions it took when. December tried eleven plans on average points in a
12-team and a 10-team league and none stood out. Not asked then: how often a plan **wins the league**, whether the answer changes with the **league's size**, most of the guides' own advice (a back by round 2, which
backs to pass on, one early quarterback or tight end and never both), and **VORP**. December's VORP order lost to plain ADP in 21 of 22 tests, but it compared a man with the best one left out of the starting
lineups and counted a missed week as zero. In a real league a missed week is somebody off the waiver wire, and how good he is depends on how many teams there are.

## What is done

Every summer of 2012-2025 is drafted again and again from every slot, and the season is played with what the men really scored: 120 drafts a slot, five random schedules each, head to head, playoffs, a champion. The other
teams draft by ADP, each with its own 18% either way (the guide's own simulator, `draft_sim.c`; the self-test gets its numbers back to the third decimal). Our team follows a plan; whatever the plan leaves open goes to the
best man left by ADP. One QB, two RB, two WR, one TE, one flex; 13 skill rounds.

- **Sizes:** 8, 10, 12 and 16 teams are averaged for the rule; 24 (11 rounds) is shown by itself. Six playoff teams and two byes (four teams and no bye in a league of 8). Regular season Weeks 1-13 through 2020, 1-14 since.
- **Left out:** 2026 (Weeks 16 and 17 stay shut until the season is final; added in January), 2014 at 16 and 24 teams and 2012 at 24 (their ADP files hold 149 and 247 men).
- **The waiver man** at each position is the guide's (average of three earlier seasons, places 13-20, 37-50, 49-65, 13-20), with the places stretched by teams / 12.
- **Scoring:** full PPR decides (the ADP is full PPR). Half PPR is printed beside it.

**VORP here** = what men drafted at that spot usually score a week over that league's waiver man, a missed week counted as the waiver man: a straight line in log ADP for each position, from the other thirteen seasons. Three ways in:

1. *ADP moved for the league's size:* ADP is taken as right for 12 teams; each man moves by his VORP in this size less his VORP at 12. At 12 teams it is ADP.
2. *Half ADP, half VORP:* the average of what his overall pick is worth and what his position at that pick is worth.
3. *Straight VORP.*

"What waiting costs" (VORP against the man you'd get at your next pick) was tested as J93 and came out level; not repeated.

**The plans** (`PLANS` in lab.py), each against the best player by ADP:

- *First family, five:* first back by round 2; pass on veteran backs (RB19-36 by ADP with two or more seasons behind them are taken 24 picks later; first- and second-year backs aren't touched); the whole plan (that, plus after
  five rounds one or two backs, two or more receivers and at most one of QB and TE); ADP moved for the league's size; half ADP, half VORP.
- *Second family, fifteen:* straight VORP; backs in rounds 1 and 2; two backs from the back half of the slots, else one; the five-round part of the whole plan by itself; one back early and no more until round 6; no back until
  round 6; three backs in four rounds; three receivers in four rounds; not both a QB and a TE in six rounds; neither in six; QB by round 3; TE by round 3; no QB before round 8; no QB before round 10; no TE before round 8.

**Part two: our players in ADP's pattern.** 2016-2025, our calls from earlier seasons only, without the experts' ranks. Our order (a man moves at most a round) against ADP's own sequence of positions with our order inside each
position. The signals were chosen with these seasons in view (J169), so neither number says how good our order is; the two share the same calls, so which way of using them is better is a fair question.

## The rule

The measure is the chance to be champion in fair shares (1.00 = one team's share), one number a season, averaged over 8 to 16 teams.

- **Passes:** ahead of the best player by ADP, in 10 or more of 14 seasons, with p under .05 after correcting for every plan in its family (all ways of turning the seasons' signs, the largest of the family).
- **Costs you:** the same the other way.
- **Level:** everything else.
- **Part two:** the pattern passes if its 95% range against our order is above 0 and it is ahead in 8 or more of 10.

What follows, decided now:

- A plan that **passes** goes into the guide's plan tab as advice, with its number, for the league sizes it was tested on.
- One that **costs you** goes there as something to avoid, with its number.
- **Level** plans are listed as "no better and no worse than taking the best player", so nobody thinks we forgot them. If all are level, that is what the guide says.
- **VORP:** the board moves ADP by it for leagues that aren't 12 teams if *ADP moved for the league's size* passes, or if at the two sizes furthest from 12 (8 and 24 teams, averaged, points a week, 12 seasons) its 95% range is
  above 0. Checked again with 2026 before July. Otherwise VORP stays a number on the page and doesn't move the order. *Half ADP, half VORP* becomes the board's order only if it passes.
- If the pattern passes, the board keeps ADP's sequence of positions and only changes who fills each spot.
- Nothing goes live from this before July, and nothing at all before Fable has read it.

Printed beside it, deciding nothing: points a week at each size, small leagues less large ones for five plans, half PPR, the men at each position.

## Before the run

- **Self-test, all passed:** the same drafts as the guide's own simulator (points a week and share of first places to the third decimal); every draft in every size keeps its plan; every plan changes somebody's team; with players who are
  all alike every team wins its fair share; a season's own results are in none of its orders; the whole printout goes through on made-up results.
- **Power (made-up results on the real prices, 8 to 16 teams, six histories each; a spot worth the same over the waiver wire at every position).** A 95% range is about **0.12 fair shares either way** (1 title in 100 in a 12-team
  league), before the correction for the number of plans. With nothing planted no plan passed. With early backs worth 2 points a week more than their price, two backs in two rounds gained 0.20 shares (+1.2 points a week) and passed in
  **0 of 6**; worth 4 more, 0.46 shares (+2.8 a week), **4 of 6**. So this finds a plan that wins about a third more titles and can't see one that wins a tenth more.
- In those made-up seasons four plans were called as costing you with nothing planted (straight and half VORP in all of three looked at, VORP for the league's size and no back until round 6 in two): in a world where every position is
  priced alike, leaving the market's order has a price of its own.

- **The first try stopped before any result** (Jan 1, 9:34 pm, on 703ebf4): one worker called the simulator while another was still building it. Only the stamp and the count of men had been printed. Mended (it is built before the workers
  start), nothing else touched, and run again.

## Hand-set

24 picks later, RB19-36, two seasons behind him, 120 drafts, five schedules, the league sizes, 10 of 14, 8 of 10: judgement, set before any result. 18% and five games are the guide's (`simulate.py`). They get NUMBERS rows on the move-in day with
this repo's others.

## Where I'd look hardest for my own error

- **Fourteen seasons are few.** A plan that helps by a point a week can't be told from luck here (see the power check). "Level" means "we can't tell", not "the same".
- **The other teams draft by ADP whatever the league's size.** Real drafters in a 24-team league reach for quarterbacks and backs sooner than ADP says. That flatters anything that moves with size.
- **No trades, no waiver pickups that stick, no start/sit skill.** The waiver man is an average one. Real waiver wires give backs more often (injuries), which should help the plans that wait on backs.
- **ADP before 2021 is a different source** from ADP since, and backs went far earlier in 2012-2015 than now. A plan can win in one era and lose in the other; the seasons are printed by count only.
- **The VORP lines use later seasons too** (each summer from the other thirteen). They are 4 slopes and 4 levels from about 2,300 men; what one season adds is small, but it isn't a forecast test.
- The five-round plan is counted by the end of round 5, which isn't quite "receivers in rounds 3 to 5": a team that opens with two receivers may take a back and a quarterback after.

## Result (Jan 1 2027, one run on 5074c4f; the whole printout is `out/lab.txt`)

4,947 drafted men, 2012-2025. Full PPR decides. The best player by ADP from every slot wins 10.2 titles in 100 in a 12-team league (a fair share is 8.3: the other teams stray from ADP, which costs them).

**Passes, by a hair: the whole plan.** +0.11 fair shares of titles [95% +0.03, +0.18], 11 of 14 seasons, p .048 inside its family of five. At 12 teams 11.6 titles in 100. Ahead in points a week at every size (+0.5, +0.9, +0.7, +0.6, +0.5 at
8, 10, 12, 16 and 24 teams). Half PPR, which decides nothing: +0.06 [-0.02, +0.14], 10 of 14, 11.2 in 100. Its parts by themselves are level: first back by round 2 +0.02; passing on veteran backs +0.06 [-0.01, +0.13]; the five-round
shape +0.07 [+0.02, +0.13], p .19 in its family of fifteen.

**Costs you: straight VORP.** -0.44 [-0.69, -0.18], ahead in 1 of 14 seasons, 6.3 titles in 100 at 12 teams, worse at every size. It fills up on receivers (7.7 of 13).

**VORP's other two ways in don't pass.** Half ADP, half VORP: -0.21 [-0.44, +0.02], 4 of 14. ADP moved for the league's size: -0.03 [-0.12, +0.07]; at 24 teams -1.9 points a week and 1.3 fewer titles in 100 [-2.1, -0.5]; at 8 and 24 together
-0.79 a week [-1.65, +0.07]. By the rule VORP stays a number on the page and doesn't move the order.

**Level, which means we can't tell:** everything else. Furthest down: no back until round 6, -0.26 [-0.57, +0.04] (half PPR -0.40 [-0.68, -0.11]); three receivers in four rounds, -0.12 [-0.27, +0.02] (half PPR -0.21 [-0.35, -0.07]). A
quarterback by round 3 -0.09 [-0.29, +0.10], a tight end by round 3 -0.08 [-0.21, +0.05], no quarterback before round 10 -0.05 [-0.14, +0.05]. An early tight end does 0.97 a week better in small leagues than in large ones [-0.16, +2.09]; the
same for an early quarterback +0.44 [-0.79, +1.66]: the way the guides say, not shown.

**Our players in ADP's pattern of positions: worse than our own order,** -0.27 fair shares [-0.53, -0.00], 2 of 10 seasons (half PPR -0.25 [-0.59, +0.09]). So letting our calls change which position comes when helps, and the board stays as it
is. (Our order against plain ADP, +0.43 [+0.05, +0.82], is flattered: its signals were chosen with these seasons in view, J169.)

**What follows, once Fable has read it:** the whole plan goes into the guide's plan tab as advice, with "11 or 12 titles in 100 against 10" and the half PPR number beside it; straight VORP as what to avoid; the level ones in one line. Spent: no other
plan, VORP form or cut on 2012-2025's titles. 2026 is added once, in January, to these same plans. Not asked: the whole plan on top of our own order.

## After the check (Jan 1 2027, check 47)
The checker's own simulator gives the same numbers (+0.109 fair shares for the whole plan, ours +0.106) and couldn't break the result in full PPR. **The plan still doesn't go into the guide as advice that passed:** counted among all twenty plans tried its p is about .15 and not .048; with any one summer left out it stays under .05 in only 3 of 14; half PPR
halves it; it isn't shown better than the five-round shape alone (+0.035 [-0.028, +0.097]). All four were run again here and hold. It may be named as a lean that breaks ties, after 2026 is in, with "one of twenty plans we tried".
Words for the page: straight VORP is "an order by points over the waiver wire alone, ignoring your roster", not "VORP"; "level" becomes "not shown to help or hurt". Not tried, for its own plan: a man's value times the share of weeks he'd be in your lineup, given who you hold.
