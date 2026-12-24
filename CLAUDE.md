# Redraft / Keeper / Auction Site — Build Handoff

## 0. Working Rules (read first)

* **Phases one at a time.** Build and commit one phase, then stop. Do not advance until that phase's verification gate passes.
* **Review before push.** Write a change report for each phase before pushing to GitHub, so it can be reviewed (Gemini pass) first. Push only after the owner's OK.
* **Old repo is read-only.** `calverrd/dynasty-trade-calc` is a source to copy from, never a target. Do not commit, branch, or open PRs there.
* **No personal info in the repo.** Keep the owner's real name and personal email out of tracked files and commit history; commits land under the GitHub noreply address.
* **Document every hand-set number.** Every constant (e.g. `alpha = 1.20`, the 15–25% future discount, FAAB scaling) gets a comment or doc entry saying where it came from. Otherwise we are guessing.
* **Stamp before committing.** Run `node scripts/stamp_versions.mjs` after any change under `assets/` or to a page: it puts `?v=<hash>` on every local .js / .css / .html reference so browsers fetch new code at once (Pages caches files 10 minutes). `checks.yml` fails on a stale stamp.
* **Season moments (Dec 22, owner).** `node tests/site/check_moments.mjs` loads every tab at 69 moments of a season (games on, playoff weeks, ties, odd leagues, players on IR) and with 54 kinds of missing or old data. Run it after any change to a page, an engine or an adapter; a new kind of bug gets a moment of its own. What it holds and why: `docs/reports/season-moments.md`.
* **No credentials in state.** ESPN `espn_s2` / `SWID` cookies are never written to `LeagueState`, `localStorage`, logs, or the repo. They are held in memory for the single Worker request only. (Dec 23) What the Stats and Weekly tabs keep in `localStorage` for their full pages goes when the league is forgotten or another is synced (`save` / `clear` in `leagueState.js`).
* **January list (Dec 24).** What waits until after Week 18 (model changes, auction prices), what is already built or tested in other chats, the bugs that are left, and what has never been seen live: `docs/january-list.md`.

---

## 1. Mission & Repo Strategy

Build a **100% redraft- and keeper-focused** fantasy football web app on GitHub Pages by copying the UI scaffolding, CSS/design system, and Python data-build pipeline from `calverrd/dynasty-trade-calc`.

* **Keep from `dynasty-trade-calc`:** Base layout/theme, player card components, Sleeper API client helpers, Python projection/role-forecaster scripts, and automated verification scripts (Playwright/Node checks).
* **Strip completely:** KTC dynasty curves, multi-year dynasty rookie picks (`2027 1st`, etc.), age-curve rebuild logic, and dynasty prospect/devy trackers.
* **Look (Dec 19, owner):** the dynasty site's Glass style, always on (`assets/css/glass.css`, linked by `newlook.js`; `?glass=0` turns it off for a visit), with Claude orange (`#B85636` filled, `#D97757` rings / tint) in place of the dynasty site's blue so the two sites can't be mixed up. Selected / main-action buttons use `ACC` from `views/dom.js`. Navigation (Dec 19, owner): a bottom tab bar with four sections (My League; Trades = Trade Calc, Trade Chart, Keepers, Buy & Sell; Weekly = Weekly, Stats, Weather, Waivers, Cheat Sheet; More = Draft, Pre-Season), `GROUPS` in `app.js`; the header shows only the open section's tabs.
* **Fold in & rebuild:** Replace the rough `keeper.html` prototype with a unified **Redraft | Keeper** mode integrated directly into the main app.

### Target Repo Structure

