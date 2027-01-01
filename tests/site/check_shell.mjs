// The page in headless Chromium at 1280 and 390 wide, on made-up data (tests/state/fixtures.mjs):
//   node tests/site/check_shell.mjs
// Every tab opens with no page error and no sideways scroll on a phone; a Sleeper league and a public ESPN league
// sync through the form and are saved; a saved league shows again after a reload; the private ESPN path clears the
// cookie fields and stores nothing of them. All outside requests are stubbed: Sleeper and ESPN answer from the
// fixtures, Tailwind's CDN gets an empty stand-in (so layout here is unstyled; the sideways-scroll check still runs).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import * as F from '../state/fixtures.mjs';
import { rosJson, valuesJson, usageJson, kdstJson } from '../engines/fixtures2.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css' };
const players = JSON.stringify(F.playersJson());
const DATA = { '/data/projections_ros.json': JSON.stringify(rosJson()), '/data/values_redraft.json': JSON.stringify(valuesJson()), '/data/usage.json': JSON.stringify(usageJson()), '/data/kdst.json': JSON.stringify(kdstJson()) };   // made-up, matching the fixture league
let failPlayers = 0;   // > 0: the next N players.json requests get a 503
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (u === '/data/players.json' && failPlayers > 0) { failPlayers--; res.writeHead(503); return res.end(); }
  if (u === '/data/players.json') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(players); }   // made-up crosswalk
  if (DATA[u]) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(DATA[u]); }
  const f = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/`;

let pass = 0; const fails = [];
const ok = (c, n, x = '') => { if (c) pass++; else fails.push(`${n}${x ? ` (${x})` : ''}`); };
const sleeper = F.sleeperBodies(), espn = JSON.stringify(F.espnRaw());
const TABS = ['league', 'calc', 'chart', 'weekly', 'stats', 'keepers', 'buysell', 'waivers', 'cheatsheet', 'draft', 'preseason'];

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
for (const width of [1280, 390]) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  const errors = [];
  await ctx.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.hostname === '127.0.0.1') return route.continue();
    if (u.hostname === 'api.sleeper.app') {
      const p = u.pathname.replace(/^\/v1/, '');
      return p in sleeper ? route.fulfill({ contentType: 'application/json', body: JSON.stringify(sleeper[p]) }) : route.fulfill({ status: 404, body: '' });
    }
    if (u.hostname === 'lm-api-reads.fantasy.espn.com') return route.fulfill({ contentType: 'application/json', body: espn });
    return route.abort();   // fonts and anything else
  });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });

  await page.goto(BASE);
  for (const t of TABS) {
    await page.goto(`${BASE}#${t}`);
    await page.waitForFunction(n => document.querySelector(`#tabs a[data-tab="${n}"]`)?.getAttribute('aria-current') === 'page', t);
    const h2 = await page.textContent('#view h2');
    ok(!!h2, `${width}: #${t} renders`);
    const sideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    ok(!sideways, `${width}: #${t} has no sideways scroll`);
  }
  // Cheat Sheet before any league is synced: rankings, but nobody marked available or yours
  await page.goto(`${BASE}#cheatsheet`);
  await page.waitForSelector('[data-col="QB"] [data-player], [data-cheat-empty]');
  if (await page.locator('[data-cheat-empty]').count() === 0) {
    const un = await page.locator('#view [data-status]').evaluateAll(l => l.map(x => x.dataset.status));
    ok(un.length > 0 && un.every(k => k === 'none') && await page.locator('[data-cheat-nosync]').count() === 1, `${width}: unsynced Cheat Sheet: no availability marks, and a note to sync`);
  }
  ok(await page.evaluate(() => document.documentElement.classList.contains('nl')), `${width}: New look applied`);
  // bottom tab bar (Dec 19): four sections, the open one marked; the header lists only that section's tabs; each
  // section's link returns to the tab last opened in it
  {
    const shown = () => page.evaluate(() => [...document.querySelectorAll('#tabs li')].filter(li => !li.hidden).map(li => li.querySelector('a').dataset.tab).join());
    const onGroup = () => page.evaluate(() => [...document.querySelectorAll('#bar [aria-current="true"]')].map(a => a.dataset.group).join());
    ok(await page.evaluate(() => document.querySelectorAll('#bar .bar-item').length) === 4, `${width}: bottom bar has 4 sections`);
    await page.goto(`${BASE}#stats`); await page.waitForFunction(() => document.querySelector('#tabs a[data-tab="stats"]')?.getAttribute('aria-current') === 'page');
    ok(await onGroup() === 'weekly' && await shown() === 'weekly,stats,weather,waivers,cheatsheet', `${width}: on Stats: Weekly section open, header shows Weekly / Stats / Weather / Waivers / Cheat Sheet`, `${await onGroup()} / ${await shown()}`);
    await page.goto(`${BASE}#chart`); await page.waitForFunction(() => document.querySelector('#tabs a[data-tab="chart"]')?.getAttribute('aria-current') === 'page');
    ok(await onGroup() === 'trade' && await shown() === 'calc,chart,keepers,buysell', `${width}: on Trade Chart: Trades section, its four tabs`, await shown());
    await page.goto(`${BASE}#league`); await page.waitForFunction(() => document.querySelector('#tabs a[data-tab="league"]')?.getAttribute('aria-current') === 'page');
    ok(await onGroup() === 'league' && await shown() === '', `${width}: on League: no header tab row (one-tab section)`);
    await page.click('#bar [data-group="trade"]');
    await page.waitForFunction(() => location.hash === '#chart', null, { timeout: 5000 }).catch(() => {});
    ok(await page.evaluate(() => location.hash) === '#chart', `${width}: Trades returns to the tab last opened in it (Trade Chart)`);
    const box = await page.locator('#bar').boundingBox();
    ok(box && box.y + box.height <= 900 && box.x >= 0 && box.x + box.width <= width, `${width}: bottom bar inside the screen`, JSON.stringify(box));
    ok(/blur\(20px\)/.test(await page.evaluate(() => { const c = getComputedStyle(document.getElementById('bar')); return c.backdropFilter || c.webkitBackdropFilter; })), `${width}: bottom bar is frosted glass`);
    ok(await page.evaluate(() => getComputedStyle(document.querySelector('#bar .on')).color) === 'rgb(184, 86, 54)', `${width}: open section in orange`);
    // nothing ends up under the bar: at the very bottom of a page the footer clears it (Gemini, Dec 19: newlook.css's
    // phone padding had won over index.html's)
    // (the page may still be growing as a tab draws: scroll until the footer is on screen; CI, Dec 19)
    await page.evaluate(async () => { for (let i = 0; i < 40; i++) { window.scrollTo(0, document.documentElement.scrollHeight); await new Promise(r => setTimeout(r, 150)); if (document.querySelector('footer').getBoundingClientRect().bottom <= window.innerHeight + 1) break; } });
    const clear = await page.evaluate(() => { const f = document.querySelector('footer').getBoundingClientRect(), b = document.getElementById('bar').getBoundingClientRect(); return [Math.round(f.bottom), Math.round(b.top)]; });
    ok(clear[0] <= clear[1], `${width}: footer clears the bottom bar at the end of the page`, clear.join(' vs '));
    await page.evaluate(() => window.scrollTo(0, 0));
  }
  // Glass (always on here, Dec 19): html.glass + glass.css, the selected tab in Claude orange (#B85636), header frosted once
  // scrolled; ?glass=0 turns it off for the visit
  await page.goto(`${BASE}#chart`);
  await page.waitForFunction(() => document.querySelector('#tabs a[data-tab="chart"]')?.getAttribute('aria-current') === 'page');
  ok(await page.evaluate(() => document.documentElement.classList.contains('glass') && !!document.getElementById('glass-css')), `${width}: glass look on`);
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#tabs a[aria-current="page"]')).backgroundColor === 'rgb(184, 86, 54)', null, { timeout: 5000 }).catch(() => {});
  ok(await page.evaluate(() => getComputedStyle(document.querySelector('#tabs a[aria-current="page"]')).backgroundColor) === 'rgb(184, 86, 54)', `${width}: selected tab is Claude orange`);
  ok(await page.evaluate(() => document.querySelectorAll('#tabs a.acc').length) === 1, `${width}: one orange tab`);
  await page.evaluate(() => { document.body.style.minHeight = '3000px'; window.scrollTo(0, 400); });
  await page.waitForFunction(() => document.documentElement.classList.contains('glass-edge'), null, { timeout: 5000 }).catch(() => {});
  ok(/blur\(20px\)/.test(await page.evaluate(() => { const c = getComputedStyle(document.querySelector('body > header')); return c.backdropFilter || c.webkitBackdropFilter; })), `${width}: header frosted once scrolled`);
  await page.evaluate(() => { document.body.style.minHeight = ''; window.scrollTo(0, 0); });
  await page.goto(`${BASE}?glass=0#chart`);
  ok(await page.evaluate(() => !document.documentElement.classList.contains('glass') && !document.getElementById('glass-css')), `${width}: ?glass=0 turns it off for the visit`);
  await page.evaluate(() => sessionStorage.removeItem('rtc_glass_visit'));
  ok(/noindex/.test(await page.getAttribute('meta[name="robots"]', 'content') || ''), `${width}: page tells search engines not to list it (robots noindex)`);
  ok((await page.textContent('footer')).includes('FantasyCalc') && await page.getAttribute('footer a', 'href') === 'https://fantasycalc.com', `${width}: FantasyCalc attribution in the footer`);

  // Sleeper unreachable (a dropped connection): a plain-language message, not the browser's "Failed to fetch"
  await page.goto(`${BASE}#league`);
  await ctx.route('https://api.sleeper.app/**', r => r.abort('internetdisconnected'));
  await page.fill('#f-league', F.SLEEPER_LEAGUE);
  await page.click('form button[type=submit]');
  await page.waitForSelector("text=Couldn't reach Sleeper", { timeout: 10000 });
  ok(true, `${width}: unreachable Sleeper gives a plain message`);
  await ctx.unroute('https://api.sleeper.app/**');
  await page.reload();   // fresh page, so the next check's player-list load really happens

  // Sleeper sync through the form; the player list fails once first, and a second Sync must recover
  await page.goto(`${BASE}#league`);
  failPlayers = 1;
  await page.fill('#f-league', F.SLEEPER_LEAGUE);
  await page.click('form button[type=submit]');
  await page.waitForSelector("text=Couldn't load the player list", { timeout: 10000 });
  ok(true, `${width}: a failed player list load says so`);
  await page.fill('#f-league', F.SLEEPER_LEAGUE);
  await page.click('form button[type=submit]');
  await page.waitForSelector('#view h3:text-is("League synced")', { timeout: 10000 });
  const pillText = await page.textContent('#league-pill');
  ok(pillText.includes('Sleeper · 10 teams · keeper'), `${width}: header pill after a Sleeper sync`, pillText + ' / ' + (await page.textContent('#view')).slice(-300));
  const stored = await page.evaluate(() => localStorage.getItem('rtc_league_state'));
  ok(stored && JSON.parse(stored).platform === 'sleeper' && JSON.parse(stored).teams.length === 10, `${width}: Sleeper league saved`);
  ok(!(await page.textContent('#view')).includes('problems'), `${width}: Sleeper sync passed its checks`);

  // reload shows the saved league without a new sync
  await page.reload();
  await page.waitForSelector('#view h3:text-is("League synced")');
  ok(await page.inputValue('#f-league') === F.SLEEPER_LEAGUE, `${width}: saved league shown after reload`);

  // ---------- Phase 2 tabs on the synced Sleeper league ----------
  const noNaN = async tab => { const t = await page.textContent('#view'); ok(!/NaN|undefined|Infinity/.test(t), `${width}: #${tab} shows no NaN / undefined`); };
  const noSide = async tab => ok(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), `${width}: #${tab} with a league has no sideways scroll`);
  await page.waitForSelector('#league-dash table tbody tr', { timeout: 10000 });
  ok(await page.locator('#league-dash table').first().locator('tbody tr').count() === 10, `${width}: standings list all 10 teams`);
  ok((await page.textContent('#league-dash')).includes('Playoff'), `${width}: standings show playoff odds`);
  await page.click('#league-dash button[data-view="weekly"]');
  await page.waitForSelector('text=Best lineup for week 15');
  ok(await page.locator('#league-dash h3:has-text("Best lineup") + div tbody tr').count() >= 9, `${width}: Weekly shows a full starting lineup`);
  await noNaN('league weekly'); await noSide('league weekly');
  await page.click('#league-dash button[data-view="ros"]');
  await page.waitForSelector('#league-dash h3:text-is("Power rankings")');
  ok((await page.textContent('#league-dash')).includes('Wk 17'), `${width}: ROS shows the playoff weeks matrix`);
  await noNaN('league ros'); await noSide('league ros');
  await page.reload();
  await page.waitForSelector('#league-dash h3:text-is("Power rankings")');
  ok(true, `${width}: the Weekly / ROS choice is remembered`);

  await page.goto(`${BASE}#chart`);
  await page.waitForSelector('#view table tbody tr td');
  const chartRows = await page.locator('#view tbody tr:has(td.font-semibold)').count();
  ok(chartRows >= 100, `${width}: chart lists players`, String(chartRows));
  ok((await page.textContent('#view')).includes('Tier 1'), `${width}: chart shows tiers`);
  await page.click('#view button[aria-pressed]:text-is("K")');
  const kRows = await page.locator('#view tbody tr:has(td.font-semibold)').allTextContents();
  ok(kRows.length > 0 && kRows.every(t => / K\d/.test(' ' + t) || t.includes('K')), `${width}: position filter (K) works, kickers valued`);
  await page.click('#view button[aria-pressed]:text-is("All")');
  await page.fill('#view input[type=search]', 'Test QB 1001');
  ok(await page.locator('#view tbody tr:has(td.font-semibold)').count() === 1, `${width}: chart search finds one player`);
  await noNaN('chart'); await noSide('chart');

  await page.goto(`${BASE}#calc`);
  await page.waitForSelector('section[aria-label="Side A"] select');
  const pickFirst = async (side, label) => { const sel = page.locator(`section[aria-label="Side ${side}"] select[aria-label^="${label}"]`); const v = await sel.locator('option').nth(1).getAttribute('value'); await sel.selectOption(v); };
  await pickFirst('A', 'From');
  await pickFirst('B', 'From');
  await page.waitForSelector('[data-verdict]');
  ok(/Fair|edge|wins this trade/.test(await page.textContent('[data-verdict]')), `${width}: calc gives a verdict`);
  { // (Dec 24) the record under it: in redraft mode, not for a fair trade, never in keeper mode
    const look = async () => [await page.getAttribute('[data-verdict]', 'data-verdict'), await page.locator('[data-record]').count(), await page.locator('#view button[aria-pressed="true"]:text-is("Keeper")').count()], right = ([kind, n, keeper]) => n === (kind === 'even' || keeper ? 0 : 1), one = await look();
    await page.click('#view button[aria-pressed]:text-is("Redraft")'); const two = await look(); ok(right(one) && right(two) && !two[2], `${width}: the calc's record is under a verdict that favors a side`, JSON.stringify([one, two]));
    if (one[2]) await page.click('#view button[aria-pressed]:text-is("Keeper")');
  }
  ok((await page.textContent('#view')).includes('Projected starting lineup'), `${width}: calc shows the lineup impact`);
  ok(await page.isVisible('section[aria-label="Side A"] select[aria-label="Next year\'s picks"]'), `${width}: keeper league opens in Keeper mode with next year's picks`);
  await pickFirst('A', "Next year's picks");
  ok((await page.textContent('section[aria-label="Side A"]')).includes('2027 1st'), `${width}: a next-year pick can be added`);
  { const sa = await page.textContent('section[aria-label="Side A"]'); ok(/keeper( \+|: can.t be kept)/.test(sa), `${width}: keeper surplus badges (a value, or "can't be kept")`, [...await page.$$eval('section[aria-label="Side A"] li', l => l.map(x => x.textContent))].join(' / ')); }
  await noNaN('calc keeper'); await noSide('calc');
  await page.click('button[aria-pressed]:text-is("Redraft")');
  ok(!(await page.textContent('section[aria-label="Side A"]')).includes('2027 1st') && !(await page.isVisible('select[aria-label="Next year\'s picks"]')), `${width}: Redraft mode hides picks`);
  await noNaN('calc redraft');
  // changing Side A's team clears Side B (its players came from A's old team) and keeps Side A's (from B's team)
  const countItems = side => page.locator(`section[aria-label="Side ${side}"] ul li`).count();
  const beforeA = await countItems('A');
  const selA = page.locator('section[aria-label="Side A"] select[aria-label="Side A team"]');
  const other = await selA.locator('option').nth(2).getAttribute('value');
  await selA.selectOption(other);
  ok(await countItems('B') === 0 && await countItems('A') === beforeA && beforeA > 0, `${width}: changing Side A's team clears Side B, keeps Side A`, `${beforeA} -> ${await countItems('A')}, B ${await countItems('B')}`);
  // Weekly: the report page in a frame gets the synced league's owners (its All / My roster / Free agents switch shows), and
  // a tapped name opens the Trade Chart searched for him
  {
    // (Dec 24) Find a trade: at most five swaps, each fair and good for both lineups; one opens in the calc
    // the made-up league's trade deadline was Week 13: no search, and the page says why. Then without one
    const reopen = async f => { await page.evaluate(g => { const x = JSON.parse(localStorage.getItem('rtc_league_state')); x.settings.trades = g; localStorage.setItem('rtc_league_state', JSON.stringify(x)); }, f); await page.goto(`${BASE}#league`); await page.goto(`${BASE}#calc`); };
    await page.goto(`${BASE}#league`); await page.goto(`${BASE}#calc`); await page.waitForSelector('section[aria-label="Side A"] select');
    const wkNow = await page.evaluate(() => JSON.parse(localStorage.getItem('rtc_league_state')).currentWeek);
    ok(wkNow > 13 ? /trade deadline was week 13/.test(await page.textContent('#view')) && await page.locator('[data-find]').count() === 0 : await page.locator('[data-find]').count() === 1, `${width}: past the trade deadline there's no search (week ${wkNow})`);
    await reopen({ off: false, lastWeek: null }); await page.waitForSelector('[data-find]'); await page.click('[data-find]'); await page.waitForFunction(() => { const b = document.querySelector('[data-find]'); return b && !b.disabled; }, null, { timeout: 60000 });
    const n = await page.locator('[data-swap]').count(), text = await page.locator('[data-swap]').allTextContents(); ok(n >= 1 && n <= 5 && text.every(x => /Give .+Get .+ from .+Projected lineup: .+ \+\d/.test(x.replace(/\s+/g, ' '))), `${width}: the trade finder lists swaps`, JSON.stringify(text).slice(0, 300));
    if (n) { await page.click('[data-swap] button'); const v = await page.getAttribute('[data-verdict]', 'data-verdict'), im = await page.textContent('#view'); ok(['even', 'slight'].includes(v) && (im.match(/pts \(\+/g) || []).length === 2, `${width}: the swap opens in the calc: fair, and both lineups go up`, v); }
    await noSide('calc with the finder');
  }
  await page.goto(`${BASE}#weekly`);
  const rf = page.frameLocator('#report-frame');
  ok(await rf.locator('#ownSeg:not([hidden])').waitFor({ timeout: 10000 }).then(() => true, () => false), `${width}: Weekly Report gets the league's owners`);
  ok(await page.evaluate(() => document.querySelector('#report-frame').contentDocument.documentElement.classList.contains('in-frame')), `${width}: report knows it's embedded`);
  const nm = rf.locator('button.n-name, .n-name[data-pl]').first();
  const who = await nm.getAttribute('data-pl');
  await nm.click();
  await page.waitForFunction(() => location.hash === '#chart', null, { timeout: 5000 }).catch(() => {});
  ok(await page.waitForSelector('#view input[type=search]', { timeout: 5000 }).then(() => page.inputValue('#view input[type=search]'), () => null) === who, `${width}: a name in the Weekly Report opens the Trade Chart searched for him`, who);

  // Stats: the copied page gets the league (scoring label, My team filter on), its four sub-tabs draw, the selected one is
  // orange, and a tapped player opens the Trade Chart searched for him
  {
    const before = errors.length;
    await page.goto(`${BASE}#stats`);
    const sf = page.frameLocator('#stats-frame');
    ok(await sf.locator('#statsScoring').filter({ hasText: 'your league' }).waitFor({ timeout: 10000 }).then(() => true, () => false), `${width}: Stats page uses the league's scoring`);
    ok(await sf.locator('#statsOwner').isEnabled(), `${width}: Stats page knows the teams (My team / Free agents filter on)`);
    ok(await sf.locator('#statsBox tbody tr, #stCards [data-statsopen], #stCards button').first().waitFor({ timeout: 10000 }).then(() => true, () => false), `${width}: Stats players table / cards drawn`);
    for (const [sub, pane] of [['stream', '#streamPane'], ['usage', '#usagePane'], ['proj', '#projPane']]) {
      await sf.locator(`[data-statssub="${sub}"]`).click();
      const drawn = await sf.locator(pane).evaluate(el => new Promise(res => { let n = 0; const t = setInterval(() => { if ((!el.classList.contains('hidden') && el.textContent.trim().length > 40 && !/^Loading/.test(el.textContent.trim())) || ++n > 50) { clearInterval(t); res(!el.classList.contains('hidden') && el.textContent.trim().slice(0, 60)); } }, 100); })).catch(e => 'err ' + e.message);
      const orange = await sf.locator(`[data-statssub="${sub}"]`).evaluate(el => [el.className, getComputedStyle(el).backgroundColor].join(' / ')).catch(e => 'err ' + e.message);
      ok(!!drawn && !/^err/.test(drawn) && !/^Loading/.test(drawn) && /\bacc\b/.test(orange) && /rgb\((184, 86, 54|160, 70, 40)\)$/.test(orange), `${width}: Stats ${sub} draws, its button orange`, `${drawn} | ${orange}`);
    }
    // the Stats page follows the site's light / dark setting (Gemini, Dec 19: the theme message was missing)
    await page.evaluate(() => document.documentElement.classList.add('dark'));
    await page.goto(`${BASE}#league`); await page.goto(`${BASE}#stats`);
    await page.evaluate(() => document.documentElement.classList.add('dark'));   // a fresh page load clears it; set before the frame asks
    await page.frameLocator('#stats-frame').locator('#statsScoring').filter({ hasText: 'your league' }).waitFor({ timeout: 15000 }).catch(() => {});
    const darkOk = await page.waitForFunction(() => document.querySelector('#stats-frame')?.contentDocument?.documentElement.classList.contains('dark'), null, { timeout: 8000 }).then(() => true, () => false);
    ok(darkOk, `${width}: Stats page gets the dark theme from the site`, await page.evaluate(() => [document.documentElement.className, location.hash, document.querySelector('#stats-frame')?.contentDocument?.documentElement.className].join(' | ')));
    await page.evaluate(() => document.documentElement.classList.remove('dark'));
    ok(errors.length === before, `${width}: no page errors on the Stats tab`, errors.slice(before).join(' | '));
    await sf.locator('[data-statssub="players"]').click();
    const btn = sf.locator('[data-statsopen], [data-stcard]').first();
    const who = await btn.evaluate(el => { const tr = el.closest('tr'); return el.dataset.stname || (tr && tr.querySelector('.st-pin') ? tr.querySelector('.st-pin').textContent : el.textContent); }).catch(() => '');
    // the table's name button (desktop) or card (phone) opens the dynasty card there; here any [data-player] / stats card
    const card = sf.locator('#statsBox [data-player], #statsBox [data-stcard], #stCards [data-player], #stCards [data-stcard]').first();
    const nm = await card.evaluate(el => el.dataset.stname || el.textContent.trim()).catch(() => '');
    await card.click().catch(() => {});
    await page.waitForFunction(() => location.hash === '#chart', null, { timeout: 5000 }).catch(() => {});
    const q = await page.waitForSelector('#view input[type=search]', { timeout: 5000 }).then(() => page.inputValue('#view input[type=search]'), () => null);
    ok(!!q && nm.includes(q), `${width}: a player tapped on the Stats page opens the Trade Chart searched for him`, `${q} / ${nm} / ${who}`);
  }

  // Trade Calc reads the Keepers tab's saved rules for this league (Gemini, Dec 19)
  {
    await page.evaluate(lid => localStorage.setItem('rtc_keeper_rules', JSON.stringify({ [lid]: { minRoundCost: 8 } })), F.SLEEPER_LEAGUE);
    await page.goto(`${BASE}#league`); await page.goto(`${BASE}#calc`);
    ok(await page.waitForFunction(() => /never later than an 8th/.test(document.getElementById('view').textContent), null, { timeout: 8000 }).then(() => true, () => false), `${width}: Trade Calc uses the Keepers tab's saved rules`);
    // the undrafted round follows the calc's own step (Gemini, Dec 19): 3 rounds earlier from round 10 = a 7th
    await page.evaluate(() => { const sel = document.querySelector('[aria-label="Keeper round rule"]'); if (sel) { sel.value = '-3'; sel.dispatchEvent(new Event('change')); } });
    ok(/undrafted: a 7th/.test(await page.textContent('#view')), `${width}: Trade Calc undrafted hint follows its round step`);
    await page.evaluate(() => localStorage.removeItem('rtc_keeper_rules'));
  }

  // Keepers
  await page.goto(`${BASE}#keepers`);
  await page.waitForSelector('section[aria-label="Pick ownership"]');
  const boards = page.locator('section[data-team]');
  ok(await boards.count() === 10, `${width}: keeper board for all 10 teams`);
  const keptCounts = await page.locator('[data-kept]').evaluateAll(els => els.map(e => Number(e.dataset.kept)));
  ok(keptCounts.every(n => n <= 1), `${width}: no team over its 1 keeper`, keptCounts.join());
  ok(await page.isVisible('section[aria-label="Keeper crunch"]') && await page.isVisible('section[aria-label="Rental sellers"]'), `${width}: Keeper crunch and Rental sellers`);
  ok(await page.locator('section[aria-label="Pick ownership"] tbody tr').count() === 10 && await page.locator('section[aria-label="Pick ownership"] td[data-picks="2"]').count() === 1 && await page.locator('section[aria-label="Pick ownership"] td[data-picks="0"]').count() === 1, `${width}: pick grid shows the traded 2027 2nd (one 2, one 0)`);
  // tick an unkept, eligible player on the first board: he's locked in and his team now keeps him
  const firstBoard = boards.first();
  const box = firstBoard.locator('input[type=checkbox]:not(:checked):not([disabled])').first();
  if (await box.count()) {
    const label = await box.getAttribute('aria-label');
    await page.locator(`input[aria-label="${label}"]`).click();   // by name: the board redraws after each click
    await page.waitForSelector(`input[aria-label="${label}"]:checked`);
    ok((await page.textContent('#view')).includes('Clear 1 lock'), `${width}: ticking a player locks him in and the board recalculates`);
    await page.click('text=Clear 1 lock');
    ok(!(await page.textContent('#view')).includes('Clear 1 lock'), `${width}: locks can be cleared`);
  } else ok(false, `${width}: an eligible unkept player to tick`);
  await noNaN('keepers'); await noSide('keepers');

  // Buy & Sell
  await page.goto(`${BASE}#buysell`);
  await page.waitForSelector('section[aria-label="Buy Low"]');
  ok(await page.locator('section[aria-label="Buy Low"] li').count() > 0 && await page.locator('section[aria-label="Sell High"] li').count() > 0, `${width}: Buy Low and Sell High boards have players`);
  await page.locator('section[aria-label="Buy Low"] summary').first().click();
  ok((await page.textContent('section[aria-label="Buy Low"]')).includes('Role Forecast'), `${width}: a card opens to its Role Forecast and expected-points breakdown`);
  ok((await page.textContent('#view')).includes('Left off'), `${width}: players missing an input are counted`);
  await noNaN('buysell'); await noSide('buysell');

  // Waivers: nothing listed may be on a roster or IR (the gate, on the page)
  await page.goto(`${BASE}#waivers`);
  await page.waitForSelector('[data-fa-count]');
  const st = JSON.parse(await page.evaluate(() => localStorage.getItem('rtc_league_state')));
  const takenNames = new Set(st.teams.flatMap(t => [...t.roster, ...t.ir]).map(id => st.players[id]?.name).filter(Boolean));
  const listed = await page.locator('#view td span.font-medium, #view li span.font-medium').allTextContents();
  ok(listed.length > 10 && listed.every(n => !takenNames.has(n)), `${width}: Waivers lists only free agents (none rostered or on IR)`, listed.filter(n => takenNames.has(n)).slice(0, 3).join());
  const teamSel = page.locator('#view select[aria-label="Your team"]');
  await teamSel.selectOption(await teamSel.locator('option').last().getAttribute('value'));   // the weakest made-up roster
  { const v = await page.textContent('#view'), cells = await page.locator('[data-paid] tbody td').allTextContents(); ok(v.includes('Who to bid on') && /You have \$\d+ of \$\d+ left/.test(v) && cells.length === 16 && cells.every((c, i) => (i % 4 ? /^\$\d+$/.test(c) : /^(QB|RB|WR|TE)$/.test(c))) && !/NaN|undefined|—/.test(cells.join()), `${width}: FAAB league: who to bid on, the money left, and what it took in other leagues`, cells.join()); }
  // (Dec 23) a full roster: every bid names somebody on that team to drop; the engine's own numbers are in check_moments_engine.mjs
  const lastTeam = st.teams.find(t => t.teamId === String(st.teams.length)) || st.teams.at(-1), spotsOf = st.settings.starterSlots.reduce((a, x) => a + x.count, 0) + st.settings.benchSlots, fullUp = lastTeam.roster.length >= spotsOf;
  const dropped = await page.locator('[data-drop]').evaluateAll(l => l.map(x => x.dataset.drop)), nBids = await page.locator('#view table').first().locator('tbody tr').count();
  ok(fullUp ? dropped.length === nBids && dropped.every(id => lastTeam.roster.includes(id)) && (await page.textContent('#view')).includes('after dropping the player named') : dropped.length === 0, `${width}: bids name a drop only when the roster is full (${lastTeam.roster.length} of ${spotsOf} spots)`, `${dropped.length} of ${nBids}`);
  ok(await page.isVisible('section[aria-label="K streamers"]') && (await page.textContent('#view')).includes('Role Forecaster stashes'), `${width}: streamers and stashes`);
  ok(await page.locator('section[aria-label="K streamers"] li').count() > 0 && await page.locator('section[aria-label="DST streamers"] li').count() > 0, `${width}: K and DST streamers filled (Schedule Edge)`);
  await noNaN('waivers'); await noSide('waivers');

  // Cheat Sheet: every position, availability marks, ROS / Weekly toggle, hide others
  await page.goto(`${BASE}#cheatsheet`);
  await page.waitForSelector('[data-col="QB"] [data-player]');
  ok((await page.locator('[data-col]').evaluateAll(c => c.map(x => x.dataset.col))).join() === 'QB,RB,WR,TE,K,DST', `${width}: Cheat Sheet has every position`);
  const stc = await page.locator('#view [data-status]').evaluateAll(l => l.map(x => x.dataset.status));
  ok(['mine', 'free', 'other'].every(k => stc.includes(k)), `${width}: yours, free agents and other teams marked`);
  const stc2 = JSON.parse(await page.evaluate(() => localStorage.getItem('rtc_league_state')));
  const freeIds = await page.locator('#view [data-status="free"]').evaluateAll(l => l.map(x => x.dataset.player));
  const taken = new Set(stc2.teams.flatMap(t => [...t.roster, ...t.ir]));
  ok(freeIds.length > 0 && freeIds.every(id => !taken.has(id)), `${width}: a player marked available is on no roster or IR`);
  await page.click('[data-mode="week"]');
  await page.waitForSelector('select[data-week]');
  ok(await page.locator('[data-col="RB"] [data-player]').count() > 0 && (await page.textContent('#view')).includes('Players without a game that week'), `${width}: Weekly rankings with a week picker`);
  await page.check('[data-hide]');
  const st3 = await page.locator('#view [data-status]').evaluateAll(l => l.map(x => x.dataset.status));
  ok(st3.length > 0 && st3.every(k => k === 'mine' || k === 'free'), `${width}: Hide others leaves yours and the available ones`);
  await page.selectOption('select[data-vs]', { index: 1 });
  const st4 = await page.locator('#view [data-status]').evaluateAll(l => l.map(x => x.dataset.status));
  ok(st4.length > 0 && st4.every(k => k === 'mine' || k === 'vs') && st4.includes('vs'), `${width}: compare with a team`);
  await page.uncheck('[data-hide]'); await page.selectOption('select[data-vs]', 'free'); await page.click('[data-mode="ros"]');
  await page.click('[data-pos="K"]');
  ok((await page.locator('[data-col]').count()) === 1 && await page.locator('[data-col="K"] [data-player]').count() > 0, `${width}: one position at a time (K filled)`);
  await page.click('[data-pos="All"]');
  await noNaN('cheatsheet'); await noSide('cheatsheet');

  await page.goto(`${BASE}#league`);
  await page.waitForSelector('#view h3:text-is("League synced")');

  // public ESPN
  await page.selectOption('#f-platform', 'espn');
  ok(await page.isVisible('#f-season') && await page.isVisible('#f-private'), `${width}: ESPN shows season and private options`);
  await page.fill('#f-league', String(F.ESPN_LEAGUE));
  await page.click('form button[type=submit]');
  await page.waitForFunction(() => document.getElementById('league-pill').textContent.startsWith('ESPN'), null, { timeout: 10000 });
  ok(JSON.parse(await page.evaluate(() => localStorage.getItem('rtc_league_state'))).platform === 'espn', `${width}: public ESPN league saved`);
  await page.goto(`${BASE}#keepers`);
  await page.waitForSelector('section[aria-label="Keeper crunch"]');
  ok(await page.locator('section[aria-label="Pick ownership"]').count() === 0 && (await page.textContent('#view')).includes('price plus $'), `${width}: auction keeper league: dollar costs, no snake pick grid`);
  await noNaN('keepers espn');
  await page.goto(`${BASE}#league`);
  await page.waitForSelector('#f-platform');

  // private ESPN: no proxy deployed yet, so it must say so, and the cookies must be gone from the page and storage
  await page.check('#f-private');
  await page.fill('#f-s2', 'S2-SECRET-VALUE-123');
  await page.fill('#f-swid', '{SWID-SECRET-GUID}');
  await page.click('form button[type=submit]');
  await page.waitForSelector('text=needs the ESPN proxy', { timeout: 10000 });
  ok(await page.inputValue('#f-s2') === '' && await page.inputValue('#f-swid') === '', `${width}: cookie fields cleared after a private sync`);
  const all = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
  ok(!all.includes('S2-SECRET') && !all.includes('SWID-SECRET'), `${width}: no cookie value in local or session storage`);
  ok(await page.getAttribute('#f-s2', 'type') === 'password' && await page.getAttribute('#f-s2', 'autocomplete') === 'off', `${width}: cookie fields are password fields, autocomplete off`);

  ok(errors.length === 0, `${width}: no page errors`, errors.slice(0, 3).join(' | '));
  await ctx.close();
}
await browser.close();
server.close();
console.log(`\n${pass} passed, ${fails.length} failed`);
for (const f of fails) console.log('FAIL:', f);
process.exit(fails.length ? 1 : 0);
