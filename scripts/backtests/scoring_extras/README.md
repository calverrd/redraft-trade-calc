# Scoring extras: first downs, long plays, yardage bonuses

`assets/js/engines/extras.js` works these out from a projected line's yards, catches, carries and touchdowns, for next week (in place of Sleeper's columns) and for the weeks after (which had none).

**The problem.** Projected divided by real, players with 5+ projected points (`ratios.py`):

| | 2018 | 2019 | 2020 | 2021 | 2022 | 2023 | 2024 | 2025 | 2026 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Passing first downs | 2.18 | 2.41 | 2.42 | 2.62 | 2.56 | 2.41 | 2.40 | 2.50 | 2.45 |
| Rushing first downs | 1.78 | 2.03 | 2.02 | 2.06 | 2.06 | 1.99 | 2.01 | 2.16 | 2.16 |
| Receiving first downs | 2.17 | 2.38 | 2.54 | 2.72 | 2.46 | 2.32 | 2.35 | 2.59 | 2.49 |
| Catches of 40+ | 4.06 | 4.06 | 4.80 | 4.84 | 4.80 | 3.91 | 4.38 | 4.90 | 3.61 |
| *Receiving yards, for scale* | 1.03 | 1.04 | 1.10 | 1.15 | 1.05 | 0.95 | 0.98 | 1.06 | 1.02 |

Yardage bonuses aren't projected at all.

**The test** (`grade.py`, plan written first). The scoring settings of 1,003 public leagues; 333 score at least one of these, 106 count first downs. Squared error of a player's points in
those settings, each season by a fit on earlier ones:

| | Before | Now | Change | Seasons |
| --- | --- | --- | --- | --- |
| Any extra, 2021-2025 | 87.1 | 84.4 | -2.70 [-3.08, -2.33] | 5 of 5 |
| First downs, 2021-2025 | 145.6 | 137.2 | -8.41 [-9.68, -7.16] | 5 of 5 |
| Any extra, 2026 (once) | 84.0 | 82.0 | -1.99 [-2.38, -1.61] | - |
| First downs, 2026 (once) | 138.8 | 132.9 | -5.90 [-7.19, -4.66] | - |

The weeks after next, 2026, in a league with first downs and 100-yard bonuses (1,767 rest-of-season rows after Weeks 4-12): starters-and-up averaged QB 12.4 / RB 10.2 / WR 9.7 / TE 8.2 before,
17.1 / 13.1 / 11.8 / 9.9 now, and scored 17.0 / 13.3 / 11.6 / 9.1; squared error 45.1 -> 37.6, better after 9 of 9 weeks.

## What to doubt

- It fixes how many points, not who scores more: of the close pairs at a position, the old and new order differ on under 2%, and the new one is right in about half of those.
- Sleeper could mend its numbers one day; these rates would still be right, since they don't read those columns.
- Rates of a player's own (this season's first downs a yard, pulled to his position's) were tried: errors moved under 1%, up in some seasons. Not used.
- Everything still sits a little above the truth (17.0 against 16.4 in first-down leagues), because Sleeper's yards and catches do.

## Real games: the audit (`audit.mjs`)

The Stats page scores finished games itself, from nflverse's stats. Checked against the points Sleeper gave the same players in 1,003 leagues, Weeks 1-15 of 2026 (2.2 million player-weeks):

- **First downs were too high.** nflverse counts a touchdown as a first down and Sleeper doesn't. First downs minus touchdowns = Sleeper's count in all but 10 player-games (1,311 were off). In leagues that score them, up
  to 41% of player-weeks were wrong by half a point or a point; now under 8%, and what's left is return yards. ESPN's rule hasn't been checked.
- **Now counted:** extra points a first down by position, 20-carry games, 25-completion games, a quarterback's rushing touchdowns. A 200-yard game in a league with only a 100-199 bonus gets nothing, as on Sleeper.
- Everything else (yards, catches, touchdowns, turnovers, two-point plays, long touchdowns) matches but for a few stat corrections: in a typical league 0.2% of player-weeks differ.
- Kickers match exactly in a typical league, defenses in 98.4% of games. Leagues that dock misses by distance are off a little, since the file has misses without their distance.
- **Still not counted, and not said:** return yards (about 50 of the 1,003 leagues). Still not counted, and said: 40-yard plays, sacks taken, pick-sixes, catches by length.

## Files

`rows.py` -> `ratios.py`, `grade.py`; `lib.py` shared; `audit.mjs`. `RAW_DIR`, `LAB_DIR` as in `../later_weeks/README.md`. `scoring.json` holds scoring settings only: no ids, no names.
