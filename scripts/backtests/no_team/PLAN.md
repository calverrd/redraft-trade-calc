# J125: players without an NFL team in the rest-of-season numbers

Filed Dec 31, 2026 with its code (`lab.py`), before any result was read. Seen before filing: 14 men without a team in that day's file, the most with 3.4 points over two weeks, and `--count` (how many rows, no results).

**Why.** The rest-of-season file keeps the last team a man played for. When he's cut, both sites go on giving him his old rate times his old chance of playing, so Waivers can name a man nobody employs ("QB · FA") as a pickup. Next week he is at 0
already, because Sleeper doesn't project him; the weeks after come down by about a third (`LATER_W`), a rule fit on injured men.

**Question.** For a man without a team, is his number closer to what he goes on to score if the weeks after next are his rate times one share, learned from earlier such men?

**Data.** nflverse weekly stats and rosters, seasons 2011 to 2026 (2026 through Week 15; its Weeks 16 to 18 aren't read), after Weeks 4, 6, 8, 10, 12, 14. The models are trained on earlier seasons from 2011 on; the weights are the live ones (fit on
2018 to 2025, these men among them, but nothing in them knows who has a team). A man counts as without a team if he's on no team's list in the week after the cutoff (cut, retired or not listed); practice squads are a team. Such men are called from 2016 on:
  before it the roster file writes the season's last status into every week (in 2014, 1.1% of the games played were by men it calls cut; from 2016 none), and 82 and 95 rows with 3 points or more came out without a team in 2014 and 2015, against 0 to 14 a season since. The list leaves out teams
on a bye: for their men, the week before.

**Forms.** *site*: today's number, next week 0, then rate x (1 - `LATER_W`'s down share). *share*: next week 0, then rate x c, c = points they scored over points their rate promised, all earlier seasons from 2016, one number for all positions.

**Pass rule (one comparison).** Over the rows without a team, seasons 2018 to 2026 (nine; two seasons to learn from first): *share* misses by less, the 95% range (10,000 draws of player-seasons) all below 0, and lower in at least seven of nine.

**What follows.** Passed: on both sites a man Sleeper lists without a team gets rate x c from the week after next on (`vorp.js` `buildProjections`; the dynasty site's own copy), c from all seasons, held until after Week 18. Not passed: nothing.
One run; no other share, cutoffs or definition of "without a team" afterwards.

**Where I'd look hardest for my own error.**
- The list of the week after is a little later than a Tuesday's: a man signed on Wednesday counts as having a team. The page updates daily, so it sees him then too.
- A man who retired or was hurt when he was cut isn't told apart.
- The roster files of 2016 to 2019 write "cut" for weeks on end, later ones drop the man. Both count as without a team.
- The gain is small for the average player, who has almost no number anyway. The rows the site gives 3 points or more are printed beside it.

Hand-set: none but the pass rule's numbers. A trial of the self-test failed once on its own made-up case (the noise couldn't go below 0, so nothing was "the same"); mended before any result was read.

Run: `python3 lab.py DATA_DIR STATUS_DIR FP_DIR --selftest`, then `--count`, then without.

## Result (Dec 31, 2026, one run; `out/run.txt`): passes

459 rows of 224 player-seasons without a team, 2018 to 2026. They went on to score 0.39 points a team game; the site said 0.84, the share says 0.30. Miss 0.96 against 0.57: -0.39 [95% -0.48, -0.30], lower in nine of nine seasons. On the 12 rows the
site gave 3 points or more: scored 1.75, site 5.07, share 1.75. Only 22% of the rows played again at all. The share was 0.20 to 0.29 in every season's call and is 0.31 from all of them.

**Built, held until after Week 18:** `NO_TEAM = 0.31` in `assets/js/engines/vorp.js`, for a man Sleeper's list has with no team (`trade.js` passes that; a man the list doesn't know isn't touched). It cuts his chance of playing once, in place of the step
that follows next week's number. It also counts in Weeks 2 and 3, which weren't tested. The share leans a little high (Fable, Dec 31): 30 of the 459 rows had already joined a team that was on its bye. "No team" is read from one daily file: if that morning's copy of Sleeper's list drops a man's team by mistake, his number falls to 0.31 of itself until the next day's. **The dynasty site needs nothing:** its Cheat Sheet finds no game for a man without a team and has him at 0.
