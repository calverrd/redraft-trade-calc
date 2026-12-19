# Change report: Weekly Report tab, and the Glass look in Claude orange

Status: built locally Dec 19, 2026; **not pushed** (waiting for the Gemini pass and the owner's OK).
Asked for by the owner: carry over the dynasty site's Weekly Report ("mostly usage based things"); then "Give everything
the same glass effect ui that the dynasty website has", with Claude's orange in place of the dynasty site's blue "so I
know which site I'm looking at".

## Weekly Report

| File | What it does |
| --- | --- |
| `report.html` | The dynasty `report.html`, copied. Changes: paths (`assets/css`, `assets/js`), noindex tag, orange in place of blue, the Streamers section points to this site's Waivers tab (the dynasty `streamers.json` isn't built here, so its loader is a no-op), the page title is hidden inside the tab's frame, "Tap a name to find him on the Trade Chart". |
| `assets/js/views/weekly.js` | New Weekly tab: the page in a frame; answers its "ready" with the synced league's owners in the dynasty hub's `dtc-league` format (so YOU / FA / team names and All / My roster / Free agents work), sizes the frame from its height messages, and opens `#chart` searched for a tapped name. Messages only from this site's origin and this frame. |
| `scripts/report/build_report.py` | Copied. Changes: the rookie odds file is optional (dynasty-only); editions carry no `graded.value` (the dynasty trade-value grades). |
| `scripts/report/write_column.py` | Copied (the automatic column; rule-based, no AI). Changes: `V` (trade-value grades) always empty, so every "for a dynasty trade" line drops out; the newest-game caution no longer quotes six-week trade values; a player running hot is **SELL-LEAN** here (dynasty: HOLD, which rested on his dynasty value still rising); a new self-check refuses the column if dynasty wording appears (dynasty, KTC, trade value, rookie hit odds, six months). |
| `scripts/build_redraft_data.py` | Also writes `data/depth.json` (Sleeper injury list, the report reads it to keep long-term injuries off its lists) and `data/depth-chart.json` (Sleeper depth order with gsis ids, the column reads it), from the Sleeper player list it already downloads. |
| `.github/workflows/build-data.yml` | Daily: builds the edition, then the column (only when an edition was written; continue-on-error), commits `data/reports`, `depth.json`, `depth-chart.json`. |
| `data/reports/` | This week's edition (Week 16, what Week 15 changed) and its column, built locally from this season's nflverse data. |

What the column says this week: Meyers BUY, Stevenson WATCH (newest game fell off), Kyren Williams DOWNGRADE, Denzel
Boston WATCH (under half his snaps), Smith-Njigba SELL-LEAN (25.9 PPG on a 17.2-point workload).

Known limits: the "next five weeks" top-24 odds are the dynasty model's horizon; with two fantasy weeks left they
overshoot the season. The Stats page isn't ported yet (next).

## Glass look, Claude orange

| File | What it does |
| --- | --- |
| `assets/css/glass.css` | New, rebuilt from the dynasty `glass.css` for this site's markup: frosted sticky header with the tab bar (clear at the top, frosted once scrolled), glass segmented toggles, tinted page background, system font, opaque content cards with 18px corners, pill tabs. Solid under "reduce transparency" / "more contrast" or without backdrop blur. |
| `assets/js/newlook.js` | Glass always on (`?glass=0` turns it off for the visit); marks pages inside a frame (`in-frame`). |
| `assets/js/views/dom.js` + `app.js`, `calc.js`, `chart.js`, `leagueDash.js`, `league.js` | `ACC`: the selected tab, selected toggles and the Sync button in orange. |
| `assets/css/newlook.css`, `report.html` | Their blue accents swapped for orange. |

Hand-set values: the glass numbers are the dynasty file's (the prototype the owner reviewed Dec 12). Orange: `#D97757`
(Claude's brand orange) for rings and the tint; filled buttons `#B85636` so white text passes WCAG AA (4.75:1; white on
`#D97757` is 3.1:1), hover `#A04628`; dark-mode orange text `#E08A6A` (8:1). Background tint orange 7% / amber 5%.
All documented in `glass.css`.

## Also
- Live check: the K/DST count line now says "from Schedule Edge" when it is (label only).
- `CLAUDE.md`: the Weekly tab row, the tab list, the look.

## Checks
- New `tests/report/test_report_redraft.py` (8): dynasty-wording check finds and passes the right text, the column
  stops on it, `V` forced empty, no `graded.value`, hot = SELL-LEAN, rookie file optional. In `checks.yml`.
- Browser (`check_shell.mjs`) 174 (was 154): Weekly tab renders at both widths, gets the league's owners, knows it's
  embedded, a tapped name opens the Trade Chart searched for him; glass on, selected tab orange, one orange tab, header
  frosted once scrolled, `?glass=0` off.
- Phase 1 142 (depth / injury files: 2 new), Phase 2 90, Phase 3 52, Keepers 47, projection tests, syntax.
- Break tests: glass off + Weekly messages dropped (10 fails); the dynasty-wording stop removed (1); hot back to HOLD (1).
- Screenshots at 1280 and 390 with real Tailwind (League, Trade Calc, Trade Chart scrolled, Weekly, Keepers).

## Gemini review (Dec 19, 2026): confirmed with fixes, all fixed

| Finding | Fix | Test (fails on the old code) |
| --- | --- | --- |
| A riser whose teammate came back still got "too few to say what it does to trade value", which the new dynasty-wording check refuses, so no column that week | The sentence now ends "Plan on a smaller share while both play." Also: `dynasty()` (rookie odds lines) returns nothing here, so a rookie block in an edition can't stop the column either | `test_report_redraft.py` runs the column end to end on a saved edition with the top riser's newest game set to a returning teammate, a fall-off, and both, plus one with rookie odds: each writes a column with no dynasty wording (old sentence: 2 fails; rookie lines on: 1) |
| `depth.json` and `depth-chart.json` were written before the Sleeper list's sanity checks, so a cut-short list could replace them | Both are written after the checks, next to `players.json` | Phase 1: a cut-short Sleeper list fails the run and leaves `players.json` and both depth files unchanged (old order: 1 fail) |
| Four dark-mode tints were still the dynasty blue `rgba(96,165,250,…)` | Now `rgba(224,138,106,…)` (`#E08A6A`) | `test_report_redraft.py` scans `report.html`, `newlook.css` and `glass.css` for the dynasty blues (hex and rgb): on the old files 1 and 5 found |

Gemini's "couldn't check" items: `build_report.py` does write `wrote=true` to `GITHUB_OUTPUT` (line 310; now a test, with the
workflow's `id: report` / `if:` pairing); the other dynasty lines in `write_column.py` are all behind `if V` (always empty)
or in `dynasty()` (off); team names reach the report page only through `esc(t.n)` (lines 309 and 422). Checks now:
report tests 23, Phase 1 144, browser 174, the rest unchanged.
