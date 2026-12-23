// Cache busting for GitHub Pages (Dec 19, owner: updates didn't show until a hard refresh).
// Pages serves every file with a 10-minute cache and no build step, so a browser can run new HTML with old modules.
// This script gives each local .js / .css reference a ?v=<hash> of the file it points to, where the hash covers that
// file's own stamped content, so a change anywhere down an import chain changes every stamp above it.
//   node scripts/stamp_versions.mjs           rewrite the stamps
//   node scripts/stamp_versions.mjs --check   exit 1 if any stamp is stale (run in checks.yml)
// References stamped: quoted './x.js' / '../x.css' / './x.html' (the Weekly and Stats frames) paths in assets/js/**/*.js and the site's HTML pages. A path is
// resolved from the file it's in, else from the site root (newlook.js links ./assets/css/glass.css for the page).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const PAGES = ['index.html', 'stats.html', 'report.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f));
const REF = /(['"])(\.{1,2}\/[^'"?\s]+\.(?:js|css|html))(\?v=\w*)?\1/g;   // any stamp, so a hand-typed ?v=0 is replaced too (Dec 22: it used to be skipped, by --check as well)
const HASH_LEN = 8;   // 32 bits: enough to tell versions of one file apart

const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
const sources = [...walk(path.join(ROOT, 'assets/js')).filter(f => f.endsWith('.js')), ...PAGES];

function target(from, ref) {
  for (const base of [path.dirname(from), ROOT]) {
    const f = path.resolve(base, ref);
    if (f.startsWith(ROOT) && fs.existsSync(f)) return f;
  }
  return null;
}

const done = new Map(), busy = new Set();
function stamped(file) {           // the file's text with every reference stamped
  if (done.has(file)) return done.get(file);
  if (busy.has(file)) throw new Error(`import cycle through ${path.relative(ROOT, file)}`);
  busy.add(file);
  const src = fs.readFileSync(file, 'utf8');
  const out = /\.(js|html)$/.test(file) ? src.replace(REF, (m, q, ref) => {
    const t = target(file, ref);
    return t ? `${q}${ref}?v=${hashOf(t)}${q}` : m;
  }) : src;
  busy.delete(file); done.set(file, out);
  return out;
}
function hashOf(file) { return crypto.createHash('sha1').update(stamped(file)).digest('hex').slice(0, HASH_LEN); }

const check = process.argv.includes('--check');
const stale = [];
for (const f of sources) {
  const now = fs.readFileSync(f, 'utf8'), want = stamped(f);
  if (now === want) continue;
  stale.push(path.relative(ROOT, f));
  if (!check) fs.writeFileSync(f, want);
}
if (check && stale.length) { console.log(`Stale version stamps in ${stale.length} file(s): ${stale.join(', ')}\nRun: node scripts/stamp_versions.mjs`); process.exit(1); }
console.log(check ? 'Version stamps: up to date' : `Version stamps: ${stale.length} file(s) updated`);
