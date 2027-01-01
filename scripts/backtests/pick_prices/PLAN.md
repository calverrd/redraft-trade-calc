# J119: does the Trade Calc price a draft spot the way draft spots have paid off?

Filed Dec 31, 2026, before the first run, with the code that scores it (`returns.py`, `score.mjs`).

**The owner's question (Dec 31):** "I'm assuming the keeper Calc will largely be redraft based, with not a ton of keeper value. But things to consider are draft pick trading and how draft picks would change with a bunch of people having
keepers. Also the value of a keeper at a particular draft spot when taking into account startup draft values."

**What is known.** With a league's keepers off the board, a pick buys the best player left at that point: that is how the calc prices it, and 83 real keeper drafts agreed (docs/reports/audit-fixes-dec23.md, the 1st buys the 10th player,
the page said the 9th). What has never been looked at is the other half: whether the VALUE of the 10th player against the 40th and the 90th, on the calc's scale, is what those spots have returned. It decides every pick-for-pick trade
and every keeper's worth (his value less the value of the spot he costs).

**What a spot returned.** Summers 2012 to 2025 (14; ADP files start in 2012), one-QB PPR drafts, the players in order of ADP, those known to miss Week 1 left out: `history.py`'s own table. A player's points a week over Weeks 1 to 15,
missed weeks filled with a waiver-level player of his position (`preseason.py results`, `waiver_levels`), less that waiver level, never below 0 (he gets dropped). 2026 (Weeks 1 to 15, already used by the guide) only as a veto. The first 148 spots, as many as
the shortest ADP file has (2014). (A first try at `returns.py` asked for 200 spots, stopped at 2014 and printed the first round's average of 2012 and 2013; nothing was scored.)

**What the calc says a spot is worth.** `keeper.js pickCurve` for 12 teams, 15 rounds, nobody kept, on today's FantasyCalc one-QB PPR values: (a) the redraft value alone, used once a league is renewed; (b) the blend used in season
(0.6 redraft, 0.4 dynasty). **A limit:** these are late December's values; the site has none from August. A pass has to hold on August's values before it is used in a renewed league.

**Part A, a fact.** Each round's worth as a share of a 1st's: the calc's, and what the rounds returned (average of 14 summers, with the range over summers).

**Part B, the test.** All swaps of one spot for two later ones, and of two spots (first and last) for two in between, in the first 12 rounds, that the calc calls fair (within 5%, with its own value adjustment, `trade.js evaluateTrade`).
- **B1, is it fair?** What the side with the earliest spot got back less what the other side did, points a week, averaged over a summer's swaps with every round of the earliest spot (1 to 8) counting the same, then over 14 summers. Range by bootstrap over summers.
- **B2, a curve from results.** The same returns as a falling curve (isotonic, then the page's average of 5), fit on the other 13 summers, put on the calc's scale (the same total over the first 144 spots). It replaces the values if, for
  (a) and for (b) each on its own: its own fair swaps are off by less than half as much as the calc's, with a range that covers 0, **and** on swaps the calc doesn't call fair (gap 5% to 50% by either curve; 4,000 drawn once, seed 119) the side it
  favors returned more more often than the side the calc favors, the difference's range above 0, and 2026 doesn't go the other way.
- **k = 2** ((a) and (b)): 97.5% ranges. Nothing on the site changes before the owner sees it. No second curve on these summers if it fails.

**Self-tests first:** planted curves, too steep and too flat, are found as a bias of the right sign; a calc whose values are the returns themselves is off by under 0.25 (not 0: the calc's
value adjustment, 0.15 of KeepTradeCut's, is still in it); every swap called fair is fair by `evaluateTrade`; both kinds of swap
exist; a missing summer stops it.

**Where I'd look hardest for my own error:** a quarterback's points above the waiver line are worth less to a league that starts one; returns floor at 0, which favors late spots a little (a bust is dropped); swaps share spots, so only summers
count as separate; the values are December's.

## Result (Dec 31, 2026, one run; `out/run.txt`)

**The prices are about right. Nothing changes.**

- **A.** A round against a 1st, returned over 14 summers and the calc's redraft values: 2nd 75% and 66%, 3rd 61% and 54%, 4th 49% and 43%, 5th 39% and 35%, 7th 26% and 26%, 10th 19% and 15%, 12th 14% and 11%. The calc sits a little low
  on 2nds and 3rds (just outside the range over summers), inside it after that.
- **B1.** On the 33,458 swaps it calls fair the side with the earliest spot got back 0.20 points a week less than the other [97.5% -0.30, -0.10], in 12 of 14 summers; with the in-season blend 0.17 less [-0.27, -0.07]. Most of that is the
  calc's own credit for the best single player: the results' own curve, with the credit on, is off by 0.15.
- **B2.** A curve from results doesn't pass: its swaps are off by 0.12 [-0.25, +0.01], not under half, and its favorite returned more no more often than the calc's (+0.06 in 100 [-0.49, +0.63]; the calc's own 61.5%). No second curve on these
  summers.

**The same run on the mended table (Dec 31, later).** The table this ran on had no draft position for 21 of summer 2020's top 150 (`history.py` `CONSENSUS`). The same code on the whole table: 2nd 78%, 3rd 64%, 4th 49% of a 1st; B1 -0.20 [-0.30, -0.11];
the curve from results -0.15 [-0.27, -0.03], still not passing. Nothing changes.
