// Draft tab in a browser (Phase 4 gate, live part): node tests/site/check_draft_page.mjs
// A made-up Sleeper league whose draft is under way: the board shows the keeper, then new picks show up on the board
// without a page reload (the page's clock is faked, so the 10-second polls run at once), only picks after lastPickSeen
// are taken, and polling stops when the draft ends. The "Next draft" view places planned keepers.
import fs from 'node:fs'; import http from 'node:http'; import path from 'node:path';
import { chromium } from 'playwright';
import * as F from '../state/fixtures.mjs';
import { rankBoard } from '../../assets/js/engines/preseason.js';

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

// the draft under way: picks 1-4 made (pick 1 a keeper); later reads add picks 5-6, then the rest and "complete"
const body = F.sleeperBodies(), L = F.SLEEPER_LEAGUE;
const dPath = Object.keys(body).find(k => /^\/draft\/[^/]+$/.test(k)), pPath = `${dPath}/picks`;
const allPicks = body[pPath];
let shown = 4, status = 'drafting', pickReads = 0, failNext = false, slowMs = 0, inFlight = 0, maxInFlight = 0;
body[`/league/${L}/drafts`] = [{ ...body[`/league/${L}/drafts`][0], status: 'drafting' }];
// a pick of this draft traded before it's made (Dec 23): team 4's 3rd belongs to team 6 now
body[`/league/${L}/traded_picks`] = [...body[`/league/${L}/traded_picks`], { season: '2026', round: 3, roster_id: 4, owner_id: 6, previous_owner_id: 4 }];
const draftBody = () => ({ ...body[dPath], status });
const picksBody = () => { pickReads++; return allPicks.slice(0, shown); };

