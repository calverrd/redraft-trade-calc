# One engine for both sites: plan

**Status:** version 2, Dec 24, 2026. Gemini reviewed it and confirmed this version the same day, with nothing left open. The owner made his three calls that day and decided Gemini's review was enough, so Fable's read is skipped. **Ready to build after Week 18.** Only this plan is in the repos: no code is built.
**Read from:** `dynasty-trade-calc` main at `a7d2add`, `redraft-trade-calc` main at `0643f06`, and redraft's branch `dec24-same-numbers` at `8f1ea3e`.
**Start:** after Week 18 (Jan 10, 2027), all of it.

## What changed after Gemini's review

**Settled**

- Option A: `engine/` lives in dynasty and is copied to redraft.
- Builder-side refits come after Step 2. Page-side refits come after Step 3.
- One plain script with one global name, plus a small wrapper for modules and Node.
- Buy & Sell stays on the forecast without the next game until that's tested.

**Added from the review, each checked in the code:** `kdst-<season>.json`, `stadiums.json` and `weather.py`, the three name and injury files, the Stats page's look, and league renewals.

**Where the code says something different**

1. **`dec24-same-numbers` is real, but it isn't ready to go up.** It's 13 commits behind main, and 23 files clash when merged. All but 3 are version stamps, and those 3 are import lines. It then needs every test again. Its own notes say Gemini would hold it until after Week 18.
2. **`repository_dispatch` needs a secret.** A workflow's built-in token can't start a job in another repo, so it would take a personal access token stored in dynasty. Neither repo has one today. The time check with retries does the job without it, so the plan uses that.
3. **The wrapper has to be its own file.** An `export` line at the bottom of a plain script is a syntax error in the browser. A separate wrapper file was tried in Node and works.
4. **The kicker formula isn't only page-side.** Its weights sit in five places: dynasty's `index.html` and `kdst_log.py`, and redraft's `stats.html`, `engines/kdst.js` and `kdst_log.py`. A refit has to change the Python too.

**Two mistakes in version 1, found while checking**

1. **Step 0 isn't optional.** Step 2 promises that no number moves. If redraft is still on the older models then, copying dynasty's files would move its numbers. Redraft has to catch up first.
2. **The January merge has to come before Step 2, not just Step 3.** `swarm/dec-updates` still holds older copies of the builders and jobs (17 files in `scripts/proj` and 16 workflows differ from main). Merged later, it could undo Step 2.

Version 1 also said the owner's Dec 22 exception covered a catch-up now. It missed his Dec 23 word for redraft: hold model upgrades until after Week 18.

## What the owner asked for

Two sites are a lot to juggle. He wants both "built off the same engines", so a model gets changed once.

The proposal: keep two sites, give them one engine, and put a Dynasty / Redraft switch at the top of each. Not one merged site: dynasty's main page is a single file of about 16,000 lines, redraft is 41 small modules, and redraft turns dynasty leagues away on purpose.

## Where things stand on Dec 24

The weekly models were matched on Dec 22 (0 differences). Two days later they have drifted, because every change has to be copied by hand.

| Piece | Where it lives now | Same on both live sites? |
| --- | --- | --- |
| Season stats (`data/stats/2025.json`, `2026.json`) | Built twice | Yes. Only the build date differs |
| Kickoffs and stadiums, weather effects | Built or stored twice | Yes, byte for byte |
| Projections (`data/proj.json`) | Built twice, hours apart | **No.** Dynasty added team context on Dec 24. The points the mix adds differ by 0.25 or more for 108 of 430 players (most: 0.90, full PPR) |
| Role Forecast | Code inside each page | **No.** Dynasty now also reads Sleeper's number for the next game |
| 0–100 usage score | Code inside each page | Yes, 540 of 540 players |
| Schedule Edge (`seEdges`) | Code inside each page | Same function in both |
| First downs and yardage bonuses | Redraft: `engines/extras.js`. Dynasty: copied into `index.html` Dec 24 | Same source, two copies |
| Kickoff weather refresh (`refresh_wx.py`) | Redraft only | **No.** On Dec 24, dynasty's Texans–Eagles forecast was from 9:07 am and redraft's from 12:32 pm (QBs −9% against −19%) |
| Injury tags (`depth.json`) | Built twice, 42 minutes apart on Dec 24 | **Nearly.** 1 of 221 differs (Doubtful on one, Out on the other) |
| Rest of season | Two builders | **No, partly on purpose** (Step 4) |

Notes on those numbers:

