# Version stamps for browser caching (Dec 19)

**Problem (owner):** after the Pre-Season push, the new Targets / Avoids / Dart throws switch didn't show until the
app was closed and reopened. GitHub Pages serves every file with a 10-minute cache and the site has no build step, so a
browser could run new HTML with old modules, or keep old ones on a home-screen copy.

**Fix:** `scripts/stamp_versions.mjs` gives every local `.js` / `.css` / `.html` reference a `?v=<8 hex>` stamp: the
SHA-1 of the target file *after* its own references are stamped, so a change anywhere down an import chain changes each
stamp above it (engine -> view -> `app.js` -> `index.html`), and files that don't depend on it keep theirs.
Covered: imports in `assets/js/**`, `<script src>` / `<link href>` in `index.html`, `stats.html` and `report.html`,
the Glass sheet that `newlook.js` links, and the Weekly / Stats frames (`./report.html`, `./stats.html`).
`--check` exits 1 on a stale stamp; it runs in `checks.yml`, and CLAUDE.md §0 says to stamp before committing.

**Hand-set:** 8 hex characters (32 bits), plenty to tell one file's versions apart.

**Limit:** the HTML page itself is still cached up to 10 minutes by Pages (nothing can stamp the address you type);
after that, every module it loads is the new one. An import cycle stops the script with an error (none today).

**Tests:** `tests/site/check_stamps.mjs` (7): repo stamps current; on a copy, a changed engine fails `--check`,
re-stamps the view, `app.js` and `index.html` and nothing unrelated, a second run is a no-op, page scripts and the
Glass sheet are stamped. All other suites pass with the stamped files (shell 218, Pre-Season page 86, draft 37,
stats 30, engines unchanged).

## Built Tailwind stylesheet (Dec 19, owner + Gemini)

Tailwind's Play CDN (a script that builds the styles in the browser on every visit; meant for development) is replaced
by `assets/css/tailwind.css`, built ahead of time with Tailwind v3 (`npm run build:css`; config `tailwind.config.cjs`:
`darkMode: 'class'` as before, content = `index.html`, `stats.html`, `assets/js/**/*.js`). 28 KB, about 6 KB gzipped,
version-stamped like the other sheets. It sits at the end of `<head>`, where the CDN put its styles, so the cascade is
unchanged. `legacy/keeper.html` (the old prototype) still uses the CDN.

The browser checks now run against the real styles (their hand-written CDN stand-ins are gone): shell 242, Pre-Season
86+12, draft 37, stats 30 all pass. `tests/site/check_css.mjs` (6, in `checks.yml`): a fresh build matches the committed
file (a new class in a view without a rebuild fails CI), dark mode by class, `sm:` variants and the site's orange are
there, and neither page loads the CDN.

## Shared controls (Dec 19, light)

`views/dom.js` now has `segGroup` / `segBtn` (segmented buttons), `teamSelect` (team picker, always `max-w-full` so a
long team name can't push a phone sideways) and `POS_TEXT` (position text colours). Used by the Cheat Sheet (buttons,
both pickers), the League page and Waivers (team picker, which gain the phone guard), and Pre-Season (colours). Other
tabs adopt them when next touched; tables stay per tab (each has its own mechanics). All suites pass unchanged.
