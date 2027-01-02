# The draft guide: My picks and the one-page sheet (December 30, 2026)

On the Pre-Season tab since December 30. `assets/js/engines/plan.js`; tests `tests/engines/check_plan.mjs`.

**My picks.** Give it your spot in a snake draft. For each round it lists who should be there at your pick, with the chance he lasts to it and to your next one; targets to take if they slip to you; targets worth this pick who can wait; how many more targets there are; avoids to leave to someone else; and the points a week you give up at each position by waiting.
Nothing in it is a new call. The chances are `availability.js`'s race (tested on real drafts), targets and avoids are the board's own lists, and what waiting costs is the Draft tab's `waitCost`.

**It isn't a script.** Eleven set plans were played out over 15 seasons (`data/preseason_model.json`, `plans`). None was clearly better than taking the best man left: in a 12-team PPR league the best of them, one back in round 1 and no more until round 6, gained 0.68 points a week with a standard error of 0.70. The page has to say so.
From round 11 the list goes by draft price, because no way of picking late names has beaten it (four tried).

**The sheet.** 150 names in a 12-team league, by position in our order, with the pick each usually goes at, a mark for targets and avoids that doesn't lean on colour, a line where a new tier starts, and a box for each of your picks. It fits one letter page.

## Numbers set by hand

None has a source. They choose who gets a line and move no call, order or chance.

| Number | Value | What it does |
|---|---|---|
| `there` | 50% | the chance to last to your pick that puts a man on the list |
| `waits` | 70% | likely enough to be there next time that he can wait |
| `slips` | 10% | the least chance at which a target is named as one who might slip |
| `turn` | 3 picks | your next pick is this close: nobody has to wait, and waiting has no price |
| `rows`, `perPos` | 5, 2 | names in a round, and at one position (a target is never left off for his position) |
| `least` | 3 | with fewer than this, the best of those who can wait come back in |
| `few` | 3 | names in each of the short lines; the page says how many more there are |
| `SHEET` | QB 18, RB 54, WR 60, TE 18 | names on the sheet in a 12-team league, scaled to the league. Tiers are cut among the same number (the page had its own, with 48 backs) |
| `TIERED` (guide.js) | QB 18, RB 40, WR 40, TE 18 | names in a position's tier list on Positions |
| "made no difference" (guide.js) | under 0.15 points a week | words for what a set plan did. The plans' own errors are larger (0.3 to 0.7), so none of them is clear of nothing either way |
| names on a closed round (guide.js) | 3 | our own first man, then targets |
| rounds open at first (guide.js) | 3 | |

Two more limits use the league's size: nobody is listed, or named as one who can wait, more than a round before our own price, and an avoid is named only within a round of your pick.

## Not known

- Whether a drafter who follows the list does better. It hasn't been played out as a plan, and the page doesn't say it would.
- The chances are for a room that drafts by the usual prices. In your own room they are only a guide, and once the draft starts the Draft tab's live chances are the ones to read.
- Kickers and defenses aren't in the race here, so late chances are a little low.

## What the page has to do

- Show a man's injury tag beside his name (`r.inj`); the engine doesn't leave him out. On a past season's board a man known to be out for Week 1 (`r.out`) gets no advice, but he is named in a line of his own and stands on the sheet with "(out)".
- Say "and 2 more targets" when `more` is above zero.

## The page (December 30, `assets/js/views/guide.js`)

The Pre-Season tab opens on the guide; "Full board" beside it is the old view, and the choice is remembered. Seven parts: Targets, Avoids, Late round, Positions, My picks, What changed, Print.

- **Each man** has his price, our price, the chance his kind of call has come true, one line of why, his injury tag and his bye. Kept players leave every list in a keeper league.
- **Positions** says what each part of the draft has bought at that position since 2011 (`data/preseason/positions.json`, copied out of two filed runs by `export.py` in the dynasty repo; nothing typed in).
- **My picks** asks for your spot and shows who should be there at each pick. "Two more targets" when there are more than the page lists.
- **What changed** reads the dated weekly editions. The first one is due July 17, 2027; until then the page shows the 2026 look-back with how each call did.
- **Print** is one page: the board by position with the calls marked.
- The words, the odds and the order all come from the engines. The page works nothing out.

Checked: `tests/site/check_guide_page.mjs` (201 checks in four parts; phone, desktop, dark, light, keeper league, 2026 look-back, missing files), and twelve faults put in by hand were all caught. The full board's own checks pass (212, 94, 254), and the season walk-through 17,365 with 3 failures of one older check ("a starter on IR: says since when") that fails the same way without this page.

