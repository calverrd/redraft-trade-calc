# Pre-Season tab (Phase 4, part 2) and draft-board fixes

> **Replaced in part on Dec 22** by [preseason-model.md](preseason-model.md): the model, the ranking order, the lists and the position-by-round table below. Graded on seasons it hadn't seen, the value order lost to plain ADP and the nudge was weaker than reported here. Kept as the record of what was tried.

Dec 19. Owner:
- Build the Pre-Season tab from the backtest's findings.
- Include overall and per-position rankings and tiers.
- Gemini's spec additions:
  - ADP plus value for the league's lineup.
  - The nudge kept separate and capped.
  - Descriptive flags.
  - A late-rounds filter.
  - A format-aware position-by-round guide with a QB caveat.
  - Hide kept players.
- Two Live Draft Board fixes.

## How the board was decided (the backtest)

The owner supplied four preseason guides as a source of ideas. Their text and picks are not in this repo.

**Setup:**
- Every idea was backtested on Sleeper's preseason PPR ADP for 2020–2026.
- Sleeper freezes it at kickoff. Checked against a late-August snapshot of Sleeper's RB ranks: within about 1 spot.
- **Grade:** a player's PPR points per week in Weeks 1–15 (a missed week counts 0), minus what his position at his ADP scored that season.
- **Testing:** leave one season out over 2020–2025, with choosing the ideas itself tested the same way. 2026 was held back for one look.

**Findings:**

| What | Result |
| --- | --- |
| ADP | A very efficient price |
| Steadiest ideas | Teammates at the position drafted ahead, rookie, last season's scoring vs. price, efficiency per route or carry, team change (moved or vacated targets) |
| These five, combined (one ridge model per position) | Held-out correlation +0.12 (nested estimate +0.06). Top 30 beat ADP in all six held-out seasons, about +0.5 points a week. 2026: +0.04 |
| No edge or worse | The guides' rules as written, rushing QBs, RB receiving share, TD luck, volume vs. price, age, injury history, other markets' ADP, boosted trees, training on per-game results |
| Leaky (can't be tested) | Season projections: updated after the fact for most past seasons (+0.89 correlation with results in 2020) |
| Late picks | Upside only (a late bust is dropped for free): the model's late picks matched late picks in general (1.54 vs. 1.43). The edge is drafting upside late at all |

So the board keeps ADP as the backbone. The model only nudges a player, at most one round, and shows why.

## The tab

**Boards:**
- **Next season** (2027) shows once Sleeper has ADP for it. It has early ADP now, labeled as early.
- **2026 look-back:** what the board said before the season, using a model fit on 2020–2025 only, next to each player's result. A box shows how the nudge did:
  - Players moved up half a round or more: +0.97 points a week vs. ADP (60 players).
  - Players moved down half a round or more: +0.27 (52 players).

**Rankings:**
- Overall (top 250), QB, RB, WR, TE (each to ADP 250), and K and DST by ADP only.
- Tiers break where value drops most.
- Value is points over a replacement starter in the synced league's lineup, using the same `replacementBaselines` as VORP. So superflex, 3-WR or flex-heavy lineups reorder positions. In superflex the 2026 top 24 goes from 1 QB to 8. With no league synced, the default 12-team PPR lineup is used.
- Scoring is PPR, as the ADP is.

**Each row:**
- Rank and tier.
- ADP with position rank.
- **Nudge** in picks, at most the league's round size.
- **Value**, plus **Result** on the look-back.
- Up to two **reasons**, each stating the player's trait and which way it pushed (▲ up / ▼ down); all of them on hover.
- **Flags**, descriptive only: rushing QB, TD-heavy year, crowded target room, workhorse RB 28+, targets vacated, rookie. The tooltip says none showed an edge.
- **Kept / keeper** badge.

**Keepers:**
- The look-back marks the league's actual 2026 keepers.
- Next season marks the Keepers tab's picks, using its rules and locks.
- **Hide kept players** removes them, and a line counts kept players by position before Round 1.

**Other parts:**
- **Late rounds only:** ADP after pick 10 × league size.
- **Position by round, for this lineup:** each position's points a week over a replacement starter, by round of the league's size, over the fit seasons, with how many seasons it beat the round's other positions.
  - Captioned as set-and-forget value: a late QB is usually streamed, so he plays better than the table shows.
  - Captioned as leanings, since cells are small.
- **How this board works:** a short method note.

## Data and code

| File | What |
| --- | --- |
| `scripts/preseason/preseason.py` | Season totals, board rows (teammate competition, vacated targets and carries, price in last-season points per game), features, ridge fit, nudge with each group's share, reasons, flags, ADP curves |
| `scripts/preseason/fit_model.py` | Offline, rerun after each season, needs the dynasty site's stats files for 2018–2025. Rebuilds 2020–2026, reruns the leave-one-season-out check (prints 0.118), writes `data/preseason_model.json` (one model per board season, each fit only on earlier seasons; ADP curves; history for the position table) and `data/preseason/2026.json` |
| `scripts/preseason/build_preseason.py` | Daily, in `build-data.yml`. This season's and next season's boards until each one's regular season starts (Sleeper's `/state/nfl`), once Sleeper has ADP for them (a "waiting" file before; a ready board is never replaced by one); K/DST by ADP; `data/preseason/index.json` |
| `assets/js/engines/preseason.js` | Expected points from ADP, the capped nudge, ranking by league value, tiers, position by round, nudge report |
| `assets/js/views/preseason.js` | The tab |