```text
/
├── index.html                  # Single-page shell with tab routing (#league, #calc, #chart, #weekly, #stats, #weather, #keepers, #buysell, #waivers, #cheatsheet, #draft, #preseason)
├── assets/
│   ├── js/
│   │   ├── state/leagueState.js        # Unified LeagueState schema, validator + localStorage persistence
│   │   ├── state/schema.json           # JSON Schema for LeagueState (see §2)
│   │   ├── adapters/sleeper.js         # Client-side Sleeper API adapter (league, rosters, matchups, traded picks, live draft)
│   │   ├── adapters/espn.js            # ESPN adapter (direct for public leagues, Cloudflare Worker for private)
│   │   ├── adapters/scoringMap.js      # ESPN statId -> Sleeper scoring key map
│   │   ├── model.js                    # What every tab reads: files, league, value table, which games have started, what to say about old data
│   │   ├── sync.js                     # Reads, checks and saves a league; reads an old Sleeper league again for any tab
│   │   ├── engines/availability.js     # Snake drafts: the chance a player is still there at a later pick, and what waiting costs
│   │   ├── engines/gameClock.js        # Which NFL games have kicked off (Sleeper's schedule), and a week's lineups as they stand
│   │   ├── engines/freshness.js        # Which data is old or missing, and the line a page shows about it
│   │   ├── engines/kdst.js             # Kickers and defenses in the league's own scoring (the Stats page's formulas; data/kdst.json is in standard scoring)
│   │   ├── engines/lineup.js           # Best lineup, and the best lineup around players who have already started
│   │   ├── engines/vorp.js             # Custom-scoring VORP & replacement-level calculator
│   │   ├── engines/auction.js          # VORP-to-dollar converter + 2-layer inflation engine
│   │   ├── engines/trade.js            # Redraft/Keeper trade math, keeper pick-shift, auction $ swap
│   │   ├── engines/mispricing.js       # Role Forecaster + xFP + TD regression Buy/Sell score
│   │   └── views/                      # One module per tab
│   └── css/
├── data/
│   ├── preseason_model.json            # Pre-Season model: the calls, price curves, odds, and the track record the page shows (fit_model.py)
│   ├── preseason/                      # Pre-Season boards: {season}.json + index.json, history/, fp_history.json (build_preseason.py)
│   ├── projections_weekly.json         # Weekly & ROS projections + Role Forecaster metrics
│   ├── next-game.json, projlog/qbs/     # Sleeper's number for each player's next game (the Role Forecast's last step) and each team's top QB by week; build_proj.py, daily (Dec 24)
│   ├── venues.json, weather-effect.json  # Kickoffs and stadiums (daily); what each kind of weather has done to points (the dynasty site's count, once a year)
│   ├── players.json                    # Player ID crosswalk (sleeper / espn / fantasycalc / gsis)
│   ├── values_redraft.json             # Cached FantasyCalc redraft values + ADP
│   └── snapshots/                      # values/: one copy a week of values_redraft.json (Dec 23); sleeper/: Sleeper's projections for the weeks left, as of each week
├── scripts/
│   ├── build_redraft_data.py           # Fetches/caches FantasyCalc + merges projections & nflverse IDs
│   ├── snapshot_values.py              # After it, in build-data.yml: keeps one copy a week of the values
│   ├── proj/                           # build_ros.py (ROS model + ros_blend.py: FantasyPros ROS consensus and injury status), build_proj.py (weekly matchup model; mix.py and team_context.py with it, untouched copies of the dynasty site's), build_sleeper_week.py (Sleeper's weekly stat lines; week-refresh.yml reruns it before kickoffs), wx.py (the forecast in this week's numbers: "wx" in proj.json; refresh_wx.py brings it up to date before kickoffs), build_venues.py
│   └── preseason/                      # preseason.py (shared), build_preseason.py (daily); offline: history.py (training table 2012-2026), simulate.py + draft_sim.c (simulated drafts), fit_model.py
├── worker/
│   └── espn-proxy.js                   # ~30-line stateless Cloudflare Worker for private ESPN cookies
└── tests/                              # Node/Playwright smoke & math verification scripts
```

---

## 2. Data Sources & Unified `LeagueState` Contract

All UI views read **only** from `LeagueState`, never directly from raw Sleeper or ESPN responses.

### External APIs

1. **FantasyCalc Redraft Values & Crosswalk**
   * Endpoint: `https://api.fantasycalc.com/values/current?isDynasty=false&numQbs={1|2}&numTeams={N}&ppr={0|0.5|1}&includeAdp=true`
   * Provides redraft market value, `trend30Day`, `maybeAdp`, and cross-platform IDs (`sleeperId`, `espnId`) for roster joins.
   * **Requirement:** Cache responses (refresh daily / no more than every 3h, in `build_redraft_data.py` or a client cache) and show visible attribution to `fantasycalc.com` in the footer.
   * **Terms of Service note:** FantasyCalc's API terms restrict using its data to build a substitute trade calculator. This site's `#calc` and `#chart` overlap with that, the same as `dynasty-trade-calc`. The owner has knowingly accepted this for now (same approach as the dynasty site: caching + attribution). Keep FantasyCalc isolated behind `values_redraft.json` so it can be swapped for another value source without touching the engines.
   * K and DST are often missing from FantasyCalc; engines must fall back to VORP-only value for them, never `NaN`.
   * **History (Dec 23, audit, owner):** FantasyCalc has no archive of redraft values, so `snapshot_values.py` keeps one copy a week in `data/snapshots/values/` (Wednesday to Tuesday, the first good build; from Dec 19, 2026). It reads the daily file: no extra request. Every blend with a market value in it is graded on these. The daily copies are in git's history too: never squash it.

