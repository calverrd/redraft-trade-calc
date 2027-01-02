# J176: every summer, drafted straight off our list

The owner, Jan 1 2027: "For the draft assistant, simulate a couple thousand drafts for each year and how we would've done drafting strictly off our optimized draft list."

Filed with the code before the first run (CLAUDE.md rule 10). Data, rows and simulator as in J171 (`draft_strategy/`), which is called here and not copied.

## The drafts
- **2,400 drafts a summer:** 200 from each of the 12 spots, 2012 to 2026. 12 teams, one QB, two RB, two WR, one TE, one flex, 13 rounds without kickers and defenses. Full PPR first, half PPR beside it.
- We always take the best man left on our list. The only limits are the ones every team in the simulator has (one QB and one TE through round 9, every starting spot filled). The other 11 draft off ADP, each with their own spread around it.
- Then the season as it happened: weekly lineups by what was known, waiver fill-ins, and for 2012-2025 schedules, playoffs and a champion. **2026 counts Weeks 1-14 and has no champion:** Weeks 16 to 18 stay shut until the season is final.

## The lists
1. **ADP:** the same spot, the best man left by ADP. What an average drafter gets.
2. **Our list:** the guide's order, ADP moved by the calls, one round at most. The ten signals of 2027's guide, no experts' ranks. Each summer's calls come from the other seasons (2012-2025).
3. **Our list, strict:** as 2, but the signals and the settings are picked again without that summer (J169's calls). List 2's ten were chosen with every season in view, so it reads too well; this one doesn't.
4. **Lists 2 and 3 with J171's plan on top** (a back by round 2; through five rounds no more than two backs, at least two receivers, no more than one QB or TE; veteran backs 19-36 two rounds later).

Lists 2 to 4 are also made from **earlier seasons only**, 2016 to 2026: what somebody could have had that August.

## What is read and what is decided
- Lists 2 and 3 against ADP are a reading: J169 already judged the calls. Printed by year: points a week against the other teams, first in points, playoffs, titles; the average with a 95% range over seasons. 2,400 drafts make a summer's number steady. They don't make 15 summers into more than 15.
- **One decision: does the draft helper steer by the plan on top of our list?** List 3 with the plan less list 3, earlier seasons only, 2016-2025, full PPR, titles in fair shares averaged over leagues of 8, 10, 12 and 16. **Yes** if the 95% range is above 0 and it is better in 8 of 10 summers. **Otherwise the helper goes by the list alone** and the plan stays advice in words. 2026 isn't printed for the plan: it is read once in January with J171's plans.
- One run. No other list, weight or plan is tried on these summers after it.

## Hand-set numbers
200 drafts a spot (the owner's "couple thousand", 12 spots), 5 schedules a draft (J171), 8 of 10 summers (J171's own-list rule).

## Where I'd look hardest for my own error
- List 2 flatters us; list 3 is the one to quote as a promise. J169 found a strict call is worth about half of what it says, and this keeps the sizes as they are.
- The other teams draft off ADP with a spread and never look at their rosters beyond the shared limits. Real rooms have reaches and runs.
- ADP is one source's full-PPR list for every year; a half-PPR room drafts a little differently.
- Nobody trades, and every team uses the same waiver level.

**Before the run:** the self-test passed (8 of 8). No list has been drafted on real results with real calls.

## Result (Jan 1 2027, one run on b6b9b7e; the printout is `out/lab.txt`)

Full PPR, 12 teams, 2,400 drafts a summer a list, points a week against the other teams:

| | 2012-2026, calls from the other summers | against ADP | titles in 100, 2012-2025 |
| --- | --- | --- | --- |
| Our list | +3.8 | +1.71 [95% -0.54, +3.97], better in 10 of 15 | 12.8 |
| Our list, strict | +2.2 | +0.08 [95% -1.86, +2.02], better in 9 of 15 | 11.1 |
| ADP | +2.1 | | 10.1 |

- **The strict list is level with ADP.** From earlier summers only: -0.41 a week [-2.59, +1.77], 5 of 11; titles 13.1 in 100 against 10.1, better in 5 of 10, most of it 2017 alone. Half PPR: -0.92 [-2.88, +1.05], 7 of 15.
- **The list as built looks better (+1.71), and part of that is having picked its signals with these summers in view.** Its range takes in 0 as well. Half PPR +0.89 [-1.36, +3.14].
- **The plan on top of our list: no.** Strict list, titles +0.04 fair shares [-0.17, +0.25], better in 5 of 10. By the rule the draft helper goes by the list alone, and the plan stays advice in words.

**What it means.** A call that ranks players a little better than their price (J169) isn't yet a list that wins drafts. A likely reason, not tested here: the list moves a man by the whole call, and J169 found a strict call worth about half of what it says, so he's taken too early. The calls' sizes have to be put right, measured on players
and not picked from these drafts, before the helper says "take him".

Spent: no other list, weight or plan on these summers' drafts. 2026's titles are read once in January with J171's.