**Details:**
- **Missing route data:** last season's route counts come out after the season, from nflverse. Until then the per-route numbers are treated as unknown, filled with the average, so they don't push. Yards per carry still counts. A note says so.
  - In the backtest, "no sample" stays 0, because filling it in lowered the check from 0.118 to 0.106.
  - The data workflow rebuilds the 2026 stats through the offseason, so routes arrive by themselves.
- **Team codes:** Sleeper writes the Rams as `LAR`, the stats files as `LA` (`team_code`).
- **Years in the league:** Sleeper counts them as of its current season; next season's board adds the difference, using `/state/nfl`.
- **ADP curve:** a straight line in log(ADP), per position. A curved fit peaks at ADP 2–3 for RBs and WRs, and that flat top let a tiny nudge slide a top pick many spots. The straight line fits almost as well (RB error 4.19 vs. 4.08, WR 3.75 vs. 3.69 points a week).

## Hand-set numbers

| Number | Where | Source |
| --- | --- | --- |
| Weeks 1–15 results window | `preseason.py` WEEKS | Most leagues' regular season; also matches the 2026 data available |
| Model range ADP ≤ 200 | MAXADP | Where drafts happen; the backtest used it |
| Ridge strength 50 | RIDGE_ALPHA | Leave-one-season-out (10 / 50 / 200 / 800 tried; 10–50 best) |
| The five feature groups | GROUPS | Forward selection by leave-one-season-out, 2020–2025 |
| Reason shown if ≥ 0.15 points a week | REASON_MIN | Judgement |
| Nudge cap = one round (league size) | `rankBoard` | Gemini's spec (6–12 picks); the edge is small |
| Tiers: gap > mean + 1.5 sd, at most 14, depth 150 overall / 30 QB / 40 RB / 50 WR / 25 TE | `engines/preseason.js`, view | Judgement: 1.0 hit the cap; 1.5 gives about 7 tiers in the 2026 top 150 |
| Late rounds = after pick 10 × teams | view | Judgement (the backtest's late range was ADP 121–200 in 12-team) |
| Next season's board needs ≥ 150 drafted QB–TE | `build_preseason.py` | Judgement; 2020–2026 had 263–606 |
| Flag thresholds (rush 5 points per game, TD +2 points per game over expected, 2+ top-60 pass-catchers, RB 28+ with 15+ carries a game, 30% vacated targets) | `flags()` | The guides' ideas; descriptive only |
| Position lists to ADP 250, overall top 250 | view | Display |

## Live Draft Board fixes (Gemini's Phase 4 notes)

- **One poll at a time.** A slow read (ESPN re-reads the whole league) is never overlapped by the next poll.
  - Picks were already safe: a poll reads `lastPickSeen` and adds its picks in one step after the network call.
  - Test: a 1.5 s response, three polls due, never more than one in flight, still six picks.
- **A redraft league whose draft is done opens on its board**, not on the empty "Next draft" plan.

## Gemini's other Phase 4 notes

These three reached me only as a list, so each was checked against the code.

| Note | Finding | Fix |
| --- | --- | --- |
| A poll still out when the tab is left (or the league re-syncs) overwrites the saved league | Real: the poll saved its copy when it came back | After the network call, a poll whose tab is gone, or whose league no longer matches the saved one (league ID or sync time), stops without saving or drawing. Test: a 1.5 s poll out when the tab is left; the saved `lastPickSeen` doesn't change (fails without the guard) |
| ESPN `draftId: ""` stops polling | Not in this code: the ESPN adapter always sets `draftId` to `<leagueId>-<season>`, so an ESPN draft (even before it starts) is polled | None |
| Flat-mode deflation can go under the minimum bid | Real: overpriced keepers made flat mode take the same dollars off everyone, so cheap players went under $1. Keepers costing more than all the money left could do the same in top-heavy mode | Flat deflation takes at most what each player has above the minimum and spreads the rest (`flatShares`), so the total still comes off. The keeper factor never goes below 0, so prices floor at the minimum bid. Tests: overpriced in-pool keepers (no price under $1 in either mode, totals still match), `flatShares` by hand, keepers over the whole budget (+6 checks, 62 in all) |

## Gemini's review of the Pre-Season tab (Dec 19)

Gemini confirmed there's no look-ahead leak and that all five draft-board fixes are in. On its findings:

| Finding | Check | Change |
| --- | --- | --- |
| A short ADP answer from Sleeper replaces a ready board with "waiting" | Real | `build_board` keeps a ready board when Sleeper returns too few players with ADP, and the build exits 1 (the workflow step is continue-on-error, so the rest of the data still commits and the run shows red). Test: a ready file survives an empty ADP answer; a new season with no ADP gets a waiting file. Fails without the guard |
| Season rollover depends on the stats index's `current` key | The key exists, so the fallback isn't the problem. But checking it found a real one: the stats build moves `current` to the new season in August, so the build would have jumped to next year's (empty) board and stopped updating this year's during draft season | `current_season()` falls back to the latest season with games. `open_seasons()` builds this season and next, each until its regular season starts (Sleeper's `/state/nfl`: pre / regular / post / off); after kickoff a board is left as it was. Tests: December, offseason, August, after kickoff |
| Shared synthetic ids in the position-by-round table skip a player | Not a bug: `replacementBaselines` walks each position's list by index, so ids only break sort ties and fill an output set the table doesn't use | Ids are by row anyway (harmless). Test: same-ADP players both counted and the table matches near-equal ADPs. It passes either way, so it's a guard, not a break test |
| `liveInflation` not floored at 0 | Real (an over-budget pick could give negative prices) | `Math.max(0, …)`, as in `keeperInflation`. Test: a $900 pick, prices floor at the minimum bid; fails without the floor |
| The kept count can disagree with its breakdown | Real (a kept K / DST, or a player without ADP, wasn't in the breakdown) | Positions come from the board, then K / DST, then the league's players ('other' if none), so the parts always add up. Browser test: a kept QB–TE plus a kept kicker, "2 kept: … 1 K" |

## Tests

- **`tests/engines/check_preseason.mjs` (45 checks):**
  - Data files: each board's model fit only on earlier seasons; curves never rise; the 0.118 and 2026 +0.04 numbers reproduce; no nudge past ADP 200.
  - Engine: nudge direction and cap; ranking; superflex lifts QBs; tiers; position by round in league-size rounds and for superflex.
- **`tests/preseason/test_preseason.py` (19 checks):**
  - The fit recovers a planted rookie effect.
  - Nudge = intercept + parts.
  - Unpublished routes give no push.
  - Reasons, flags, team codes, curves.
- **`tests/site/check_preseason_page.mjs` (36 checks):** both widths, no league and a synced keeper league.
  - Boards and tiers; the look-back result and box; RB-only view; nudge ≤ a round; K list; late filter; search; position by round.
  - The league's own lineup; keeper marked, counted and hidden.
  - No sideways scroll, no page errors.
- **`check_draft_page.mjs`:** +8 checks (the slow poll, the redraft default, a stale poll after leaving the tab), 37 in all.
- **Break tests:**
  - No cap: 6 failures.
  - Hide-kept filter removed: 2 failures.
  - Poll guard removed or old default restored: 3 failures.
- **Every suite passes:**

| Suite | Result |
| --- | --- |
| phase1 | 146 |
| phase2 | 105 |
| phase3 | 52 |
| phase4 | 63 |
| keepers | 54 |
| preseason | 46 + 28 |
| shell | 218 |
| stats | 30 |
| draft page | 37 |
| preseason page | 36 |
| syntax | 5 scripts |
| report | 23 |

**Real data:** the owner's Sleeper keeper league.
- 2027 board: 244 players, 26 planned keepers marked (5 QB, 8 RB, 10 WR, 3 TE).
- 2026 look-back: 25 keepers.
- No sideways scroll at 390 px.

## Limits

- One test season; the edge is small. ADP stays the ranking's backbone.
- PPR only, because the ADP and the curves are PPR.
- Projections aren't used (leaky history). Live preseason projections could be added next August as a separate, untested column.
- The position table counts every drafted player in a round. A real draft takes the best available, so the real edge is smaller.

## Round 2 (Dec 19): Targets / Avoids / Dart throws, a weekly changes tracker, and more ideas tested

The owner asked for the board to be as predictive as possible ([the streaming site, a public ranker], the guides again), for
Target / Avoid / Dart Throw sections, a grade against FantasyPros, and a weekly tracker of who was added and removed.
Private backtest scripts: `grade_fp.py`, `ecr_idea.py`, `vegas_idea.py`, `darts.py`, `lists.py` (workspace, not the repo).

### Grade against FantasyPros consensus (ECR)

FantasyPros' last PPR consensus snapshot before each kickoff (DynastyProcess's `db_fpecr` history, joined to Sleeper
ids by `db_playerids`). Same pool for every source: FantasyPros' top 24 QB / 48 RB / 60 WR / 24 TE. Score: rank
correlation with Weeks 1-15 points per week, averaged over the four positions.

| | FantasyPros | Sleeper ADP | Ours |
|---|---|---|---|
| 2020-2025 (each season held out) | 0.482 | 0.496 | 0.514 |
| 2026 (one look) | 0.423 | 0.380 | 0.400 |

Ahead of FantasyPros in all six development seasons (+0.031, SE 0.014), behind it in 2026. The 2020-2025 line is a
little flattering (the five feature groups were chosen on those seasons). Fair summary: level with the consensus.

### Ideas tested and dropped (leave-one-season-out 2020-2025, then 2026 once)

| Idea | Source | Alone | Added to the five | 2026 with it |
|---|---|---|---|---|
| FantasyPros rank vs. ADP rank | ECR grade above | -0.10 | 0.084 (from 0.118) | 0.018 (from 0.039) |
| Week-1 Vegas implied team total + spread | a public ranker's team-first projections, the streaming site's use of lines | -0.02 | 0.112 | 0.053 |
| Last season's team scoring (`offense`, re-run) | guides | | 0.107 | |

Neither the experts' disagreement with ADP nor the betting market's team outlook adds anything ADP doesn't already
price. The public ranker's published method (ratings vs. ADP, wait until a player is near his ADP, format adjustments) is what the
board already does; his projections themselves aren't public, and player season-long props (the other market-based
input, used by Start/Bench) have no free history to backtest. The streaming site's work is weekly (K / DST / QB streaming);
its public pages describe no season-long model. The model is unchanged.

### Targets, avoids and dart throws (`draftLists` in `engines/preseason.js`)

Pools by round (ADP / league size). Per season, the mean result vs. ADP of the 12 players with the highest / lowest
nudge in each pool (12-team rounds; 2020-2025 held out one at a time, then 2026):

| List | 2020-2025 | SE | 2026 |
|---|---|---|---|
| Targets, rounds 1-5 | +0.39 a week | 0.16 | -1.08 |
| Targets, rounds 6-10 | +0.78 | 0.27 | +1.22 |
| Lowest nudges, rounds 1-5 | +0.14 | 0.33 | +0.42 |
| Avoids, rounds 6-10 | -0.93 | 0.33 | -1.59 |

So: targets in rounds 1-10 (the tab says to lean on the middle-round ones), avoids in rounds 6-10 only (early players
are never marked avoid: their lowest nudges did as well as ADP).

Dart throws, round 11 on, graded on upside: how many became weekly starters (QB12 / RB24 / WR30 / TE12 by points per
week). The board's top 15 late players: 26% (2026: 53%); the 15 earliest by ADP: 22% (40%); any late player: 17%
(23%). A separate hit model (draft capital, competition, age, role; logistic) ranked late players worse than the board
itself (AUC 0.647 vs. 0.671; 2026 0.707 vs. 0.75), so darts are the board's own order. Draft capital (new to the data,
`db_playerids`) didn't help beyond what ADP holds.