// Tailwind is stubbed; the one class the sideways-scroll check depends on (the board's own scroll box) is added by hand
const PLAYERS = JSON.stringify(F.playersJson());   // the made-up league's players, so every pick resolves
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
for (const width of [1280, 390]) {
  shown = 4; status = 'drafting';
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  const errors = [];
  await ctx.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.hostname === '127.0.0.1') return u.pathname.endsWith('/data/players.json') ? route.fulfill({ contentType: 'application/json', body: PLAYERS }) : route.continue();
    if (u.hostname === 'api.sleeper.app') {
      const p = u.pathname.replace(/^\/v1/, '');
      if (p === pPath && failNext) { failNext = false; return route.fulfill({ status: 503, body: '' }); }
      if (p === pPath && slowMs) {
        inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
        return new Promise(res => setTimeout(res, slowMs)).then(() => { inFlight--; return route.fulfill({ contentType: 'application/json', body: JSON.stringify(picksBody()) }); });
      }
      const b = p === dPath ? draftBody() : p === pPath ? picksBody() : body[p];
      return b !== undefined ? route.fulfill({ contentType: 'application/json', body: JSON.stringify(b) }) : route.fulfill({ status: 404, body: '' });
    }
    return route.abort();
  });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await page.clock.install();
  await page.goto(`${BASE}#league`);
  await page.fill('#f-league', L); await page.click('form button[type=submit]');
  await page.waitForSelector('#view h3:text-is("League synced")');

  await page.goto(`${BASE}#draft`);
  await page.waitForSelector('[data-draft-status]');
  const filled = () => page.locator('[data-pick] [data-player]').count();
  ok(await page.getAttribute('[data-draft-status]', 'data-draft-status') === 'drafting', `${width}: draft under way`);
  ok(await filled() === 4, `${width}: four picks on the board`, String(await filled()));
  ok(await page.locator('[data-keeper="placed"]').count() === 1, `${width}: the keeper is marked on the board`);
  ok(await page.locator('[data-best] tbody tr').count() > 0, `${width}: best available listed`);
  if (width < 500) {
    const over = [];
    await page.addStyleTag({ content: '*{font-family:"DejaVu Sans",sans-serif !important}' });   // about the widest font a phone would fall back to
    for (const w of [390, 360]) { await page.setViewportSize({ width: w, height: 900 }); const [a, b] = await page.$eval('[data-best]', t => { const x = t.closest('.overflow-x-auto'); return [x.scrollWidth, x.clientWidth]; }); if (a > b + 1) over.push(`${w}: ${a} in ${b}`); }
    await page.setViewportSize({ width, height: 900 }); ok(!over.length, `${width}: every best-available column fits on a phone`, over.join());
  }
  // in the Pre-Season tab's order (this season's board), with its moves, odds and list badges
  ok(await page.getAttribute('[data-best-note]', 'data-best-note') === 'tab', `${width}: best available uses the Pre-Season tab's order`);

  {
    const st = await page.evaluate(() => JSON.parse(localStorage.getItem('rtc_league_state'))), set = (st.state || st).settings, season = (st.state || st).season;
    const b = JSON.parse(fs.readFileSync(path.join(ROOT, `data/preseason/${season}.json`), 'utf8')), md = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/preseason_model.json'), 'utf8'));
    const want = rankBoard(b.players, md.curves[String(season)], set).slice(0, 12).map(r => r.id), got = await page.$$eval('[data-best-player]', t => t.slice(0, 12).map(x => x.dataset.bestPlayer));
    ok(want.join() === got.join(), `${width}: the same order, top 12`, `${want.slice(0, 4)} / ${got.slice(0, 4)}`);
    ok(await page.locator('[data-best] [data-list-badge]').count() > 0 && /\d+%/.test(await page.textContent('[data-best] tbody tr')), `${width}: Target / Avoid badges and odds on the draft board`);
    await page.click('[aria-label="Best available"] button:text-is("K")');
    ok(await page.locator('[data-best] tbody tr').count() > 5, `${width}: kickers by ADP on the draft board`);
    await page.click('[aria-label="Best available"] button:text-is("All")');
  }
  // traded picks: the cell stays in its first team's column (3.04) and names the team that has it; one trade, one arrow
  {
    const tr = await page.$$eval('[data-traded]', t => t.map(x => [x.dataset.pick, x.dataset.traded, x.textContent.trim(), x.title]));
    ok(tr.length === 1 && tr[0][0] === '24' && tr[0][1] === '6' && /^3\.04→ /.test(tr[0][2]) && / has this pick \(from /.test(tr[0][3]), `${width}: a traded pick shows who has it`, JSON.stringify(tr));
    ok(/arrow to the team that has it now/.test(await page.textContent('[aria-label="Draft board"]')), `${width}: the note explains the arrow`);
    ok(await page.$eval('[data-pick="20"]', x => x.textContent.trim()) === '2.10' && await page.$eval('[data-pick="12"]', x => x.textContent.trim()) === '2.02', `${width}: an open pick is labelled by its order in the round (snake: 2.10 is slot 1)`);
  }
  const navs = await page.evaluate(() => performance.getEntriesByType('navigation').length);
  await page.evaluate(() => { window.__marker = 1; });

  // two more picks: the next poll adds them without a reload
  shown = 6;
  await page.clock.runFor(10500);
  await page.waitForFunction(() => document.querySelectorAll('[data-pick] [data-player]').length === 6, null, { timeout: 5000 }).catch(() => {});
  ok(await filled() === 6, `${width}: a poll adds picks 5 and 6 to the board`, String(await filled()));
  ok(await page.evaluate(() => window.__marker === 1), `${width}: no page reload`);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('rtc_league_state')).draft);
  ok(saved.lastPickSeen === 6 && saved.picks.length === 6 && new Set(saved.picks.map(p => p.pickNo)).size === 6, `${width}: saved state: lastPickSeen 6, no pick twice`, `${saved.lastPickSeen}/${saved.picks.length}`);

  // a slow read: the next poll comes due while it's still out, and is skipped (one poll at a time)
  slowMs = 1500; maxInFlight = 0;
  await page.clock.runFor(10500); await page.waitForTimeout(100);
  await page.clock.runFor(10500); await page.waitForTimeout(100);
  await page.clock.runFor(10500); await page.waitForTimeout(2500);
  ok(maxInFlight === 1, `${width}: a slow poll isn't overlapped by the next one`, String(maxInFlight));
  slowMs = 0;
  ok(await filled() === 6, `${width}: still six picks after the slow polls (none twice)`, String(await filled()));

  // Sleeper down for one poll: a note shows, and goes once a poll works again
  failNext = true;
  await page.clock.runFor(10500);
  await page.waitForSelector('[data-poll-error]', { timeout: 5000 }).catch(() => {});
  ok(await page.locator('[data-poll-error]').count() === 1 && await filled() === 6, `${width}: a failed poll says so and keeps the board`);
  await page.clock.runFor(10500);
  await page.waitForSelector('[data-poll-error]', { state: 'detached', timeout: 5000 }).catch(() => {});
  ok(await page.locator('[data-poll-error]').count() === 0, `${width}: the note goes once a poll works`);

  // the draft ends: the rest arrive, the status flips, polling stops
  shown = allPicks.length; status = 'complete';
  await page.clock.runFor(10500);
  await page.waitForFunction(n => document.querySelectorAll('[data-pick] [data-player]').length === n, allPicks.length, { timeout: 5000 }).catch(() => {});
  ok(await filled() === allPicks.length, `${width}: every pick on the board once the draft ends`, String(await filled()));
  ok(await page.getAttribute('[data-draft-status]', 'data-draft-status') === 'complete', `${width}: status complete`);
  const reads = pickReads;
  await page.clock.runFor(35000); await page.waitForTimeout(200);
  ok(pickReads === reads, `${width}: polling stops after the draft ends`, `${reads} -> ${pickReads}`);

  // leaving the tab stops polling too (fresh draft under way)
  ok(errors.length === 0, `${width}: no page errors`, errors.slice(0, 3).join(' | '));
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${width}: no sideways page scroll (the board scrolls in its own box)`);
  await ctx.close();
}

// leaving the Draft tab stops polling
{
  shown = 4; status = 'drafting';
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.hostname === '127.0.0.1') return u.pathname.endsWith('/data/players.json') ? route.fulfill({ contentType: 'application/json', body: PLAYERS }) : route.continue();
    if (u.hostname === 'api.sleeper.app') {
      const p = u.pathname.replace(/^\/v1/, '');
      if (p === pPath && slowMs) { const ms = slowMs; inFlight++; return new Promise(res => setTimeout(res, ms)).then(() => { inFlight--; return route.fulfill({ contentType: 'application/json', body: JSON.stringify(picksBody()) }); }); }
      const b = p === dPath ? draftBody() : p === pPath ? picksBody() : body[p]; return b !== undefined ? route.fulfill({ contentType: 'application/json', body: JSON.stringify(b) }) : route.fulfill({ status: 404, body: '' });
    }
    return route.abort();
  });
  const page = await ctx.newPage();
  await page.clock.install();
  await page.goto(`${BASE}#league`); await page.fill('#f-league', L); await page.click('form button[type=submit]');
  await page.waitForSelector('#view h3:text-is("League synced")');
  await page.goto(`${BASE}#draft`); await page.waitForSelector('[data-draft-status]');
  // a slow poll is still out when the tab is left: its (now stale) copy isn't saved when it comes back
  const before = await page.evaluate(() => JSON.parse(localStorage.getItem('rtc_league_state')).draft.lastPickSeen);
  shown = 6; slowMs = 1500;
  await page.clock.runFor(10500); await page.waitForTimeout(100);
  ok(inFlight === 1, 'the slow poll is out when the tab is left', String(inFlight));
  await page.goto(`${BASE}#chart`); await page.waitForSelector('#view h2');
  await page.waitForTimeout(2500); slowMs = 0;
  ok(inFlight === 0, 'and it came back', String(inFlight));
  ok(await page.evaluate(() => JSON.parse(localStorage.getItem('rtc_league_state')).draft.lastPickSeen) === before, 'a poll still out when the tab is left doesn\'t save its stale copy', String(before));
  const reads = pickReads;
  await page.clock.runFor(10500); await page.clock.runFor(10500); await page.waitForTimeout(200);
  ok(pickReads <= reads + 1, 'leaving the Draft tab stops polling (at most the one already due)', `${reads} -> ${pickReads}`);
  await ctx.close();
}