**December 31, the shorter page.** Shown the first version beside it on a phone, the owner: "Yes. I like the compressed shorter version." Targets, Avoids and Late round are one line a player (where he goes, where he's worth taking, a bar and his odds; the reasons open under him). My picks: rounds 1 to 3 are open, the others are one line that names up to three men, targets first. Three rounds and three names are display choices. No number, list or order changed. The checks are 218 now (60, 55, 29, 74).

**January 1, three squares for the bar.** The owner: "on the red, grey, and green bars, turn those into 3 squares (one red, one yellow, and one green and put the percentage for each in the square)." Targets and Avoids have them, under the headings Busts, Short and Beats; the one a list is sorted on is in bold. The big number beside the bar went, because it stood in a square already. Late round has one chance, so one box. The three are whole numbers that add up to 100, and the words under a man say the same three.

The middle one used to read "close to his price". It isn't: a man who beats his price by any amount is in the green, so the middle is short of it by less than a flop (2 points a week). It says "a little short" now, and Avoids says that red and yellow together are his chance of falling short. No number, list or order changed.

The middle is what the two odds fits leave over, and nobody had graded it. `scripts/backtests/middle_chance/read.py` (a reading, 2,386 men of the top 200, 2012-2025, each season unseen): in order of what it says, 12, 22, 27, 31, 34 and 35 in 100; what happened, 17, 21, 29, 32, 29 and 35. It's low at the very bottom, mostly first-round backs: 15 men were under 5%, and 1 of them ended there (8 flopped, 6 beat their price). Two other forms, one fit for all three and the flop given that he falls short, do no better (log loss 1.0484 and 1.0485 against 1.0487; the second is ahead in 6 of 14 seasons), so the odds stay as they are.

The same evening the owner: "Turn 'flop' into 'busts'." Every word a reader sees says bust now (the guide, the full board, the Draft tab's list); the files and the code keep `flop`.

Then the owner: "Try showing a mock up of what it would look like with gradients of red, yellow, and green. So targets stick out." Of two drawings they took the first: each colour goes from pale to full as its number grows (`SHADE` in guide.js: busts 15 to 42, short 12 to 36, beats 40 to 62, about the 10th and the 95th of 100 men on the 2027 board's first ten rounds; hand-set, display only). In dark the paler squares have light words (`LIGHT`, whichever reads better).

The page's test had 241 checks then. Three faults put in by hand (two green squares, sums off 100, numbers under the wrong heading) are caught.

**January 1, later: the same line both ways.** The owner: "does a player beat his adp. And particularly, does he beat his adp by 2ppg or does a player bust their adp by 2ppg." So green is now his chance of scoring 2 or more points a week over what his ADP usually gets, red 2 or more under, and yellow everything between ("Close"). What the four paragraphs above say about the middle square and its colours was true until then.

- **The new odds** (`beat2`): plan, rule and run in `scripts/backtests/two_points/`. Said and happened on seasons left out, five groups: 13 and 12, 17 and 19, 21 and 21, 27 and 28, 36 and 32. Every player's other odds, his call, the lists and the order are the ones on file; Targets are sorted by the new number. The middle square, read only: 36 and 37, 49 and 51, 54 and 54, 58 and 60, 63 and 59.
- **The record by the same line** (2016-2026, rounds 1-10): Targets beat it by 2+ 82 of 245 times and busted 39; Avoids 36 and 81 of 244; everyone 293 and 311 of 1,226. By position: `by_position.py`.
- **"ADP", not "price"**, on every line a reader sees in the guide, the full board, the Draft tab's list and the weekly log. The code keeps `price`.
- **What an ADP usually gets** is on each line: the curve the calls are made against, full PPR, a missed week counted as a waiver player, by the one-quarterback ADP. It is one curve per position over every season from 2012. Whether fewer seasons would say it better isn't tested yet.
- **Colours:** busts 15 to 42, close 30 to 80, beats 15 to 36 (`SHADE`, hand-set, display only). On the full board green and red are about the best and worst seventh (`BEAT_GOOD` .28, `BEAT_BAD` .18, were .52 and .40 for the old odds; hand-set, display only).
- **Looking back,** the square that came true has a ring and his points stand beside it, in place of right and wrong: a Target who lands within 2 is neither.
- The summer table still counts beating it by any amount, and says so.

The guide page's test had 244 checks then. Two more faults put in by hand (the old odds in the green square, a ring for any beat at all) are caught.

Not checked by a second model yet.

## First check (Fable, December 30, stopped on its usage limit before a verdict)

Its notes held three faults the 37 tests let through: the late list starting a round late, men out for the season counted in what waiting costs, and slips read at the wrong pick. There are 47 tests now, and all three are caught, with ten others put in by hand.
Mended from the same notes: a spot that isn't a whole number gives nothing; at picks 12 and 13 nobody picks in between, so both show the same chances; a target isn't dropped by the two-a-position limit (pick 1 left out a target who was sure to be there); "can wait" no longer names men priced several rounds later. It still needs its verdict.

## Second check (Fable, December 31): the claims match the file, small mends

Recounted and right: targets 141 of 245, a typical man 569 of 1,226, avoids 149 of 244, late picks 42 and 44 of 176; the best of the eleven plans +0.68 (error 0.70), and +0.09 (0.32) in the other league.

Mended the same evening:
- **The late rounds' warning** stood inside a closed round. It stands above round 11 now, in sight, and says what was tested: picks 121 to 200 of 12-team drafts. In an 8-team league round 11 starts at pick 81, which nobody has tested.
- **A closed round** names our own first man too (targets alone could leave him out: 9 of 132 rounds), with each man's chance and injury tag, and says how many may slip to you and how many to leave. 83 of 132 such lines name somebody under 55%.
- **Late round, looking back:** the mark is about becoming a weekly starter, and says so; it read as if it were about his price.
- **Targets** says what beating a price is, and **Avoids** what a typical player did (54% came up short).
- **"There now"** read as if it were live. It is "This pick" now, with a sentence that both chances are from before the draft.
- **Two picks in one round** open one at a time.
- **Nobody is dropped without a word:** a fourth target who may slip, a fourth avoid, a man out for Week 1, and the two-a-position limit are all said.
- **The tests:** three of five planted faults had passed, all where keepers' picks stand in between (the turn and picks in a row counted by pick number, three picks in a row). 62 checks now, and eight planted faults are caught.
- **Travis Hunter** was on no board: Sleeper lists him as a defensive back who can also play receiver. `position_of` in `scripts/preseason/preseason.py` takes the offensive one, in the daily build and in the fit's history. He goes in with the next daily build; the record changes with the spring refit.

## Where I'd look hardest for my own error

The chance at your next pick is read before the draft starts, so it doesn't know whom you or anyone else took in between. Your own pick counts like anybody's (the man you take would mostly have gone by then), apart from two picks in a row.
