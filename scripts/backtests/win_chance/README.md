# The chance to win this week

`winChance` and `weekGames` in `engines/leagueMath.js`; the League page's "Week N games". New on Dec 24, 2026.

chance = normal(lead / sqrt(4.69 x points still to come, both teams)), lead = points so far plus projected points still to come, one side minus the other.

Real games of public Sleeper leagues, Weeks 5-13 of 2026, the starters each side really set, the site's number for each. Fit on 15,224 games of 303 leagues (300 public ones and the owner's three; lead x 1.04, 4.69; the 1.04 is left out),
graded on 700 other leagues. Plan written first; bar: within 3 points at every moment in every group of 500+ games.

**Said / did, for the side that was ahead:**

| Moment | Games | 50-60% | 60-70% | 70-80% | 80-90% | 90-97% | 97%+ | Right side | Brier |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Before Thursday | 34,378 | 55 / 55 | 65 / 65 | 75 / 75 | 84 / 84 | 93 / 92 | 99 / 99 | 67.5% | 0.204 |
| Sunday morning | 34,378 | 55 / 54 | 65 / 63 | 75 / 74 | 85 / 84 | 93 / 92 | 99 / 99 | 69.8% | 0.191 |
| After the early games | 34,341 | 55 / 54 | 65 / 64 | 75 / 75 | 85 / 86 | 94 / 94 | 99 / 99 | 83.1% | 0.115 |
| After the late games | 32,379 | 55 / 57 | 65 / 67 | 75 / 78 | 85 / 87 | 94 / 96 | 100 / 100 | 90.4% | 0.068 |
| Before Monday | 25,760 | 55 / 54 | 65 / 66 | 75 / 76 | 85 / 87 | 94 / 95 | 100 / 100 | 91.7% | 0.058 |

A coin is 0.25.

**Last season, nothing refit:** 34,540 games of 695 other public leagues, Weeks 5-13 of 2025. Every group at every moment within 3 points again; Brier 0.212, 0.197, 0.127, 0.078, 0.060.

## What to doubt

- The test used the lineups people set. The page uses each side's **best** lineup until games start, so an opponent who leaves a bad lineup in is weaker than it says. (Checked on its own, all pairs of teams in a
  league with best lineups by Tuesday's numbers: said 74.5%, did 74.4%; said 84%, did 84%.)
- A player in a game now counts his points so far and **half** his projection (`LIVE_SHARE`). Checked on play-by-play at halftime, 16,077 games of players projected for 5+ points, 2022-2026: the second half brought 0.46 of the
  projection (0.43 to 0.48 by season; QB 0.40, RB 0.49, WR 0.48, TE 0.50), and points above or below par in the first half carried over by next to nothing (0.04). The page doesn't know how far along a game is, so early in one it's a
  little low and late in one a little high.
- The 3-point bar was met to the rounding above; the closest call is 70-80% after the late games (75 said, 78 did).
- "Before Thursday" uses each player's last projection of the week, so it knows about injuries a Tuesday reader doesn't. On a Tuesday it's a little surer than it should be.

Files: `rows.py` (twice: fit and test leagues) -> `grade.py`; `halftime.py`.