// no Pre-Season files: the draft board still lists players, by market value
{
  shown = 4; status = 'drafting';
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.hostname === '127.0.0.1' && u.pathname.includes('/data/preseason')) return route.fulfill({ status: 404, body: '' });
    if (u.hostname === '127.0.0.1') return u.pathname.endsWith('/data/players.json') ? route.fulfill({ contentType: 'application/json', body: PLAYERS }) : route.continue();
    if (u.hostname === 'api.sleeper.app') { const p = u.pathname.replace(/^\/v1/, ''), b = p === dPath ? draftBody() : p === pPath ? picksBody() : body[p]; return b !== undefined ? route.fulfill({ contentType: 'application/json', body: JSON.stringify(b) }) : route.fulfill({ status: 404, body: '' }); }
    return route.abort();
  });
  const page = await ctx.newPage();
  await page.goto(`${BASE}#league`); await page.fill('#f-league', L); await page.click('form button[type=submit]');
  await page.waitForSelector('#view h3:text-is("League synced")');
  await page.goto(`${BASE}#draft`); await page.waitForSelector('[data-draft-status]');
  ok(await page.getAttribute('[data-best-note]', 'data-best-note') === 'market' && await page.locator('[data-best] tbody tr').count() > 0, 'without the Pre-Season files, best available falls back to market value and says so');
  await ctx.close();
}

