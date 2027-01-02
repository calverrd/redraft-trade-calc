# J174: after Weeks 4, 6 and 8, is our rest-of-season number too low on rookies?

Filed Jan 1 2027 with its code (`lab.py`), before its one run. J173 saw, without having asked, that drafted rookies score about half a point a week under their draft price through Week 9 and about half a point over it after. If our own
rest-of-season number (and the experts' ranks inside it) already knows that, there is nothing to do. If it doesn't, October is the time to trade for rookies and our trade values are too low on them. Builder: Opus. Fable checks it.

**What is done.** J157's rows and its build as it stands: 2021-2025, the top 60 RB, 72 WR and 30 TE by points a game so far, after Weeks 4, 6 and 8. What a man went on to score a team game (a missed game 0) less what we said, for
rookies (drafted that year, or first stats that year) against the other men at his position that season. Five seasons: the ranks' archive starts in October 2020. 2026 isn't loaded.

**The rule (one question).** Passes if rookies' edge has its 95% range (drawing men again) above 0 and is above 0 in 4 or more of 5 seasons, on both sets (*Tuesday* and *weekend*).
- Passes: the spring refit of the build gets a column for rookies, under that refit's own plan, and the guide and the trade page may say it once that refit has held on 2026.
- Doesn't: nothing changes, and the site doesn't tell anybody to trade for rookies in October. "Rookies start slow" may be said of draft prices only, as J173 saw it, if 2026 shows it too.

**Before the run.** Self-test passed (J157's 5,760 rows and its miss, 3.743, come back; 18 to 24 rookies a season). With the rookie label dealt to other men (40 times each): nothing planted passes 1 of 40; half a point a game 12; one
point 27; one and a half 38. So half a point, J173's size, would probably be missed here.

**Hand-set.** Weeks 4, 6 and 8 (J157's cutoffs that fall before a usual trade deadline), 4 of 5: judgement.

**Where I'd look hardest for my own error.** (1) The pool is the top men by points a game so far: a rookie who has hardly played isn't in it, and he is the one the story is about. (2) The build's weights learned on earlier seasons, its ranks' form on
these. (3) "Rookie" is read from the draft year; an undrafted man from his first stats.

## Result (Jan 1 2027, one run on 0f9053a; the printout is `out/lab.txt`)

**No pass.** 103 rookies, 247 rows, 2021-2025. After Weeks 4, 6 and 8 they went on to score +0.32 a game more than we said on a Tuesday [95% -0.40, +1.05] and +0.10 by the weekend [-0.58, +0.79]; above 0 in 3 of 5 seasons, and 2025 went the
other way (-0.84, -1.02). Not shown, and five seasons are too few to see half a point (J173's size); only more than about a point is ruled out (words mended Jan 2 after check 49; they said our number "seems to know most of it"). Nothing changes, and the site doesn't tell anybody to trade for rookies in October. Spent: no other weeks or groups on these rows.
