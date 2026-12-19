# Phase 1 change report: foundation, adapters and LeagueState

Status: pushed Dec 18, 2026. Offline gate passes. **Live gate passes on a Sleeper league and a public ESPN league.**
Status: **confirmed** (Gemini, Dec 19, 2026). Still open: the private-ESPN part on a real league, which needs the Worker deployed.

Reviewed by Claude in place of Gemini (Gemini was out of usage); a Gemini pass can still be run on this report.

## What was built

| File | What it does |
|---|---|
| `index.html`, `assets/js/app.js` | Single-page shell: 7 tabs routed by `#hash`. League tab works; the other six say which phase builds them. FantasyCalc attribution in the footer. New look styles. |
| `assets/js/views/league.js` (+ `dom.js`, `placeholder.js`) | Sync form: Sleeper or ESPN, league ID, season (ESPN), private-league cookie fields. Validates and saves the state, shows a summary, warnings and any failed check. A stale saved Sleeper league re-syncs on load. |
| `assets/js/state/schema.json` | JSON Schema (draft-07) for the locked LeagueState shape. Strict: no extra keys anywhere. |
| `assets/js/state/leagueState.js` | Built-in validator, `unresolvedIds`, `save`/`load` (schemaVersion check, 6-hour staleness), and a guard that refuses to store any credential-looking key. |
| `assets/js/adapters/sleeper.js` | Sleeper -> LeagueState, plus `pollSleeperDraft` (only picks after `lastPickSeen`). |
| `assets/js/adapters/espn.js`, `scoringMap.js` | ESPN -> LeagueState (direct for public leagues, Worker for private), ESPN stat ids -> Sleeper scoring keys. |
| `assets/js/adapters/players.js` | Reads `data/players.json`; ESPN id -> Sleeper id; ESPN team-defense ids -> team abbreviations. |
| `worker/espn-proxy.js` | Cloudflare Worker: one ESPN league read with the caller's cookies. No logging, storage or cache. Origin-locked, and refuses everything if the origin setting is missing. |
| `scripts/build_redraft_data.py` | Builds `data/players.json` (Sleeper + DynastyProcess + FantasyCalc ids) and `data/values_redraft.json` (6 FantasyCalc redraft formats). Standard library only. |
| `tests/state/check_phase1.mjs` | 116 offline checks (below). |
| `tests/site/check_shell.mjs` | 58 browser checks at 1280 and 390 wide. |
| `tests/state/check_live.mjs` | The gate on real leagues (Actions). |
| `.github/workflows/` | `checks.yml` (every push), `phase1-gate.yml` (by hand, league IDs typed in at run time), `build-data.yml` (by hand; commits the two data files). |
| `package.json` | Test-only packages: Ajv, Playwright 1.63.0. The site itself has no build step. |

