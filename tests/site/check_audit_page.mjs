// What the Dec 23 audits found on the pages, each in a browser on made-up data: node tests/site/check_audit_page.mjs [site folder]
// (the folder is this repo unless one is given, so the same checks can be run on an older copy to see them fail). Every check opens its own page and
// stands alone: one that breaks doesn't stop the rest. Outside requests are stubbed. Report: docs/reports/audit-fixes-dec23.md
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import * as F from '../state/fixtures.mjs';
import { rosJson, valuesJson, usageJson, kdstJson } from '../engines/fixtures2.mjs';

const ROOT = path.resolve(process.argv[2] || path.join(path.dirname(new URL(import.meta.url).pathname), '../..'));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css' }, L = F.SLEEPER_LEAGUE;
let DATA = {};
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (u in DATA) { if (DATA[u] == null) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(DATA[u])); }
  const f = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/`;
let pass = 0; const fails = [], ok = (c, n, x = '') => { if (c) pass++; else fails.push(`${n}${x ? ` (${String(x).slice(0, 300)})` : ''}`); };
const browser = await chromium.launch();

const NAME = "Te'Shawn O'Test-Smith", named = () => { const p = F.playersJson(); p.p['1036'][0] = NAME; p.p['1037'][0] = 'T.J. Test'; return p; };   // both on team 3 (ids 1033-1047)
/** The season's files, made up to match the league, and a page on a synced league. `sleeper`: Sleeper's answers by path; `lines`: its live projections. */
async function open({ files = {}, sleeper = F.sleeperBodies(), lines = null, sync = true, width = 1280, clock = false } = {}) {
  DATA = { '/data/players.json': named(), '/data/projections_ros.json': rosJson(), '/data/values_redraft.json': valuesJson(), '/data/usage.json': usageJson(), '/data/kdst.json': kdstJson(), '/data/proj.json': null, '/data/sleeper_week.json': null, '/data/depth.json': null, ...files };
  const ctx = await browser.newContext({ viewport: { width, height: 900 } }), errors = [], page = await ctx.newPage();
  await ctx.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.hostname === '127.0.0.1') return route.continue();
    if (u.hostname === 'api.sleeper.app') { const p = u.pathname.replace(/^\/v1/, ''), b = sleeper[p]; return b !== undefined ? route.fulfill({ contentType: 'application/json', body: JSON.stringify(typeof b === 'function' ? b() : b) }) : route.fulfill({ status: 404, body: '' }); }
    if (u.hostname === 'api.sleeper.com' && lines) return route.fulfill({ contentType: 'application/json', body: JSON.stringify(lines) });
    return route.abort();
  });
  page.on('pageerror', e => errors.push(e.message)); page.setDefaultTimeout(8000);
  if (clock) await page.clock.install();
  if (sync) { await page.goto(`${BASE}#league`); await page.fill('#f-league', L); await page.click('form button[type=submit]'); await page.waitForSelector('#view h3:text-is("League synced")'); }
  return { page, errors, go: async (tab, sel) => { await page.goto(`${BASE}#${tab}`); await page.waitForSelector(sel); }, text: () => page.textContent('#view'), end: () => ctx.close() };
}
/** One check group: whatever breaks inside it is one failure with its name. */
async function check(name, opts, fn) {
  if (process.env.ONLY && !name.includes(process.env.ONLY)) return;   // ONLY="playoff chance": those groups alone
  let s; try { s = await open(opts); await fn(s); ok(!s.errors.length, `${name}: no page errors`, s.errors.join(' | ')); } catch (e) { ok(false, `${name}: finished`, e.message.split('\n')[0]); } finally { await s?.end().catch(() => {}); }
}
const at = f => import(pathToFileURL(path.join(ROOT, 'assets/js/engines', f)));   // the engines of the copy under test
const bodies = (settings = {}, league = {}, o) => { const b = F.sleeperBodies(o), k = `/league/${L}`; b[k] = { ...b[k], ...league, settings: { ...b[k].settings, ...settings } }; return b; };

// ---------- what kind of league it is ----------
await check('redraft league', { sleeper: bodies({ type: 0, max_keepers: 1 }) }, async s => {   // Sleeper sends max_keepers 1 for every plain redraft league
  ok(/redraft/.test(await s.page.textContent('#league-pill')), 'a redraft league with Sleeper\'s own max_keepers 1 is redraft', await s.page.textContent('#league-pill'));
  await s.go('calc', 'section[aria-label="Side A"] select'); ok(await s.page.locator('select[aria-label="Next year\'s picks"]').count() === 0, 'and its Trade Calc has no next-year picks or keeper costs');
});
await check('no playoffs', { sleeper: bodies({ playoff_week_start: 0, playoff_teams: 0 }) }, async s => {
  await s.page.waitForSelector('#league-dash table tbody tr'); const t = await s.page.textContent('#league-dash');
  ok(!/Playoff %|Bye %/.test(t) && /no playoffs/.test(t), 'a league without playoffs: no odds columns, and it says so', t.slice(0, 200));
});
await check('sync warnings', {}, async s => {
  const before = (await s.text()).match(/left out[^.]*\./g) || []; await s.page.reload(); await s.page.waitForSelector('#view h3:text-is("League synced")');
  const after = await s.text(); ok(before.length > 0 && before.every(x => after.includes(x)), 'what a sync left out is still listed after a reload', before.join(' / ').slice(0, 200));
});

