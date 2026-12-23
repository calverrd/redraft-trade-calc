// Version stamps (scripts/stamp_versions.mjs): node tests/site/check_stamps.mjs
// 1. The repo's stamps are current. 2. On a copy: a change to one engine file changes the stamps of everything that
// imports it, up to index.html, and nothing else; a second run changes nothing.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); };
const run = (dir, ...a) => { try { return { code: 0, out: execFileSync('node', [path.join(dir, 'scripts/stamp_versions.mjs'), ...a], { encoding: 'utf8' }) }; } catch (e) { return { code: e.status, out: String(e.stdout) }; } };
ok(run(ROOT, '--check').code === 0, 'repo stamps are up to date');

const T = fs.mkdtempSync(path.join(os.tmpdir(), 'stamps-'));
for (const p of ['assets', 'scripts', 'index.html', 'stats.html', 'report.html']) fs.cpSync(path.join(ROOT, p), path.join(T, p), { recursive: true });
const read = f => fs.readFileSync(path.join(T, f), 'utf8');
const before = { app: read('assets/js/app.js'), idx: read('index.html'), pre: read('assets/js/views/preseason.js'), auc: read('assets/js/engines/auction.js'), stats: read('stats.html') };
fs.appendFileSync(path.join(T, 'assets/js/engines/preseason.js'), '\n// changed\n');
ok(run(T, '--check').code === 1, 'a changed file makes --check fail');
run(T);
ok(read('assets/js/views/preseason.js') !== before.pre, 'the view that imports the changed engine gets a new stamp');
ok(read('assets/js/app.js') !== before.app && read('index.html') !== before.idx, 'so do app.js and index.html, up the chain');
ok(read('assets/js/engines/auction.js') === before.auc && read('stats.html') === before.stats, 'files that don\'t import it keep theirs');
ok(run(T, '--check').code === 0 && /0 file/.test(run(T).out), 'a second run changes nothing');
ok(/\.\/assets\/js\/app\.js\?v=[0-9a-f]{8}"/.test(read('index.html')) && /glass\.css\?v=[0-9a-f]{8}'/.test(read('assets/js/newlook.js')), 'page scripts and the glass sheet are stamped');
fs.writeFileSync(path.join(T, 'assets/js/app.js'), read('assets/js/app.js').replace(/\?v=[0-9a-f]{8}/, '?v=0'));
ok(run(T, '--check').code === 1 && (run(T), !/\?v=0'/.test(read('assets/js/app.js'))) && run(T, '--check').code === 0, 'a hand-typed stamp is caught and replaced');
fs.rmSync(T, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
