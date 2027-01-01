# J120: what would he go for if he were thrown back? (filed Dec 31, 2026, before the run)

**Why.** The owner (Dec 31) plays in a 12-team auction league with two keepers a team ($5 a year, two years at most, at least $15, a back $20) and asked how keeper values change "when taking into account startup draft values". The Keepers
tab and the Trade Calc turned dollars into value with a straight line: a dollar was the pool's whole value over all the money. The Draft tab prices the same auction with a curve from 176 real ones. On today's values the line puts 18% of the
money on the 12 dearest players and the curve 28%; seen before filing, this league's own drafts put 27 to 31% there (2021 to 2026, by place only, no player looked at). So the line is expected to lose. The run says by how much, on
players, with real keepers gone, and whether the keep or throw back calls get better.

**Population.** One real league's auctions, summers 2019 to 2026 (all eight it has with keepers; 12 teams, $200, 15 rounds, one QB, half a point a catch). Private: the raw answers, the league's number and everybody's names stay on the
owner's Mac, and only totals are printed. In each summer: the 120 players drafted first by that summer's average draft position, kickers and defenses left out, less those kept.

**The two forms**, both given the same things the site has before a draft (each player's value, here today's value curve at his position's place in that summer's ADP, and the real keepers with what they cost):
- *line* (live until now): his value over (value of the best players left, as many as there are open spots) / (money left).
- *room* (`engines/keeper.js` `goesFor` with `openRoom`): the Draft tab's price for his place and position, its share above $1 times keeper inflation.

**A. Pass rule.** Miss = the average of |said - paid| over the players of a summer ($0 if nobody bought him). *room* goes in if its miss is lower than *line*'s with the 97.5% interval of the mean difference (10,000 draws of whole summers)
all below 0, and lower in at least 7 of the 8 summers, **and** B doesn't go against it.

**B. The calls.** Every player on a roster at the end of the season before whom his team could have kept and didn't, priced by the league's rules of that year ($20 at least through 2022; from 2023 $15, a back $20). Was keeping him cheaper
than what he went for? Each form says yes when its price is above his cost. Share of calls right, summers 2020 to 2026. *room* must not be right less often than *line*. Left out: men picked up after being drafted for more than the minimum
less $5 (whether the league charges them the minimum isn't known), and from 2025 men already kept twice.

**Looks.** One run, one other form, no numbers fit. No second curve on these eight summers. If it fails, the straight line goes back in.

**Doubts.** One league. The players' values are today's curve on old places, so a summer with a very different shape is priced a little wrong for both. B's players are those nobody wanted to keep, so most right answers are "no". A dollar's
worth in value points (the value above the last player drafted, over the money above the minimum bids) isn't graded here: it follows from the prices, and J119 found a draft spot's value close to what spots returned.

**Before the run.** The first pass at the table showed Sleeper's 2020 draft positions lack 21 of that summer's top 150 (17 men this league paid $5 or more for), so `scripts/preseason/history.py` now takes 2020 from the consensus file. No miss, call
or price of either form had been computed.

Run: `python3 league.py ESPN_DIR ROWS.pkl WEEKLY_ROSTER_DIR OUT.json`, then `node grade.mjs OUT.json` (`--selftest` first).

## Result (Dec 31, 2026, one run; `out/run.txt`)

**It passes, and it's in.**

- **A.** *line* missed by $5.59 a player, *room* by $4.47: 1.12 less [97.5% -1.45, -0.80], lower in 8 of 8 summers. *line* had the 12 dearest open players $7.3 too low and the 37th to 72nd $3.2 too high; *room* is within $0.5 everywhere.
- **B.** Calls right: *line* 865 of 941, *room* 876 (102 of the 941 were worth keeping after all).
- Still true: one league, and a dollar's worth in value points isn't graded.