// ---------- names as people type them ----------
await check('names', {}, async s => {
  await s.go('chart', '#view table tbody tr td'); const hits = async q => { await s.page.fill('#view input[type=search]', q); return s.page.locator('#view tbody tr:has(td.font-semibold)').count(); };
  for (const q of ['Te’Shawn', 'teshawn otest', "O'Test Smith", 'TJ Test', 'T.J. Test']) ok(await hits(q) === 1, `Trade Chart search finds "${q}"`, String(await hits(q)));
});
await check('Trade Calc names', {}, async s => {
  await s.go('calc', 'section[aria-label="Side A"] select'); const A = 'section[aria-label="Side A"]', type = async t => { await s.page.fill(`${A} input[list]`, t); await s.page.locator(`${A} input[list]`).blur(); await s.page.waitForTimeout(150); }, items = () => s.page.locator(`${A} ul li`).allTextContents();
  await type(NAME); ok((await items()).some(x => x.includes(NAME)), 'a full name typed by hand adds him', (await items()).join());
  await type('tj test'); ok((await items()).some(x => x.includes('T.J. Test')), 'part of a name only one player has adds him', (await items()).join());
  await type('Nobody Atall'); ok(/No player matches/.test(await s.page.textContent(A)), 'a name that matches nobody says so');
  await type('Test WR'); ok(/More than one player/.test(await s.page.textContent(A)), 'a name that matches several says so');
  ok((await items()).every(x => /on Manager3, not /.test(x)), 'and a player who isn\'t the other team\'s is marked', (await items()).join());
});
await check('Trade Calc, long team names on a phone', { width: 390 }, async s => {
  await s.go('calc', 'section[aria-label="Side A"] select');
  await s.page.evaluate(() => { const x = JSON.parse(localStorage.getItem('rtc_league_state')); x.teams.forEach((t, i) => { t.teamName = t.name = t.ownerName = `The Longest Team Name ${i + 1}`; }); localStorage.setItem('rtc_league_state', JSON.stringify(x)); });
  await s.page.reload(); await s.page.waitForSelector('section[aria-label="Side A"] select');
  const A = 'section[aria-label="Side A"]'; await s.page.fill(`${A} input[list]`, NAME); await s.page.locator(`${A} input[list]`).blur(); await s.page.waitForSelector('[data-verdict]');
  const r = await s.page.evaluate(() => { const box = document.querySelector('[data-verdict]').parentElement, ends = [...box.querySelectorAll('span')].find(x => x.textContent === 'even').parentElement;
    const ink = e => { const g = document.createRange(); g.selectNodeContents(e); return [...g.getClientRects()]; }, [a, b, c] = [...ends.children].map(ink), max = q => Math.max(...q.map(x => x.right)), min = q => Math.min(...q.map(x => x.left));
    const rows = [...box.querySelectorAll('.tabular-nums')].map(x => ({ t: x.textContent, lines: new Set(ink(x).map(y => Math.round(y.bottom / 8))).size }));
    return { long: ends.textContent, left: min(b) - max(a), right: min(c) - max(b), rows, wide: document.documentElement.scrollWidth }; });
  ok(/Longest Team Name/.test(r.long) && r.left >= 6 && r.right >= 6, "the bar's three labels don't run into each other", JSON.stringify(r));
  ok(r.rows.length >= 2 && r.rows.every(x => x.lines === 1) && r.wide === 390, 'and every total stays on one line', JSON.stringify(r));
  ok(!r.rows.some(x => { const m = x.t.match(/^([\d,]+) = ([\d,]+)$/); return m && m[1] === m[2]; }), "and a side with no adjustment doesn't say the same number twice", JSON.stringify(r.rows));
});
await check('Trade Calc own player', {}, async s => {
  await s.go('calc', 'section[aria-label="Side A"] select'); const A = 'section[aria-label="Side A"]';
  const team = await s.page.locator(`${A} select[aria-label="Side A team"]`).inputValue(), own = await s.page.evaluate(id => { const x = JSON.parse(localStorage.getItem('rtc_league_state')), t = x.teams.find(y => y.teamId === id); return x.players[t.roster[0]].name; }, team);
  const label = await s.page.evaluate(n => [...document.querySelectorAll('#calc-players option')].map(o => o.value).find(v => v.startsWith(n)), own);
  await s.page.fill(`${A} input[list]`, label); await s.page.locator(`${A} input[list]`).blur(); await s.page.waitForTimeout(150);
  ok(await s.page.locator(`${A} ul li`).count() === 0 && /already on/.test(await s.page.textContent(A)), 'a team can\'t get a player it already has', await s.page.textContent(A));
});

// ---------- the week's projections ----------
{
  const id = '1034', cols = ['rush_yd', 'rec', 'rec_yd'], skill = Object.entries(F.playersJson().p).filter(([, x]) => ['QB', 'RB', 'WR', 'TE'].includes(x[1])), ros = rosJson(), week = ros.asofWeek + 1;
  const live = skill.map(([k, x]) => ({ player_id: k, season: '2026', week, player: { position: x[1] }, stats: k === id ? { rush_yd: 90, rec: 4, rec_yd: 30, pts_ppr: 16, gp: 1 } : { rush_yd: 10, rec: 2, rec_yd: 20, pts_ppr: 5, gp: 1 } }));
  const file = { season: 2026, built: '2026-12-16T09:55:00Z', weeks: { [week]: { cols, p: Object.fromEntries(skill.map(([k]) => [k, k === id ? [30, 1, 10] : [10, 2, 20]])) } } };
  await check('live projections', { files: { '/data/sleeper_week.json': file }, lines: live }, async s => {
    await s.go('cheatsheet', '[data-col="RB"] [data-player]'); await s.page.click('[data-mode="week"]'); await s.page.waitForSelector('select[data-week]');
    const t = await s.page.textContent(`[data-player="${id}"]`); ok(/16\.0/.test(t), 'Cheat Sheet, this week: Sleeper\'s projection as it is now (16.0), not the morning file\'s (5.0)', t);
  });
  await check('live projections down', { files: { '/data/sleeper_week.json': file } }, async s => {
    await s.go('cheatsheet', '[data-col="RB"] [data-player]'); await s.page.click('[data-mode="week"]'); await s.page.waitForSelector('select[data-week]');
    const rows = await s.page.locator('[data-col="RB"] [data-player]').allTextContents(), mine = s.page.locator(`[data-player="${id}"]`); ok(rows.length > 0 && (await mine.count() === 0 || /5\.0/.test(await mine.textContent())), 'Sleeper not answering: the morning file, as before', rows.slice(0, 2).join());
  });
}

// ---------- Buy & Sell, Waivers ----------
await check('Buy & Sell', {}, async s => {
  await s.go('buysell', 'section[aria-label="Sell High"]'); const S = 'section[aria-label="Sell High"]', B = 'section[aria-label="Buy Low"]';
  const all = await s.page.locator(`${S} li:has(details)`).allTextContents(); ok(all.length > 0 && !all.some(x => /free agent/.test(x)), 'Sell High: nobody who\'s a free agent', all.filter(x => /free agent/.test(x)).length);
  const t = await s.page.textContent(S) + await s.page.textContent(B); ok(!/unlucky|inflated|under-producing|over-producing/.test(t), 'flags say what happened, not what to do about it');
  await s.page.selectOption('select[aria-label="Whose players"]', 'fa'); ok((await s.page.locator(`${S} li:has(details)`).allTextContents()).every(x => /free agent/.test(x)), 'unless you ask for them');
});
{
  let who = null; await check('Buy & Sell, first look', {}, async s => { await s.go('buysell', 'section[aria-label="Sell High"] li'); const n = (await s.page.locator('section[aria-label="Sell High"] summary span.font-medium').allTextContents())[0]; who = Object.entries(named().p).find(([, x]) => n.startsWith(`${x[0]} `))?.[0]; });
  await check('Buy & Sell injuries', { files: { '/data/depth.json': { updatedAt: '2026-12-24T12:00:00Z', inj: { [who]: ['IR', 'Knee', ''] }, out: {} } } }, async s => {
    await s.go('buysell', 'section[aria-label="Sell High"]'); const card = s.page.locator('li:has(details)', { hasText: named().p[who][0] }).first(); ok(await card.count() > 0 && /\bIR\b/.test(await card.textContent()), 'an injured player\'s card carries his tag', await card.textContent().catch(() => 'no card'));
  });
}
for (const [last, past] of [[11, true], [99, false]]) await check(`trade deadline ${last}`, { sleeper: bodies({ trade_deadline: last }) }, async s => {   // the league is in Week 15; Sleeper sends 99 for no deadline
  for (const [tab, sel] of [['buysell', 'section[aria-label="Sell High"]'], ['calc', 'section[aria-label="Side A"] select']]) { await s.go(tab, sel); ok(/trade deadline was week 11/.test(await s.text()) === past, `${tab === 'calc' ? 'Trade Calc' : 'Buy & Sell'}: ${past ? 'says that the deadline has passed' : 'no word of a deadline in a league without one'}`); }
});
await check('Waivers stashes', {}, async s => {
  await s.go('waivers', '[data-fa-count]'); const t = s.page.locator('h3:text-is("Role Forecaster stashes") ~ *:has(table) table, h3:text-is("Role Forecaster stashes") + div table').first();
  const v = (await t.locator('tbody tr td:nth-child(2)').allTextContents()).map(x => parseFloat(x)); ok(v.length > 5 && v.every((x, i) => !i || v[i - 1] >= x), 'stashes are in order of their forecast', v.join());
});

