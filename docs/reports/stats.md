# Change report: Stats tab (the dynasty Stats tab, ported), and the bottom tab bar

Status: built locally Dec 19, 2026; **not pushed** (waiting for the Gemini pass and the owner's OK).
Asked for by the owner: carry over the dynasty site's Stats page. Owner's choices (Dec 19): all four sub-tabs (Players,
Usage Chart, Schedule Edge, Projections); this season's stats only.

## How it was ported
The dynasty Stats tab isn't a page of its own: it is about 2,000 lines inside the dynasty hub (`index.html`) that use
about 50 of the hub's names (its player list, owners, league, values, player card, schedule and depth loaders). So:

| File | What it does |
| --- | --- |
| `stats.html` | New page. The dynasty Stats markup, its CSS and its code, copied by line range from dynasty `index.html` (commit e9be521; each block is headed with its source lines, the head comment lists them all), plus a **shim** (marked `(redraft-trade-calc)`) that stands in for the hub: league, teams, owners and values come in a message from this site's Stats tab; injury tags read `data/depth.json`; a tapped player opens this site's Trade Chart searched for him (there is no player card here); hub panes that aren't on this page are no-ops. Same start-up as the hub (`wireStats`, `renderStats`). |
| `assets/js/views/stats.js` | New Stats tab: the page in a frame. On the page's "ready" it sends `leaguePack(state, table)`: the league's scoring, starting slots (D/ST as Sleeper's `DEF`), playoff start and field, teams (yours marked), and every valued or rostered player (Sleeper id, name, position, team, the Trade Chart's blended value, owner). Messages only from this site's origin and this frame. |
| `scripts/build_redraft_data.py` | `depth.json`, `depth-chart.json` and new `data/sleeper-names.json` now in the dynasty formats (ported from dynasty `scripts/update-ktc.mjs`: `buildDepth`, `buildDepthChart`, `buildNames`), still written only after the Sleeper list's checks. `depth.json` keeps the `inj` the Weekly Report reads, now QB-TE and IR / PUP / NFI / Sus / Out / Doubtful only, as on the dynasty site (Questionable left out). |
| `.github/workflows/build-data.yml` | Daily: copies this season's stats file and index to `data/stats/`; builds `data/proj.json` (`scripts/proj/build_proj.py`, already in the repo from the seed) and `data/lines.json` (`build_lines.py`), keeping yesterday's on a failure; commits them and `sleeper-names.json`. |
| `data/stats/`, `data/proj.json`, `data/lines.json` | Built locally from this season's nflverse data (the projections without Sleeper, which this session can't reach; the daily run uses it). |
| `data/streamers.json` | Removed: a stale dynasty seed nothing reads (the Weekly Report's streamers point to Waivers). |

## Changes to the copied code (all in `stats.html`, applied by the assembly step and visible in the file)
- Colours: the dynasty blue (selected buttons, "you" tags, links, hex accents) to Claude orange.
- Players table: the Value column is the Trade Chart's blended redraft value; the KTC vs FantasyCalc **Split** column and
  the **+ Calc** button are left out (one value source here; no add-to-trade from this page). Phone cards' Market set:
  Value, G, PPG, Pts.
- Usage Chart: the "Dynasty value vs opportunity" view is left out (no dynasty values or ages here).
- Wording: the dynasty buy / sell sentences in three tooltips, a "trade values beat similar players" clause, and
  references to dynasty-only pages (How it works, Scout, Matchups) are cut.
- Not changed: the models and numbers (Role Forecast, xFP, Schedule Edge FPA / PAE, D/ST and K projections, the
  Sleeper-blend weights); live calls the browser makes to Sleeper (state, schedule, projections), as on the dynasty site.

Known limits: "Tap for the player card" texts now open the Trade Chart, which lists valued players only (a deep backup
finds nothing there). The Usage Chart's "Breakout profile" filter needs a dynasty file (`player-context.json`) that isn't
built here, so it finds nobody. `depth.json` / `depth-chart.json` in the repo are still the old format until the next
daily run, so until then RB depth on Schedule Edge falls back to usage order.

## Bottom tab bar (second commit)
Owner, Dec 19: "Let's make tabs along the bottom so it's more organized", with a screenshot of the dynasty site's phone
bar. `index.html` has a floating bar of four sections (My League, Trades, Weekly, More; plain styles in `index.html`,
frosted glass in `glass.css`, the open section a white pill with orange text). `app.js` `GROUPS`: Trades = Trade Calc,
Trade Chart, Keepers, Buy & Sell; Weekly = Weekly, Stats, Waivers; More = Draft, Pre-Season. The header row shows only
the open section's tabs (none for My League, which has one); each section's bar link goes back to the tab last opened in
it this visit (sessionStorage), else its first. Same on phones and desktop; the page keeps room at the bottom for it.

## Checks
- New `tests/site/check_stats_page.mjs` (24): the league pack (every team, one is yours, the league's scoring, D/ST as
  DEF, every rostered and IR player, owners match, Trade Chart value, no NaN, playoff start, nothing without a league);
  the page's script compiles, **no undefined or doubly declared name** (ESLint `no-undef` / `no-redeclare`; ESLint added
  as a dev dependency for this), no dynasty blue, none of the cut dynasty wording, source lines recorded, league taken
  only from this site's Stats tab. In `checks.yml`.