- **Role Forecast:** both pages' own code was run on the same season file. Without the next-game step, 0 of 540 RB / WR / TE differ. With it, among the 137 forecast at 8+ PPR points a game, 96 differ by 0.25 or more and 9 by 1 or more.
- **Projections:** some of that gap is timing, not the model. The builds ran about 3½ hours apart, and our own number, before the mix, also differs for 82 of 467 players. The two causes were not separated.

## Rules for the whole job

1. **It moves code. It changes no number.** Steps 1 to 5 must show the same numbers before and after. Model changes come separately, one at a time.
2. **Each site keeps working if the other breaks.** Redraft always holds its own last good copy.
3. **House rules stand:** a change report for each step, Gemini's pass, and nothing goes up until the owner types "push". The owner skipped Fable's read for this plan only (Dec 24); the rest of the January list keeps it.
4. **Redraft's "old repo is read-only" rule** (its CLAUDE.md §0) has to be reworded first, with the owner's OK.

## Order

| # | What | Why there |
| --- | --- | --- |
| 1 | Merge `swarm/dec-updates` into dynasty's main, keeping main's newer builders, jobs and page | Later, it could undo Step 2 |
| 2 | Step 0: redraft catches up | Step 2 can't promise "no number moves" without it |
| 3 | Steps 1 and 2 | One data build |
| 4 | Builder-side refits: the projection mix, the weather shares | They reach both sites through Step 2 |
| 5 | Step 3, once no other branch is open on `index.html` (the January trade calculator changes edit it too) | One copy of the page formulas |
| 6 | Page-side refits: Schedule Edge, Role Forecast, kickers and defenses, last week's "Out" tags | Changed once, in the engine |
| 7 | Step 4 | Rest of season |
| Any time after Step 2 | Step 5 | The switch and league list |

The real deadline is September 2027, when weekly numbers matter again. If January fills up, stopping after Step 2 already ends most of the drift.

## Steps

### Step 0: redraft catches up

Use the branch `dec24-same-numbers`. It has team context and the next game, and keeps Buy & Sell on the old forecast (`base`). Its four builder files match dynasty's live ones exactly today.

- Rebase it on main and restamp the versions.
- Take `scripts/proj/` fresh from dynasty if it has changed since.
- Run every check in `checks.yml`, and the season moments.

**Pass:** on the same data files, projections, Role Forecast and score show 0 differences between the two sites.

### Step 1: write the contract and save the "before"

- List every shared file: what's in it, who builds it, who reads it.
- Add `engine/manifest.json`: a version, the source commit, and a SHA-256 for each file.
- Save both sites' current output on one frozen set of inputs. Every later step is compared with it.
- **Say what stays a hand copy:** the look and wording of the Stats and Weather pages. The engine keeps their numbers alike, not their labels or layout.

**Pass:** two runs on the frozen inputs give identical output.

### Step 2: build the data once

**Dynasty builds, redraft copies:**

- season stats, projections, next-game numbers, betting lines, kickoffs and stadiums
- `depth.json` and `depth-chart.json`, so both sites show the same injury tags. This doesn't tie a tag to a projection: the projection build asks Sleeper for tags itself, and on Dec 24 dynasty's two files were over 2½ hours apart
- `sleeper-names.json`. Dynasty's holds every player redraft's does, plus 63 more

**Moves to dynasty:** `refresh_wx.py` and its kickoff schedule, next to the `wx.py`, `weather.py` and `stadiums.json` already there. This closes the stale-forecast gap in the table above.

**Redraft still builds for itself, on top of the copy:** `kdst-<season>.json`, `usage.json`, `kdst.json`, `edges.json`, and `players.json`.

**How it runs:**

- Use both sites' schedules combined. Redraft rebuilds stats daily, dynasty on Tuesdays and Wednesdays, so later stat corrections must still arrive.
- Carry over redraft's own fixes to `build_stats.py` first: waiting out a file that's mid-upload, and holding for route counts.
- Redraft's job reads dynasty's build time. If it isn't newer than the last copy, it waits and asks again. After the last try it keeps what it has.
- If a file is missing, fails its check, or is older than the copy on hand, redraft keeps its own and the run shows red.
- From February to August, no new weekly build is normal: the job ends quietly, not red.

**Pass:** on the frozen inputs, every number on both sites is unchanged. Then one planted fault of each kind (missing file, wrong hash, older week, half-written file, a dynasty build an hour late) leaves redraft on its old copy.
**Way back:** redraft keeps its old builders, switched off, until the first four weeks of the 2027 season have run clean.

### Step 3: one copy of the page formulas

This can't be solved with shared data files, because these models run in the visitor's browser. They need one shared code file.