// a redraft league whose draft is done opens on its board (there's no next-draft plan)
{
  const rb = F.sleeperBodies({ type: 0 });
  rb[`/league/${L}`] = { ...rb[`/league/${L}`], settings: { ...rb[`/league/${L}`].settings, max_keepers: 1 } };   // a plain redraft league: Sleeper sends 1 for those (Dec 23)
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.hostname === '127.0.0.1') return u.pathname.endsWith('/data/players.json') ? route.fulfill({ contentType: 'application/json', body: PLAYERS }) : route.continue();
    if (u.hostname === 'api.sleeper.app') { const p = u.pathname.replace(/^\/v1/, ''); return rb[p] !== undefined ? route.fulfill({ contentType: 'application/json', body: JSON.stringify(rb[p]) }) : route.fulfill({ status: 404, body: '' }); }
    return route.abort();
  });
  const page = await ctx.newPage();
  await page.goto(`${BASE}#league`); await page.fill('#f-league', L); await page.click('form button[type=submit]');
  await page.waitForSelector('#view h3:text-is("League synced")');
  await page.goto(`${BASE}#draft`); await page.waitForSelector('[data-draft-status]');
  ok(await page.getAttribute('[data-dview="live"]', 'aria-pressed') === 'true' && await page.locator('[data-dview="plan"]').count() === 0 && await page.locator('[data-pick] [data-player]').count() > 0,
    'redraft league, draft done: opens on its board, no next-draft tab');
  await ctx.close();
}

// next season's draft plan in a snake keeper league: the Pre-Season tab's order for that season, the date of its prices, and an
// alarm when the daily update has stopped (before kickoff)
{
  shown = 4; status = 'complete'; let old = false;
  const lg = body[`/league/${L}`], one = { ...body, [`/league/${L}`]: { ...lg, roster_positions: lg.roster_positions.map(x => (x === 'SUPER_FLEX' ? 'FLEX' : x)) } };   // one quarterback
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (old && u.hostname === '127.0.0.1' && /\/data\/preseason\/20\d\d\.json$/.test(u.pathname)) { const r = await route.fetch(), b = await r.json(); b.built = new Date(Date.now() - 5 * 864e5).toISOString(); return route.fulfill({ response: r, body: JSON.stringify(b) }); }
    if (u.hostname === '127.0.0.1') return u.pathname.endsWith('/data/players.json') ? route.fulfill({ contentType: 'application/json', body: PLAYERS }) : route.continue();
    if (u.hostname === 'api.sleeper.app') { const p = u.pathname.replace(/^\/v1/, ''), b = p === dPath ? draftBody() : p === pPath ? picksBody() : one[p]; return b !== undefined ? route.fulfill({ contentType: 'application/json', body: JSON.stringify(b) }) : route.fulfill({ status: 404, body: '' }); }
    return route.abort();
  });
  const page = await ctx.newPage();
  await page.goto(`${BASE}#league`); await page.fill('#f-league', L); await page.click('form button[type=submit]'); await page.waitForSelector('#view h3:text-is("League synced")');
  const season = await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('rtc_league_state')); return (s.state || s).season; }) + 1, file = path.join(ROOT, `data/preseason/${season}.json`);
  const open = async () => { await page.goto(`${BASE}#chart`); await page.goto(`${BASE}#draft`); await page.waitForSelector('[data-draft-status]'); await page.click('[data-dview="plan"]'); await page.waitForSelector('[data-best]'); };
  if (fs.existsSync(file) && JSON.parse(fs.readFileSync(file, 'utf8')).status === 'ready' && Date.now() < Date.UTC(season, 8, 5)) {
    await open(); ok(await page.getAttribute('[data-best-note]', 'data-best-note') === 'tab' && /Prices from [A-Z][a-z]{2} \d+\./.test(await page.textContent('[data-best-note]')) && await page.locator('[data-stale]').count() === 0, 'next draft: in the Pre-Season order, with the date of its prices', await page.textContent('[data-best-note]'));
    ok(/about as well as plain ADP, maybe a little better.*nobody took a second quarterback or tight end before round 10/.test(await page.textContent('[data-best-note]')), 'and says how sure that is, and what the test never did', await page.textContent('[data-best-note]'));
    old = true; await open(); ok(/something is wrong with the daily update/.test(await page.textContent('[data-stale]')), 'next draft: old prices raise an alarm before you pick');
  }
  await ctx.close();
}