Changed: `assets/js/newlook.js` storage keys `dtc_*` -> `rtc_*` (both sites would share one origin's localStorage).
`CLAUDE.md` schema rules: four additions (below). `SOURCES.md` updated.

## Gate status

| Gate item | Made-up data | Live |
|---|---|---|
| Sleeper league validates against `schema.json` | PASS (built-in validator and Ajv agree) | PASS (owner's keeper league) |
| ESPN league validates against `schema.json` | PASS | PASS (public 12-team auction keeper league) |
| Every player id resolves in `players` (DSTs included) | PASS, both platforms | PASS, both (20 ESPN defenses mapped to the right teams) |
| No credential in localStorage after a private ESPN sync | PASS (adapter with a stubbed Worker; browser test checks local + session storage) | needs the Worker deployed |

The gate checks can fail: three deliberate breakages (raw ESPN owner ids stored, non-fantasy ids kept, the credential
guard removed) were each caught by the tests, and 12 negative controls (bad enum, string record, extra key, missing
draft, unresolved roster id, missing defense, and others) are caught by both validators.

### Live run (Actions, Dec 18, 2026, owner's 10-team Sleeper keeper league, week 15)

220 players, 148 matchup rows, 150 draft picks, 29 traded picks, 25 keepers with round costs (3 allowed per team),
FAAB budget 100, slots QB 1 / RB 2 / WR 2 / TE 1 / FLEX 3. No warnings. Sleeper's raw `waiver_type` was 2 and the
league uses FAAB, which confirms that code. The league starts no K or DST, so team defenses weren't exercised live;
an ESPN league or a Sleeper league with a DST slot covers that.

### Live run, ESPN (public 12-team auction keeper league, week 15)

First run **failed** one check: 2 draft picks left out (players drafted, later dropped, with no ESPN id in
`players.json`), plus 1 rostered player kept as `espn:<id>`. All three were 2025 rookies:
- a two-way CB/WR: Sleeper lists his position as defensive, so the builder skipped him. Fix: the builder now falls
  back to Sleeper's `fantasy_positions` (a pure CB is still left out).
- two rookie kickers: Sleeper leaves their ESPN id blank and DynastyProcess hasn't linked them to Sleeper yet. Fix:
  a DynastyProcess row with no Sleeper id is matched by name + position, only when exactly one row matches.
After rebuilding (4,392 players, 3,459 with ESPN ids), the rerun passed: 235 players, 0 kept as `espn:<id>`, 180
draft picks, 21 keepers with auction costs, FAAB 200, all 20 rostered defenses mapped to their teams. Remaining
warning: 17 ESPN scoring rules not mapped (kicker and defense rules), as planned for Phase 2.

Risk to watch: the name match could pair the wrong two players when names collide. After Gemini's review it runs
only when the match is unique on both sides (one unlinked DynastyProcess row and one unlinked Sleeper player with
that name and position, Sleeper's list includes retired players) and the ESPN id isn't already on another Sleeper
player. The builder also warns if any ESPN id ends up on two players. Tests cover each case.

### Data build (Actions)

`players.json`, first build: 4,268 players (WR 1,790, RB 937, TE 843, QB 474, K 192, DST 32), 3,332 with ESPN ids,
247 KB. After the rookie fix above: 4,392 players, 3,459 with ESPN ids.
`values_redraft.json`: 190 valued players in each of the 6 formats, QB/RB/WR/TE only (no K/DST, as expected), every
one found in `players.json`. FantasyCalc sends `maybeAdp`, but it is empty for every player in December; the builder
now prints a note while that's true. Phase 4 needs ADP filled in (draft season).

## Decisions beyond the spec (now written into CLAUDE.md's schema rules)

1. **ESPN players with no Sleeper match** are kept as `espn:<id>` (`ids.sleeper: null`) and counted in warnings,
   rather than dropped or failing the sync.
2. **ESPN member ids are hashed.** Found in review: an ESPN member id is the same GUID as that member's `SWID`
   cookie, so storing `ownerIds` raw would have put the user's SWID in localStorage and failed the gate.
3. **Partial flex slot names** `RB_WR_FLEX`, `WR_TE_FLEX`; engines must read `eligible`.
4. **Non-fantasy positions** (IDP, punters) are left out with a warning, from rosters, IR, matchups, draft picks and
   keepers. Each adapter also returns the left-out ids marked `non_fantasy` (the position is known) or `unknown`. The
   live gate fails on any left-out player it can't confirm as non-fantasy; for Sleeper, whose rosters carry no
   positions, it looks each unknown id up in Sleeper's player list. (Before Gemini's review, the gate skipped this
   check for any league with an IDP slot.)

Also: keepers come from the draft's keeper picks (that's where the cost is). A Sleeper keeper league whose keepers are
chosen but not yet placed in the draft shows a warning and lists no keepers.

## Not yet confirmed against a real league (the live gate checks or prints each)

These come from community API clients, not official docs; nothing here could reach Sleeper, ESPN or FantasyCalc.

- ESPN field names and slot / position / stat id codes (from the open-source espn-api client).
- ~~ESPN team-defense id rule and pro team table~~: confirmed live (20 defenses, no mismatch).
- ~~Whether ESPN allows a browser to call it directly (CORS)~~: yes. The owner synced the public ESPN league on the
  live site (Dec 18, 2026) without the proxy being asked for, so public leagues don't need the Worker.
- ~~FantasyCalc redraft response fields and list size~~: confirmed (190 rows, above the 150 floor; field names logged).
- ~~Size of `players.json`~~: 247 KB.
- ~~Sleeper `waiver_type` 2 = FAAB~~: confirmed live. Codes 0 and 1 still unconfirmed.

## Hand-set numbers (CLAUDE.md section 0)

| Number | Where | Source |
|---|---|---|
| 6 h stale-after | `leagueState.js` | Convenience setting, not a model number (stated in the code) |
| 3,000 min players | `build_redraft_data.py` | Dynasty site's filtered list had 3,404 on Dec 18, 2026 |
| 150 min FantasyCalc rows | `build_redraft_data.py` | Below the dynasty site's 200 floor; to re-check after the first live run |
| numTeams=12 values | `build_redraft_data.py` | Dynasty site's NUMBERS.md N75; to re-check for redraft in Phase 2 |
| $200 auction / $1 min bid defaults | adapters | Platform defaults, used only when the league sets none |
| Playoff byes rule | `sleeper.js` | Derived (bracket fills to a power of two); Phase 2 should read the real bracket |
| 1 s between FantasyCalc calls | `build_redraft_data.py` | Courtesy pause |

## Review findings fixed before this report

- ESPN owner GUIDs would have leaked the SWID (above).
- A failed `players.json` or `schema.json` load was cached, so Sync couldn't recover without a reload. Now retried;
  browser test covers it.
- Two test bugs (a wrong starter count; a wait that matched "No league synced" in the header).

## Gemini review (Dec 19, 2026): confirmed with fixes, all fixed

**Gemini's confirmation pass (Dec 19, 2026): all five fixes confirmed, no new problems. Phase 1 is confirmed.** The live gate was rerun after the fixes and passed on both leagues.

| Finding | Fix | Test (fails on the old code) |
| --- | --- | --- |
| Worker allowed every origin if `ALLOWED_ORIGIN` was unset | Fails closed: no setting, or no/wrong `Origin`, is refused | 2 Worker checks |
| A kept IDP stayed in `teams[].keepers` after being left out of the picks, so the gate would fail | Keepers filtered with roster, IR and matchups | 2 Sleeper checks |
| Live gate skipped the left-out check for any IDP league | Left-out ids carry a reason; unknown ones fail (Sleeper's are looked up) | 3 adapter checks; `check_live.mjs` |
| Name match could give one ESPN id to a retired player and a same-name rookie | Unique on both sides, ESPN id not already used; duplicate warning | 3 builder checks |
| Stale counts in this report | Updated | |

Gemini also noted what it couldn't check: the private-ESPN sync (Worker not deployed), the old repo's history (not in
the bundle; it was cloned read-only and never pushed to), and a live ESPN league with a TE premium (none of the
owner's leagues has one; `scoringMap.js` is checked on test data only).

## Known limits

- The site can't sync anything until `data/players.json` exists: run **Build data** once after pushing.
- `assets/js/state/leagueState.example.json` is documentation (it has `"a | b"` placeholders) and doesn't validate.
- ESPN kicker and defense scoring rules aren't mapped yet (reported as unmapped); Phase 2 needs them for VORP.
- `legacy/keeper.html` stays as reference until Phase 2's Keeper mode replaces it.

## To finish the gate

1. ~~Push~~, ~~Build data~~, ~~Phase 1 gate on a Sleeper league and a public ESPN league~~: done.
2. Private ESPN, live: deploy `worker/espn-proxy.js` to Cloudflare, put its URL in `assets/js/config.js`, then sync a
   private league on the site and check that nothing of the cookies is in the browser's storage.