- New `engine/page/models.js`, holding only formulas. Everything comes in as an argument; it never touches the screen, storage or the network.
- It's a plain script with one global name, loaded before each page's own script. That also ends the wait `stats.html` needs today for its first-down rates (`extrasPending`).
- A small wrapper file beside it gives redraft's modules and the Node tests normal imports.
- Move one model at a time: scoring, first downs and bonuses, kickers and defenses, Schedule Edge, Role Forecast and score, then projections with weather.
- **Version stamps:** GitHub Pages caches for 10 minutes, so an old page could meet a new engine. Redraft's `stamp_versions.mjs` only looks in `assets/js` and three pages, and only stamps `.js`, `.css` and `.html`. Add the engine folder, and don't name the wrapper `.mjs`. Dynasty needs a stamp too.

**Pass:** 0 differences in Role Forecast and score (540 players), Schedule Edge (2,176 team-weeks), kickers and defenses (96 team-games) and projections (3,306 rows in each of three scorings), recounted on the frozen inputs. Then no change in page text at 1280 and 390 wide.
**Tests:** `check_models.mjs` moves in with the engine. Redraft keeps an end-to-end copy.
**Still two copies after this:** the kicker and defense formula in Python (`kdst_log.py`). The test that holds the two together stays.

### Step 4: rest of season, one base model

Dynasty's model is redraft's, refit without the expert ranks. The owner chose that on Dec 18, so the two are meant to differ. Proposal: one shared base, with the ranks as an extra layer that only redraft turns on.

**Pass:** on the same 2021–2025 rows, neither site's average miss gets worse at any position. If one does, that site keeps its present model.

### Step 5: the switch and one league list

- **Switch:** Dynasty | Redraft at the top of both sites, keeping blue and orange. It replaces the Keeper link in dynasty's menu.
- **League list:** both sites are on the same web address, so they can share browser storage. One new entry holds the Sleeper name and each league's ID, name, type and season. Tapping a league opens the right site.
- **Renewals:** when dynasty moves a league to its new ID (`renewSwitch`), it updates the shared entry too. Redraft has to do the same for keeper leagues, which also renew each year.
- **Never shared:** ESPN cookies, and dynasty's sample league for first-time visitors.
- **Has to handle:** storage turned off, and a league forgotten on one site.
- **Known limit:** this stops working if either site moves to its own domain.

**Pass:** add, open, renew and forget a league on each site, on a phone-width page, with storage on and off.

## Not part of this

Trade values, prospects, rookies, keepers, auctions, the Pre-Season tab and the Weekly Report stay as they are. The Weekly Report is also a copy that has changed on each site, partly on purpose (redraft's leaves out dynasty wording). It could join the engine later.

## Decided by the owner, Dec 24

1. **Step 0 waits until after Week 18.** The gain is small (close start / sit pairs 57.4% right against 57.1%), and the branch needs a rebase and a full test run first.
2. **Pushing:** shared data follows from dynasty to redraft by itself once its checks pass, as each site's data does today. Shared code waits for the owner's own "push".
3. **Expert ranks** stay in redraft's rest-of-season numbers only.

## Confirmed by Gemini, Dec 24

The new order, copying the injury, depth and name files from dynasty, the time check with retries, and all four points under "Where the code says something different".

## Check these before building

Written as questions for Fable and still open: Gemini confirmed the plan, but these weren't answered. Whoever builds a step answers its question first, against the code, and puts the answer in that step's change report. Question 1 comes before the merge, 2 and 3 before Step 2, 4 before Step 3, and 5 during Step 1.

1. **The January merge.** What does `swarm/dec-updates` hold that main never got, in the builders, the jobs and `index.html`? This plan only counted the files that differ.
2. **Are the pass rules strong enough?** Name a change that would move a number a visitor sees and still pass Step 2 or Step 3.
3. **One build for two sites.** Is there a bad data file that passes the hash and date checks and would still reach both sites?
4. **Is Step 3 worth its risk?** Step 2 ends most of the drift. Step 3 edits the biggest page to end the rest.
5. **What else is shared today** that neither this plan nor Gemini's review names?

## Where I'd look hardest for my own error

- **One build is one point of failure.** Today a bad build hits one site. After Step 2 it could reach both, so the checks before copying matter more than the copying.
- **The January merge.** Main's version should win for the builders, jobs and page, but the branch may hold staged changes main never got. Go through them one by one.
- **"Same" was read from code and data files.** The live pages weren't opened for this plan.
- **The season files match today.** `build_stats.py` still differs by 74 lines between the repos, so that match has to be proved on Tuesday-morning and mid-upload cases too.
- **Not rerun here:** the counts in Step 3's pass rule come from redraft's Dec 22 report (except the 540 players), and the branch's test results and accuracy gains come from its own notes.
