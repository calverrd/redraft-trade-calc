# The draft guide's weekly editions

The owner, December 30 2026: "start having the website update weekly starting in the middle of July."

From the middle of July the calls, the odds and the lists come out once a week, dated. An edition is kept as it came out. Prices, teams and injury tags go on moving every morning, and the page says what has happened since the edition.
Why once a week: a list that shifts every day can't be explained or graded. Each dated edition can be, after the season. So the lists on the page stand still between editions. Only a man who is out, or whom nobody drafts any more, comes off (`listsNow`). A price that moves meanwhile is shown as news beside them.

- `scripts/preseason/editions.py` makes them, called by the daily board build. File: `data/preseason/editions/{season}.json`.
- `assets/js/engines/editions.js` reads them: the log of who joined and left each list and why, who is close to a line, what has happened since. Not on a page yet.
- Tests: `tests/preseason/test_editions.py`, `tests/engines/check_editions.mjs`. 85 faults put in on purpose, 85 caught (December 30).

**Only a whole morning makes an edition**, because an edition is never mended afterwards. If Sleeper's or FantasyPros' answer is short, no edition comes out, the run shows red, and the next morning tries again. An edition waits up to two days for that week's expert ranks. The last one doesn't wait, because the season would have started.

A new fit in the middle of a summer is fine: the log says the model was fit again, which moved every call. Each edition holds the season its fit is from. Only the file's columns (`FIELDS`) can't change before kickoff.

**2027's days:** July 17, 24, 31, August 7, 14, 21, 28, September 4 and 8 (the day before the first game, which is September 9 if the league keeps to the Thursday after Labor Day).

## The numbers, all set by hand

| Number | Value | Where it comes from |
|---|---|---|
| First edition | first Saturday from July 15 | the owner's "middle of July" |
| Day of the week | Saturday | judgement. FantasyPros' weekly ranks reach us on Fridays, and most drafts are on weekends |
| `FRESH`, `WAIT` | 7 days, 2 days | judgement: an edition waits up to two days for that week's expert ranks, then comes out and says it has the old ones |
| `MAX_ADP` | 300 | as many players as the expert places are counted among |
| `CLOSE`, `CLOSE_MAX` | 0.10 points a week, 3 names | judgement. Of the names shown, 93 of 540 (17%) changed sides the next week in the summers below |
| `MIN_PLAYERS` | 150 in the top 200 | judgement: 165 to 173 at the kickoffs of 2020 to 2026, 179 in December 2026 for 2027 |
| `KEEP` | 90% | judgement, used three times: of last week's top 200 still on the board (all 179 were, three snapshots running), of the top 200 with an expert place (99% and up), of the ones who aren't rookies with a last season (96% and up). Men who leave the board for good can hold a Saturday's edition up until Monday |
| `MIN_FP` | 300 players in a file of ranks | judgement: the weekly files of June to September, 2020 to 2026, matched 417 to 682 |
| `MATCHED` | 90% of drafted players in Sleeper's player list | judgement: 244 of 245 on December 30, 2026. Below it the daily board keeps yesterday's too |
| `PICKS` | 1 pick | judgement: a price that moved less is told to the decimal, with his place by price |
| `LEAST` | 0.0001, and a tenth | judgement: under the first (points a week, or share of the odds) a thing did nothing and isn't named; a second reason did at least a tenth of what the first did |
| `JUMP`, `JUMP_PICKS` | a fifth, and 3 picks | judgement: a price that moved this much since the edition is pointed out |

## What a summer looks like

Seven summers, 2020 to 2026, 12 teams, one quarterback, with each week's expert ranks and the prices of kickoff. No results were read, and all seven use the 2026 model, so this counts changes and grades nothing.

- 1.8 men join a list and 1.8 leave one in a week with new expert ranks (158 changes in 45 weeks, half of them joining).
- 148 of 160 Targets, 146 of 160 Avoids and 99 of 112 late-round names on the first edition are still on the last.
- In 103 of the 158 changes the man himself was moved by the experts; in 55 someone else passed him or made room.
- **A real summer moves more.** Nobody keeps past summers' weekly prices free, so prices stand still here.

## What still gets through

- A board that is short on a Sunday makes the next Saturday's check weaker, because that Sunday is what Saturday is measured against. A fault that lasts from Saturday to Monday looks like men who left for good. In both, only the 150 men stand guard.
- The last edition has two mornings, Wednesday and Thursday. If both are short, it doesn't come out.
- Each thing is worked out alone. Once in 300 or so, something that helped a man by itself didn't help together with the other change of that week (Fable's count, 6 of 1,897).

## Not known

Whether July's lists do as well as the ones at kickoff. The tab's record is of lists at kickoff. The guide says so until the 2027 editions are graded.

## The reasons in the log

When an edition is made, the model works out what each thing that changed since the last one did to a man on its own, everything else as it was: the experts' place, a new team, his price (`moves` in the file; to his call, and to his odds of starting for the late list). The log names only what moved him the right way, the most first. Now and then a price that climbs makes a call better, because the model weighs some signals by the round; the log then gives his call before and after as well. When the line moved further than he did, it names who passed him or made room.

(January 1, 2027) The file holds no expert's rank or place, only which way they moved him since the last update (`experts`), and the log says "The experts moved him up." without the places: the repo is public, and the owner wants no rank of theirs saved in it. What the last edition was made with is read again from the public source's own history on the day (`build_preseason.fp_on`). If that fails, an edition waits two days, then comes out saying only how the call moved.

The real summers above can only show the experts' reasons, because prices, teams and tags stand still in them. So the test walks made-up summers in which all of them move, in four kinds of league, and works out again what each thing did alone. Outside the repo the same was done through the real model and seven summers' real players (prices walked at random from kickoff's): of 1,985 reasons naming the experts, a team or a price, none moved the man the wrong way or did nothing, and the first named was always the one that did most.
