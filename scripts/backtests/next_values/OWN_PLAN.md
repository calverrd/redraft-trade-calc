# J156: the keeper pages' next summer without saving the experts' list

Filed Jan 1, 2027, with its code, before the run. The owner, that morning: no expert's rank is ever saved in the public repo. J121's second question put the experts' new draft list itself in `data/preseason/next_season.json` from late January (held, never
live). What may be saved is a number of our own.

**The form, one.** From February on the daily build reads the experts' list, averages each man's place on it with his place in our own order (J121's: 0.2 redraft value, 0.8 dynasty value, and the nth man at a position where the nth usually goes in August),
and saves only the order of the averages. Half and half by choice: nobody has looked at another weight, and none will be tried on these winters. A man off one of the two stands below it.

**Question.** Does the average miss next August's price by less than our own order alone, said in late January? Data, players, room and prices: J121's (`PLAN.md`), seven winters, 2019 to 2025; the lists start in December 2019.

**Pass.** The 95% range of the difference all below 0 (10,000 draws of whole summers) and lower in at least 6 of 7 summers. **Fail:** the pages keep our own order all winter and no list is read for them.
A reading beside it, which decides nothing: the average against the experts' list alone, the price of not saving it.

**The guard.** J121's told a new list from last summer's by the last list kept. None is kept now. So the list counts from February 1 (six winters of six had the new one up by January 31), and `january.py` with `grade.mjs --guard` reads whether last summer's
list and a new one can also be told apart by how alike each is to our own order. That uses no summer's result. If the two groups don't overlap, the line goes halfway between them; if they do, the date stands alone.

**Where I'd look hardest for my own error.** These seven summers have been looked at once for both parts of the average, so a pass says less than a fresh one would. Two orders that are each fair usually average to a better one: a pass is likely and not news.
Today's FantasyCalc values stand in for seven winters of them.

Run: `python3 january.py RAW JAN.json`; `node grade.mjs LISTS.json LEAGUE.json --own --selftest`; `node grade.mjs LISTS.json LEAGUE.json --guard JAN.json`; then `--own` once.

## Result (Jan 1, 2027; `out/own.txt`, `out/own_guard.txt`)

- **It passes.** Said in late January, the miss on next August's price falls from $5.45 to $4.56 a player: -0.88 [95% -1.10, -0.62], lower in 7 of 7 summers.
- **Not saving the list costs nothing that shows:** the experts' list alone misses by $4.54, the average by $4.56: +0.02 [-0.20, +0.22], lower in 3 of 7.
- **The guard.** Against our own order of that winter, last summer's list had a rank correlation of 0.592 to 0.754 (18 lists), a new one 0.798 to 0.930 (40). They don't overlap: the line is halfway, 0.776. The gap is narrow, so the date holds too.
- **A void first run.** It was first run on the draft places of Dec 30, whose summer of 2020 is cut off (`out/own_void.txt`: -0.82 [-1.07, -0.55], 7 of 7, also a pass); this run is on the whole ones J121 used. J121's own numbers come out again on them, but for cents from
  the newer values file ($6.03 and $5.49 in December against its $6.01 and $5.50).
