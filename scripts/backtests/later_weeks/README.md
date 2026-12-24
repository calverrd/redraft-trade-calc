# Later weeks: following next week's number, and the matchup

What `engines/vorp.js` does with every week after next (`LATER_W`, `data/edges.json`), and how it was tested. Plan written before scoring; every season 2022-2025
is scored by weights fit on earlier ones; 2026 was looked at once, afterwards.

**The problem.** The rest-of-season rate leans on expert ranks that are up to a week old. Next week's number knows who was hurt since. And a player ruled out next
week had the games he misses *added* to the weeks after.

**The step.** later = rate + up x gap when next week is higher, + down x gap when it's lower.

| | QB | RB | WR | TE |
| --- | --- | --- | --- | --- |
| up | 0.15 | 0.35 | 0.25 | 0.23 |
| down | 0.31 | 0.28 | 0.29 | 0.30 |

Squared error, points a team game two to five weeks out (negative = better), 20,145 player-weeks, 95% range from resampling whole weeks:

| | Friday's information | seasons better |
| --- | --- | --- |
| Step against the old rule | -0.80 [-0.98, -0.62] of 17.6 | 4 of 4 |
| Step against the plain rate | -0.43 [-0.55, -0.33] of 17.3 | 4 of 4 |
| Out next week (1,295): step against the old rule | -5.58 [-7.61, -3.58] of 28.9 | 4 of 4 |
| Out next week: old rule against the plain rate | **+4.12** [+2.97, +5.46] of 24.8 | 0 of 4 |

Players out next week: the old rule said 6.5 a game, the step says 3.9, they scored 4.2.

**The matchup.** A player's share of his position group's Schedule Edge, by projected points. Two to four weeks out, players at 5+ points (23,181): -0.38 [-0.55,
-0.21] on top of the step, **3 of 4 seasons**; the two together -1.13 [-1.47, -0.83], 4 of 4. Easiest fifth minus hardest: said 1.71 points, did 1.67.

**2026, once, weights fixed** (cutoffs Weeks 4-12): step against the old rule -0.58 [-0.89, -0.29]; out next week -6.08 [-10.83, -1.94]; matchup on top of the
step -0.46 [-0.81, -0.14]. Same signs as 2022-2025.

## What to doubt

- Sleeper's number for a past week is the last one before kickoff. The Friday table pairs it with that Friday's ranks, which is fair for a Friday to Sunday
  reader. Earlier in the week the ranks are older and the number has less news in it; `step.py`'s second table shows older ranks with the final number, so its larger gain
  flatters.
- Players coming back (missed the last game, 5+ points projected next week, 369 rows) are still a little low: the step says 7.2 a game, they scored 8.6. A weight of
  their own was tried and **failed its bar** (-0.50 [-1.55, +0.60], 2 of 4 seasons), so they use the ordinary one. `returns.py`.
- The matchup missed in one season of four.

## Files

`rates.py` (the rest-of-season rates as they stood, from `ros_lab`) -> `step.py`; `edges.py` (Schedule Edge as it stood; runs the dynasty repo's lab) -> `matchup.py`;
`check_2026.py`; `returns.py`; `lib.py` shared. All need `RAW_DIR` (nflverse files, the DynastyProcess archive, Sleeper's weekly projections) and `LAB_DIR` (working files), both outside the repo.
