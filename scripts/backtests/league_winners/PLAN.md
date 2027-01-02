# J175: who can have a league-winning season?

Filed Jan 1 2027 with its code (`lab.py`), before its one run. The owner liked two next steps best: aim for first place, and who can break out. The guide's calls say who beats his draft price **on average**. A title usually needs a man who
beats it by a lot. December found years in the league, age and a season cut short level with their price on average; the average can hide a wider spread. Young men and men coming back from an injury are the two groups draft guides name for it.
Builder: Opus. Fable checks it with its own code; Neon after Jan 5.

**What is done.** Every man drafted in rounds 1-10 (picks 1-120), 2012-2026, Weeks 1-15, PPR, without the experts' ranks. **A league winner scored 5 or more points a week over his price.** What a man's price, position and the guide's own call say about
his chance is fitted without his season; then: do these two groups have more league winners than that, against everybody else?

1. Men in their first two seasons (rookies and second-year men).
2. Men who missed six games or more last year.

**The rule (two questions, 97.5% ranges by season).** A group passes if its range is above 0 from the others and it goes the right way in 11 or more of 15 seasons, and from earlier seasons only it is above 0 with 7 or more of 11.

**What follows.** A group that passes gets a mark in the guide ("can win you a league") with its count, at the spring refit, under that plan; the order of the board doesn't change from this. None passes: no such mark, and the guide says once that
nobody has shown who the league winners will be.

Printed beside it, deciding nothing: the 12 likeliest men a season with and without years, age and games missed; busts among them; how often by year in the league, position and round.

**Before the run.** Self-test passed (1,693 men; each input has 117 or more on its smaller side; chances from earlier seasons don't see later ones). Made-up results, 20 histories each: nothing planted passes 0; 5 in 100 of the young men lifted by six points
3; 10 in 100, 13; 20 in 100, 19. First judged by log loss over all men with five inputs (20 in 100 passed 9 of 20); changed to the two questions above while only made-up results had been used.

**Hand-set.** 5 points a week, 12 men, 11 of 15 and 7 of 11, six games: judgement, set before any result.

**Where I'd look hardest for my own error.** (1) 5 points is a line I drew; 4 or 6 could read differently and there is no second try. (2) The calls' signals were chosen with these seasons in view (J169); that touches the calls, not the two groups. (3) "Five
over his price" is easier where prices are low: that is what the price and position in the model are for, as a straight line in the log of the pick. (4) December looked at these groups' averages on the same seasons.

## Result (Jan 1 2027, one run on ef89f37; the printout is `out/lab.txt`)

**Neither group passes.** 1,693 men; 108 league winners, 6 in 100.

- First two seasons: +0.3 in 100 [97.5% -3.6, +4.2], 8 of 15 seasons; from earlier seasons only +0.8 [-4.6, +6.2], 6 of 11.
- Six games or more missed last year: +2.2 [-2.9, +7.2], 9 of 15; from earlier seasons only +0.7 [-5.2, +6.7], 6 of 11.
- Naming 12 a season by years, age and games missed as well does no better than price and call (22 against 26 of 180).

**What follows, by the rule:** no "can win you a league" mark, and the guide says once that nobody has shown who the league winners will be.

Beside it: league winners come most from rounds 1-2 (10 in 100, then 5, 6 and 6) and from running back (9 in 100; receivers 6, tight ends 5, quarterbacks 3). Rookies 4 in 100. Our 12 best calls a season held 19 of 132 from earlier seasons only, 14 in 100
against 6 for everyone; the calls' signals were chosen with these seasons in view (J169), so the true gap is smaller. Spent: no other line, group or count on these seasons.
