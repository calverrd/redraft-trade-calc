# Phase 4 (part 1): auction engine and Live Draft Board

Dec 19. Owner: "The draft board should sync with the actual draft and it should show selected keepers on it. Hold on the
preseason tab." The Pre-Season tab and `ingest_guides.py` wait for the owner's draft guides. This part covers
`auction.js`, the Draft tab and live polling.

## What's new

| File | What |
| --- | --- |
| `assets/js/engines/auction.js` | Draft values, draft VORP, base auction dollars, Layer 1 keeper inflation (top-heavy / flat), Layer 2 live inflation with every team's cash, open spots and max legal bid. |
| `assets/js/engines/draft.js` | Pure board logic: snake order, new picks after `lastPickSeen`, the board grid with placed and planned keepers, roster needs (by `eligible`, FLEX/SF included), best available with the drop to the next player at his position, budget-drain nominations. |
| `assets/js/views/draft.js` | The Draft tab (More section). |
| `adapters/sleeper.js` | `sleeperDraftStatus`; `pollSleeperDraft` reworked (below). |
| `adapters/espn.js` | `pollEspnDraft`: re-reads the league (one request) and adds picks after `lastPickSeen`. Public leagues only. |
| `views/keepers.js` | Exports `savedKeeperLocks`, so the Draft tab plans with the same locks as the Keepers tab. |
| `tests/engines/check_phase4.mjs` | 56 checks: the Phase 4 gate, the poller and the board. |
| `tests/site/check_draft_page.mjs` | 29 browser checks: the board, keepers marked, live updates with a faked clock, failed polls, polling stops. Both added to `checks.yml`. |

## The Draft tab

**Two views:**

- **This season's draft:** the synced board.
  - Snake: a rounds-by-teams grid. Keeper picks are marked "keeper" (`data-keeper="placed"`), and your column has an orange edge. Best available sits under the board, with position chips, a Need-only filter, value, VORP and the drop to the next player at the same position.
  - Auction: prices (Base / Inflated / Max bid), the Studs-and-Duds slider (1.0–1.35), a Top-heavy / Flat toggle (before any picks), opponents' buying power, the drain list, and a log of keepers and picks.
- **Next draft:** keeper leagues only. It shows the keepers the Keepers tab would pick (its saved rules and locks), each placed in the round he costs (snake) or at his price (auction). The order is the Keepers tab's projected order. If a keeper's cell is already taken (two keepers costing the same round), he's listed under the board instead.

**Defaults:** the tab opens on this season's draft while it's under way or before it, and on Next draft once it's complete.

**Live sync:**
- While the draft is under way, the tab polls every 10 s (Sleeper) or 20 s (ESPN).
- Only picks with `pickNo > lastPickSeen` are added. The state is saved, and the board redraws without a reload.
- Polling stops when the draft is complete or when you leave the tab.
- A failed poll shows a note and keeps the board; the note goes once a poll works. For ESPN, the note says a private league can't be followed live, because its cookies are never kept (§0), and to sync it again on My League.

## Draft values (until the Pre-Season guides)

A draft is for a season that hasn't been played, and this site's projections are rest-of-season ones. So:
- **Draft value** = market value: FantasyCalc redraft when `currentWeek <= 1`, else the next-year blend the Keepers tab uses (0.6 redraft + 0.4 dynasty).
- **Draft VORP** = that value above the replacement-level value at his position. Replacement is set the same way `vorp.js` sets it for points (starter demand, FLEX/SF split by `eligible`).
- **K and DST** have no market value. The league's starting K/DST slots are filled with the best ones by this season's points per start, at VORP 0, so they go for the minimum bid and use roster spots.

The Pre-Season tab will replace this with guide-based values.

## Formulas (CLAUDE.md §3B, as written)

