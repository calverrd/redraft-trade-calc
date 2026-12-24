# Sources

Seed files copied from `calverrd/dynasty-trade-calc` at commit `e9be521` (main, Dec 18, 2026). That repo was only read, never changed.

## Copied

| Here | From | Changed on copy |
|---|---|---|
| `assets/css/newlook.css`, `assets/css/glass.css` | repo root | One comment: a first name replaced with "owner" (§0 no-personal-info rule) |
| `assets/js/newlook.js` | repo root | Glass stylesheet path now `./assets/css/glass.css` |
| `scripts/ui/gen_newlook.py` | `scripts/ui/` | Writes to `assets/css/newlook.css`. It builds rules from the `*.html` pages in the repo root, so don't run it until the new `index.html` exists (with no pages it writes an empty stylesheet) |
| `scripts/proj/` | `scripts/proj/` | None. Weekly projections, Streamers (QB/TE/K/DST), K/DST log, ranges |
| `tests/proj/` | `tests/proj/` | Dropped 3 tests that need dynasty-only lab code (`test_forecast_wind`, `test_audit_dec18`, `test_jan_graders`) |
| `tests/site/check_syntax.mjs`, `tests/site/fixture.mjs` | `tests/site/` | None |
| `data/proj.json`, `data/streamers.json` | `data/` | None (starting data; refreshed by the builders once Phase 1 wires a workflow) |
| `legacy/keeper.html` | repo root | Default league ID blanked. Reference only: not served, its stylesheet links point at the old root paths. Delete once `#calc` Keeper mode replaces it |
| `.gitignore` | repo root | None |

## Checked on copy

- `tests/proj/test_fetch_fp_ecr.py`, `test_fetch_props.py`, `test_props_implied.py`, `test_ranges.py`, `test_weather.py`: pass.
- `tests/proj/check_asof_leakage.py` and `check_props_match.py` are data checks, not unit tests: they need downloaded nflverse files passed as arguments (as the old repo's workflows did), so they don't run bare.
- `tests/site/check_syntax.mjs legacy`: both inline scripts in `keeper.html` compile.
- All JSON files parse. No personal names, emails or real league IDs in the tree.

## Not copied (extract from the old repo at `e9be521` when the phase needs it)

| What | Where in the old repo | Phase |
|---|---|---|
| Sleeper API helpers, league sync | inline in `index.html` | 1 |
| Shared player card | inline in `index.html` | 2 |
| Role Forecast weights (`UTIL_W`, `UTIL_W2`) and scoring | inline in `index.html` (~line 11243); method in `METHODS.md` §3 | 3 |
| Role Forecast's documented numbers | `NUMBERS.md` | 3 |
| Site checks (`check_site.mjs` and the rest) | `tests/site/` | 1–2, rewritten for the new tabs |
| GitHub Actions workflows | `.github/workflows/` | 1 (left out so nothing runs on a schedule before it's wanted; scheduled runs on a private repo use Actions minutes) |

## Changed in Phase 1

- `newlook.js` storage keys renamed `dtc_*` -> `rtc_*`. Both sites would be served from the same origin (calverrd.github.io), where they share one `localStorage`, so the old names would have made the two sites share look and Glass settings. Its global objects keep their old names (`window.dtcLook`, `window.dtcGlass`); nothing here calls them yet.

## Updated Dec 22, 2026 (docs/reports/weekly-models.md)

From the dynasty repo's branch `models-dec22`: `stats.html`'s Stats block, `scripts/build_stats.py` (merged), `scripts/proj/build_proj.py`, `build_lines.py`, `kdst_log.py`, `README.md`, `mix.py`, `mix_model.json` (new),
`data/stats/2025.json`, and `tests/proj/test_mix.py`, `test_role_priors.py`, `test_kdst.py`, `test_dec22_fixes.py` with their fixtures. A model change there has to be made here too.

## Added Dec 23, 2026 (docs/reports/weather.md)

From the dynasty repo's main at 6c05060: the Weather tab and the weather in Proj in `stats.html`; `scripts/proj/wx.py`, `build_venues.py`, `build_proj.py`, `kdst_log.py`, `weather.py`, `data/weather-effect.json`, `data/venues.json` (untouched); `tests/proj/test_wx.py` (two
tests less), `test_venues.py`, `tests/site/fixtures/venues-2026.json`, `wx_classes.json`. Forecasts: [Open-Meteo.com](https://open-meteo.com/) (free, no key, CC BY 4.0; credited on the tab).

## Notes

- GitHub Pages on a free plan needs a public repo. Before going public, re-run the personal-info scan above.
