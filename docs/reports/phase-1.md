# Phase 1 change report: foundation, adapters and LeagueState

Status: built and checked on made-up data. **The live half of the gate hasn't run yet.** It needs the network
(GitHub Actions) and a public ESPN league ID. Not pushed.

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
| `worker/espn-proxy.js` | Cloudflare Worker: one ESPN league read with the caller's cookies. No logging, storage or cache. Origin-locked. |
| `scripts/build_redraft_data.py` | Builds `data/players.json` (Sleeper + DynastyProcess + FantasyCalc ids) and `data/values_redraft.json` (6 FantasyCalc redraft formats). Standard library only. |
| `tests/state/check_phase1.mjs` | 99 offline checks (below). |
| `tests/site/check_shell.mjs` | 54 browser checks at 1280 and 390 wide. |
| `tests/state/check_live.mjs` | The gate on real leagues (Actions). |
| `.github/workflows/` | `checks.yml` (every push), `phase1-gate.yml` (by hand, league IDs typed in at run time), `build-data.yml` (by hand; commits the two data files). |
| `package.json` | Test-only packages: Ajv, Playwright 1.63.0. The site itself has no build step. |

Changed: `assets/js/newlook.js` storage keys `dtc_*` -> `rtc_*` (both sites would share one origin's localStorage).
`CLAUDE.md` schema rules: four additions (below). `SOURCES.md` updated.

## Gate status

| Gate item | Made-up data | Live |
|---|---|---|
| Sleeper league validates against `schema.json` | PASS (built-in validator and Ajv agree) | not run |
| ESPN league validates against `schema.json` | PASS | not run |
| Every player id resolves in `players` (DSTs included) | PASS, both platforms | not run |
| No credential in localStorage after a private ESPN sync | PASS (adapter with a stubbed Worker; browser test checks local + session storage) | needs the Worker deployed |

The gate checks can fail: three deliberate breakages (raw ESPN owner ids stored, non-fantasy ids kept, the credential
guard removed) were each caught by the tests, and 12 negative controls (bad enum, string record, extra key, missing
draft, unresolved roster id, missing defense, and others) are caught by both validators.

## Decisions beyond the spec (now written into CLAUDE.md's schema rules)

1. **ESPN players with no Sleeper match** are kept as `espn:<id>` (`ids.sleeper: null`) and counted in warnings,
   rather than dropped or failing the sync.
2. **ESPN member ids are hashed.** Found in review: an ESPN member id is the same GUID as that member's `SWID`
   cookie, so storing `ownerIds` raw would have put the user's SWID in localStorage and failed the gate.
3. **Partial flex slot names** `RB_WR_FLEX`, `WR_TE_FLEX`; engines must read `eligible`.
4. **Non-fantasy positions** (IDP, punters) are left out with a warning. The live gate fails if a fantasy-position
   player is ever left out.

Also: keepers come from the draft's keeper picks (that's where the cost is). A Sleeper keeper league whose keepers are
chosen but not yet placed in the draft shows a warning and lists no keepers.

## Not yet confirmed against a real league (the live gate checks or prints each)

These come from community API clients, not official docs; nothing here could reach Sleeper, ESPN or FantasyCalc.

- ESPN field names and slot / position / stat id codes (from the open-source espn-api client).
- ESPN team-defense id rule (`-(16000 + proTeamId)`) and the pro team table. Checked on every sync against each
  defense's own `proTeamId`; a mismatch fails the live gate.
- Whether ESPN allows a browser to call it directly (CORS). If not, public leagues also go through the Worker, which
  then has to be deployed before any ESPN league works on the site.
- Sleeper `waiver_type` codes (0 rolling, 1 reverse standings, 2 FAAB). The live gate prints the raw code.
- FantasyCalc redraft response fields (`maybeAdp`, `player.id`) and list size vs the 150-row floor.
- Size of `players.json` with retired players kept (printed by the build).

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

## Known limits

- The site can't sync anything until `data/players.json` exists: run **Build data** once after pushing.
- `assets/js/state/leagueState.example.json` is documentation (it has `"a | b"` placeholders) and doesn't validate.
- ESPN kicker and defense scoring rules aren't mapped yet (reported as unmapped); Phase 2 needs them for VORP.
- `legacy/keeper.html` stays as reference until Phase 2's Keeper mode replaces it.

## To finish the gate

1. Push (needs the owner's OK).
2. Actions -> **Build data** -> Run (commits `data/players.json`, `data/values_redraft.json`).
3. Actions -> **Phase 1 gate** -> Run with a Sleeper league ID and a public ESPN league ID.
4. Private ESPN, live: deploy `worker/espn-proxy.js` to Cloudflare, put its URL in `assets/js/config.js`.
