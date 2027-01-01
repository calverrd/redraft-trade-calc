# Change report: Keepers tab (the keeper prototype, ported)

Status: built and committed locally Dec 19, 2026; **not pushed** (waiting for the Gemini pass and the owner's OK).
Asked for by the owner with screenshots of `legacy/keeper.html` (Keeper board, Keeper crunch, Rental sellers, pick
ownership).

## What was built

| File | What it does |
| --- | --- |
| `assets/js/engines/keeper.js` | The prototype's engine, ported: cost clock (`baseClock`, `costSeq`), pick values from the pool left after keepers (`pickCurve`), keeper selection with same-round collisions (`selectKeepers`), the three-pass settle (`solve`), crunch and rental lists. Adapted to LeagueState; auction keeper leagues priced in dollars (price + $5 a year; the prototype was snake-only). |
| `assets/js/views/keepers.js` | New Keepers tab: the four screens, lock checkboxes (saved per league on the device), a "Clear locks" button (new), league rules (saved per league; defaults = the prototype's, i.e. the owner's league). |
| `assets/js/adapters/sleeper.js` | `keeperHistory` (keeper leagues): rostered players' draft round, price, times kept (this draft and the one before, through `previous_league_id`) and resets (waiver / free-agent adds after the draft, from transactions). |
| `assets/js/adapters/espn.js` | `keeperHistory` from this season's draft only (ESPN's league read has no earlier drafts or transactions); the page says so. |
| `assets/js/state/schema.json`, `CLAUDE.md` | Optional `keeperHistory` block; schema rule and the new tab recorded. |
| `scripts/build_redraft_data.py` | Also caches FantasyCalc **dynasty** values (6 formats, same caching and terms) under `dynasty` in `values_redraft.json`; a failed format keeps its previous rows and never blocks the redraft values. |
| `tests/engines/check_keepers.mjs` | 45 checks, incl. **parity with the prototype itself**: its ENGINE block is read out of `legacy/keeper.html` and run on the same league; same keepers, same surplus for every player, same keeper rounds (collisions included), at 1 and 3 keepers per team. |

## Values and hand-set numbers (all the prototype's)
Next year = 0.6 x FantasyCalc redraft + 0.4 x dynasty (since Dec 31 in superflex leagues only: `keeper-calc.md`, point 10); the year after = 0.35 / 0.65 (judgement there, not fitted).
Keeper score = Yr+1 surplus + 0.5 x Yr+2 surplus. Rules default to the prototype's: max 2 years, cost one round
earlier than drafted but never later than Rd 9, waiver adds count as Rd 10, Round 1 draftees can't be kept (rule B),
a drop / re-add resets to the waiver cost. Pick value at each slot = the average of the 5 pool players around it.
Projected next-draft order: worst record first, ties by fewer points for. Auction (new): $5 a year (the spec's
example), value per dollar = the draftable pool's next-year value / every team's budget.

## Checks
- `check_keepers.mjs` 45/45; Phase 1 139 (keeper history: 9 new), Phase 2 90, Phase 3 52, browser 150 (Keepers tab:
  10 boards, no team over K, the traded pick in the grid, ticking locks in and recalculates, clearing locks, phone
  width), syntax.
- Break tests: cost clock off by one round (7 fails), keeper limit off (11), collision check removed (1, after a test
  was added for it: the first version of the hand-built league accepted either outcome).