2. **Sleeper (Client-Side, No Auth)**
   * League / rosters / matchups / traded picks: `https://api.sleeper.app/v1/league/{league_id}/...` (`/rosters`, `/users`, `/matchups/{week}`, `/traded_picks`)
   * Live draft & auction bids: `https://api.sleeper.app/v1/draft/{draft_id}` (`type`, `settings.budget`, `slot_to_roster_id`) and `/picks` (`is_keeper`, `metadata.amount`).
   * League type mapping: `settings.type` 0 = redraft, 1 = keeper (2 = dynasty, unsupported — show a message; 3 = guillotine, read as redraft with a sync warning). Keeper count from `settings.max_keepers`, which never decides the mode: Sleeper sends 1 or more for redraft leagues too (Dec 23, audit). `slot_to_roster_id` is no draft order until `draft_order` is set; `playoff_week_start` 0 = no playoffs.

3. **ESPN (Public Direct / Private via Cloudflare Worker)**
   * Endpoint: `https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl/seasons/{season}/segments/0/leagues/{leagueId}?view=mSettings&view=mTeam&view=mRoster&view=mMatchup&view=mDraftDetail`
   * Public leagues fetch directly with no cookies.
   * Private leagues POST `{ leagueId, season, views, espn_s2, swid }` to `worker/espn-proxy.js`, which forwards `Cookie: espn_s2=...; SWID=...` to `lm-api-reads.fantasy.espn.com` and returns JSON **without logging or storing credentials**.
   * ESPN scoring stat IDs are translated to Sleeper scoring keys via `adapters/scoringMap.js`.

### Normalized `LeagueState` Schema

Canonical example lives in `assets/js/state/leagueState.example.json`; `schema.json` is the JSON Schema that validates it.

```json
{
  "schemaVersion": 1,
  "syncedAt": "2026-12-18T20:36:00-06:00",
  "platform": "sleeper | espn | manual",
  "leagueId": "string",
  "season": 2026,
  "currentWeek": 16,
  "mode": "redraft | keeper",
  "draftType": "snake | auction",

  "settings": {
    "numTeams": 12,
    "scoring": {
      "pass_yd": 0.04, "pass_td": 4, "pass_int": -2, "pass_2pt": 2,
      "rush_yd": 0.1, "rush_td": 6, "rush_2pt": 2,
      "rec": 1.0, "rec_yd": 0.1, "rec_td": 6, "rec_2pt": 2,
      "bonus_rec_te": 0.5,
      "fum_lost": -2
    },
    "starterSlots": [
      { "slot": "QB",   "count": 1, "eligible": ["QB"] },
      { "slot": "RB",   "count": 2, "eligible": ["RB"] },
      { "slot": "WR",   "count": 2, "eligible": ["WR"] },
      { "slot": "TE",   "count": 1, "eligible": ["TE"] },
      { "slot": "FLEX", "count": 1, "eligible": ["RB", "WR", "TE"] },
      { "slot": "SF",   "count": 0, "eligible": ["QB", "RB", "WR", "TE"] },
      { "slot": "K",    "count": 1, "eligible": ["K"] },
      { "slot": "DST",  "count": 1, "eligible": ["DST"] }
    ],
    "benchSlots": 6,
    "irSlots": 1,
    "playoffs": { "teams": 6, "startWeek": 15, "byes": 2 },
    "divisions": [],
    "waivers": { "type": "faab | rolling | reverse_standings", "budget": 100 },
    "keeper": {
      "keepersPerTeam": 0,
      "costType": "round | dollars",
      "costRule": "string, e.g. 'previous round - 1' or 'previous price + 5'",
      "maxYearsKept": null
    },
    "auction": { "budget": 200, "minBid": 1 }
  },

  "players": {
    "4046": {
      "name": "string",
      "pos": "QB",
      "nflTeam": "KC",
      "ids": { "sleeper": "4046", "espn": "3139477", "fantasycalc": 0, "gsis": "00-0033873" }
    }
  },

  "teams": [
    {
      "teamId": "string",
      "name": "string",
      "ownerIds": ["string"],
      "division": null,
      "record": { "wins": 0, "losses": 0, "ties": 0 },
      "pf": 0,
      "pa": 0,
      "faabBudget": 100,
      "faabRemaining": 100,
      "auctionBudget": 200,
      "roster": ["playerId"],
      "ir": ["playerId"],
      "keepers": [
        { "playerId": "string", "forSeason": 2027, "costType": "round | dollars", "cost": 0, "yearsKept": 0 }
      ]
    }
  ],

  "matchups": [
    { "week": 1, "matchupId": 1, "teamId": "string", "points": 0, "starters": ["playerId"], "starterPoints": [0] }
  ],

  "tradedPicks": [
    { "season": 2027, "round": 1, "originalTeamId": "string", "ownerTeamId": "string" }
  ],

  "draft": {
    "draftId": "string",
    "type": "snake | auction",
    "status": "pre_draft | drafting | complete",
    "rounds": 15,
    "slotToTeam": { "1": "teamId" },
    "lastPickSeen": 0,
    "picks": [
      { "pickNo": 1, "round": 1, "teamId": "string", "playerId": "string", "isKeeper": false, "amount": 0 }
    ]
  }
}
```

