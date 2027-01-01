# Trade finder

`engines/finder.js`, "Find a trade" on the Trade Calc tab. New on Dec 24, 2026.

For a team, the best swap with each other team: every 1-for-1, 2-for-1 and 1-for-2 of the two sides' 12 most valuable players that the calc calls within 10% of even and that lifts the other lineup by at least
half a point a week; of those, the one that lifts yours most. The five best are shown. The limits (12, 10%, half a point, five) were set by hand before any test and never tuned.

**Test.** One random team a league, Tuesdays of Weeks 6, 8 and 10. Then both teams' real lineup points a week through Week 14, with the swap and without: the best lineup by Sleeper's projection for each week, real points in the
league's scoring, rosters otherwise frozen. Plans written first. Two versions of what the site knew: Sleeper's last number for the coming week (it knows who was ruled out on Friday, which a Tuesday reader doesn't: the ceiling), and
no number for the coming week at all (the floor). Ranges count weeks.

| As it ships, all five shown | Swaps | You: said | did | Them: said | did | Above 0 in |
| --- | --- | --- | --- | --- | --- | --- |
| 2026, 348 leagues, last number | 4,585 | +1.87 | +1.33 [0.73, 1.93] | +1.19 | +0.80 [0.40, 1.19] | 3 of 3 weeks |
| 2026, no number | 4,486 | +1.79 | +1.11 [0.53, 1.69] | +1.12 | +0.53 [-0.13, 1.18] | 3 of 3 |
| 2025, 348 leagues, last number | 4,670 | +1.89 | +1.15 [0.49, 1.82] | +1.13 | +0.72 [0.20, 1.23] | 3 of 3 |
| 2025, no number | 4,528 | +1.61 | +0.63 [0.22, 1.04] | +1.07 | +0.57 [0.07, 1.07] | 3 of 3 |
| **Both seasons, last number** | 9,255 | +1.88 | **+1.24** [0.98, 1.50] | +1.16 | **+0.76** [0.58, 0.94] | 6 of 6 |
| **Both seasons, no number** | 9,014 | +1.70 | **+0.87** [0.53, 1.21] | +1.10 | **+0.55** [0.33, 0.77] | 6 of 6 |

The first on the list did +1.7 (floor +0.8) and the fifth +0.9 (floor +0.8). A first version that named only the best swap was tried on 650 leagues of 2026 before: +2.4 to +2.5. For scale: the trades managers really made in 2026 came to
+0.2 a side.

## What to doubt

- **Nobody asked the other manager.** The test takes every swap as accepted.
- Half to two thirds of what it says comes true: picking the best of 800 swaps also picks the luckiest projection.
- Any one swap helped only 55 to 58% of the time, and both sides in one of five.
- 2025's site files were rebuilt from models trained on earlier seasons, but a few weights in the last step were fit on 2021-2025.
- Rosters are frozen after the swap, so a side left short isn't credited with a pickup.
- Keeper value wasn't counted in this test. (Since Dec 31 the finder counts it in a keeper league, and has deals with next season's picks: docs/reports/keeper-calc.md, point 13. Neither is tested here.)

Files: `swaps.mjs` -> `grade.py`; `../season_replay/league.py` works out what a roster scored.