// ---------- Keepers ----------
await check('keeper rules', {}, async s => {
  await s.go('keepers', 'section[aria-label="Pick ownership"]'); await s.page.click('summary:text-is("League keeper rules")'); const i = s.page.locator('input[aria-label="Keepers per team"]');
  await i.fill('2'); await i.blur(); await s.page.waitForTimeout(200); ok(await s.page.locator('input[aria-label="Keepers per team"]').isVisible() && await s.page.inputValue('input[aria-label="Keepers per team"]') === '2', 'the rules box stays open when a number in it changes');
  // (Dec 24) the same in the very instant it's opened, before the browser's toggle event: GitHub's run hit that once
  await s.page.click('summary:text-is("League keeper rules")'); await s.page.waitForTimeout(150); const now = await s.page.evaluate(() => { const Q = 'input[aria-label="Keepers per team"]', box = () => document.querySelector(Q).closest('details'), was = box().open; box().querySelector('summary').click(); const i = document.querySelector(Q); i.value = '3'; i.dispatchEvent(new Event('change', { bubbles: true })); return { was, open: box().open, value: document.querySelector(Q).value }; });
  ok(!now.was && now.open && now.value === '3', 'and in the instant it was opened', JSON.stringify(now));
});
await check('one price for a pick', {}, async s => {   // the Trade Calc and the Keepers tab used two different rules for the same pick
  await s.go('calc', 'section[aria-label="Side A"] select[aria-label="Next year\'s picks"]'); const A = 'section[aria-label="Side A"]', sel = s.page.locator(`${A} select[aria-label="Next year's picks"]`); await sel.selectOption(await sel.locator('option').nth(1).getAttribute('value'));
  ok(/as on the Keepers tab/.test(await s.text()), 'the Trade Calc prices next year\'s picks as the Keepers tab does');
});
// (Dec 31, 2026) a keeper league in season: a player counts for the weeks left, and Find a trade has deals with next season's picks
await check('Find a trade, keeper league', {}, async s => {
  await s.page.evaluate(() => { const x = JSON.parse(localStorage.getItem('rtc_league_state')); x.settings.trades = { off: false, lastWeek: null }; localStorage.setItem('rtc_league_state', JSON.stringify(x)); }); await s.page.reload();
  await s.go('calc', '[data-find]'); const A = 'section[aria-label="Side A"]', how = s.page.locator('select[aria-label="Kind of trade"]'), kinds = await how.locator('option').allTextContents(), said = await s.page.locator('[data-share]').textContent(), share = Number(await s.page.getAttribute('[data-share]', 'data-share'));
  const [, left, of, pct] = said.match(/^(\d+) of (\d+) weeks are left, so a player's season counts (\d+)%\. Next season's picks bring a whole one\.$/) || []; ok(share > 0 && share < 1 && Math.abs(left / of - share) < 1e-9 && Number(pct) === Math.round(100 * share), 'a keeper league says how much of the season counts', said);
  ok(await how.isVisible() && kinds.join('|') === 'Players for players|Win now: 2027 picks for a player|Next season: a player for 2027 picks', 'three kinds of trade to look for', kinds.join('|'));
  const run = async kind => { await how.selectOption(kind); await s.page.click('[data-find]'); await s.page.waitForFunction(() => !document.querySelector('[data-find]').disabled); const l = s.page.locator('[data-deal]'), t = (await l.allTextContents()).map(x => x.replace(/\s+/g, ' ')); return { l, t }; };
  for (const [kind, line] of [['buy', /^Give (.+ \+ )?2027 \d+(st|nd|rd|th)( \(.+\))?( \+ 2027 \d+(st|nd|rd|th)( \(.+\))?)?Get .+ from .+ \(\d+(st|nd|rd|th)\)Open in the calcProjected lineup: .+ \+[\d.]+ a week, they [+-][\d.]+ a week\.( .+ would have to drop a player\.)?$/], ['sell', /^Give .+Get 2027 \d+(st|nd|rd|th)( \(.+\))?( \+ 2027 .+)? from .+ \(\d+(st|nd|rd|th)\)Open in the calcProjected lineup: .+, they \+[\d.]+ a week\. Next season: .+ \+[\d,]+ in value\.( .+ would have to drop a player\.)?$/]]) {
    const { l, t } = await run(kind), n = await l.count(); ok(n <= 5 && t.every(x => line.test(x)) && (n > 0 || /at a price its 2027 picks meet/.test(await s.text())), `${kind}: what goes each way and what it does`, JSON.stringify(t).slice(0, 280)); ok(/haven't been tested/.test(await s.text()), `${kind}: says deals with picks haven't been tested`);
    if (n) { const want = t[0].match(/^Give (.+?)Get (.+?) from /); await l.first().locator('button').click(); const v = await s.page.getAttribute('[data-verdict]', 'data-verdict'), got = await s.page.locator(`${A} ul li`).allTextContents(); ok(v === 'even' && got.length === want[2].split(' + ').length, `${kind}: it opens in the calc, and is fair there`, `${v} ${got.length} ${want[2]}`); }
    // who deals with whom, by the league's own standings and picks: a win-now team pays with its own picks a team of the bottom half; a team looking ahead is paid with the picks of one of the top half
    const N = Math.max(...await s.page.locator('select[aria-label="Find trades for"] option').count().then(x => [x, 2])), ranks = t.map(x => Number(x.match(/ from .+ \((\d+)(?:st|nd|rd|th)\)Open/)[1])); ok(ranks.every(k => (kind === 'buy' ? k > N / 2 : k <= N / 2)), `${kind}: with teams of the ${kind === 'buy' ? 'bottom' : 'top'} half`, ranks.join());
    if (n) { const st = await s.page.evaluate(() => JSON.parse(localStorage.getItem('rtc_league_state'))), deals = await l.evaluateAll(x => x.map(d => d.dataset.deal)), meId = await s.page.locator('select[aria-label="Find trades for"]').inputValue(), side = kind === 'buy' ? /^Give (.+?)Get / : /Get (.+?) from .+ \(\d+/, nameId = Object.fromEntries(st.teams.map(x => [x.name, x.teamId]));
      const off = t.flatMap((x, i) => { const payer = kind === 'buy' ? meId : deals[i]; return [...x.match(side)[1].matchAll(/2027 (\d+)(?:st|nd|rd|th)(?: \(([^)]+)\))?/g)].filter(m => { const orig = m[2] ? nameId[m[2]] : payer, tr = st.tradedPicks.find(p => p.season === 2027 && p.round === Number(m[1]) && p.originalTeamId === orig); return (tr ? tr.ownerTeamId : orig) !== payer; }).map(m => m[0]); }); ok(!off.length, `${kind}: the picks are the paying team's`, off.join()); }
    if (kind === 'buy') s.found = n; else ok(s.found + n > 0, 'there are deals to see in this league', `${s.found} ${n}`);
  }
  // a changed setting takes the list down: it isn't what the calc would find now
  { const full = async () => { await run(s.kind); return s.page.locator('[data-deal]').count(); }; s.kind = (await run('buy')).t.length ? 'buy' : 'sell'; const st = s.page.locator('details:has(> summary:text-is("Settings"))'); await st.locator('> summary').click(); const was = [];
    for (const change of [() => st.locator('input[aria-label="Value adjustment (0 = off)"]').press('ArrowRight'), () => st.locator('input[aria-label="Future discount"]').press('ArrowRight'), () => st.locator('select[aria-label="Keeper round rule"]').selectOption('0'), () => st.locator('input[type="checkbox"]').uncheck()]) { const n = await full(); await change(); was.push([n, await s.page.locator('[data-deal]').count()]); } ok(was.some(x => x[0] > 0) && was.every(x => x[1] === 0), 'a changed setting clears the trades found', JSON.stringify(was)); }
  { const about = await s.page.locator('section[aria-label="Find a trade"] > p').first().textContent(); ok(/within 10% of even/.test(about) && /That test went by this season's values alone; here what keeping a player saves counts too, and that hasn't been tested\./.test(about), "the swaps' test is said to be without keeper value", about.slice(0, 300)); }
  await s.page.evaluate(() => document.querySelectorAll('button[aria-label^="Remove"]').forEach(() => document.querySelector('button[aria-label^="Remove"]').click()));
  ok(!/keeper value isn't counted/.test(await s.text()), 'the finder counts keeper value here, and no longer says it does not'); await s.page.click('#view button:text-is("Redraft")'); ok(!await how.isVisible() && await s.page.locator('[data-share]').count() === 0 && await s.page.locator('[data-deal]').count() === 0 && !/hasn't been tested/.test(await s.page.locator('section[aria-label="Find a trade"] > p').first().textContent()), 'none of it in redraft mode');
  // and in redraft mode a player counts with his whole value: the rankings' own number
  const q = s.page.locator('section[aria-label="Side A"] select[aria-label*="roster"]'), o = q.locator('option').nth(1), shown = Number((await o.textContent()).split(' · ').at(-1).replace(/,/g, '')); await q.selectOption(await o.getAttribute('value')); await s.page.waitForSelector('[data-verdict]'); const row = Number((await s.page.locator('section[aria-label="Side A"] ul li').first().innerText()).match(/([\d,]+)\s*×\s*$/)?.[1].replace(/,/g, '')); ok(shown > 0 && row === shown, 'redraft mode: his whole value, whatever is left of the season', `${row} ${shown}`);
});
for (const [asof, sync, want] of [[18, false, null], [9, false, /^8 of 17 weeks are left/], [18, true, /^This season is over, so a player counts only for what keeping him saves/]]) await check(`what's left of the season, projections after Week ${asof}${sync ? '' : ', no league'}`, { sync, files: { '/data/projections_ros.json': rosJson({ asof }) } }, async s => {
  await s.go('calc', '#view button:text-is("Keeper")'); await s.page.click('#view button:text-is("Keeper")'); const said = await s.page.locator('[data-share]').allTextContents(); ok(want ? said.length === 1 && want.test(said[0]) : !said.length, 'what it says', said.join('|'));
  const add = s.page.locator('input[aria-label="Add a player to side A"]'), val = async () => Number((await s.page.locator('section[aria-label="Side A"] ul li').first().innerText()).match(/([\d,]+)\s*×\s*$/)?.[1].replace(/,/g, '')); if (sync) { const q = s.page.locator('section[aria-label="Side A"] select[aria-label*="roster"]'); await q.selectOption(await q.locator('option').nth(1).getAttribute('value')); } else { await add.fill(await s.page.locator('#calc-players option').first().getAttribute('value')); await add.dispatchEvent('change'); }
  await s.page.waitForSelector('section[aria-label="Side A"] ul li'); const k = await val(); await s.page.click('#view button:text-is("Redraft")'); const r = await val(); ok(asof === 18 && !sync ? k >= r && r > 0 : k < r, `the best player's worth beside redraft mode's`, `${k} ${r}`);
});
// (Dec 31, 2026) a price has all that keeping a player saves; the calc says when the team getting him probably wouldn't keep him: here one gets more keepers than it may keep
await check('keeper value a team would not use', {}, async s => {
  await s.page.evaluate(() => { const x = JSON.parse(localStorage.getItem('rtc_league_state')); x.settings.keeper.keepersPerTeam = 4; localStorage.setItem('rtc_league_state', JSON.stringify(x)); }); await s.page.reload();
  await s.go('calc', '#view button:text-is("Keeper")'); await s.page.click('#view button:text-is("Keeper")'); const sel = s.page.locator('section[aria-label="Side B"] select[aria-label*="roster"]'), ids = await sel.locator('option').evaluateAll(l => l.map(x => x.value).filter(Boolean)), lis = s.page.locator('section[aria-label="Side B"] ul li'), K = await s.page.evaluate(() => JSON.parse(localStorage.getItem('rtc_league_state')).settings.keeper.keepersPerTeam);
  for (const id of ids) await sel.selectOption(id); const plus = (await lis.allInnerTexts()).map(t => t.replace(/\s+/g, ' ')).filter(t => /keeper \+[1-9]/.test(t)).map(t => ({ name: t.split(' (')[0], v: Number(t.match(/keeper \+([\d,]+)/)[1].replace(/,/g, '')) })), note = s.page.locator('[data-notkept]'), said = (await note.allTextContents()).join(' '), named = plus.filter(p => said.includes(p.name));
  const all = (await lis.allInnerTexts()).map(t => t.replace(/\s+/g, ' ').split(' (')[0]), extra = all.filter(n => said.includes(n) && !plus.some(p => p.name === n)); ok(all.length > plus.length && !extra.length, 'nobody without a keeper value is named', `${all.length} ${plus.length} ${extra.join()}`);
  ok(plus.length > K && await note.count() === 1 && named.length >= plus.length - K && named.length < plus.length && new RegExp(`it can keep ${K}, and has better ones`).test(said), 'it names those it would not keep', JSON.stringify([K, plus.length, named.length, said.slice(0, 200)]));
  ok(Math.abs(Number(said.match(/The ([\d,]+) counted for keeping/)?.[1].replace(/,/g, '')) - named.reduce((a, p) => a + p.v, 0)) <= named.length, 'and what was counted for them', said.slice(-120));
  await s.page.locator('label:has-text("Add keeper surplus") input').evaluate(x => { x.closest('details').open = true; }); await s.page.locator('label:has-text("Add keeper surplus") input').uncheck(); ok(await note.count() === 0, 'keeper value off: nothing to say'); await s.page.click('#view button:text-is("Redraft")'); ok(await note.count() === 0, 'nor in redraft mode');
});
// (Jan 1, 2027; the checker) a trade between players with no value here: the page says it has no verdict, and doesn't call it fair. Somebody with a value joins, and it has one
await check('a trade of nothing for nothing', {}, async s => {
  await s.go('calc', 'section[aria-label="Side A"] select'); const sel = i => s.page.locator(`section[aria-label="Side ${i}"] select[aria-label*="roster"]`), opts = async i => (await sel(i).locator('option').evaluateAll(l => l.map(o => [o.value, o.textContent]))).filter(o => o[0]), none = o => / · 0$/.test(o[1]), A = await opts('A'), B = await opts('B');
  if (!A.some(none) || !B.some(none)) return ok(false, 'the made-up league has a worthless player on both teams', JSON.stringify([A.at(-1), B.at(-1)])); const said = async () => (await s.page.locator('[data-verdict]').innerText()).trim();
  await sel('A').selectOption(A.find(none)[0]); await sel('B').selectOption(B.find(none)[0]); await s.page.waitForSelector('[data-verdict]'); const t = await said(), all = await s.page.textContent('#view'); ok(/^No verdict: nobody in this trade has a value here/.test(t) && !/Fair: within/.test(all), 'nothing for nothing has no verdict', t);
  await sel('A').selectOption(A.find(o => !none(o))[0]); await s.page.waitForTimeout(150); const u = await said(); ok(!/^No verdict/.test(u) && /wins this trade|gets a slight edge|Fair/.test(u), 'a player with a value on one side: it has one', u);
});
// (Dec 31, 2026) the verdict says what the trade does to each team's chance of the playoffs, as the League tab has it; nothing in the last weeks, when there's nothing left to simulate
for (const asof of [13, 14]) await check(`playoff chance in the Trade Calc, projections after Week ${asof}`, { files: { '/data/projections_ros.json': rosJson({ asof }) } }, async s => {
  await s.go('calc', 'section[aria-label="Side A"] select'); const sel = i => s.page.locator(`section[aria-label="Side ${i}"] select[aria-label*="roster"]`);
  await sel('A').selectOption(await sel('A').locator('option').nth(1).getAttribute('value')); await s.page.waitForSelector('[data-verdict]'); const box = s.page.locator('[data-odds]');
  if (asof === 14) return ok(await box.count() === 0, 'no regular-season week with projections: no line');
  const all = (await box.innerText()).split('\n').filter(Boolean), got = all.filter(x => !/^From simulated seasons\./.test(x)); ok(all.length === 6, 'and under it, in sight, what was not tested', all.join(' | ')); const rows = [1, 2].map(i => ({ name: got[2 * i - 1], was: (got[2 * i] || '').match(/^([<>]?\d+%) → [<>]?\d+%$/)?.[1] })); ok(got[0] === 'Chance of the playoffs' && got.length === 5 && rows.every(r => r.was), 'both teams, before and after', got.join(' | '));
  const num = x => Number(x.replace(/[<>%]/g, '')), [ga, gb] = [2, 4].map(i => got[i].split(' → ').map(num)); ok(ga[1] >= ga[0] && gb[1] <= gb[0] && (ga[1] > ga[0] || gb[1] < gb[0]), 'the team that gets the player gains, the one that gives him loses', got.join(' | '));
  await s.go('league', '#view table'); const lg = (await s.page.locator('#view table').first().locator('tr').allInnerTexts()).map(t => t.replace(/\s+/g, ' ')); ok(rows.every(r => lg.some(t => t.includes(r.name.trim()) && t.split(' ').includes(r.was))), 'before the trade: the League tab\'s own number for each', JSON.stringify([rows, lg.slice(0, 3)]));
});
{ // (Dec 23, Gemini) a league renewed for 2027 and not drafted yet: its 1st is this season's, at the Keepers tab's full price
  const b = bodies({}, { season: '2027', status: 'pre_draft' }), d = Object.keys(b).find(k => /^\/draft\/[^/]+$/.test(k)); b['/state/nfl'] = { season: '2027', season_type: 'off', week: 0 };
  b[d] = { ...b[d], season: '2027', status: 'pre_draft', draft_order: Object.fromEntries(b[`/league/${L}/users`].map((u, i) => [u.user_id, i + 1])) }; b[`/league/${L}/drafts`] = [{ ...b[`/league/${L}/drafts`][0], status: 'pre_draft' }]; b[`${d}/picks`] = [];
  await check('Trade Calc, renewed league', { sleeper: b }, async s => {
    await s.go('calc', 'section[aria-label="Side A"] select[aria-label="Next year\'s picks"]'); const A = 'section[aria-label="Side A"]', sel = s.page.locator(`${A} select[aria-label="Next year's picks"]`); await sel.selectOption(await sel.locator('option').nth(1).getAttribute('value'));
    const [KE, T] = await Promise.all([at('keeper.js'), at('trade.js')]), st = await s.page.evaluate(() => JSON.parse(localStorage.getItem('rtc_league_state'))), ctx = KE.buildKeeperCtx({ state: st, values: valuesJson(), format: T.marketFormat(st.settings), names: id => { const p = named().p[id]; return p && { name: p[0], pos: p[1], nflTeam: p[2] }; } }), curve = KE.solve(ctx).curve, no = Number((await s.page.locator(`${A} ul li`).first().textContent()).match(/^2027 1\.(\d\d) /)?.[1]), want = Math.round(curve.val[no]);
    const row = await s.page.locator(`${A} ul li`).first().textContent(), got = Number((row.match(/([\d,]+)×?$/) || [])[1]?.replace(/,/g, ''));
    ok(no >= 1 && no <= 10 && ctx.orderSet && got === want, 'a renewed league\'s 1st, its order set: the price of its own spot in this season\'s draft, nothing off', `${row} vs ${want}`);
    await s.page.locator('summary:text-is("Settings")').click(); ok(await s.page.locator('input[aria-label="Future discount"]').count() === 0 && /No future discount/.test(await s.text()) && /each at its own spot in the draft order/.test(await s.text()) && !/on average over the round/.test(await s.text()), 'and no future discount to set, and the words say each pick has its own spot\'s price');
  });
  // (Dec 31, January list item 1) only keepers are a team's own before the draft: a player counts for what keeping him saves. Last season's Round 1 picks can't be kept
  await check('Trade Calc, before a keeper league\'s draft', { sleeper: b }, async s => {
    await s.page.evaluate(() => { const st = JSON.parse(localStorage.getItem('rtc_league_state')); st.keeperHistory = { draftSeason: 2026, players: Object.fromEntries(st.teams.flatMap(t => t.roster.slice(0, 6).map((id, i) => [id, { round: i + 1, amount: null, kept: 0, reset: false }]))) }; localStorage.setItem('rtc_league_state', JSON.stringify(st)); });
    await s.go('calc', '[data-undrafted="ahead"]'); await s.page.reload(); await s.page.waitForSelector('[data-undrafted="ahead"]'); const A = 'section[aria-label="Side A"]';
    const [KE, T] = await Promise.all([at('keeper.js'), at('trade.js')]), st = await s.page.evaluate(() => JSON.parse(localStorage.getItem('rtc_league_state'))), ctx = KE.buildKeeperCtx({ state: st, values: valuesJson(), format: T.marketFormat(st.settings), names: id => { const p = named().p[id]; return p && { name: p[0], pos: p[1], nflTeam: p[2] }; } });
    const B = 'section[aria-label="Side B"]', worth = o => Number((o.match(/([\d,]+)$/) || [])[1]?.replace(/,/g, '')), men = await s.page.locator(`${B} select[aria-label*="roster"] option`).evaluateAll(l => l.slice(1).map(o => [o.value, o.textContent]));
    const T2 = st.teams.find(t => men.some(([id]) => t.roster.includes(id))), res = KE.solve(ctx), sees = id => Math.round(Math.max(0, ctx.seqOf(id).length ? ctx.byId.get(id).vy1 - (res.curve.roundAvg[ctx.seqOf(id)[0]] ?? 0) : 0));
    ok(T2 && men.length > 5 && men.every(([id, o]) => worth(o) === sees(id)) && men.some(([, o]) => worth(o) === 0), 'before the draft the roster list has what keeping each player saves', men.slice(0, 4).map(x => x[1]).join(' | '));
    const tb = await s.page.locator('[data-buys] tbody tr').evaluateAll(l => l.map(x => [...x.children].map(c => c.textContent))), pb = KE.pickBuys(ctx, res.curve); ok(tb.length === ctx.T && tb.every((x, i) => x[0].startsWith(String(i + 1)) && x[3].replace(/,/g, '') === String(Math.round(pb[i].worth)) && parseInt(x[2]) === Math.round(pb[i].now ?? NaN) || /all kept/.test(x[2])), 'what a pick buys: every round, as the engine has it', JSON.stringify(tb.slice(0, 2)));
    const zero = men.find(([id]) => !ctx.seqOf(id).length && ctx.byId.get(id)?.vr > 1000); await s.page.locator(`${B} select[aria-label*="roster"]`).selectOption(zero[0]);
    ok(/still to come/.test(await s.page.locator('[data-undrafted="ahead"]').textContent()) && worth((await s.page.locator(`${B} ul li`).first().textContent()).replace(/×$/, '')) === 0, 'a player who can\'t be kept counts 0, and the page says why');
    const kb = await s.page.locator('[data-keepers]').innerText(); ok(/2027 keepers, up to \d/.test(kb) && (kb.match(/→/g) || []).length === 2 && (kb.match(/^Keeps /gm) || []).length >= 1 && !/Projected starting lineup/.test(await s.text()), 'and what the trade does to each team\'s keepers is there', kb.slice(0, 200));
    const keepable = men.find(([, o]) => worth(o) > 0); await s.page.locator(`${B} select[aria-label*="roster"]`).selectOption(keepable[0]); ok(/costs an? \d+(st|nd|rd|th), (goes in the \d+(st|nd|rd|th) of a full draft|undrafted)/.test(await s.page.locator(B).textContent()), 'a keeper\'s badge says what he costs and where he\'d go');
    await s.page.locator('button:text-is("We have drafted somewhere else")').click(); await s.page.locator('[data-undrafted="held"]').waitFor();
    const men2 = await s.page.locator(`${B} select[aria-label*="roster"] option`).evaluateAll(l => l.slice(1).map(o => [o.value, o.textContent])); ok(worth(men2.find(([id]) => id === zero[0])[1]) > 0 && /2028 picks/.test(await s.page.locator(A).innerText().catch(() => '') + await s.page.locator(`${A} select[aria-label="Next year's picks"] option`).first().textContent()), 'told that the draft was held somewhere else, he counts with his whole season and the picks are the next draft\'s', men2[0][1]);
    const miss = await s.page.locator('[data-price-faults]').textContent().catch(() => ''); ok(/The 2027 draft isn't here.*2026 draft/.test(miss), 'and it says whose prices the keepers go by: the last draft it has', miss);
    { // (Dec 31, an early reader) the Keepers tab hears it too: the two planned different seasons
      await s.go('keepers', '[data-team]'); const words = await s.text(), k28 = KE.buildKeeperCtx({ state: T.draftedElsewhere(st), values: valuesJson(), format: T.marketFormat(st.settings), names: id => { const p = named().p[id]; return p && { name: p[0], pos: p[1], nflTeam: p[2] }; } }), r28 = KE.solve(k28), f = x => Math.round(x).toLocaleString('en-US');
      const wantS = k28.teams.map(t => [t.teamId, t.players.map(id => f(r28.values.get(id)?.score || 0)).sort().join()]), gotS = await s.page.locator('[data-team]').evaluateAll(l => l.map(x => [x.dataset.team, [...x.querySelectorAll('label > span:last-child')].map(y => y.textContent).sort().join()]));
      ok(/2028 keepers/.test(words) && /held somewhere else/.test(words) && words.includes(miss) && wantS.every(([t, l]) => gotS.find(g => g[0] === t)?.[1] === l), 'the Keepers tab plans the same season, by the same prices, and says so', JSON.stringify([wantS[0], gotS[0]]).slice(0, 300)); await s.go('calc', '[data-undrafted="held"]');
    }
    await s.page.reload(); await s.page.locator('[data-undrafted="held"]').waitFor({ timeout: 8000 }); ok(true, 'and it remembers'); await s.page.locator('button:text-is("It is still to come")').click(); await s.page.locator('[data-undrafted="ahead"]').waitFor({ timeout: 8000 }); ok(await s.page.evaluate(() => localStorage.getItem('rtc_drafted_elsewhere')) === '{}', 'until it is told otherwise');
  });
  const a = { ...b, [d]: { ...b[d], type: 'auction', settings: { ...b[d].settings, budget: 200 } }, [`/league/${L}/drafts`]: [{ ...b[`/league/${L}/drafts`][0], type: 'auction' }] };
  await check('an auction league that was on ESPN last season', { sleeper: a }, async s => {   // (Dec 31) Sleeper has nothing of last season: its prices are brought from ESPN once, and both keeper pages go by them
    await s.page.route('**/lm-api-reads.fantasy.espn.com/**', r => { const y = Number(r.request().url().match(/seasons\/(\d+)/)[1]); return /leagues\/5\?/.test(r.request().url()) ? r.fulfill({ status: 401, body: '' }) : r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(espn(y)) }); });
    const st0 = await s.page.evaluate(() => JSON.parse(localStorage.getItem('rtc_league_state'))), roster = st0.teams[0].roster, el = Object.fromEntries(Object.entries(F.playersJson().p).map(([id, p]) => [id, p[F.playersJson().fields?.indexOf('espn')] ?? null])), men = roster.filter(id => el[id]).slice(0, 3);
    const espn = y => ({ seasonId: y, settings: { name: 'Made-Up Ten', draftSettings: { type: 'AUCTION', keeperCount: 2 } }, draftDetail: { drafted: true, picks: men.map((id, i) => ({ playerId: Number(el[id]), roundId: 1, bidAmount: [31, 54, 12][i], keeper: y === 2026 ? i < 2 : i === 0 })) }, teams: [{ id: 1, roster: { entries: men.map(id => ({ playerId: Number(el[id]), acquisitionType: 'DRAFT' })) } }] });
    await s.go('keepers', '[data-team]'); const row = async id => (await s.page.locator('[data-team] label', { hasText: st0.players[id].name }).first().innerText()).replace(/\s+/g, ' ');
    ok(men.length === 3 && /isn't available.*on ESPN before/.test(await s.page.locator('[data-price-faults]').textContent()), 'a league new to Sleeper: no prices, and where to bring them from', men.length);
    await s.page.click('summary:text-is("League keeper rules")'); const box = s.page.locator('[data-espn="ask"]'); ok(/On ESPN in 2026/.test(await box.textContent()), 'the box asks for last season');
    await box.locator('input').fill('5'); await box.locator('button').click(); await s.page.waitForFunction(() => /private/.test(document.querySelector('[data-espn] [role=status]')?.textContent || '')); ok(await s.page.evaluate(() => !localStorage.getItem('rtc_keeper_before')), 'a private league: said, nothing saved');
    await box.locator('input').fill('4000001'); await box.locator('button').click(); await s.page.waitForSelector('[data-espn="read"]', { state: 'attached' }); const rows = await Promise.all(men.map(row)); ok(/From “Made-Up Ten” on ESPN: 3 players/.test(await s.page.locator('[data-espn="read"]').textContent()) && /Not your league/.test(await s.page.locator('[data-espn="read"] button').textContent()), "it says whose prices they are: a mistyped number is somebody else's league");
    ok(/rental/.test(rows[0]) && /\$59 →/.test(rows[1]) && /\$(17|20) →/.test(rows[2]) && await s.page.locator('[data-price-faults]').count() === 0, 'then: kept twice, no more; $54 and kept once, $59; $12, $17 or the minimum', rows.join(' | '));
    await s.go('calc', '[data-undrafted="ahead"]'); await s.page.reload(); await s.page.waitForSelector('[data-undrafted="ahead"]'); ok(await s.page.locator('[data-price-faults]').count() === 0, 'the Trade Calc has them too, also after a reload');
    await s.go('keepers', '[data-team]'); await s.page.locator('[data-espn="read"] button').click({ force: true }).catch(async () => { await s.page.click('summary:text-is("League keeper rules")'); await s.page.locator('[data-espn="read"] button').click(); }); await s.page.waitForSelector('[data-espn="ask"]', { state: 'attached' }); ok(await s.page.locator('[data-price-faults]').count() === 1, 'and forgets them when told');
  });
  await check('Trade Calc, renewed auction league', { sleeper: a }, async s => {
    await s.go('calc', 'section[aria-label="Side A"] input[aria-label="Auction dollars"]'); const A = 'section[aria-label="Side A"]'; await s.page.locator(`${A} button:text-is("Add")`).click();
    const [KE, T] = await Promise.all([at('keeper.js'), at('trade.js')]), st = await s.page.evaluate(() => JSON.parse(localStorage.getItem('rtc_league_state'))), ctx = KE.buildKeeperCtx({ state: st, values: valuesJson(), format: T.marketFormat(st.settings), names: id => { const p = named().p[id]; return p && { name: p[0], pos: p[1], nflTeam: p[2] }; } }), want = Math.round(10 * KE.solve(ctx).vpd);
    const row = await s.page.locator(`${A} ul li`).first().textContent(), got = Number((row.match(/([\d,]+)×?$/) || [])[1]?.replace(/,/g, '')); ok(/^\$10 of the 2027 auction budget/.test(row) && got === want && want > 0, 'a renewed auction league\'s dollars: this season\'s values, priced once the keepers are gone, nothing off', `${row} vs ${want}`);
    const t = await s.page.locator('[data-buys]').textContent(); const sv = KE.solve(ctx), row15 = await s.page.locator('[data-buys] tbody tr').evaluateAll(l => l.map(x => [...x.children].map(c => c.textContent))), by = KE.dollarBuys(ctx, sv.kept, [15])[0]; ok(/What 2027 dollars buy/.test(t) && row15.length === 8 && row15.some(x => x[0] === '$15' && parseInt(x[1]) === by.full && parseInt(x[2]) === by.now), 'and it says how far each amount reaches, nobody kept and in this league', JSON.stringify([row15[5], by]));
  });
}

// ---------- small things ----------
await check('a starter at 0, on a phone', { width: 390, files: { '/data/depth.json': { updatedAt: '2026-12-24T12:00:00Z', inj: Object.fromEntries(Object.entries(F.playersJson().p).filter(([, x]) => x[1] === 'TE').map(([k]) => [k, ['IR', 'Knee', '']])), out: {} } } }, async s => {
  await s.page.waitForSelector('#league-dash [data-view]'); const w = s.page.locator('#league-dash [data-why]'); await w.first().waitFor({ timeout: 6000 }); ok(await w.first().isVisible() && /· (IR|bye|out|not expected|no game)/i.test(await w.first().textContent()), 'a starter projected for 0 says why on a phone, where the reason column has no room', await w.first().textContent());
});
{
  const none = bodies({}, { roster_positions: ['QB', 'RB', 'RB', 'WR', 'WR', 'TE', 'FLEX', 'BN', 'BN', 'BN', 'BN', 'BN', 'BN', 'BN'] }), dst = bodies({}, { roster_positions: ['QB', 'RB', 'RB', 'WR', 'WR', 'TE', 'FLEX', 'DEF', 'BN', 'BN', 'BN', 'BN', 'BN', 'BN'] });
  await check('no kickers or defenses', { sleeper: none }, async s => {
    await s.go('cheatsheet', '[data-col="RB"] [data-player]'); ok(!/in season: /.test(await s.text()), 'a league that starts no kicker or defense: the Cheat Sheet says nothing about them'); await s.go('chart', '#view table tbody tr td'); ok(!/Kickers|Defenses/.test(await s.text()), 'nor does the Trade Chart');
  });
  await check('a defense and no kicker', { sleeper: dst }, async s => { await s.go('cheatsheet', '[data-col="RB"] [data-player]'); ok(/ DST in season: /.test(await s.text()) && !/K and DST in season/.test(await s.text()), 'one that starts a defense only: about defenses only', (await s.text()).slice(-200)); });
}
await check('guillotine league', { sleeper: bodies({ type: 3, playoff_week_start: 0, playoff_teams: 0, last_chopped_leg: 14 }) }, async s => {
  ok(/guillotine league/.test(await s.text()) && /redraft/.test(await s.page.textContent('#league-pill')), 'a guillotine league says that it is read as a plain redraft one', (await s.text()).slice(0, 300));
});
for (const [name, tab, file, wait, has] of [['Stats', 'stats', 'stats.html', '#statsScoring', /your league scoring/], ['Weekly', 'weekly', 'report.html', 'body', /Team 1|YOU|Your|My roster|FA/]]) await check(`${name} as a full page`, {}, async s => {
  await s.page.goto(`${BASE}#${tab}`); await s.page.waitForSelector('iframe'); await s.page.waitForFunction(() => !!(localStorage.getItem('rtc_stats_page') || localStorage.getItem('rtc_report_page')), null, { timeout: 8000 });
  const full = await s.page.context().newPage(); await full.goto(`${BASE}${file}`); await full.waitForTimeout(700); const got = await full.evaluate(f => ({ ...(f === 'stats.html' ? { id: activeLeague.id, n: owners.length } : { n: Object.keys((typeof LEAGUE !== 'undefined' && LEAGUE && LEAGUE.teams) || {}).length }), asof: document.querySelector('[data-league-asof]')?.textContent || '' }), file);
  ok(got.n === 10 && (file !== 'stats.html' || got.id === L) && /^Your league as of \w{3}, \w{3} \d+, \d+:\d\d [AP]M\./.test(got.asof), `${name}, "Open full page": the synced league is there, and since when`, JSON.stringify(got)); await full.close();
});

await check('forget this league', {}, async s => {   // (Dec 23, Gemini) the league was gone from the site and still on a bookmarked full page
  for (const [tab, key] of [['stats', 'rtc_stats_page'], ['weekly', 'rtc_report_page']]) { await s.page.goto(`${BASE}#${tab}`); await s.page.waitForSelector('iframe'); await s.page.waitForFunction(k => !!localStorage.getItem(k), key, { timeout: 8000 }).catch(() => {}); }
  await s.page.goto(`${BASE}#league`); await s.page.click('button:text-is("Forget this league")'); const left = await s.page.evaluate(() => Object.keys(localStorage).filter(k => /^rtc_(stats|report)_page$|^rtc_league_state$/.test(k))); ok(!left.length, '"Forget this league" leaves nothing for the full pages', left.join());
  const full = await s.page.context().newPage(); await full.goto(`${BASE}stats.html`); await full.waitForTimeout(500); ok(await full.evaluate(() => !activeLeague.id && !document.querySelector('[data-league-asof]')), 'and a bookmarked Stats page shows no league'); await full.close();
});

// ---------- Draft ----------
{
  const b = F.sleeperBodies(), d = Object.keys(b).find(k => /^\/draft\/[^/]+$/.test(k)), T = n => b[`/league/${L}/rosters`][n].players;
  const pk = (no, id, keep) => ({ pick_no: no, round: Math.ceil(no / 10), roster_id: 1, player_id: id, is_keeper: keep || null, metadata: {} }); let picks = [pk(23, T(0)[1], true), pk(35, T(1)[1], true)], status = 'pre_draft', order = null; const slots = b[d].slot_to_roster_id;
  b[`/league/${L}/drafts`] = [{ ...b[`/league/${L}/drafts`][0], status: 'pre_draft' }]; const draft0 = b[d]; b[d] = () => ({ ...draft0, status, slot_to_roster_id: order || slots }); b[`${d}/picks`] = () => picks;
  await check('live draft with keepers placed ahead', { sleeper: b, clock: true }, async s => {
    await s.go('draft', '[data-draft-status]'); const live = s.page.locator('[data-dview="live"]'); if (await live.count()) await live.click(); await s.page.waitForSelector('[data-pick]');
    status = 'drafting'; order = Object.fromEntries(Object.entries(slots).map(([k, v]) => [String(11 - Number(k)), v])); picks = [pk(1, T(2)[1]), pk(2, T(3)[1]), pk(3, T(4)[1]), ...picks];
    for (let i = 0; i < 4; i++) { await s.page.clock.runFor(10500); await s.page.waitForTimeout(250); }
    const on = await s.page.locator('[data-pick] [data-player]').count(); ok(on === 5, 'picks 1-3 show up though keepers sit at picks 23 and 35', `${on} on the board`);
    ok(await s.page.getAttribute('[data-draft-status]', 'data-draft-status') === 'drafting', 'and the page notices that the draft has started', await s.page.getAttribute('[data-draft-status]', 'data-draft-status'));
    const saved = await s.page.evaluate(() => JSON.parse(localStorage.getItem('rtc_league_state')).draft.slotToTeam['1']); ok(saved === '10', 'and the order drawn after the sync', saved);
  });
}
{
  const b = F.sleeperBodies(), d = Object.keys(b).find(k => /^\/draft\/[^/]+$/.test(k)); b[d] = { ...b[d], type: 'auction', settings: { ...b[d].settings, budget: 200 } }; b[`/league/${L}/drafts`] = [{ ...b[`/league/${L}/drafts`][0], type: 'auction' }];
  b[`${d}/picks`] = b[`/league/${L}/rosters`].flatMap((r, t) => r.players.slice(0, 12).map((id, i) => ({ pick_no: t * 12 + i + 1, round: i + 1, roster_id: r.roster_id, player_id: id, is_keeper: null, metadata: { amount: String(i ? 14 : 30) } })));
  await check('finished auction', { sleeper: b }, async s => {
    await s.go('draft', '[data-draft-status]'); const live = s.page.locator('[data-dview="live"]'); if (await live.count()) await live.click(); await s.page.waitForSelector('[data-prices]'); const t = await s.text();
    ok(/auction is over/i.test(t) && !/Live inflation/.test(t), 'a finished auction: base prices, no live inflation', (t.match(/Live inflation[^.]*\./) || [''])[0]);
  });
}

// ---------- the Dec 24 tab audit (docs/reports/tab-audit-dec24.md): real leagues, every tab, phone and desktop ----------
await check('the label by the site name', {}, async s => {
  const pill = () => s.page.textContent('#league-pill'), want = await pill(); ok(/Sleeper/.test(want), 'the league is named once it is synced', want);
  for (const t of ['calc', 'waivers', 'stats', 'draft']) { await s.page.goto(`${BASE}?t=${t}#${t}`); await s.page.waitForSelector('#view h2'); ok(await pill() === want, `and on a page opened on ${t}`, await pill()); }
  await s.page.goto(`${BASE}#league`); await s.page.click('button:text-is("Forget this league")'); await s.page.goto(`${BASE}#calc`); await s.page.waitForSelector('#view h2'); ok(/No league synced/.test(await pill()), 'gone when the league is', await pill());
});
{
  const b = bodies(), l = b[`/league/${L}`]; b[`/league/${L}`] = { ...l, scoring_settings: { ...l.scoring_settings, rush_fd: 1, bonus_rec_yd_100: 2, rush_td_50p: 3, rec_40p: 2, pass_int_td: -4 } };
  await check('scoring in words', { sleeper: b }, async s => {
    await s.page.waitForSelector('#league-dash table'); const t = await s.text(); ok(/100-yard receiving games/.test(t) && /50\+ yard rushing touchdowns/.test(t) && !/bonus_rec_yd_100|rush_td_50p/.test(t), 'My League names what a bonus is for, not its code', (t.match(/Points for [^.]*/) || [''])[0]);
    await s.page.goto(`${BASE}#stats`); const f = s.page.frameLocator('#stats-frame').locator('#statsScoring'); await f.filter({ hasText: 'your league' }).waitFor(); const x = await f.textContent(); ok(/not counted: /.test(x) && !/_/.test(x), 'and so does the Stats page', x);
  });
}
await check('a zero on the Stats page', {}, async s => {
  await s.page.goto(`${BASE}stats.html`); await s.page.waitForFunction(() => typeof statsFmt === 'function'); const x = await s.page.evaluate(() => [-0.02, 0.02, 0, -0.06, 1.24].map(v => statsFmt('dxp', v)));
  ok(JSON.stringify(x) === '["0.0","0.0","0.0","−0.1","+1.2"]', 'no sign on a zero, one on everything else', x.join());
});
await check('records on one line', { sleeper: (() => { const b = bodies(), l = b[`/league/${L}`]; b[`/league/${L}`] = { ...l, metadata: { division_1: 'A very long division name that goes on and on and then some more, as real ones do', division_2: 'Another very long one, with a joke in it that nobody else in the league understands' } }; return b; })() }, async s => {
  await s.page.waitForSelector('#league-dash table tbody tr'); const h = await s.page.evaluate(() => [...document.querySelectorAll('#league-dash table tbody tr')].slice(0, 10).map(r => [...r.children].filter(c => /^\d+-\d+(-\d+)?$/.test(c.textContent) && c.offsetWidth).map(c => getComputedStyle(c).whiteSpace)).flat());
  ok(h.length >= 10 && h.every(x => x === 'nowrap'), 'a W-L or all-play record never breaks in two', h.join());
});
for (const width of [320, 360, 375]) await check(`Trade Calc settings at ${width}`, { width }, async s => {
  await s.go('calc', 'section[aria-label="Side A"] select'); await s.page.locator('summary:text-is("Settings")').click(); await s.page.waitForTimeout(150);
  const x = await s.page.evaluate(() => { const d = document.querySelector('details[open]'); return { page: document.scrollingElement.scrollWidth, w: document.documentElement.clientWidth, far: Math.max(...[...d.querySelectorAll('input, span, select')].map(e => e.getBoundingClientRect().right)) }; });
  ok(x.page <= x.w && x.far <= x.w, `the sliders fit a ${width} px phone`, JSON.stringify(x));
});
{ // the quarterback of team 1 hasn't played this season: not in the rest-of-season file, projected by Sleeper
  const ros = rosJson(), week = ros.asofWeek + 1, id = '1001'; delete ros.players[id]; const lines = Object.entries(F.playersJson().p).filter(([, x]) => ['QB', 'RB', 'WR', 'TE'].includes(x[1])).map(([k, x]) => ({ player_id: k, season: '2026', week, player: { position: x[1] }, stats: k === id ? { pass_yd: 300, pass_td: 2, pts_ppr: 20, gp: 1 } : { rush_yd: 40, rec: 1, rec_yd: 10, pts_ppr: 6, gp: 1 } }));
  await check("hasn't played this season", { files: { '/data/projections_ros.json': ros }, lines }, async s => {
    await s.page.evaluate(l => localStorage.setItem('rtc_my_team', JSON.stringify({ [l]: '1' })), L); await s.page.reload(); await s.page.waitForSelector('#league-dash table'); const row = s.page.locator('#league-dash tr', { hasText: F.playersJson().p[id][0] }).first();
    ok(await row.count() === 1 && /20\.0/.test(await row.textContent()), "My League: his first game counts in the lineup", await row.count() ? await row.textContent() : 'not in it');
    await s.go('cheatsheet', '[data-col="QB"] [data-player]'); await s.page.click('[data-mode="week"]'); await s.page.waitForSelector('select[data-week]'); ok(/20\.0/.test(await s.page.locator(`[data-player="${id}"]`).textContent().catch(() => '')), "and he's on the week's Cheat Sheet");
  });
}

await browser.close(); server.close();
console.log(`\n${pass} passed, ${fails.length} failed`); for (const f of fails) console.log('FAIL:', f);
process.exit(fails.length ? 1 : 0);
