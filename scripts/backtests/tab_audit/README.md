# Tab audit, Dec 24, 2026: two cases the league pages got wrong

Written to size the bugs and to see whether the fix is closer to what happened. Nothing was fitted, and no rule or weight was chosen from it.

- `fetch.py`: Sleeper's archived weekly projections and results (`api.sleeper.com`), nflverse's weekly rosters and schedule, 2021 to 2026. 2026 stops at Week 15.
- `grade.py`: the counts and averages in `out.txt`.

**A. A player who has changed teams.** The rest-of-season file has the last team he played for. His team on game day is the one on nflverse's roster for that week. "Schedule wrong" = one of the two teams was off and the
other wasn't. Not measured: the matchup in later weeks, which moved by at most 1.3 points on the day of the fix.

**B. No game yet this season.** Weeks 4 on, when the rest-of-season file exists, projected for at least 1 PPR point by Sleeper. "With nothing" = the 0 the league pages used. Known tilt: Sleeper's archive has the last
number before kickoff, so earlier in the week the gain is a little smaller.
