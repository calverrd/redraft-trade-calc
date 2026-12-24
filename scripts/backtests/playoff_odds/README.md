# Playoff odds that know the roster

`projectedStrength` and `STRENGTH` in `engines/leagueMath.js`. Until now the odds knew only what each team had scored so far. Now a team's expected week is

league mean + 0.50 x (its own average, pulled to the league's by 4 games, minus the league's) + 0.57 x (its best projected lineup over the regular-season weeks left, minus the league's).

The two weights are the average of two fits: 278 public leagues of 2026 (0.49, 0.65) and 612 of 2025 (0.51, 0.48). Plans written first. Leagues without divisions, Tuesdays of Weeks 6, 8, 10 and 12, the site's own code. Brier
score of making the playoffs, lower is better:

| | Leagues | Before | Now, last number for the coming week | Now, no number for the coming week | Weeks better |
| --- | --- | --- | --- | --- | --- |
| 2026, leagues not used in a fit | 653 | 0.1194 | **0.1154** | 0.1171 | 4 of 4, 4 of 4 |
| 2025 | 625 | 0.1246 | **0.1216** | 0.1231 | 4 of 4, 4 of 4 |

Two versions because Sleeper's archived number for a week is its last one, which knows who was ruled out on Friday. A Tuesday reader's gain lies between the two; a Sunday reader's is the first. Both seasons together, counting weeks:
-0.0036 [-0.0053, -0.0018] with the last number, -0.0020 [-0.0033, -0.0007] without one, better in 8 of 8 weeks both ways. Record alone scores 0.148 to 0.152.

(The first grading of 2025 was a rougher copy in Python, from week-old ranks and without kickers, defenses or byes: 0.1096 to 0.1091 on its 612 leagues, Weeks 6-14.)

Said against did, both seasons, now:

| Odds said | 0-2% | 2-10% | 10-25% | 25-50% | 50-75% | 75-90% | 90-98% | 98%+ |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Average said | 0.4% | 5.7% | 17.2% | 37.4% | 62.9% | 83.0% | 94.5% | 99.6% |
| Made it | 0.6% | 6.1% | 18.1% | 36.8% | 62.6% | 83.2% | 94.5% | 99.5% |

## Title odds

- **During the playoffs** (`titleOdds`): the round as it stands, then each team's projected lineup through the rest of the bracket. The site's own code on 612 leagues of 2025: better than an even split among the teams left in
  every round (0.124 against 0.137, 0.176 against 0.188, 0.231 against 0.250). Said and did agree within 3 points, the closest call being teams given 45%, who won 48% of the time (575 teams): right at the bar.
- **Before the playoffs: tried, not built.** Better than playoff odds shared out evenly, but too sure of the best teams: those given 34% won 28%, those given 46% won 39%.

## What to doubt

- Every team is taken to play its best lineup. A manager who has quit still counts in full.
- Leagues with divisions weren't graded (the odds already leave division winners to the reader).
- 2025's leagues helped set the weights (averaged in, in the Python copy), so its row is a little kind.

Files: `odds.mjs` -> `fit.py dev`, `grade.py test`; `last_season.py` -> `title.mjs` (2025).