- Live gate: keeper checks on keeper leagues (scores are numbers, no team over K, next season's picks add up); dry
  run passes.

## Gemini review (Dec 19, 2026): confirmed with fixes, all fixed

| Finding | Fix | Test (fails on the old code) |
| --- | --- | --- |
| After the league renews for next season, resets were skipped (transactions read only from the current league) | Transactions come from the latest completed draft's own league (all 18 weeks when that's last season's) | Phase 1: a renewed league finds last season's reset |
| Typed rule values weren't clamped (K 0 fell back to 3 while the box said 0; a negative $ increase) | Clamped in the engine (every path) and in the inputs; the K box shows the K in use | `check_keepers.mjs` (K 0, $-50, Rd 99, junk) |
| Auction keeper leagues showed a snake pick grid | Hidden for auction leagues | browser: the ESPN auction league has dollar costs and no grid |

## Known limits
- ESPN: years already kept count from this season only; drops / re-adds unknown.
- The prototype's per-player cost overrides and its trade-value "modes" (in-season / deadline / offseason weights)
  aren't ported; the Trade Calc keeps its own keeper surplus (one year, market value) for now. Using this engine's
  keeper score there is the natural next step.
- TE-premium FantasyCalc files (the prototype's te+ / te++) aren't cached; TEP leagues use the plain format.

## Dec 19 (later): the owner's league rules

The owner described both keeper leagues: a Sleeper snake league (3 keepers; one round earlier each year kept; never
later than a 9th; waiver adds cost a 9th; Round 1 draftees can't be kept; two seasons max) and an ESPN auction league
($200; 2 keepers; price + $5 a year; waiver adds cost $15, RBs $20; two seasons max). Keeper counts already come from
each league's settings (3 and 2, live check), and the snake rules were already the defaults (a waiver add counts as
drafted in round 10, so he costs a 9th).

| Change | Where | Test (fails on the old code) |
| --- | --- | --- |
| Auction waiver adds (and dropped / re-added players) cost `waiverDollars` $15 to keep, an RB `waiverDollarsRB` $20, then + $5 a year (was the minimum bid + $5). Both are new rules in the Keepers tab's editor, clamped $1-200 | `engines/keeper.js` `DEFAULT_RULES`, `dollarSeq` (gets the player's position), `views/keepers.js` | Keepers: $15 / $20 sequences, reset = waiver price, no price set = the old rule, clamps, and on the board an undrafted RB $20 / others $15 (board test: 1 fail without the position) |
| The Trade Calc's keeper surplus used its own simpler rule (undrafted = the last round, no 9th-round cap, 1st-rounders keepable, auction undrafted = $6, no years limit). It now uses the Keepers tab's league rules with the calc's own step setting: waiver adds a 9th / $15 / RB $20, never later than a 9th, Round 1 draftees and players kept twice have no keeper value | `engines/trade.js` `keeperCost`, `keeperSurplus` | Phase 2: 1st-rounder not keepable, undrafted = a 9th, late picks capped at a 9th, no surplus when not keepable (1 fail), auction $15 / $20, kept twice not keepable |

Checked: the live check on the real Sleeper keeper league passes locally (3 per team, crunch 6, rental sellers 5). The
ESPN league can't be reached from this workspace (ESPN isn't on its allowed list), so the auction league is checked by
the live gate on GitHub after the push.

### Gemini review of the league rules (Dec 19): confirmed with fixes, all fixed

| Finding | Fix | Test (fails on the old code) |
| --- | --- | --- |
| The Trade Calc still said "costs a 1st" for players who can't be kept, and its settings text still described the old undrafted rule | Badge: "keeper: can't be kept" (`keeperBadge` in `engines/trade.js`); settings text from the league rules ("never later than a 9th; undrafted: a 9th" / "undrafted: $15, an RB $20"), with the right article ("an 8th") | Phase 2: badge text |
| The Trade Calc ignored rules edited on the Keepers tab | `cleanRules` (the Keepers tab's clamping, now shared, `engines/keeper.js`) on the league's saved rules (`savedKeeperRules` in `views/keepers.js`); passed to `keeperSurplus` / `itemValue` as `rules`; the calc's price-increase setting starts from the league's | Phase 2: a league waiver price reaches `keeperCost` and `keeperSurplus` (1 fail); browser: a saved "latest round = 8" shows in the Trade Calc |
| `keeperCost` reported a dropped and re-added player as drafted | Returns the waiver / reset result | Phase 2: reset player = $15, drafted false (1 fail) |

(Dec 31: the $15 and $20 are the least any keeper can cost, not a waiver add's price only, and ESPN's season before is read too: `keeper-calc.md`, 7 and 8.)
