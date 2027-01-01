# J121: next season's values on the keeper pages

Filed Dec 31, 2026, with its code, before the run. January list item 2. The owner's two keeper leagues use these pages; a keeper's price next summer (J120) hangs on his place in next season's order, and that order has never been checked here.

**What the pages do.** Next season's value = 0.6 x FantasyCalc's redraft value + 0.4 x its dynasty value (`keeper.js` `VALUE_BLEND.y1`), the season after 0.35 / 0.65 (`y2`). Both by judgement. A man's place in that blend is his place in next
summer's draft.

**What is known.** The January list says a test of Dec 24 ("Upgrade tests", the owner's file, not in the repo and not read here) passed two steps: until late January 0.2 / 0.8 for the order with the usual August places for the price, then the
experts' new draft list. It says today's blend puts quarterbacks 11 places too high. So this is a second look at forms already picked, probably on the same public lists, to see it with my own eyes before anything is built. It can stop the change;
it can't make it surer than one test.

**Data.** The experts' lists as they stood (nflverse's public copy): the last dynasty and rest-of-season lists of each December, 2019 to 2025, and the first dynasty and draft lists from January 28 on (a season's draft page shows last summer's
list until some day between Jan 10 and 27: same place as in September for 60 to 100 of the top 100 before, 0 to 16 after). FantasyCalc's own past values aren't kept anywhere we may read, so the nth man of a list at his position gets what
FantasyCalc puts on its nth man there today. Draft places: `history.py`, summers 2020 to 2026. Rookies are left out: nobody knows them in December.

**Questions (k = 3, 98.33% ranges).** Miss = |the price said - the price at the place he was really drafted|, in dollars a player: a 12-team, one-QB, PPR, $200 room by the Draft tab's prices, nobody kept. Players: the top 120 of that August
or of either form.
1. **Next August, said in December.** Today's blend against: 0.2 / 0.8 orders each position, and the nth man there goes where the nth non-rookie usually went (the average of the five summers before).
2. **Next August, said in late January.** The form of 1 (with that day's dynasty list) against the experts' new draft list as it is.
3. **The August after next, said in December.** Today's 0.35 / 0.65 against the dynasty order alone (0 / 1), with the usual places.

**Pass rule, each on its own.** Lower miss with the range all below 0 (10,000 draws of whole summers), and lower in at least 6 of 7 summers (question 3: 5 of 6). Question 1 also needs the owner's kind of league not to go against it: on one real
12-team auction keeper league's summers 2020 to 2026, December's price against what each man then went for must not miss by more, and keep-him-or-not must not be right less often.

**One run.** No other weights, windows or dates on these winters whatever it says. A question that fails leaves that part as it is.

**What a pass changes** (built after, held until after Week 18): question 1, the Keepers tab's and the Trade Calc's next-season value in one-QB leagues; 2, a switch to the experts' list with a guard that it's a new list; 3, the second year. Superflex
keeps today's blend: there are no superflex draft places to test on.

**Where I'd look hardest for my own error.** Today's FantasyCalc values stand in for seven winters of them. December's rest-of-season list drops men hurt for the year, as FantasyCalc does; they stand on their dynasty value in both forms. Rookies
take places in August that neither form knows of, so everybody is said a little too dear. Seven summers.

Run: `python3 lists.py RAW ROWS.pkl OUT.json`, `node grade.mjs OUT.json LEAGUE.json --selftest`, then without `--selftest`. (LEAGUE.json is J120's.)

## Result (Dec 31, 2026, one run; `out/run.txt`)

- **1 passes.** The miss on next August's price falls from $6.01 to $5.50 a player: -0.51 [98.33% -0.91, -0.18], lower in 7 of 7 summers. The league doesn't go against it: $7.71 to $7.05 (lower in 5 of 7), keep-or-not right 859 of 941 against 849.
- **2 passes.** From late January the experts' draft list misses by $4.45 against $5.30: -0.85 [-1.23, -0.36], lower in 6 of 7 (2026 went the other way, by $0.20).
- **3 fails.** Two summers ahead the dynasty order alone is no better: +0.09 [-0.04, +0.26], lower in 2 of 6. The second year's blend stays. Both miss by about $9.60, so a second year is a weak guess whatever the order.
- The January list's "quarterbacks 11 places too high" doesn't show here: the 12 quarterbacks really drafted first stood 6 places too **low** in today's blend, as every position did (backs and receivers 5, tight ends 9). Men picked out by where they ended up were
  mostly said lower, so that number can't settle it either way.

**A note on the guard (Dec 31, later).** "Same place as in September for 60 to 100 of the top 100 before, 0 to 16 after" (Data, above) holds against September's very last list. The daily build may keep one a few days older, and against that the old list
shared as few as 15. An early reader found it; the guard now goes by the date and the rank correlation (`guard.py`, `out/guard.txt`). None of the test's numbers use the guard: its January lists are those of January 28 on, all of them new.

**Added after the checker's read (Dec 31, 2026).** The auction league's side check prices December with the men who were really kept the next August (`grade.mjs`, `league`), which nobody knows in December. Both forms get the same help, so the comparison stands, but its miss in dollars is smaller than December's page can do.
