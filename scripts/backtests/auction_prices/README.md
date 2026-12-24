# Auction prices from real rooms

The curve in `engines/auction.js` (`PRICE`, `marketDollars`), one-quarterback leagues only. Plan written before scoring; half of the 2026 auctions (by a hash of the
draft id) were kept for the test, and 2025 is a second one.

574 finished Sleeper auctions: redraft, 8-14 teams, one QB, no keepers, at least 85% of the money spent. 176 to fit on, 149 and 249 to test on. Price of a player =
weight x exp(-(rate x round)^shape), round = overall draft position / teams, scaled so that the league's money above the minimum bids is all spent.

| Average miss a player, top 120, $ of a 200 budget | Before (value over replacement ^1.20) | Same rule at its best power, 0.80 | This curve |
| --- | --- | --- | --- |
| 2026, 149 auctions not used in the fit | 6.47 | 5.18 | **3.77** |
| 2025, 249 auctions | 6.60 | 5.11 | **3.66** |
| Share of all money on the 12 dearest, 2026 (real: 29.4%) | 39.0% | 29.7% | 29.0% |
| Share of all money on the 12 dearest, 2025 (real: 27.6%) | 38.6% | 29.2% | 28.8% |

Keeper auctions, no number fit to them (60, 2.2 keepers a team): 8.35 -> 4.26 with the site's top-heavy inflation, better in 60 of 60. This check was added after the
plan. Top-heavy, flat and no inflation at all came out within $0.17 of each other, so it says nothing about which inflation is right.

## What to doubt

- The curve says what rooms **pay**, not what players are **worth**. It can't find a bargain by itself.
- 2025 drafts are priced on Sleeper's own 2025 draft positions; the site uses the Pre-Season tab's board, which can differ by a few places.
- Drafts were reached from a few leagues outward, so they are rooms that use Sleeper, not a random draw of all auctions.
- Superflex and two-QB leagues weren't collected in number and keep the older rule.

## Files

`collect.py` (needs `SEED_LEAGUES`; league and user ids stay in `LAB_DIR`) and `adp.py` -> `price.mjs` (older rule at each power) -> `grade.py` (fit and tables); `keepers.mjs`.
