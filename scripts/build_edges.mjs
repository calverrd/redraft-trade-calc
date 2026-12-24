// Writes data/edges.json: how much each game left helps or hurts a team's QBs, RBs, WRs and TEs, in full-PPR points for the whole position group (0 = an
// average matchup that week). Usage: node scripts/build_edges.mjs [OUT]   (after data/stats/, data/lines.json and data/projections_ros.json are built)
//
// The numbers are the Stats page's Schedule Edge: this runs stats.html's own seEdges(), so there is one copy of the formula. engines/vorp.js gives each player
// his share of his group's number in the weeks after next. Tested on 2022-2025, two to four weeks out, on the rest-of-season numbers the site had then (23,181
// player-weeks at 5+ points a game): squared error -0.38 [-0.55, -0.21], 3 of 4 seasons; easiest fifth minus hardest fifth: said 1.7 points, did 1.7.
// Writes nothing and exits 0 when it can't be worked out yet (Week 1, a missing file): the site then shows later weeks without the matchup.
import fs from 'node:fs'; import path from 'node:path'; import vm from 'node:vm';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..'), out = process.argv[2] || path.join(ROOT, 'data/edges.json');
const rd = f => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8')); } catch { return null; } };
const stop = why => { console.log(`edges: ${why}, nothing written`); process.exit(0); };

const ros = rd('data/projections_ros.json'), lines = rd('data/lines.json'); if (!ros || !lines) stop('no projections or lines file');
const S = ros.season; if (!rd(`data/stats/${S}.json`) || !rd(`data/stats/${S - 1}.json`)) stop("this season's or last season's stats aren't here");
const html = fs.readFileSync(path.join(ROOT, 'stats.html'), 'utf8'), js = html.slice(html.indexOf('<script>\n') + 9, html.lastIndexOf('</script>'));
const doc = { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, documentElement: { classList: { contains: () => false, toggle() {}, add() {} }, style: {} }, body: { classList: { toggle() {} } } };
const box = { document: doc, location: { origin: 'http://x', search: '' }, localStorage: { getItem: () => null, setItem() {} }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} }, console: { log() {}, warn() {}, error() {} }, setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
  // the page's own loader unpacks the season files; everything it asks for is read from the repo, nothing from the network
  fetch: u => { const d = /^https?:/.test(String(u)) ? null : rd(String(u).split('?')[0].replace(/^\.\//, '')); return Promise.resolve(d ? { ok: true, json: async () => d } : { ok: false, status: 404, json: () => Promise.reject(new Error('404')) }); }, __lines: lines };
box.window = Object.assign(box, { innerWidth: 1280, addEventListener() {}, postMessage() {} }); box.window.parent = box.window;
const ctx = vm.createContext(box); vm.runInContext(js, ctx, { timeout: 20000 });
const t = ros.asofWeek + 1;   // the first week not finished
const R = JSON.parse(await vm.runInContext(`(async () => { LINES.data = __lines; await statsLoad(${S}); await statsLoad(${S - 1}); const o = {}; for (const p of ['QB', 'RB', 'WR', 'TE']) { const x = STATS.files[${S}] && seEdges(STATS.files[${S}], STATS_STD_SC, p, ${t}); o[p] = x && x.by; } return JSON.stringify(o); })()`, ctx));
if (!Object.values(R).every(Boolean)) stop('Schedule Edge has nothing to go on yet');
const e = {}; let n = 0;
for (const [pos, by] of Object.entries(R)) for (const [k, x] of Object.entries(by)) { const [tm, w] = k.split('|'); if (Number(w) < t || !Number.isFinite(x.e)) continue; ((e[pos] ||= {})[tm] ||= {})[w] = Math.round(x.e * 100) / 100; n++; }
const left = lines.g.filter(g => g[0] >= t).length * 2 * 4;
if (n < left * 0.95) { console.error(`edges: only ${n} of ${left} games rated`); process.exit(1); }
const top = Math.max(...Object.values(e).flatMap(x => Object.values(x)).flatMap(x => Object.values(x)).map(Math.abs)); if (!(top < 25)) { console.error(`edges: a ${top} point matchup`); process.exit(1); }
fs.writeFileSync(out + '.tmp', JSON.stringify({ built: new Date().toISOString(), season: ros.season, from: t, note: "Schedule Edge (stats.html seEdges): full-PPR points for a team's whole position group, against that week's average matchup", e })); fs.renameSync(out + '.tmp', out);
console.log(`${out}: ${ros.season} from Week ${t}, ${n} team-games, largest ${top.toFixed(1)}`);