// an auction keeper league: the badges sit next to dollar prices, so the page has to say what they are and that the prices are untested
{
  const ab = F.sleeperBodies(), dk = Object.keys(ab).find(k => /^\/draft\/[^/]+$/.test(k)), lk = `/league/${L}/drafts`;
  const auction = d => ({ ...d, type: 'auction', settings: { ...(d.settings || {}), budget: 200 } });
  ab[dk] = auction(ab[dk]); ab[lk] = [auction(ab[lk][0])];
  for (const width of [1280, 390]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 } }), errors = [];
    await ctx.route('**/*', route => {
      const u = new URL(route.request().url());
      if (u.hostname === '127.0.0.1') return u.pathname.endsWith('/data/players.json') ? route.fulfill({ contentType: 'application/json', body: PLAYERS }) : route.continue();
      if (u.hostname === 'api.sleeper.app') { const p = u.pathname.replace(/^\/v1/, ''); return ab[p] !== undefined ? route.fulfill({ contentType: 'application/json', body: JSON.stringify(ab[p]) }) : route.fulfill({ status: 404, body: '' }); }
      return route.abort();
    });
    const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message));
    await page.goto(`${BASE}#league`); await page.fill('#f-league', L); await page.click('form button[type=submit]');
    await page.waitForSelector('#view h3:text-is("League synced")');
    await page.goto(`${BASE}#draft`); await page.waitForSelector('[data-draft-status]'); await page.click('[data-dview="plan"]'); await page.waitForSelector('[data-prices]');
    ok(await page.locator('[data-prices] tbody tr').count() >= 40 && await page.locator('[data-prices] [data-list-badge]').count() > 0, `${width}, auction: prices with the Pre-Season badges`);
    const note = await page.textContent('[data-badge-note]');
    ok(await page.locator('[data-badge-note]').isVisible() && /tested in snake drafts\. They aren't part of these prices, which haven't been tested against real auctions\./.test(note), `${width}, auction: says the badges aren't price tests`, note);
    if (width < 500) {
      const over = [];
      await page.addStyleTag({ content: '*{font-family:"DejaVu Sans",sans-serif !important}' });   // about the widest font a phone would fall back to
    for (const w of [390, 360]) { await page.setViewportSize({ width: w, height: 900 }); const [a, b] = await page.$eval('[data-prices]', t => { const x = t.closest('.overflow-x-auto'); return [x.scrollWidth, x.clientWidth]; }); if (a > b + 1) over.push(`${w}: ${a} in ${b}`); }
      ok(!over.length, `${width}, auction: every price column fits on a phone`, over.join());
    }
    ok(!errors.length, `${width}, auction: no page errors`, errors.join(' | '));
    await ctx.close();
  }
}

await browser.close(); server.close();
console.log(`\n${pass} passed, ${fails.length} failed`);
for (const f of fails) console.log('FAIL:', f);
process.exit(fails.length ? 1 : 0);
