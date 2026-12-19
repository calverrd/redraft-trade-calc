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
