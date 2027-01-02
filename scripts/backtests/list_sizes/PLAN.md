# J177: our list with its moves cut to the right size, drafted again

The owner, Jan 1 2027, after J176: "fix the size of those moves and rerun the drafts".

J176 said no other list would be tried on these summers' drafts. The owner asked for this one, so it's the second look and is held to a harder line. The idea is older than J176's drafts: J169 measured, on players, that a strict call of 1 point was worth 0.55 (from the other summers) and 0.37 (from earlier ones). Nothing here is picked from a
draft's result.

## The one change
Each call is multiplied by what a call of 1 point has really been worth, and then moves the man as before (the price curve of his position, one round at most).
- The size is one number for a summer, the same at every position. It's the slope of the results against the price on the calls, from 0 to 1.
- **It never sees the summer it's used on.** For summer y the calls behind it are made again for each other summer s without both y and s, signals and settings picked again each time. From earlier summers only: the same with the summers before y.
- "Our list" (the guide's ten signals) gets its own size the same way. Its signals were chosen with every summer in view, so it still flatters us.

## The drafts
J176's, unchanged: 2,400 a summer, 12 teams, one QB two RB two WR one TE one flex, 2012-2026 (2026 Weeks 1-14, no champion), full PPR first, half PPR beside it, the same seeds, so every list meets the same rooms.

## The rule
**The strict list with right-sized moves beats ADP** if, full PPR, calls from the other summers, points a week against the other teams, 2012-2026: the 97.5% range (two looks) of the gain over ADP is above 0, and it is better in 11 of 15 summers. Otherwise it is **not shown**, and the draft helper still claims no edge.
- Printed beside it: the gain over the full-size list (is the smaller move better?), titles, earlier summers only, half PPR, the sizes found, how many of the first 120 men move and how far.
- If the smaller moves are no worse than the full ones, the guide uses them: they say what a call is worth, which is right whatever the drafts show.
- One run. No third size on these drafts.

## Before the run
`--power`: made-up results in which a call is worth exactly half of what it says. It shows what either list could gain at best, and how often the rule would say yes.

## Hand-set numbers
97.5% (0.05 over two looks), 11 of 15 (J169's count), 0 to 1 for the size (a call never counts for more than it says and never the other way round).

## Said before the run
- The checker (Jan 1, check 47) adds two things. "About half" belongs to the strict lists, whose calls run wider; for the guide's own ten it guesses 0.65 to 0.8, by a scaling argument. And measured the way it is here, the guide's ten will come out near 1, because their signals were chosen on these same summers: so "our list, right-sized" should hardly change, and
  only the strict list can answer the question.

## Where I'd look hardest for my own error
- It is a second look at the same 15 summers, whatever the line is.
- One size for all positions may be wrong for one of them. Splitting it wasn't tried: 15 summers can't tell four sizes apart.
- With earlier summers only, 2016's size rests on four summers.

## Before the run: what came out
- Self-test passed (6 of 6).
- **If a call is worth exactly half of what it says, the right-sized list gains +1.0 point a week on ADP and the full-size one +0.7** (8 made-up histories). So the size is worth about 0.3 a week, and the calls themselves the rest.
- **This test can't settle it:** the 97.5% range is about 2 points either way, and the rule said yes in only 2 of 8 histories where the edge was real. "Not shown" will not mean "no edge".

## Result (Jan 1 2027, one run on 55487b1; the printout is `out/lab.txt`)

**Not shown to beat ADP.** Full PPR, points a week against the other teams, 2012-2026: right-sized 2.34, full moves 2.16, ADP 2.09.
- Right-sized against ADP: +0.26 [97.5% -1.66, +2.17], better in 10 of 15 (11 were needed). Titles 10.3 in 100 against 10.1. From earlier summers only +0.15 [95% -1.53, +1.83], 6 of 11. Half PPR -0.10 [-1.67, +1.47].
- **Right-sized against full moves: +0.18 [95% -0.53, +0.89], better in 6 of 15.** Half PPR +0.82 [+0.12, +1.51], 10 of 15. So the size was not what held the list back, as J176 guessed. It is no worse, so by the rule the guide uses the smaller moves.
- A strict call of 1 point was worth 0.26 to 0.62 by summer. The guide's ten measure near 1, as said beforehand, because of how they were chosen; so their size is set in the spring refit, by the strict number or the checker's 0.65 to 0.8, not by this one.
- Right-sized moves: 4.6 picks on average in the first 120, 15 in 100 a whole round (full: 6.7 and 32).

**What it means.** Even a real edge of this kind is worth about 1 point a week, and 15 summers of drafts can't tell that from nothing. Another list on these drafts won't settle it. New information, or new summers, can. The draft helper claims no edge.

Spent: no third size or form on these drafts.
