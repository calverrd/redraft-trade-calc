# Will he still be there? Odds that a player lasts to a later pick, in snake drafts

Filed Dec 24 2026, before the first scoring run (plan, pass rules and code in one commit). The dynasty site's Draft Board gets the same
view (its lab: scripts/backtests/draft_avail there, rookie drafts). Here the list is Sleeper's ADP, which the Pre-Season tab already uses.

## Data (nothing raw goes in the repo)
- Completed snake drafts of public Sleeper redraft leagues, 2023-2026 (`crawl.py`): a one-way code, format, date and picks; no names, users
  or league ids. Used: 8-14 teams, 13+ rounds, a snake with no third-round reversal, no keepers, no IDP, started Aug 10 to Sep 12, every pick with its team.
- Sleeper's ADP for each season (PPR; superflex ADP where a league can start two QBs), kickers and defenses included. It's the value at kickoff, so it
  has a little of these drafts in it. That can't be undone (no earlier copies exist); it makes every method here look slightly better, the baselines included.

## The model: the same race
log T = log(x + a) + s * e, x = his ADP. c picks are in: t0 solves "expected arrivals = c"; m more: t1 solves "expected arrivals among those left = m";
odds = S(t1) / S(t0). Players under ADP 400, and 30 extra names behind them. The shape of e (G, N or L) is picked on 2023-2024.

**Needs (second test):** a team that has a QB rarely takes another in a one-QB league. Each position's arrival speeds up or slows down by g = the average, over the
teams making the m picks to come, of w(position, how many that team has): w = 1 for none; one number for one QB, one for two or more, the same for TEs, and one number for a
team that already has its kicker or its defense. RBs and WRs stay at 1. Superflex leagues get their own QB numbers. log T moves by -log g after c.

## Rows
c in {0, 12, 24, 36, 60, 84, 108, 132} picks made, m in {5, 12, 19, 24, 36} to come, players still there with ADP up to c + m + 24. At most 500 drafts a season (seed 20261224).

## What it has to beat, and the pass rules (log loss, seasons weighted alike)
- **B0:** today's idea of "best available goes next": the m best left by ADP are gone, with its best constant for each side.
- **B1:** a plain spread: normal around ADP, its standard deviation growing with ADP (sd = b0 + b1 x ADP, fitted), given he's still there.
1. **Race.** Develop on 2023 and 2024 (each called by the other), then 2025 and 2026 once each with the numbers frozen. Passes if it beats B0 and B1 in both
   development seasons and in both later ones, with the 90% range of each later gap to B0 below zero, and every 10-point calibration bin with 2% or more
   of the rows within 5 points on 2025 and 2026 together.
2. **Needs.** Same seasons. Ships only if it beats the plain race in all four seasons and the 90% range of the 2025 and 2026 gaps is below zero.
Not tested: keeper leagues' drafts (kept players are simply gone, and their picks don't count), auctions (no order of picks), ESPN rooms.

**Before the first result (Dec 24, 9:00 a.m.):** the needs fit was too slow, so it now changes one number at a time, and all fits use 140 random drafts a season. Scores still use up to
500. No loss had been printed yet.