- **Pool:** N = numTeams × (starters + bench). Only the top N by VORP are priced; the rest are $0.
- **Discretionary pool:** sum(teams[].auctionBudget) − N × minBid. Each team's own budget is used.
- **BaseValue:** minBid + VORP^α / Σ positive VORP^α × DiscretionaryPool. Pool players with VORP ≤ 0 get minBid. α defaults to 1.20 (the spec's value, not fitted).
- **Layer 1 (keepers):**
  - Factor: (TotalBudget − KeeperCost − (N − keepers) × minBid) / (Σ pool disc. − Σ keeper disc.).
  - Top-heavy: minBid + (Base − minBid) × factor.
  - Flat: the same extra dollars split evenly over the pool players left above minBid. Both modes add up to the same total.
- **Layer 2 (live):** (cash left − reserves) / undrafted discretionary base. Each team gets RemainingCash = its own budget − its picks' amounts, OpenSpots, and MaxLegalBid = RemainingCash − (OpenSpots − 1) × minBid.
- **Remaining pool:** the best (N − taken) players not yet taken. A keeper or pick from outside the original top N therefore doesn't leave the money spread over too many players. Outside the pool, a player's base is $0, counted as minBid.

## A bug found while testing: live picks of players newer than players.json

- **Before:**
  - On sync, a drafted player missing from `players.json` is filled in from the pick's own metadata (name, position, team).
  - `pollSleeperDraft` didn't do this, so in a live draft a just-added rookie would never appear on the board.
  - It also moved `lastPickSeen` only over the picks it kept, so a non-fantasy pick (IDP, punter) was read again on every poll.
- **Now:**
  - Sync and poll share one helper, `playerFromPick`.
  - The poller ignores picks by teams outside the league.
  - It moves `lastPickSeen` past every pick it read, including the left-out ones.

## Hand-set numbers

| Number | Where | Source |
| --- | --- | --- |
| α 1.20, range 1.0–1.35 | `auction.js` | The spec (§3B). |
| Poll every 10 s Sleeper / 20 s ESPN | `views/draft.js` | Judgement. A pick clock is usually ≥ 30 s; ESPN polls re-read the whole league. |
| 40 best-available rows, 60 prices, 8 drain picks, slider step 0.05 | `views/draft.js`, `engines/draft.js` | Display only (judgement). |

## Gate (CLAUDE.md §5, Phase 4) and tests

| Gate item | Test | Result |
| --- | --- | --- |
| Σ BaseValues over the top N = Σ teams' budgets within $1 | Made-up league, and real values in a 12-team default, at α 1.0 / 1.2 / 1.35 | Pass |
| No more than N players with positive VORP | Both | Pass |
| Keeper inflation on mock keepers, uneven budgets ($230/$170/$200/$215) | Factor = formula; players left add up to budget − keeper cost (top and flat); only dollars above minBid inflate; a keeper from outside the pool | Pass |
| Live polling without a reload, only picks after `lastPickSeen` | Browser, faked clock: 4 → 6 picks, no reload, `lastPickSeen` 6 with no pick twice; then the rest arrive, status complete, polling stops; leaving the tab stops polling | Pass |

**Break tests:**
- Three wrong formulas in `auction.js` give 13 failures.
- Polling turned off fails 4 browser checks per width.
- Removing the `lastPickSeen` filter fails 2 Node checks.

**Suites:**

| Suite | Result |
| --- | --- |
| phase1 | 146 |
| phase2 | 105 |
| phase3 | 52 |
| phase4 | 56 (new) |
| keepers | 54 |
| shell | 218 |
| stats page | 30 |
| draft page | 29 (new) |
| syntax | 5 scripts |
| report | 23 |

**Real data:** the owner's Sleeper snake keeper league.
- 2026 board: 150 picks, 25 keepers marked.
- Next draft: 25 planned keepers placed; one (two keepers costing the same round) listed under the board.

**Not yet checked live:**
- ESPN can't be reached from the build machine; its poller is covered by the GitHub live gate after push.
- The auction view was checked on the made-up ESPN auction keeper league at 1280 and 390 px.

## Not in this part

- The Pre-Season tab and `ingest_guides.py`: waiting on the owner's guides.
- Polling a private ESPN league: not possible without keeping cookies, which §0 rules out.
