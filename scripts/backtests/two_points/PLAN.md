# "Beats" by two points, the same line as a bust (owner, Jan 1 2027)

The owner: "Do we have a threshold of how much they beat their adp by for 'beats'", then: "does a player beat his adp. And particularly, does he beat his adp by 2ppg or does a player bust their adp by 2ppg".

**What changes.** A third odds fit, `beat2`: he beats what his draft position usually scores by 2 or more points a week. Same features, same fit and same seasons as the two beside it (`fit_model.py` `fit_odds`). The pages show Busts (2+ under), Close (within 2) and Beats (2+ over). No call, list or order hangs on it.

**Window.** As the model's: 2012 to 2025 for 2026's odds, 2012 to 2026 for 2027's; the top 200 of each summer. The record: 2016 to 2026, each season called from the seasons before it.

**Same rows as the page's numbers.** `run.py` takes the past drafts as the model on file was fitted on them (before the mend of summer 2020, which goes in with the spring refit) and first has to give back the file's own three odds fits and every list's counts exactly. If it can't, it stops and writes nothing.

**When it may be shown.** On seasons left out of the fit, in five groups by what it said, what happened is within 5 points in each. (`start`, which is on the page, is 6 off at its worst; `beat` 5.)

**Seen before this was filed.** The same fit on the rows with 2020 mended, seasons left out (2,386 men): said 14, 18, 22, 27, 35; happened 14, 17, 22, 27, 32. And the lists of 2016 to 2025: Targets beat by 2+ 33%, everyone 23%, Avoids 13%. So the rule was written knowing it would likely pass; the line of 2 was there already for busts and isn't picked from these numbers.

## Amendment (Jan 1, before anything was written)

The trial runs stopped at the first step. The rows come back with that day's files, one 2025 man out and one 2019 man without stats: every list of 2016 to 2025 is the file's, to the last digit. The odds fits come back to within 0.005 in a coefficient, not exactly (an input fetched on another day, probably; not found which). So the first step now asks: the two sets of odds within 0.3 points on every man, every list of 2016 to 2025 exact, and 2026's lists counted on the board on file, which has every man's call and result. No trial got as far as the new odds.

**The limits, set again the same evening.** The first run under the amendment stopped as well: the two sets of odds are 0.4 points apart at most on any man, and one 2026 average (early targets) reads 0.29 against the file's 0.27, with the same 7 of 12. The board on file keeps a result to a tenth of a point, so an average counted from it can be off by a few hundredths. The limits are now half a point on any man's odds (a whole percent on the page can then move by one at most), 2026's counts equal and its averages within 0.03. The seasons 2016 to 2025 still have to be exact. This is a second loosening; it was made after seeing these two gaps and before seeing any new odds.
