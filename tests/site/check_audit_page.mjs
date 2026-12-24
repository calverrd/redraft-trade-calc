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
{ // (Dec 23, Gemini) a league renewed for 2027 and not drafted yet: its 1st is this season's, at the Keepers tab's full price
  const b = bodies({}, { season: '2027', status: 'pre_draft' }), d = Object.keys(b).find(k => /^\/draft\/[^/]+$/.test(k)); b['/state/nfl'] = { season: '2027', season_type: 'off', week: 0 };
  b[d] = { ...b[d], season: '2027', status: 'pre_draft', draft_order: Object.fromEntries(b[`/league/${L}/users`].map((u, i) => [u.user_id, i + 1])) }; b[`/league/${L}/drafts`] = [{ ...b[`/league/${L}/drafts`][0], status: 'pre_draft' }]; b[`${d}/picks`] = [];
  await check('Trade Calc, renewed league', { sleeper: b }, async s => {
    await s.go('calc', 'section[aria-label="Side A"] select[aria-label="Next year\'s picks"]'); const A = 'section[aria-label="Side A"]', sel = s.page.locator(`${A} select[aria-label="Next year's picks"]`); await sel.selectOption(await sel.locator('option').nth(1).getAttribute('value'));
    const [KE, T] = await Promise.all([at('keeper.js'), at('trade.js')]), st = await s.page.evaluate(() => JSON.parse(localStorage.getItem('rtc_league_state'))), ctx = KE.buildKeeperCtx({ state: st, values: valuesJson(), format: T.marketFormat(st.settings), names: id => { const p = named().p[id]; return p && { name: p[0], pos: p[1], nflTeam: p[2] }; } }), want = Math.round(KE.solve(ctx).curve.roundAvg[1]);
    const row = await s.page.locator(`${A} ul li`).first().textContent(), got = Number((row.match(/([\d,]+)×?$/) || [])[1]?.replace(/,/g, ''));
    ok(/^2027 1st/.test(row) && got === want, 'a renewed league\'s 1st: the Keepers tab\'s price for this season\'s draft, nothing off', `${row} vs ${want}`);
    await s.page.locator('summary:text-is("Settings")').click(); ok(await s.page.locator('input[aria-label="Future discount"]').count() === 0 && /No future discount/.test(await s.text()), 'and no future discount to set');
  });
  const a = { ...b, [d]: { ...b[d], type: 'auction', settings: { ...b[d].settings, budget: 200 } }, [`/league/${L}/drafts`]: [{ ...b[`/league/${L}/drafts`][0], type: 'auction' }] };
  await check('Trade Calc, renewed auction league', { sleeper: a }, async s => {
    await s.go('calc', 'section[aria-label="Side A"] input[aria-label="Auction dollars"]'); const A = 'section[aria-label="Side A"]'; await s.page.locator(`${A} button:text-is("Add")`).click();
    const [KE, T] = await Promise.all([at('keeper.js'), at('trade.js')]), st = await s.page.evaluate(() => JSON.parse(localStorage.getItem('rtc_league_state'))), ctx = KE.buildKeeperCtx({ state: st, values: valuesJson(), format: T.marketFormat(st.settings), names: id => { const p = named().p[id]; return p && { name: p[0], pos: p[1], nflTeam: p[2] }; } }), want = Math.round(10 * ctx.vpd);
    const row = await s.page.locator(`${A} ul li`).first().textContent(), got = Number((row.match(/([\d,]+)×?$/) || [])[1]?.replace(/,/g, '')); ok(/^\$10 of the 2027 auction budget/.test(row) && got === want && want > 0, 'a renewed auction league\'s dollars: this season\'s values, as on the Keepers tab, nothing off', `${row} vs ${want}`);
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