### Schema Rules

* **Canonical player ID = Sleeper ID.** Every `roster`, `ir`, `keepers`, `matchups.starters`, and `draft.picks` entry uses it. ESPN, FantasyCalc and gsis IDs live only in `players[id].ids`.
* **DST normalization:** Sleeper DST IDs are team abbreviations (`"KC"`); ESPN DSTs are negative numbers. Adapters convert ESPN DSTs to the Sleeper abbreviation.
* **Scoring keys** use Sleeper's `scoring_settings` names. `bonus_rec_te` is the extra points per TE reception on top of `rec` (1.5 TEP = `rec: 1.0` + `bonus_rec_te: 0.5`), never a total.
* **Slot eligibility** comes from `starterSlots[].eligible`; never hard-code which positions can fill FLEX or SF.
* **Per-team budgets:** `teams[].auctionBudget` and `teams[].faabBudget` are each team's starting cap and may differ from `settings` (traded auction dollars / FAAB). Remaining FAAB % = `faabRemaining / faabBudget`.
* **Keeper costs** always carry `costType`; `cost` is a round number or a dollar amount accordingly.
* **Records are numeric**, never a `"W-L-T"` string.
* **Live polling** adds every pick whose `pickNo` isn't in `draft.picks` yet (and corrects a number that now has another player), then updates `lastPickSeen`. (Dec 23, 2026, audit: it was `pickNo > draft.lastPickSeen`, but keepers are placed at the round they cost, so that dropped every pick made before the last placed keeper.)
* **Cache invalidation:** on load, discard stored state if `schemaVersion` doesn't match the code's version; re-sync if `syncedAt` is stale. (Dec 22) Every tab does this, not only the League tab (`sync.js`): a Sleeper league is read again when it's over 6 hours old, or over 10 minutes old with a game kicked off since. When it can't be (ESPN, Sleeper down), the tab says how old it is.
* **The week in progress (Dec 22):** optional `lineups` = every team's real lineup this week, spot by spot, with points. Once a player's game has kicked off he keeps his spot and his points, and nobody else who has started is offered anywhere. A page or engine that gives advice for a week takes `model.js`'s `progress(week)` / `started(week, id)`; none reads `proj.weekly[w]` alone for a week whose games have begun. If the lineups for that week haven't been read, totals and bids leave the week out and the page says so (`countedWeeks` in `lineup.js`).
* **Playoffs (Dec 22):** optional `settings.playoffs.weeks` (weeks the bracket takes: two-week rounds, a two-week final), `settings.median` (every team also plays the week's median: two results a week), and `bracket` (the platform's own field, seeds and byes once the regular season is over). 100% and 0% are shown only when no result left can change them (`certain` in `leagueMath.js`); in a league split into divisions, only once its bracket is set.
* **Optional since Dec 23 (audit):** `settings.trades` (when trades close: `off`, `lastWeek` from Sleeper, `until` in ms from ESPN; null = the league didn't say. Dec 24: it replaced `settings.tradeDeadline`) and `warnings` (what the last sync left out, shown on every visit, not only right after the sync). `playoffs.startWeek` 0 = no playoffs: the regular season is weeks 1-18, with no odds, byes or playoff weeks.
* **Old or missing data is said on the page (Dec 22):** `m.notes([...])` lists the files a tab uses; a file over 30 hours old or missing gets a line. `missingWeeks` = weeks Sleeper didn't send.
* **Sleeper's saved copies (Dec 22):** Sleeper's servers can answer with a copy 5 to 20 minutes old. What a lineup is locked by (schedule, rosters, this week's scores) is asked for with `?t=<minute>`.
* **Never stored:** `espn_s2`, `SWID`, or any other credential (see §0).
* **ESPN players with no Sleeper match** are kept under the key `espn:<espnId>` with `ids.sleeper: null`, so the state stays complete; each sync's warnings count them. Engines must treat these as normal players.
* **ESPN member ids are hashed** (`espn-<8 hex>`) before they go in `ownerIds`: an ESPN member id is the same GUID as that member's `SWID` cookie.
* **Partial flex slots** are named `RB_WR_FLEX` and `WR_TE_FLEX` (`FLEX` is RB/WR/TE, `SF` is QB/RB/WR/TE). Engines read `eligible`, never the name.
* **Keeper history** (optional `keeperHistory`, keeper leagues): for rostered players in the latest completed draft, `round`, `amount`, `kept` (0-2: kept in that draft, and in the one before) and `reset` (dropped and re-added after it). Sleeper reads the last two seasons' drafts and this season's transactions; ESPN has this season's draft only. Used by the Keepers tab (`engines/keeper.js`, ported from `legacy/keeper.html`).
* **Non-fantasy positions** (IDP, punters) are left out of rosters, IR, matchups, draft picks and keepers with a sync warning; unsupported starter slots are listed in the warnings. Adapters also return each left-out id as `non_fantasy` or `unknown`; the live gate fails on any it can't confirm as non-fantasy.

---

## 3. Core Math & Engine Specifications

### A. Custom-Scoring VORP (`engines/vorp.js`)

* Compute league-specific projected points for every player from `settings.scoring` (every key, not just PPR and pass TD).
* (Dec 23, audit) The coming week is Sleeper's own stat line in the league's scoring plus the learned mix. Every tab reads that line live (`liveLines` in `model.js`), as Stats always did; `data/sleeper_week.json` is the stand-in when Sleeper doesn't answer.
* (Dec 24) First downs, 40-yard plays, long touchdowns, catches by length and yardage bonuses are worked out from a projected line's yards, catches, carries and touchdowns, in every week (`engines/extras.js`; tested on 2021-2025, `scripts/backtests/scoring_extras/`). They replace Sleeper's own columns for these, whose first downs run 2.2-2.6 times too high, and give the rest-of-season line what it lacks (completions and fumbles too). In finished games a touchdown isn't a first down as well, as Sleeper counts them; ESPN pays both, handled in `scoringMap.js`. The dynasty site still has the old first downs. Report: `docs/reports/later-weeks-auction.md`.
* Replacement baseline per position from `numTeams × starter demand`, splitting `FLEX` / `SF` demand across the positions listed in each slot's `eligible` array, proportionally to where those starts actually go. Slots that only overlap (RB/WR beside WR/TE) are filled by the best assignment, not one slot at a time (`exactStarts` in `lineup.js`, Dec 23).
* `VORP = ProjectedPoints - ReplacementBaseline`.
* Replacement level must be consistent with the draftable pool: the number of players with positive VORP must not exceed `numTeams × totalRosterSpots` (starters + bench).

### B. Auction Valuation & Two-Layer Inflation (`engines/auction.js`)

1. **Base Auction Dollars**
   * Draftable pool `N = numTeams × totalRosterSpots` (starters + bench; IR excluded). Only the top `N` players by VORP are priced; everyone else is `$0` (undrafted).
   * `DiscretionaryPool = sum(teams[].auctionBudget) - N × minBid`
   * `BaseValue[i] = minBid + (VORP[i]^alpha / sum(positiveVORP^alpha)) × DiscretionaryPool` for players in the pool with VORP > 0; pool players with VORP ≤ 0 get `minBid`.
   * Default `alpha = 1.20` (configurable "Studs-and-Duds" slider from `1.0` linear to `1.35` top-heavy). Document the source of the default.
   * (Dec 24) **One-QB leagues don't use this formula.** `marketDollars` prices a player by his place in the draft market (ADP), on a curve fit to real 2026 Sleeper auctions; same pool, same total, and both inflation layers work on it as before. On auctions it hadn't seen it missed by $3.77 (2026) and $3.66 (2025) a player, against $6.47 and $6.60 for the formula above (top 120, $200 budgets; `scripts/backtests/auction_prices/`). Superflex and two-QB leagues keep the formula (`oneQb`).

2. **Layer 1 — Pre-Draft Keeper Inflation**
   * `KeeperInflation = (TotalBudget - TotalKeeperCost - RemainingMinReserves) / (TotalDiscretionaryBase - KeeperDiscretionaryBase)`
     * `RemainingMinReserves = (N - numKeepers) × minBid`
     * `KeeperDiscretionaryBase = sum over keepers of (BaseValue - minBid)`
   * Apply the multiplier **only to dollars above `minBid`**: `InflatedValue = minBid + (BaseValue - minBid) × KeeperInflation`.
   * Include a **Top-Heavy vs. Flat** inflation distribution toggle.

3. **Layer 2 — Live In-Draft Dynamic Inflation**
   * Recompute after every newly seen pick: `LiveInflation = (RemainingLeagueCash - RemainingMinReserves) / RemainingUndraftedDiscretionaryBase`.
   * Track every team's `RemainingCash` (from its own `auctionBudget` minus its picks' `amount`), `OpenSpots`, and `MaxLegalBid = RemainingCash - (OpenSpots - 1) × minBid`.

### C. Trade Calculator (`engines/trade.js`)

* **Single Player Value Table:** Blend FantasyCalc redraft value (`isDynasty=false`) with custom ROS VORP. Document the blend weights.
* **Redraft Mode:** Players only; future picks hidden.
* **Keeper Mode:** Same base player values + optional **Keeper Surplus** (`ProjectedValue - KeeperCost`) toggle, and unlocks:
  * **Snake Keeper:** Next-year redraft picks (Rounds 1–15), owned per `tradedPicks`, priced by the Keepers tab's pick curve (the players left after the keepers it expects, averaged over the round) with a configurable **15–25% future uncertainty discount** (none for a renewed league's own draft, which is this season's: `futureDiscount`); what a keeper costs is priced the same way. (Dec 23, two audits: this was a flat shift down by `numTeams × keepersPerTeam`, as if the players kept were always the best ones. In 83 real 2026 keeper drafts a 1st bought the 10th player by ADP; the shift said the 30th. It's still used with no league synced.)
  * **Auction Keeper:** Next-year auction dollars (`$1`–`$100`), at the Keepers tab's value per dollar, discounted by the same future uncertainty factor.