- Browser (`check_shell.mjs`) 210 (was 174). Bottom bar: 4 sections; on Stats the Weekly section is open and the header
  shows Weekly / Stats / Waivers; Trades shows its four; League shows no row; Trades returns to the tab last opened in it;
  the bar is inside the screen, frosted, the open section orange (break test: 8 fails). Stats: Stats tab at both widths, league scoring and teams reach the page, players
  table / phone cards drawn, each sub-tab draws with its button orange, no page errors, a tapped player opens the Trade
  Chart searched for him.
- Phase 1 146 (depth.json RB order, sleeper-names.json, depth-chart.json columns), report tests 23, the rest unchanged.
- Break tests: a hub name removed from the shim (ESLint check fails); no league message + no chart jump + an error thrown
  in the Usage Chart (12 browser fails).
- Screenshots at 1280 and 390 with real Tailwind, all four sub-tabs.

## Gemini review (Dec 19, 2026): confirmed with fixes, all fixed

| Finding | Fix | Test (fails on the old code) |
| --- | --- | --- |
| On phones `newlook.css`'s 60px bottom padding (`html.nl body`) beat `index.html`'s 86px, so the bar covered the page's last ~16px | `html.nl body, body` in `index.html` (later sheet, same weight, wins) | Browser: at the end of the page the footer clears the bar (old: 832 vs 824 at 390 px) |
| `startSlots` listed each slot once and kept this site's names (SF, RB_WR_FLEX, WR_TE_FLEX) | One entry per starter, in Sleeper's names (SUPER_FLEX, WRRB_FLEX, REC_FLEX, DEF), as the hub's `roster_positions` | Stats page tests: one entry per starter; a superflex / partial-flex league comes out `QB,RB,RB,SUPER_FLEX,WRRB_FLEX,REC_FLEX,DEF` (2 fails) |
| The Stats tab never sent the light / dark theme the page listens for | Sent with the league, as the Weekly tab does | Browser: the page turns dark with the site (2 fails) |
| A failed `build_proj.py` stopped `build_lines.py` in the same step | Each runs regardless; the step still fails if either did | Stats page tests read the step (1 fail) |
| "; redraft-trade-calc" in the Value column's tooltip | Removed | Stats page tests: no such note inside a page string (1 fail) |

Found on the real league (Sleeper reachable again here from Dec 19, owner's setting): the Players table's "not counted"
note listed every K and D/ST scoring key. The dynasty hub passes only the offensive keys as `sc` (`statsScoringOf`) and
splits D/ST and K keys with its own patterns; the shim now does exactly that. Test: the shim's split on a made-up league
(offense / D/ST / K) and no "not counted" keys (2 fails on the old shim). Checked in the browser on the real Sleeper
keeper league at 1280 and 390 px: league scoring with nothing left out, 10 of your players tagged, all four sub-tabs
drawn, no page errors. With Sleeper reachable, `depth.json`, `depth-chart.json` and `sleeper-names.json` (new formats)
and `proj.json` (Week 15, 424 of 487 players blended with Sleeper) are now built from live data. Sleeper's current week
is 15, so the "a week behind" note in the earlier report was wrong.

Gemini's "couldn't check": the copied code reads `P[i].age` only in the Usage Chart's dynasty-value view, which is cut;
`T[k].div` only in the hub's playoff code, not copied; `p.pick` is never set here, so it is always false as for a player;
`uvCtxEnsure` turns a missing `player-context.json` into an empty list (no endless "Loading draft rounds"). Checks now:
Stats page 30, browser 214.
