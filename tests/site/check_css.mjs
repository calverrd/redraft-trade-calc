// The built Tailwind stylesheet (assets/css/tailwind.css): node tests/site/check_css.mjs
// 1. It's current: a fresh build from tailwind.config.cjs matches the committed file (a class added to a view without
//    rebuilding fails here). 2. It has what the pages rely on: dark mode by class, small-screen variants, the site's
//    orange (arbitrary values). 3. No page loads Tailwind's Play CDN any more.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); };
const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tw-')), 'tailwind.css');
execFileSync(path.join(ROOT, 'node_modules/.bin/tailwindcss'), ['-c', 'tailwind.config.cjs', '-i', 'assets/css/src/tailwind.src.css', '-o', out, '--minify'], { cwd: ROOT, stdio: 'pipe' });
const built = fs.readFileSync(out, 'utf8'), committed = fs.readFileSync(path.join(ROOT, 'assets/css/tailwind.css'), 'utf8');
ok(built === committed, 'assets/css/tailwind.css is up to date (run: npm run build:css)');
ok(committed.includes(".dark\\:bg-slate-900:is(.dark *)"), 'dark mode by class (dark:bg-slate-900)');
ok(/@media \(min-width:640px\)\{.*\.sm\\:table-cell/.test(committed), 'small-screen variants (sm:table-cell)');
ok(committed.includes('.bg-\\[\\#B85636\\]'), "the site's orange (bg-[#B85636])");
for (const page of ['index.html', 'stats.html']) {
  const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
  ok(!html.includes('cdn.tailwindcss.com') && /assets\/css\/tailwind\.css\?v=[0-9a-f]{8}/.test(html), `${page}: built stylesheet, no Play CDN`);
}
fs.rmSync(path.dirname(out), { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