### D. Buy & Sell Engine (`engines/mispricing.js`)

* (Dec 21, backtested, `docs/reports/accuracy.md`: the score uses ROS PPG and the Role Forecaster, equal weights; xFP and TD regression showed no tie to beating the market, so they're context on the cards. Dec 23: so is a role going up or down, and each is worded as a fact, not as a reason to buy or sell.)
* Compute a **Redraft Mispricing Score** comparing FantasyCalc redraft value against:
  * ROS projected PPG + the **Role Forecaster** metric (snap share, route participation, target/air-yard share, carry share).
  * Expected Fantasy Points (xFP) vs. actual PPG, and TD regression flags.
* Surface two ranked boards: **Buy Low** (strong underlying role/xFP vs. depressed market value) and **Sell High** (TD-inflated or shrinking role vs. inflated market value).
* Players missing any input are excluded from the boards (with a count shown), never scored as `NaN`.

---

## 4. Tab-by-Tab Feature Requirements

| Tab | Core Features |
| --- | --- |
| **`#league` (League Page)** | Standings (divisions if set), All-Play record from `matchups`, Monte Carlo playoff odds using `settings.playoffs`, remaining SOS. Top-level **Weekly / ROS** toggle: *Weekly* = optimal lineup / start-sit; *ROS* = power rankings + Weeks 15–17 playoff schedule matrix. |
| **`#calc` (Trade Calc)** | Redraft / Keeper toggle, side-by-side trade evaluator, fairness meter, keeper surplus badges, and next-year pick or auction-dollar selector. |
| **`#weekly` (Weekly)** | Added Dec 19 (owner): the dynasty site's Weekly Report (`report.html`, copied, in a frame) on this season's usage: role risers / fallers, expected points, running hot / cold, goal-line work, team trends, and the automatic column (`scripts/report/build_report.py` + `write_column.py`, built daily). No dynasty trade-value grades or wording (the column's self-check refuses them); streamers point to `#waivers`. The frame gets the synced league's owners; a tapped name opens `#chart` searched for him. |
| **`#stats` (Stats)** | Added Dec 19 (owner): the dynasty site's Stats tab (Players, Schedule Edge, Usage Chart, Projections), cut out of its hub page into `stats.html` (a frame), this season only. **Its models are the dynasty site's (Dec 22, owner: "both sites are using the same thing"): Proj, K and D/ST, Role Forecast and 0–100 score, Schedule Edge, and the weather in Proj (Dec 23). Change one site, change both; `check_models.mjs` holds the numbers together (`docs/reports/weekly-models.md`).** The K and D/ST formulas are in `engines/kdst.js` too (Dec 22), for leagues that score them their own way; scoring they have no data for is named on the page (fourth-down stops count since Dec 23, once the stats file has them). `views/stats.js` sends it the league (scoring, starting slots, playoff start, teams, every valued or rostered player with the Trade Chart's blended value and owner); a shim in the page stands in for the dynasty hub. Data built daily: `data/stats/` (this season), `data/proj.json`, `data/lines.json`, `data/sleeper-names.json`, and `depth.json` / `depth-chart.json` in the dynasty formats. |
| **`#weather` (Weather)** | Added Dec 23 (owner: "Can that be largely directly copied over to the redraft website?"; `docs/reports/weather.md`): the dynasty site's Weather tab, this week's live forecasts from Open-Meteo (asked for by the visitor's browser), what that weather has done to points at each position since 2000, your players in it, and whether it's in the numbers yet. It is `stats.html?view=weather` in a frame, so it shares the Stats page's code, league and Proj. **The weather is in this week's points everywhere** (`weatherPct` in `engines/vorp.js`, `projWx` in `stats.html`): from 36 hours before kickoff, a percent by team and position (QB, RB, WR, TE, K; never D/ST) from `data/proj.json` "wx", written by `scripts/proj/wx.py` in the daily build and by `refresh_wx.py` before kickoffs; a game that has kicked off keeps what it had. Never apply it twice, and never to another week. `wx.py` and `weather-effect.json` are untouched copies of the dynasty site's: change one site, change both. |
| **`#keepers` (Keepers)** | Added Dec 19 (owner): the keeper prototype's board (`legacy/keeper.html`), ported: Keeper board with lockable keepers and keeper score (Yr+1 surplus + 1/2 Yr+2 surplus), Keeper crunch, Rental sellers, next-season pick ownership grid. Keeper leagues only. Needs FantasyCalc dynasty values (cached in `values_redraft.json` under `dynasty`). Default rules = the owner's two keeper leagues (Dec 19): snake, 3 keepers, one round earlier a year, never later than a 9th, waiver adds cost a 9th, Round 1 draftees can't be kept, two seasons max; auction ($200), 2 keepers, price + $5 a year, waiver adds $15 (RBs $20), two seasons max. The Trade Calc's keeper surplus uses the same rules (`keeperCost` in `engines/trade.js`). |
| **`#cheatsheet` (Cheat Sheet)** | Added Dec 19 (owner, modelled on FantasyPros' cheat sheets): QB, RB, WR, TE, K and DST side by side, ranked by this league's projections, *Rest of season* (points over the fantasy weeks left) or *Weekly* (a chosen week; players without a game left out), each player marked yours (✓), available (+) or another team's; compare with one team, *Hide others*, one position at a time (`engines/cheatsheet.js`). In the Weekly section of the bottom bar. |
| **`#chart` (Trade Chart)** | Searchable, filterable tiered value chart showing overall/positional rank, blended redraft value, 30-day trend (`trend30Day`), and ROS PPG. |
| **`#buysell` (Buy & Sell)** | Ranked Buy Low / Sell High cards driven by the Redraft Mispricing Score, with expandable Role Forecaster & xFP breakdown. |
| **`#waivers` (Waiver Wire)** | Filters synced league free agents into **Role Forecaster Stashes** (best forecast first; a role on the way up is a note, Dec 23), **Weekly Streamers** (QB/TE/K/DST), and suggested **FAAB %** of the team's `faabRemaining` (relative to its `faabBudget`), scaled to positional need. Rolling/reverse-standings leagues show priority instead of FAAB. |
| **`#draft` (Live Draft Board)** | Polls Sleeper or ESPN live picks. **Snake mode:** dynamic VORP best-available board adjusting for positional scarcity and roster need. **Auction mode:** 3-column pricing (Base / Inflated / Max Bid), Opponent Buying Power tracker, and Budget-Drain nomination suggestions. Built Dec 19 (owner: sync with the real draft, show keepers on it): two views, *this season's draft* (the synced board, keepers marked, polled every 10 s Sleeper / 20 s ESPN while under way, public ESPN leagues only) and *Next draft* (keeper leagues: the Keepers tab's picks, its rules and locks, placed in the round or at the price they cost). **Snake best available (Dec 22):** the Pre-Season tab's order (ADP moved by the tested calls) with its odds and Target / Avoid / Dart badges; market value over replacement only when that season has no board. **Auction prices (Dec 24):** one-QB leagues use prices from real auctions (`marketDollars`, tested, §3B). Superflex and two-QB leagues still use market value (FantasyCalc redraft before the season, the next-year blend after) above the replacement-level value: a weaker rule, with a tested replacement waiting on the January list. **Players and Odds (Dec 24, `docs/reports/draft-views.md`):** snake drafts only. *Players*: tiles in ADP order, grey once drafted; *Odds*: a heat map of each player's chance to be there at your picks (`engines/availability.js`, tested in `scripts/backtests/draft_avail`); the next-pick panel says what waiting a turn costs at each position. |
| **`#preseason` (Pre-Season Hub)** | Rebuilt Dec 22 (`docs/reports/preseason-model.md`; Dec 19 version in `preseason.md`). **Order = Sleeper ADP** (superflex ADP in superflex leagues), each player moved by his **call** (points a week vs. his price, full PPR), at most a round. In tests that order is about even with ADP, maybe a little better (nothing since 2020, the seasons with Sleeper's own prices); the Targets and Avoids lists are where the calls clearly help, so don't claim more for the order without a new test. **Never rank a draft board by value over replacement:** in simulated drafts that lost to plain ADP by 4-5 points a week (21 of 22 season-and-league tests, 2016-2026). Calls: eleven signals known before the draft, one ridge model whose weights differ by position and draft range, trained on 2012-2026 results where a missed week counts as a waiver player. Players ruled out on game day stay in the grading (nobody knows in August); only IR / PUP / suspended / off the roster at kickoff are left out, as on the live board. Each player shows his odds to beat his price and to flop, and why. Lists (`draftLists`): Targets / Avoids = top / bottom fifth of calls in rounds 1-5 and 6-10; Dart throws by position from round 11 (no edge over ADP, and the page says so). Also: the track record season by season, draft plans tested (none beat best-player-in-order), overall by round and positions in tiers, keepers marked / hideable, a changes tracker with who joined or left each list. Boards: next season (daily, `build_preseason.py`) and the 2026 look-back, which names everyone the lists would have flagged at kickoff and how each one turned out (Dec 22, owner). **One percentage per list** on both (Dec 22, owner: more was confusing): how often it was right over the last 11 seasons (`rate` in `recordTotals`); everything else about the record is in words or points, and a test fails on any other. `build_preseason.py` never touches a look-back. Refit once a season with `fit_model.py`; every claim on the page is read from `data/preseason_model.json` or checked against it by the tests. **Grading rule:** new ideas must hold with each season left out and with earlier seasons only, on 2012-2025; look at the newest season once, at the end. `fit_model.py` also runs two luck checks (results shuffled; the same moves given to other players): the shuffles must average about zero; and `peek_check`, which stops the refit if a season's own or later results reach its calls, odds or draft orders. The changes tracker lists both weeks by today's curves and settings (so those never look like a change) and names a refit or a new signal (`basis`) when that is what moved the calls. Nothing is done by hand before the 2027 draft: the calendar of what joins the calls and when is in the report ("From now to the 2027 draft"); after Week 15 of 2027, refit for 2028. The owner's paid guides stay out of the repo. |

---

## 5. Phased Execution Plan & Verification Gates

Build and commit one phase at a time. Do not advance until the phase's gate passes and the change report is reviewed (§0).

* **Phase 1 — Foundation, Adapters & `LeagueState`**
  * Strip dynasty views from the copied files, set up the tab router, build `schema.json` + validator, `sleeper.js`, `espn.js`, `scoringMap.js`, `worker/espn-proxy.js`, and `build_redraft_data.py` (including `players.json` crosswalk).
  * *Gate:* Syncing a live Sleeper league and a public ESPN league each produces a `LeagueState` that **validates against `schema.json`**, and **every player ID** in `roster`, `ir`, `keepers`, `matchups` and `draft.picks` **resolves in `players`** (DSTs included). No credential appears in `localStorage` after a private ESPN sync.

* **Phase 2 — Core Engine (`#calc`, `#chart`, `#league`)**
  * Implement `vorp.js`, `trade.js`, Trade Calc (Redraft/Keeper toggle + pick-shift math), Trade Chart, and League Page (Weekly / ROS toggle).
  * *Gate:* Unit tests pass for keeper pick-shift math, VORP replacement baselines (including FLEX/SF eligibility splits and 1.5 TEP scoring), and mobile + desktop layout checks.

* **Phase 3 — In-Season Alpha (`#buysell`, `#waivers`)**
  * Port the Role Forecaster into `mispricing.js`, wire the Buy/Sell boards, and build the synced free-agent Waiver Wire with FAAB suggestions.
  * *Gate:* Free-agent filter excludes every rostered (and IR) player in synced Sleeper/ESPN leagues; Buy/Sell scores sort cleanly with zero `NaN` values.

* **Phase 4 — Draft Season (`#preseason`, `#draft`, Auction Inflation)**
  * Build `auction.js` (VORP-to-dollars + Layer 1 & Layer 2 inflation), the Pre-Season Hub, and the Live Draft Board (Snake + Auction). (`ingest_guides.py` was replaced, Dec 19, by the backtested model in `scripts/preseason/`: the guides' rules didn't beat ADP, and the paid guides can't go in a public repo.)
  * *Gate:* Budget conservation passes — `sum(BaseValues)` over the top `N = numTeams × totalRosterSpots` players equals `sum(teams[].auctionBudget)` within $1, and no more than `N` players have positive VORP. Keeper inflation math verified on mock keeper rosters (including uneven per-team budgets). Live polling updates remaining cash and inflation without a page reload, processing only picks it hasn't seen (§2).

---

**Kickoff:** Create the new GitHub repo, copy the base files from `dynasty-trade-calc` (old repo untouched), save this file as `CLAUDE.md` and the example as `assets/js/state/leagueState.example.json`, then: *"Read `CLAUDE.md` and execute Phase 1."*
