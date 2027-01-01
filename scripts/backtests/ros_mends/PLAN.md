# J157: the rest-of-season build as it stands, graded

Filed Jan 1 2027 with its code, before the run. Builder: Opus 5.6. Fable's check 37: since the experts' ranks went in, the build got two mends (`ros_lab.py` `MOVED`: a team that has moved keeps its rows; `build_ros.py` `Halves`: the chance to play is the average of 20 fits, not one) and nobody graded it with them. Its weights (`ros_coefficients.json`) were fitted before them, and the numbers in the notes ("3.755 against 3.899") are another lab's form (J142). This asks what the build itself does. **A reading, with a rule for what ships; no form is picked here.**

**Three sides, the same men and cutoffs** (after Weeks 4, 6, 8, 10, 12 and 14, top 30 QB, 60 RB, 72 WR, 30 TE by points a game so far):
- *before*: one fit, moved teams lost, weights learned from such rows.
- *as it stands*: the two mends, with the weights learned from the *before* rows. This is what the file on `one-engine` is.
- *refitted*: the two mends, with the weights learned from rows that have them.

Each season from 2018 is projected by models trained on 2016 to the season before; the weights for season S are learned on 2018 (ranks: 2020) to S - 1; 2021-2025 are graded, as in `ros_lab/run4.py`, whose own code does the steps. Five seasons: the ranks' archive starts in October 2020. 2026 isn't loaded.
Two sets, run 4's: *Tuesday* (`early`: the last ranks before the week ended, that week's tags) and *weekend* (`late`: the first ranks after it, the coming week's tags). The miss: points a game his team had left through Week 17, PPR, a missed game 0.
Beside them, on the same rows, the dynasty page's rule as it is live (`rest_ranks/page.py` in that repo), which the file replaces.

**What ships.**
1. The mends stay if *refitted* misses by no more than *before* plus 0.010 on both sets. If not, they come out.
2. If they stay: the weights are fitted again now if *as it stands* misses by more than *refitted* plus 0.005 on either set. If not, they wait for the refit with 2026, due before September anyway.
3. The notes quote this lab for the build: the side that ships against the page's rule, both sets, each season.

**Hand-set.** 0.010 (a quarter of 1% of the miss) and 0.005 (half of that): judgement. Ranges are 95%, drawing men again.

**Where I'd look hardest for my own error.** (1) The pool and the steps are run 4's own, and run 4's form was picked on these seasons, so its lead on the page carries a head start (J142: about one point of the gain). (2) The page's return rates were counted on 2018-2025, a head start for the page. (3) The join of two labs' rows: the script stops unless the results are the same number for the same man. (4) Weeks 1 to 3 have weights of their own (J124) and aren't graded here; they are fitted again with 2026.

## Result (Jan 1 2027, once; out/read.txt)
5,760 rows of 496 men, 2021-2025; points a team game left, 95% ranges redrawing men.

| The miss | Tuesday | Weekend |
|---|---|---|
| The page's rule, live today | 3.899 | 3.760 |
| *before* | 3.748 | 3.543 |
| **as it stands** | **3.743** | **3.538** |
| *refitted* | 3.749 | 3.545 |

- **The mends stay** (*refitted* against *before* +0.0010 and +0.0013, under 0.010) **and the weights wait for the refit with 2026** (*as it stands* misses by less than *refitted*, not more). The mends change who is where by a place or two and not how good the number is; they were made for steadiness and for the rows of teams that moved.
- **The size to quote for the build: 4.0% closer than the page on a Tuesday (-0.156 [-0.226, -0.090]) and 5.9% by the weekend (-0.221 [-0.304, -0.142]), better in 5 of 5 seasons on both; in 2025 2.0% and 2.9%.** 2021's Tuesday is the thinnest (-0.8%). Tight ends gain the least (-0.068 and -0.120). About a point of it can be the head start named above.
- The weekend set here counts every game left. J142's 4.100 and 5.2% left the coming game out, so the two can't be set side by side.

## Note after Fable's check 39 (Jan 1 2027)
- **One file was filed late.** The page's side of the table (3.899 and 3.760) comes from `rest_ranks/page_out.py` in the dynasty repo. It only writes down what the page's rule says for each row and scores nothing. It ran at 10:36:57, a second
  before this plan was committed (10:36:58), and was committed with the result at 10:41:51, not with the plan as it should have been. The build's own rows were made after the plan (10:37:09 to 10:41:30) and scored once, after that.
- The weights here are each season's own, learned on the seasons before it. The live file's are learned on all of them, so this grades the way of building it, not that one set of weights.
- The 4.0% and 5.9% are against the page's old rule, which is a different model without the ranks. They aren't what the ranks alone bring.
