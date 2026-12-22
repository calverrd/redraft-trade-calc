# Buy & Sell: should the score use the new Role Forecast? (filed Dec 22, 2026, before any run)

**Why a test.** The dynasty site's third Role Forecast misses a player's next four games by 4-6% less than the one here now. It gets there partly from last season's points and his draft pick, which the trade
market already knows. A better forecast of points isn't automatically a better sign that the market is wrong, and that is what the Buy & Sell score is for. The number shown on the cards and on Waivers changes either way, so
that it matches the Stats page.

**Data.** RB, WR and TE, 2021-2025, as of Weeks 4, 6, 8, 10, 12 and 14 (the rest-of-season lab's cutoffs), players with 4+ games.
- Market: his position rank on the expert consensus' rest-of-season PPR page, first copy after that week's games (within 8 days), as in the Dec 21 backtest: old trade values don't exist.
- Outcome: PPR points per remaining team game through Week 17 (a missed game counts 0), minus what that rank usually scores: per position, points on log rank and its square, fit on the other four seasons.
- Reads, each as a percentile at his position and cutoff: rest-of-season projection (the live model, run 4, each season fit on earlier ones); Role Forecast now live (v2; fit on 2016-2025, so it has seen these seasons, which
  favours it); the new one (v3; each season by a fit on earlier ones).
- Score = (projection percentile + forecast percentile) / 2 - market percentile, as `engines/mispricing.js`.

**Measure.** Rank correlation between the score and the outcome, inside each season, cutoff and position, averaged by number of players. Step 0: v2 alone and the live score should land near the 0.103 and 0.110 on record.

**Rule (one look, k = 1).** The score takes v3 if the pooled correlation is no more than 0.005 below v2's and at least as good in 3 of 5 seasons. Otherwise the score keeps v2 and only the number shown changes.
2026 (graded through Week 15) is printed beside it and decides nothing.

**Where I'd look hardest for my own error.** Players who never played again after a cutoff must stay in with their zeros. The projection already contains the consensus rank, so the score's signal comes from what it adds to it.

## Result (run once, Dec 22; out/result.txt has the plan's hash and both times)
**The score takes the new forecast.** Score 0.197 -> 0.216 (+0.019 [+0.005, +0.033]), at least as good in 4 of 5 seasons; better at RB, WR and TE. The strongest sells fall short of their market rank by 1.4 points a game
instead of 1.2; the strongest buys beat it by the same 0.8-0.9.
- **Step 0 didn't land on the record.** The live score reads 0.197 here and 0.110 in the Dec 21 report, whose script isn't in the repo. This set goes deeper (every ranked player with 4+ games, 8,576 player-cutoffs). On startable
  players only (looked at after the verdict) the live score reads 0.125, close to the record, and the new forecast is level with the old one: +0.004 [-0.019, +0.027], 3 of 5 seasons. So: no harm where it matters
  most, a gain further down the bench.
- The page's own numbers for the score (buys +0.9, sells -0.5) stay: they come from the Dec 21 test and weren't redone on its exact set.
