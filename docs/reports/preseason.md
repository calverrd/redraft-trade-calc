# Pre-Season tab (Phase 4, part 2) and draft-board fixes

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
