// Pre-Season tab in a browser: node tests/site/check_preseason_page.mjs
// Without a league (default 12-team lineup) and with a synced keeper league (one of its 2026 keepers swapped for a
// real board player, so "kept" and "Hide kept players" can be checked). Both widths; no page errors.
import fs from 'node:fs'; import http from 'node:http'; import path from 'node:path';
import { chromium } from 'playwright';
import * as F from '../state/fixtures.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), f = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/`;
let pass = 0; const fails = [];
const ok = (c, n, x = '') => { if (c) pass++; else fails.push(`${n}${x ? ` (${x})` : ''}`); };
const TW_STUB = "window.tailwind = {}; (function () { var s = document.createElement('style'); s.textContent = '.overflow-x-auto{overflow-x:auto}.hidden{display:none}@media (min-width:640px){.sm\\\\:table-cell{display:table-cell}}'; document.head.appendChild(s); })();";
const B26 = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/preseason/2026.json'), 'utf8'));
const IDX = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/preseason/index.json'), 'utf8'));
const first = IDX.boards.find(b => b.status === 'ready' && b.players > 0).season;
const sleeper = F.sleeperBodies();

const browser = await chromium.launch();
for (const width of [1280, 390]) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  const errors = [];
  let fakeHistory = null;
  await ctx.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.hostname === '127.0.0.1' && fakeHistory && u.pathname.endsWith(`/data/preseason/history/${first}.json`)) return route.fulfill({ contentType: 'application/json', body: JSON.stringify(fakeHistory) });
    if (u.hostname === '127.0.0.1') return route.continue();
    if (u.hostname === 'cdn.tailwindcss.com') return route.fulfill({ contentType: 'text/javascript', body: TW_STUB });
    if (u.hostname === 'api.sleeper.app') { const p = u.pathname.replace(/^\/v1/, ''); return sleeper[p] !== undefined ? route.fulfill({ contentType: 'application/json', body: JSON.stringify(sleeper[p]) }) : route.fulfill({ status: 404, body: '' }); }
    return route.abort();
  });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  const rows = () => page.locator('tr[data-player]').count();

  // ---- no league: the default lineup ----
  await page.goto(`${BASE}#preseason`);
  await page.waitForSelector('[data-board]');
  ok(await page.getAttribute(`[data-season="${first}"]`, 'aria-pressed') === 'true', `${width}: opens on the newest board (${first})`);
  ok(await rows() > 100 && await rows() <= 250, `${width}: overall board, up to 250 rows`, String(await rows()));
  ok(await page.locator('[data-tier-row]').count() >= 3, `${width}: tiers shown`);
  ok(await page.locator('[data-changes-empty]').count() === 1, `${width}: changes tracker: says tracking started, before a week of snapshots`);
  ok((await page.textContent('[data-fp-note]') || '').includes('June'), `${width}: before FantasyPros' draft ranks, the board says Avoids use the main nudge`);
  // a week-old snapshot (served in place of the real one): one player gone, one new, one moved up 10 picks
  {
    const cur = (await (await page.request.get(`${BASE}data/preseason/${first}.json`)).json()).players;
    const old = cur.slice(1).map(x => ({ ...x })); old[5].adp += 10; old.push({ id: 'gone1', name: 'Old Player', pos: 'WR', team: 'NYJ', adp: 99 });
    fakeHistory = [{ date: '2000-01-01', p: Object.fromEntries(old.map(x => [x.id, [x.adp, x.team || '', x.name, x.pos]])) }];
    await page.reload(); await page.waitForSelector('[data-changes]');
    const txt = await page.textContent('[data-changes]');
    ok(txt.includes('Changes since 2000-01-01') && (await page.textContent('[data-changes-group="added"]')).includes(cur[0].name), `${width}: changes tracker: a player new on the board`);
    ok((await page.textContent('[data-changes-group="removed"]')).includes('Old Player'), `${width}: changes tracker: a player off the board`);
    ok((await page.textContent('[data-changes-group="risers"]')).includes(cur[6].name), `${width}: changes tracker: a riser`);
    fakeHistory = null;
  }
  await page.click('[data-season="2026"]'); await page.waitForSelector('[data-lookback]');
  for (const [k, badge] of [['target', 'target'], ['avoid', 'avoid'], ['dart', 'dart']]) {
    await page.click(`[data-list="${k}"]`);
    const b = await page.$$eval('tr[data-player]', trs => trs.map(t => t.querySelector('[data-list-badge]')?.dataset.listBadge || ''));
    ok(b.length > 0 && b.every(x => x === badge), `${width}: ${k} list shows only ${k}s`, `${b.length} ${b.slice(0, 3)}`);
    ok((await page.textContent('[data-list-note]')).length > 40, `${width}: ${k} list explains its backtest`);
    if (k === 'avoid') {
      ok(await page.locator('[data-avoid-reasons]').count() > 0 && (await page.textContent('[data-list-note]')).includes('FantasyPros'), `${width}: look-back avoids: the expert reasons and the FantasyPros note`);
      const rounds = await page.$$eval('tr[data-player]', trs => trs.map(t => parseFloat(t.querySelector('td:nth-child(4)').textContent)));
      ok(rounds.some(a => a <= 60), `${width}: look-back avoids include early-round players`, rounds.slice(0, 5).join());
    }
  }
  { const n = Number((await page.textContent('[data-list="dart"]')).match(/\((\d+)\)/)[1]); const N = Number((await page.textContent('#view')).match(/(\d+)-team/)?.[1] || 12);
    ok(n === Math.round(N * 1.25) && await page.locator('tr[data-player]').count() === n, `${width}: ${n} dart throws in a ${N}-team league`, String(await page.locator('tr[data-player]').count())); }
  await page.click('[data-list="all"]');
  ok(/Targets, rounds 1-5 \(\d+\): [+-]\d.*rounds 6-10 \(\d+\): [+-]\d.*Avoids \(\d+\): [+-]\d.*Dart throws \(\d+\): [+-]\d/.test(await page.textContent("[data-lists-lookback]")), `${width}: look-back grades the lists`, await page.textContent("[data-lists-lookback]"));
  ok((await page.textContent('#view')).includes('default; sync a league') || (await page.textContent('#view')).includes('What this board said'), `${width}: 2026 look-back explains itself`);
  ok(await page.locator('[data-resid]').count() > 100, `${width}: look-back shows each player's result vs. price`);
  ok(/moved up half a round or more \(\d+\): [+-]\d/.test(await page.textContent('[data-lookback]')), `${width}: how the nudge did`);
  await page.click('[data-view="RB"]');
  const pos = await page.$$eval('tr[data-player]', trs => trs.map(t => t.querySelector('td:nth-child(3) span.text-xs')?.textContent || ''));
  ok(pos.length > 30 && pos.every(p => p.startsWith('RB')), `${width}: RB view lists only RBs`, pos.slice(0, 3).join());
  const nudges = await page.$$eval('[data-nudge]', ns => ns.map(n => Number(n.dataset.nudge)));
  ok(nudges.every(n => Math.abs(n) <= 12), `${width}: no nudge over a round (12 picks)`);
  await page.click('[data-view="K"]');
  ok(await page.locator('[data-list-box]').isHidden(), `${width}: no draft lists on the kicker view`);
  ok(await page.locator('[data-board="K"] tbody tr').count() >= 10 && (await page.textContent('[data-board="K"]')).length > 0, `${width}: kickers by ADP`);
  await page.click('[data-view="Overall"]');
  await page.check('[data-late]');
  const adps = await page.$$eval('tr[data-player] td:nth-child(4)', tds => tds.map(t => parseFloat(t.textContent)));
  ok(adps.length > 0 && adps.every(a => a > 120), `${width}: late rounds only = ADP after pick 120`, String(Math.min(...adps)));
  await page.uncheck('[data-late]');
  await page.fill('input[type=search]', 'gibbs');
  ok(await rows() === 1, `${width}: search finds one player`);
  await page.fill('input[type=search]', '');
  await page.click('[data-pbr] summary');
  ok(await page.locator('[data-pbr] tbody tr').count() === 15, `${width}: position by round, 15 rounds`);
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${width}: no sideways page scroll`);

  // ---- a synced keeper league: one of its 2026 keepers swapped for a real board player ----
  await page.goto(`${BASE}#league`); await page.fill('#f-league', F.SLEEPER_LEAGUE); await page.click('form button[type=submit]');
  await page.waitForSelector('#view h3:text-is("League synced")');
  const real = B26.players.find(p => p.adp > 15 && p.adp < 40);
  const kick = B26.kdst.find(p => p.pos === 'K');
  await page.evaluate(([real, kick]) => {
    const s = JSON.parse(localStorage.getItem('rtc_league_state')); const st = s.state || s;
    const ks = st.draft.picks.filter(p => p.isKeeper);
    ks[0].playerId = real.id; st.players[real.id] = { name: real.name, pos: real.pos, nflTeam: real.team, ids: { sleeper: real.id, espn: null, fantasycalc: null, gsis: null } };
    // a second keeper: a kicker (not on the QB-TE board) counts in the summary too
    const k2 = ks[1] || { ...ks[0], pickNo: 9999 }; if (!ks[1]) st.draft.picks.push(k2);
    k2.playerId = kick.id; k2.isKeeper = true; st.players[kick.id] = { name: kick.name, pos: 'K', nflTeam: kick.team, ids: { sleeper: kick.id, espn: null, fantasycalc: null, gsis: null } };
    for (const p of st.draft.picks.filter(p => p.isKeeper && p !== ks[0] && p !== k2)) p.isKeeper = false;
    localStorage.setItem('rtc_league_state', JSON.stringify(s));
  }, [real, kick]);
  await page.goto(`${BASE}#preseason`); await page.waitForSelector('[data-board]');
  ok(await page.locator('[data-changes-empty]').count() === 1, `${width}: changes tracker: says tracking started, before a week of snapshots`);
  ok((await page.textContent('[data-fp-note]') || '').includes('June'), `${width}: before FantasyPros' draft ranks, the board says Avoids use the main nudge`);
  // a week-old snapshot (served in place of the real one): one player gone, one new, one moved up 10 picks
  {
    const cur = (await (await page.request.get(`${BASE}data/preseason/${first}.json`)).json()).players;
    const old = cur.slice(1).map(x => ({ ...x })); old[5].adp += 10; old.push({ id: 'gone1', name: 'Old Player', pos: 'WR', team: 'NYJ', adp: 99 });
    fakeHistory = [{ date: '2000-01-01', p: Object.fromEntries(old.map(x => [x.id, [x.adp, x.team || '', x.name, x.pos]])) }];
    await page.reload(); await page.waitForSelector('[data-changes]');
    const txt = await page.textContent('[data-changes]');
    ok(txt.includes('Changes since 2000-01-01') && (await page.textContent('[data-changes-group="added"]')).includes(cur[0].name), `${width}: changes tracker: a player new on the board`);
    ok((await page.textContent('[data-changes-group="removed"]')).includes('Old Player'), `${width}: changes tracker: a player off the board`);
    ok((await page.textContent('[data-changes-group="risers"]')).includes(cur[6].name), `${width}: changes tracker: a riser`);
    fakeHistory = null;
  }
  await page.click('[data-season="2026"]'); await page.waitForSelector('[data-lookback]');
  for (const [k, badge] of [['target', 'target'], ['avoid', 'avoid'], ['dart', 'dart']]) {
    await page.click(`[data-list="${k}"]`);
    const b = await page.$$eval('tr[data-player]', trs => trs.map(t => t.querySelector('[data-list-badge]')?.dataset.listBadge || ''));
    ok(b.length > 0 && b.every(x => x === badge), `${width}: ${k} list shows only ${k}s`, `${b.length} ${b.slice(0, 3)}`);
    ok((await page.textContent('[data-list-note]')).length > 40, `${width}: ${k} list explains its backtest`);
    if (k === 'avoid') {
      ok(await page.locator('[data-avoid-reasons]').count() > 0 && (await page.textContent('[data-list-note]')).includes('FantasyPros'), `${width}: look-back avoids: the expert reasons and the FantasyPros note`);
      const rounds = await page.$$eval('tr[data-player]', trs => trs.map(t => parseFloat(t.querySelector('td:nth-child(4)').textContent)));
      ok(rounds.some(a => a <= 60), `${width}: look-back avoids include early-round players`, rounds.slice(0, 5).join());
    }
  }
  { const n = Number((await page.textContent('[data-list="dart"]')).match(/\((\d+)\)/)[1]); const N = Number((await page.textContent('#view')).match(/(\d+)-team/)?.[1] || 12);
    ok(n === Math.round(N * 1.25) && await page.locator('tr[data-player]').count() === n, `${width}: ${n} dart throws in a ${N}-team league`, String(await page.locator('tr[data-player]').count())); }
  await page.click('[data-list="all"]');
  ok(/Targets, rounds 1-5 \(\d+\): [+-]\d.*rounds 6-10 \(\d+\): [+-]\d.*Avoids \(\d+\): [+-]\d.*Dart throws \(\d+\): [+-]\d/.test(await page.textContent("[data-lists-lookback]")), `${width}: look-back grades the lists`, await page.textContent("[data-lists-lookback]"));
  ok((await page.textContent('#view')).includes('10-team'), `${width}: the league's own lineup (10-team)`);
  ok(await page.locator(`tr[data-player="${real.id}"] [data-kept]`).count() === 1, `${width}: the league's keeper marked kept`);
  const summ = await page.textContent('[data-kept-summary]');
  const parts = [...summ.split(':')[1].matchAll(/(\d+) /g)].map(m => Number(m[1]));
  ok(/^2 kept off the board/.test(summ) && parts.reduce((a, b) => a + b, 0) === 2 && /1 K\b/.test(summ), `${width}: kept count before Round 1 adds up, kicker included`, summ);
  await page.check('[data-hide-kept]');
  ok(await page.locator(`tr[data-player="${real.id}"]`).count() === 0, `${width}: hide kept players`);
  ok(errors.length === 0, `${width}: no page errors`, errors.slice(0, 3).join(' | '));
  await ctx.close();
}
await browser.close(); server.close();
console.log(`\n${pass} passed, ${fails.length} failed`);
for (const f of fails) console.log('FAIL:', f);
process.exit(fails.length ? 1 : 0);