On the 2026 look-back the tab reproduces this (12 teams): middle targets +1.08, early targets -1.07, avoids -1.52,
darts +2.95 points a week vs. ADP. The look-back box shows the lists' results.

Hand-set: `LIST_SHARE` 0.2 (the backtest's 12 of about 60 a pool), rounds 1-10 / 6-10 / 11+, `DARTS_PER_TEAM` 1.25
(15 in a 12-team league, as backtested).

### Weekly changes tracker

`build_preseason.py` adds one snapshot a week (the week's latest daily build) to
`data/preseason/history/{season}.json`: `{date, p: {id: [adp, team, name, pos]}}`, last `HISTORY_WEEKS` = 26 kept.
`index.json` says which boards have history. The tab compares the board with the newest snapshot a week or more old
(`weeklyChanges`): new on the board, off the board (no ADP now), new team, and the 10 biggest risers / fallers in picks
among players in the top 200. Closed by default, with a one-line tally. Tracking starts with the first build after this
change, so the first comparison shows a week later.

### Tests added

`check_preseason.mjs` (+17): lists by round and sign for 10 and 12 teams, darts are the board's best late players,
the 2026 numbers above; changes: base snapshot choice, added / removed / team / risers / fallers, top-200 cutoff, null
before a snapshot. `check_preseason_page.mjs` (+12 a width): list buttons filter and explain, dart count = 1.25 × league
size, look-back grades the lists, the tracker's empty note and a served week-old snapshot. `test_preseason.py` (+4):
one snapshot per ISO week, latest wins, 26 kept.

### Gemini's review of round 2 (Dec 19): confirmed, with two small fixes made

* Moves under half a pick are left out of risers / fallers (they rendered as "▲0 picks").
* The Targets / Avoids / Dart throws switch is hidden on the K and DST views (plain ADP lists).
* Also: the dart note uses `DARTS_PER_TEAM`, and the look-back splits targets into rounds 1-5 and 6-10, as the note does.
Tests: +1 engine (sub-pick moves), +1 a width (no lists on the kicker view).

## Round 3 (Dec 19): the Avoids model (FantasyPros summer move + expert disagreement)

**Owner + Gemini OK** to build it, with two guards: no player on both Targets and Avoids, the expert reasons shown on
Avoid rows; and no spring pushes from a summer move that can't be measured yet.

**Backtest** (private `summer_idea.py`, `nested2.py`, `final_cfg.py`, `split2.py`), FantasyPros PPR draft ranks from
DynastyProcess's weekly scrape (`db_fpecr`), joined to Sleeper ids by `db_playerids`:

| Model | LOSO 2020-2025 | 2026 |
|---|---|---|
| The five (rankings, Targets, Dart throws; unchanged) | 0.118 | 0.039 |
| + summer move (log rank mid-July minus log rank at kickoff) | 0.136 | 0.089 |
| + expert disagreement (log(1 + sd) minus log rank) | 0.142 | 0.153 |
| **+ both = the Avoids model** | **0.169** (refit here: 0.167) | 0.194 |

Nested selection with every idea in the pool: about 0.06 -> 0.096, and both were picked in all six folds. 2026 has
been looked at for several ideas this round, so treat its numbers as directional. Disagreement from mid-June and
mid-July snapshots held up as well as at kickoff (0.134 / 0.136 LOSO), so it's used from June 1. A version measured
against the usual spread at that rank scored a little higher on correlation (0.177) but made weaker Avoid lists
(rounds 1-5 -0.46 vs. -0.72), so the backtested form stays and the reason says "for his rank".

Lists, final rules (12 per pool, a player on both lists on neither; 2 a season in the backtest):

| | 2020-2025 | 2026 | On the 2026 look-back (12 teams) |
|---|---|---|---|
| Avoids, rounds 1-5 | -0.72 | -1.57 | -1.81 (11 players) |
| Avoids, rounds 6-10 | -0.96 | -2.96 | -2.81 |
| Targets, rounds 6-10 (main nudge) | +0.71 | +1.08 | +1.08 |

**When it's on** (`fp_signals` in `preseason.py`, `fp_status` on each board):
* `off`: no FantasyPros draft ranks for the season yet (FantasyPros shows rest-of-season ranks in season; the board's
  season's ranks dated June 1 or later count). Boards carry no Avoids score; Avoids fall back to the main nudge, rounds 6-10.
  The tab says so.
* `split` (June 1 to mid-July): disagreement only; the move is unknown (None = the average, no push). The tab says the
  move joins in mid-July.
* `split+move` (from July 15, once a July 1-20 snapshot exists and a later one is out): both.

**Code:** `preseason.py` `AVOID_GROUPS`, the two features (None when unknown), `fit(rows, groups)` filling unknown
training values with the column average (the five are unaffected: same weights, 0.118), traits "rising / falling in
expert ranks", "experts split / agree, for his rank", `board_entry(..., avoid_model)` adds `avoid` and `avoid_reasons`
(expert groups only). `fit_model.py` takes `--fp-ecr` / `--fp-ids` (offline, pandas), writes `avoid_models` and
`avoid_loso_2020_2025`, and keeps the look-back's K / DST. `build_preseason.py` fetches `db_fpecr_latest.csv` +
`db_playerids.csv` daily (until January 1, 2027 the plan was to keep them in `data/preseason/fp_history.json`; no list was ever
saved there, and since then the ranks are read, used and never written: the repo is public), and uses the Avoids model only when `fp_status` isn't `off`. `engines/preseason.js`
`avoidScore` / `draftLists`; the view shows the expert reasons in red on Avoid rows and the status note.

**Hand-set:** June 1 (disagreement from; tested back to mid-June), July 1-20 base and July 15 start (the backtest's
mid-July snapshots were July 14-19), 60 snapshots (over a year of weekly scrapes, so last July's base survives).

**Data and terms:** FantasyPros' ranks come through DynastyProcess's public scrape (GPL-3 repo). The site shows no
FantasyPros rank, only the two derived signals; the reuse question is the same kind as FantasyCalc's (§2).

**Tests:** `test_preseason.py` +12 (status off / split / split+move, July base, next year's board ignores this year,
parsing keeps the draft-rank page and QB-TE only, one snapshot per date, board entry carries the Avoids score and only
expert reasons, unknowns filled, main model leaves the expert groups out); `check_preseason.mjs` +5 (avoids rounds 1-10
with the score, none on two lists, fallback without it, the both-lists rule); `check_preseason_page.mjs` +4 a width
(the "until June" note, expert reasons and note on look-back avoids, early-round avoids).
