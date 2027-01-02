// Draft tab in a browser (Phase 4 gate, live part): node tests/site/check_draft_page.mjs
// A made-up Sleeper league whose draft is under way: the board shows the keeper, then new picks show up on the board
// without a page reload (the page's clock is faked, so the 3-second polls run at once), only picks after lastPickSeen
// are taken, and polling stops when the draft ends. The "Next draft" view places planned keepers.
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

// the draft under way: picks 1-4 made (pick 1 a keeper); later reads add picks 5-6, then the rest and "complete"
const body = F.sleeperBodies(), L = F.SLEEPER_LEAGUE;
const dPath = Object.keys(body).find(k => /^\/draft\/[^/]+$/.test(k)), pPath = `${dPath}/picks`;
const allPicks = body[pPath];
let goneDraft = false, shown = 4, status = 'drafting', pickReads = 0, failNext = false, slowMs = 0, inFlight = 0, maxInFlight = 0;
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
      if (goneDraft && (p === pPath || p === dPath)) return route.fulfill({ status: 404, body: '' });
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
  // in ADP order (this season's board), with the Pre-Season tab's odds and Target / Avoid badges, and no dart throws
  ok(await page.getAttribute('[data-best-note]', 'data-best-note') === 'tab', `${width}: best available uses the Pre-Season tab's board`);

  {
    const season = await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('rtc_league_state')); return (s.state || s).season; }), b = JSON.parse(fs.readFileSync(path.join(ROOT, `data/preseason/${season}.json`), 'utf8'));
    const got = await page.$$eval('[data-best-player]', t => t.slice(0, 12).map(x => x.dataset.bestPlayer)), on = new Set(allPicks.slice(0, 4).map(p => p.player_id));
    const want = [...b.players].filter(p => !on.has(p.id)).sort((a, c) => (a.adp_sf || a.adp) - (c.adp_sf || c.adp)).slice(0, 12).map(p => p.id);
    ok(want.join() === got.join(), `${width}: ADP order, top 12, whatever our calls say`, `${want.slice(0, 4)} / ${got.slice(0, 4)}`);
    ok(await page.locator('[data-best] [data-list-badge]').count() > 0 && /\d+%/.test(await page.textContent('[data-best] tbody tr')), `${width}: Target / Avoid badges and odds on the draft board`);
    ok(await page.locator('[data-list-badge="dart"]').count() === 0, `${width}: no dart throws on the Draft tab`);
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

  // every 3 seconds while the draft is on, and at once when the page comes back to the front
  { const a = pickReads; for (let i = 0; i < 4; i++) { await page.clock.runFor(3000); await page.waitForTimeout(120); } ok(pickReads - a >= 3 && pickReads - a <= 5, `${width}: a live draft is read every 3 seconds`, String(pickReads - a));
    const b = pickReads; await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await page.waitForTimeout(200); ok(pickReads === b + 1, `${width}: and at once when the page comes back to the front`, String(pickReads - b)); }

  // a slow read: the next poll comes due while it's still out, and is skipped (one poll at a time)
  slowMs = 1500; maxInFlight = 0;
  await page.clock.runFor(4500); await page.waitForTimeout(100);
  await page.clock.runFor(4500); await page.waitForTimeout(100);
  await page.clock.runFor(4500); await page.waitForTimeout(2500);
  ok(maxInFlight === 1, `${width}: a slow poll isn't overlapped by the next one`, String(maxInFlight));
  slowMs = 0;
  ok(await filled() === 6, `${width}: still six picks after the slow polls (none twice)`, String(await filled()));
  // (Jan 2 2027) a read that never comes back is given up after 15 seconds, and the next one works: it used to stop the live draft for good
  { slowMs = 600000; await page.clock.runFor(3100); await page.waitForTimeout(150); const hung = pickReads; await page.clock.runFor(9000); await page.waitForTimeout(150); const still = pickReads; slowMs = 0;
    for (let i = 0; i < 8; i++) { await page.clock.runFor(3100); await page.waitForTimeout(120); } ok(still === hung && pickReads > hung && await filled() === 6, `${width}: a read that hangs is given up, and the next one works`, `${hung} ${still} ${pickReads}`); inFlight = 0; }

  // Sleeper down for one poll: a note shows, and goes once a poll works again
  failNext = true;
  await page.clock.runFor(10500);
  await page.waitForSelector('[data-poll-error]', { timeout: 5000 }).catch(() => {});
  ok(await page.locator('[data-poll-error]').count() === 1 && await filled() === 6, `${width}: a failed poll says so and keeps the board`);
  await page.clock.runFor(10500);
  await page.waitForSelector('[data-poll-error]', { state: 'detached', timeout: 5000 }).catch(() => {});
  ok(await page.locator('[data-poll-error]').count() === 0, `${width}: the note goes once a poll works`);

  // (Jan 2 2027) a pick undone comes off at the third read without it; a pick traded during the draft, and a league that started a new one, show within half a minute
  { shown = 5; await page.clock.runFor(3100); await page.waitForTimeout(250); await page.waitForTimeout(250); const one = await filled(); for (let i = 0; i < 2; i++) { await page.clock.runFor(3100); await page.waitForTimeout(250); } await page.waitForFunction(() => document.querySelectorAll('[data-pick] [data-player]').length === 5, null, { timeout: 4000 }).catch(() => {});
    ok(one === 6 && await filled() === 5, `${width}: a pick undone in the league comes off the board`, `${one} then ${await filled()}`); shown = 6;
    const tk = `/league/${L}/traded_picks`, lk = `/league/${L}`, keep = [body[tk], body[lk]]; body[tk] = [...keep[0], { season: '2026', round: 3, roster_id: 2, owner_id: 6, previous_owner_id: 2 }]; body[lk] = { ...keep[1], draft_id: 'a-new-draft' };
    for (let i = 0; i < 12; i++) { await page.clock.runFor(3100); await page.waitForTimeout(80); } await page.waitForSelector('[data-new-draft]', { timeout: 4000 }).catch(() => {});
    ok(await page.locator('[data-traded]').count() === 2 && await page.locator('[data-new-draft]').count() === 1, `${width}: a trade during the draft, and a new draft, show`, `${await page.locator('[data-traded]').count()} ${await page.locator('[data-new-draft]').count()}`);
    goneDraft = true; await page.clock.runFor(3100); await page.waitForTimeout(200); ok(await page.locator('[data-new-draft]').count() === 1 && await page.locator('[data-poll-error]').count() === 0, `${width}: the old draft gone from Sleeper: still says there's a new one`); goneDraft = false;
    [body[tk], body[lk]] = keep; for (let i = 0; i < 12; i++) { await page.clock.runFor(3100); await page.waitForTimeout(80); } ok(await page.locator('[data-new-draft]').count() === 0 && await page.locator('[data-traded]').count() === 1 && await filled() === 6, `${width}: and go again`, String(await filled())); }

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

// (Dec 24) Players and Odds: the drafted players are the grey tiles, the heat map has my open picks and nobody who's gone, and a new pick greys its
// tile at the next poll without a reload. The made-up league's first picks stand in for five players of this season's real board, so they're on the list.
for (const width of [1280, 390]) {
  shown = 4; status = 'drafting';
  const season = body[dPath].season, board0 = JSON.parse(fs.readFileSync(path.join(ROOT, `data/preseason/${season}.json`), 'utf8')), byAdp = [...board0.players].sort((a, b) => a.adp - b.adp);
  [0, 1, 4, 8, 13].forEach((at, i) => { byAdp[at].id = allPicks[i].player_id; });
  const ctx = await browser.newContext({ viewport: { width, height: 900 } }), errors = [];
  await ctx.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.hostname === '127.0.0.1') return u.pathname.endsWith('/data/players.json') ? route.fulfill({ contentType: 'application/json', body: PLAYERS }) : u.pathname.endsWith(`/data/preseason/${season}.json`) ? route.fulfill({ contentType: 'application/json', body: JSON.stringify(board0) }) : route.continue();
    if (u.hostname !== 'api.sleeper.app') return route.abort();
    const p = u.pathname.replace(/^\/v1/, ''), b = p === dPath ? draftBody() : p === pPath ? picksBody() : body[p];
    return b !== undefined ? route.fulfill({ contentType: 'application/json', body: JSON.stringify(b) }) : route.fulfill({ status: 404, body: '' });
  });
  const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message)); await page.clock.install();
  await page.goto(`${BASE}#league`); await page.fill('#f-league', L); await page.click('form button[type=submit]'); await page.waitForSelector('#view h3:text-is("League synced")');
  await page.goto(`${BASE}#draft`); await page.waitForSelector('[data-board]');
  {
    const board = async v => { await page.click(`[data-board="${v}"]`); }, gone = () => page.$$eval('[data-tile].gone', t => t.map(x => x.dataset.tile).sort().join());
    const on = await page.$$eval('[data-pick] [data-player]', t => t.map(x => x.dataset.player).sort().join());
    await board('players');
    const tiles = await page.$$eval('[data-tile]', t => t.map(x => x.dataset.tile)), listed = on.split(',').filter(x => tiles.includes(x)).sort().join();
    ok(tiles.length > 60 && await gone() === listed && listed.split(',').length === 4, `${width}: Players: the drafted players are the grey tiles`, `${await gone()} / ${on}`);
    ok(await page.$$eval('[data-tile]', t => t.every(x => /db-(qb|rb|wr|te|k|dst)/.test(x.className) && getComputedStyle(x).getPropertyValue('--pc').trim())), `${width}: every tile has its position's color in the built css`);
    // how far each one was from his spot, and who has slid: past his spot isn't enough, his odds to last this long must have been 25% or less
    const T = await page.$$eval('[data-tile]', t => t.slice(0, 24).map(x => ({ id: x.dataset.tile, spot: +x.querySelector('.db-sm span').textContent, end: x.querySelector('.db-sm:last-child').innerText.split(/\s+/).pop(), gone: x.classList.contains('gone'), slid: x.classList.contains('slid') })));
    const want = allPicks.slice(0, 4).map((p, i) => { const t = T.find(x => x.id === p.player_id), d = i + 1 - t.spot; return [t.end, t.end === 'keeper' ? 'keeper' : d > 0 ? `+${d}` : d < 0 ? `−${-d}` : 'even']; }), past = T.filter(x => !x.gone && x.spot < 5);
    ok(want.every(([a, b]) => a === b) && new Set(want.map(x => x[1])).size > 2, `${width}: Players: each drafted player's distance from his spot (${want.map(x => x[0]).join(', ')})`, JSON.stringify(want));
    ok(past.length === 2 && !T.some(x => x.slid), `${width}: Players: two are still there past their spots, at better odds than 25%, so neither is marked as slid`, JSON.stringify(past));
    await page.click('[data-tile]:not(.gone)'); ok(/ADP/.test(await page.textContent('[data-card]')) && /%/.test(await page.textContent('[data-card]')), `${width}: a tap opens his card with his odds`); await page.click('[data-tile][aria-expanded="true"]');
    shown = 5; await page.clock.runFor(10500); await page.waitForFunction(n => document.querySelectorAll('[data-tile].gone').length === n, listed.split(',').length + 1, { timeout: 5000 }).catch(() => {});
    ok((await gone()).split(',').length === listed.split(',').length + 1, `${width}: Players: a new pick greys his tile at the next poll`, await gone());
    const sl = await page.$$eval('[data-tile]', t => t.slice(0, 4).filter(x => !x.classList.contains('gone')).map(x => [x.classList.contains('slid'), x.innerText.split(/\s+/).pop()]));
    ok(sl.length === 2 && sl[0][0] && sl[0][1] === '+3' && !sl[1][0], `${width}: Players: one pick later the first of them is marked as slid (${sl[0]?.[1]}), the other isn't`, JSON.stringify(sl));
    if (width < 500) ok(await page.evaluate(() => [...document.querySelectorAll('[data-tile], [data-next], [data-wait] > div')].every(x => x.getBoundingClientRect().right <= innerWidth + 1)), `${width}: Players: nothing past the edge of the screen`);
    const pick = T.filter(x => !x.gone)[9].id; await page.click(`[data-tile="${pick}"]`); const card = await page.$$eval('[data-card] .hm', c => c.map(x => x.textContent.trim().split(' '))); await page.click('[data-tile][aria-expanded="true"]');
    await board('odds');
    const row = await page.evaluate(id => { const r = document.querySelector(`[data-odds="${id}"]`), H = [...document.querySelectorAll('.hm-t thead th')].slice(1).map(x => x.textContent); return r ? [...r.querySelectorAll('td.hm')].map((c, i) => [H[i], c.textContent]) : []; }, pick);
    ok(card.length > 1 && JSON.stringify(row.slice(0, card.length)) === JSON.stringify(card) && new Set(card.map(x => x[1])).size > 1, `${width}: Odds: his row reads the same as his card (${card.slice(0, 3).map(x => x.join(' ')).join(', ')})`, JSON.stringify([card, row]));
    const hm = await page.evaluate(() => ({ heads: [...document.querySelectorAll('.hm-t thead th')].slice(1).map(x => x.textContent), rows: [...document.querySelectorAll('[data-odds]')].map(x => x.dataset.odds), cells: [...document.querySelectorAll('.hm-t td.hm')].map(x => x.textContent), box: (b => [b.scrollWidth > b.clientWidth, b.getBoundingClientRect().right <= innerWidth + 1])(document.querySelector('.hm-t').parentElement) }));
    ok(hm.heads.length > 3 && hm.rows.length > 20 && hm.cells.length === hm.heads.length * hm.rows.length && hm.cells.every(x => /^([<>]?\d+%|—)$/.test(x)) && !on.split(',').some(x => hm.rows.includes(x)), `${width}: Odds: my open picks by players still there, a chance in every cell`, JSON.stringify([hm.heads, hm.rows.length, hm.cells.slice(0, 5)]));
    const sunk = await page.evaluate(() => { const e = document.querySelector('[data-sunk]'), low = [...document.querySelectorAll('[data-odds]')].filter(r => [...r.querySelectorAll('td.hm')].every(c => /^(<1|1|2)%$/.test(c.textContent))).length; return { n: e ? +e.dataset.sunk : 0, text: e?.textContent || '', low }; });
    ok(sunk.n > 0 && !sunk.low && /^Under 3% to reach \d+\.\d\d: /.test(sunk.text), `${width}: Odds: the ${sunk.n} players under 3% at every pick shown are named in one line, none has a row`, JSON.stringify(sunk));
    ok(hm.box[1], `${width}: the heat map scrolls in its own box`); ok(/Your next pick|on the clock/.test(await page.textContent('[data-next]')) && await page.locator('[data-wait] > div').count() === 4, `${width}: the next-pick panel, with what waiting costs at four positions`);
    await page.reload(); await page.waitForSelector('[data-board]'); ok(await page.locator('[data-heat]').count() === 1, `${width}: the view is remembered after a reload`);
    await board('picks'); ok(await page.locator('[data-pick] [data-player]').count() === 5, `${width}: back to Picks`);
    // the assistant: four positions in ADP order, nobody who's gone, what's still to start; Gone marks a man at the pick that's up, the league's own pick wins
    const see = () => page.evaluate(() => ({ men: [...document.querySelectorAll('[data-pos]')].map(t => [t.dataset.pos, [...t.querySelectorAll('[data-man]')].map(x => x.dataset.man)]), first: document.querySelector('[data-first]')?.dataset.first, last: document.querySelector('[data-last]')?.textContent || '', needs: document.querySelector('[data-needs]')?.textContent || '', lost: [...document.querySelectorAll('[data-lost]')].map(x => +x.dataset.lost) }));
    const price = new Map(board0.players.map(p => [p.id, p.adp_sf || p.adp])), posn = new Map(board0.players.map(p => [p.id, p.pos])), a1 = await see(), goneNow = new Set(allPicks.slice(0, 5).map(p => p.player_id));
    ok(a1.men.map(x => x[0]).join() === 'QB,RB,WR,TE' && a1.men.every(([p, m]) => m.length && m.length <= 3 && m.every((id, i) => posn.get(id) === p && !goneNow.has(id) && (!i || price.get(m[i - 1]) <= price.get(id)))), `${width}: assistant: the best left at each position, by ADP`, JSON.stringify(a1.men.map(([p, m]) => [p, m.map(id => [id, price.get(id), goneNow.has(id)])])));
    ok(/^Still to start: .*\d+ picks? left\.$/.test(a1.needs) && a1.lost.length === 4 && a1.first, `${width}: assistant: what's still to start, and what waiting costs`, JSON.stringify([a1.needs, a1.lost]));
    ok(!/take him|take next|we'd take/i.test(await page.textContent('[data-next]')) && /about tied plain ADP/.test(await page.textContent('[data-next]')), `${width}: assistant: says our calls about tied ADP, and never "take him"`);
    ok(/in one-QB leagues, 2012–2026.*Superflex drafts are untested\./.test(await page.textContent('[data-next]')), `${width}: assistant: a superflex league is told its drafts are untested`);
    await page.click(`[data-man="${a1.first}"] [data-gone]`); const a2 = await see();
    ok(!a2.men.flat(2).includes(a1.first) && a2.first !== a1.first && /marked by you/.test(a2.last) && await page.locator('[data-pick="6"] [data-player]').count() === 1, `${width}: Gone: he leaves the list and stands at the pick that was up`, a2.last);
    ok(await page.evaluate(() => JSON.parse(localStorage.getItem('rtc_league_state')).draft.picks.length) === 5, `${width}: Gone: the synced league isn't changed`);
    await page.reload(); await page.waitForSelector('[data-undo]'); ok((await see()).first === a2.first, `${width}: Gone: remembered after a reload`);
    await page.click('[data-undo]'); ok((await see()).first === a1.first && await page.locator('[data-undo]').count() === 0, `${width}: Undo brings him back`);
    // (Jan 2 2027) marked past your last pick by mistake: the card says so and Undo is still there
    const end = await page.evaluate(() => { let k = 0; while (k < 400 && !document.querySelector('[data-next="none"]')) { const b = document.querySelector('[data-next="1"] [data-gone]'); if (!b) break; b.click(); k++; } return [k, document.querySelector('[data-next]')?.dataset.next, !!document.querySelector('[data-undo]')]; });
    ok(end[0] > 5 && end[1] === 'none' && end[2], `${width}: Gone past my last pick: no picks left, and Undo stays`, JSON.stringify(end)); await page.click('[data-undo]'); ok(await page.locator('[data-next="1"]').count() === 1, `${width}: and Undo brings the card back`);
    await page.evaluate(() => localStorage.removeItem('rtc_draft_hand_v1')); await page.reload(); await page.waitForSelector('[data-next]'); ok((await see()).first === a1.first, `${width}: and a clean start again`);
    await page.click(`[data-man="${a1.first}"] [data-gone]`); shown = 6; await page.clock.runFor(10500); await page.waitForSelector('[data-undo]', { state: 'detached', timeout: 5000 }).catch(() => {}); const a3 = await see();
    ok(a3.men.flat(2).includes(a1.first) && !/marked by you/.test(a3.last) && await page.evaluate(() => localStorage.getItem('rtc_draft_hand_v1')) === null, `${width}: the league says somebody else went there: its pick stands, the mark is dropped`, JSON.stringify([a1.first, a3.first, a3.last, a3.men]));
    if (width < 500) for (const w of [390, 360]) { await page.setViewportSize({ width: w, height: 900 }); ok(await page.evaluate(() => [...document.querySelectorAll('[data-next] *')].every(x => x.getBoundingClientRect().right <= innerWidth + 1)) , `${w}: assistant: nothing past the edge of the screen`); }
  }
  ok(!errors.length, `${width}: Players and Odds: no page errors`, errors.slice(0, 3).join(' | '));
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
    await open(); ok(await page.getAttribute('[data-best-note]', 'data-best-note') === 'tab' && /ADP from [A-Z][a-z]{2} \d+\./.test(await page.textContent('[data-best-note]')) && await page.locator('[data-stale]').count() === 0, 'next draft: in ADP order, with the date of its prices', await page.textContent('[data-best-note]'));
    ok(/In ADP order\..*we about tied plain ADP, so use them to break a tie\./.test(await page.textContent('[data-best-note]')), 'and says what our calls are worth', await page.textContent('[data-best-note]'));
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

// an auction under way: the assistant's money, needs and prices are the page's own tables', and follow each sale
{
  const ab = F.sleeperBodies(), dk = Object.keys(ab).find(k => /^\/draft\/[^/]+$/.test(k)), lk = `/league/${L}/drafts`, lg = `/league/${L}`;
  const auction = d => ({ ...d, type: 'auction', status: 'drafting', settings: { ...(d.settings || {}), budget: 200 } }); ab[dk] = auction(ab[dk]); ab[lk] = [auction(ab[lk][0])];
  ab[lg] = { ...ab[lg], roster_positions: ab[lg].roster_positions.filter(p => p !== 'SUPER_FLEX' && p !== 'DL') };   // one quarterback: the prices real rooms paid
  const own = ab[`/league/${L}/rosters`], sold = Array.from({ length: 32 }, (_, i) => ({ pick_no: i + 1, round: 1 + Math.floor(i / own.length), roster_id: own[i % own.length].roster_id, player_id: own[i % own.length].players[Math.floor(i / own.length)], is_keeper: null, metadata: { amount: String(i < 12 ? 40 - i : 9) } })); let n = 20; Object.defineProperty(ab, `${dk}/picks`, { get: () => sold.slice(0, n) });
  for (const width of [1280, 390]) {
    n = 20; const ctx = await browser.newContext({ viewport: { width, height: 900 } }), errors = [];
    await ctx.route('**/*', route => { const u = new URL(route.request().url());
      if (u.hostname === '127.0.0.1') return u.pathname.endsWith('/data/players.json') ? route.fulfill({ contentType: 'application/json', body: PLAYERS }) : route.continue();
      if (u.hostname === 'api.sleeper.app') { const p = u.pathname.replace(/^\/v1/, ''); return ab[p] !== undefined ? route.fulfill({ contentType: 'application/json', body: JSON.stringify(ab[p]) }) : route.fulfill({ status: 404, body: '' }); }
      return route.abort(); });
    const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message)); await page.clock.install();
    await page.goto(`${BASE}#league`); await page.fill('#f-league', L); await page.click('form button[type=submit]'); await page.waitForSelector('#view h3:text-is("League synced")'); await page.goto(`${BASE}#draft`); await page.waitForSelector('[data-money]');
    const look = () => page.evaluate(() => { const num = t => Number(t.replace(/[$,]/g, '')), box = document.querySelector('[data-money]'), pow = [...document.querySelectorAll('[data-power] tbody tr')].map(r => ({ me: r.className.includes('font-semibold'), v: [...r.children].slice(1).map(c => num(c.textContent)) })), table = new Map([...document.querySelectorAll('[data-prices] tbody tr')].map(r => [r.children[0].textContent, num(r.children[2].textContent)]));
      return { text: box.textContent, over: Number(box.querySelector('[data-over]').dataset.over), me: pow.find(r => r.me)?.v, rivals: pow.filter(r => !r.me).map(r => r.v[2]), table: [...table], log: document.querySelector('[data-log]').textContent,
        tiles: [...box.querySelectorAll('[data-pos]')].map(t => ({ pos: t.dataset.pos, men: [...t.querySelectorAll('[data-man]')].map(m => ({ name: m.querySelector('.truncate').textContent, price: Number(m.querySelector('[data-price]').dataset.price), out: m.textContent.includes('more than you can bid') })) })) }; });
    const sound = async when => { const s = await look(), usd = v => `$${v.toLocaleString('en-US')}`, men = s.tiles.flatMap(t => t.men.map(m => ({ ...m, pos: t.pos }))), T = new Map(s.table.map(([k, v]) => [k.replace(/(Target|Avoid)$/, '').trim(), v]));
      ok(s.text.startsWith(`You have ${usd(s.me[0])} for ${s.me[1]} spot`) && s.text.includes(`most you can bid: ${usd(s.me[2])}`), `${width}, live auction, ${when}: the money is the buying-power table's`, s.text.slice(0, 120)); ok(s.over === s.rivals.filter(v => v > s.me[2]).length, `${width}, live auction, ${when}: how many can outbid me`, s.over);
      ok(s.tiles.map(t => t.pos).join() === 'QB,RB,WR,TE' && men.length >= 8 && s.tiles.every(t => t.men.length <= 3 && t.men.every((m, i, a) => !i || a[i - 1].price >= m.price)) && men.every(m => !s.log.includes(`${m.name} `) && m.out === (m.price > s.me[2])), `${width}, live auction, ${when}: four positions, dearest first, nobody who is sold`, JSON.stringify(s.tiles).slice(0, 200));
      const both = men.filter(m => T.has(`${m.name} ${m.pos}`)); ok(both.length >= 4 && both.every(m => T.get(`${m.name} ${m.pos}`) === m.price), `${width}, live auction, ${when}: his price is the price table's`, `${both.length} of ${men.length}`); return s; };
    const was = await sound('20 sold'); n = 32; await page.clock.runFor(3500); await page.waitForFunction(t => document.querySelector('[data-money]').textContent !== t, was.text); const now = await sound('32 sold');
    ok(now.me[1] < was.me[1] && now.me[0] < was.me[0], `${width}, live auction: my money and spots go down as I buy`, `${was.me} then ${now.me}`); ok(await page.locator('[data-next]').count() === 0, `${width}, live auction: no snake picks`);
    // Gone: who got him and for how much; the money, needs and prices follow, and the league's own sale takes the mark's place
    const W = `${width}, marking a sale`, team = page.locator('[data-sale="team"]'), kept = () => page.evaluate(() => JSON.parse(localStorage.getItem('rtc_draft_hand_v1') || 'null')), says = () => page.locator('[data-sale-form] [role=alert]').textContent(), cursor = () => page.evaluate(() => document.activeElement?.dataset.sale);
    const firstWr = () => page.evaluate(() => document.querySelector('[data-money] [data-pos="WR"] [data-man]').dataset.man), m1 = await firstWr(), name1 = await page.locator(`[data-man="${m1}"] .truncate`).textContent(), save = () => page.click('[data-sale-save]'), typed = v => page.fill('[data-sale="amount"]', v);
    await page.click(`[data-gone="${m1}"]`); ok(await page.locator(`[data-man="${m1}"] [data-sale-form]`).count() === 1 && await cursor() === 'team', `${W}: the form opens under him, ready to fill in`);
    const mineId = await team.locator('option', { hasText: '(you)' }).getAttribute('value'), rival = await team.locator('option').nth(2).getAttribute('value');
    await save(); ok(/Choose the team/.test(await says()), `${W}: no team: says so`); await team.selectOption(mineId); await save(); ok(/whole dollars/.test(await says()) && await team.inputValue() === mineId, `${W}: no price: says so, and the team stays`);
    await typed(String(now.me[2] + 1)); await save(); ok((await says()).includes(`can't pay more than $${now.me[2]}`) && await kept() === null, `${W}: more than I can legally pay: turned down`, await says());
    // another sale lands while I'm typing: nothing typed is lost, and the box keeps the cursor
    await typed('7'); ok(await page.locator('[data-sale-form] [role=alert]').count() === 0, `${W}: the message goes once I change it`); sold.push({ pick_no: 33, round: 3, roster_id: Number(rival), player_id: 'zz-new', is_keeper: null, metadata: { amount: '2', first_name: 'New', last_name: 'Kicker', position: 'K', team: 'CHI' } }); n = 33; await page.clock.runFor(3500); await page.waitForFunction(() => document.querySelector('[data-last-sale]').textContent.includes('New Kicker'));
    ok(await page.inputValue('[data-sale="amount"]') === '7' && await team.inputValue() === mineId && await cursor() === 'amount', `${W}: a sale that lands while I type takes nothing away`);
    await save(); const s1 = await sound('one marked'); ok(s1.me[0] === now.me[0] - 7 && s1.me[1] === now.me[1] - 1 && await page.locator(`[data-man="${m1}"]`).count() === 0 && s1.log.includes(name1), `${W}: he's mine for $7: money, spots, lists and log follow`, `${now.me} then ${s1.me}`);
    ok(/marked by you/.test(s1.text) && (await kept()).picks.length === 1, `${W}: the last sale says I marked it`); await page.reload(); await page.waitForSelector('[data-undo]'); ok((await look()).me.join() === s1.me.join(), `${W}: remembered after a reload`);
    // somebody who isn't on the card, by name
    const [far, farPos] = await page.evaluate(() => { const c = [...document.querySelectorAll('[data-prices] tbody tr')].at(-1).children[0]; return [c.firstChild.textContent.trim(), c.querySelector('span').textContent.trim()]; }); await page.click('[data-other-sale]'); await page.fill('[data-sale="q"]', 'nobody at all'); await team.selectOption(rival); await typed('3'); await save(); ok(/Pick a player/.test(await says()), `${W}: a name that isn't anybody: says so`);
    await page.fill('[data-sale="q"]', far); await save(); const s2 = await sound('two marked'); ok(s2.log.includes(far) && (await kept()).picks.at(-1).teamId === rival && s2.me.join() === s1.me.join(), `${W}: another sale, by name, to another team`, far);
    await page.click(`[data-unmark="${m1}"]`); ok((await look()).me.join() === now.me.join() && await firstWr() === m1 && (await kept()).picks.length === 1, `${W}: Undo in the log takes back that one and leaves the other`);
    // the league catches up, with its own team and price
    await page.click(`[data-gone="${m1}"]`); await team.selectOption(mineId); await typed('11'); await save(); sold.push({ pick_no: 34, round: 3, roster_id: Number(rival), player_id: m1, is_keeper: null, metadata: { amount: '12', first_name: 'Sold', last_name: 'Receiver', position: 'WR', team: 'CHI' } }); n = 34; await page.clock.runFor(3500); await page.waitForFunction(id => !document.querySelector(`[data-unmark="${id}"]`), m1);
    const s3 = await look(); ok(s3.me.join() === now.me.join() && s3.log.includes('$12') && !s3.log.includes('$11') && (await kept()).picks.length === 1 && (await kept()).picks[0].playerId !== m1, `${W}: the league's own sale takes the place of mine`, `${s3.me}`);
    // (Jan 2 2027) what a nominated player would go for: the card shows three at each position, the box finds anybody
    const [third, tPos, tPrice] = await page.evaluate(() => { const on = new Set([...document.querySelectorAll('[data-man] .truncate')].map(x => x.textContent)), r = [...document.querySelectorAll('[data-prices] tbody tr')].find(r => !on.has(r.children[0].firstChild.textContent.trim())); return [r.children[0].firstChild.textContent.trim(), r.children[0].querySelector('span').textContent.trim(), r.children[2].textContent]; });
    await page.fill('[data-look]', third.slice(0, 5).toLowerCase()); const hit = page.locator('[data-look-man]', { hasText: third }); ok((await hit.textContent()).includes(tPrice) && (await hit.textContent()).includes(tPos), `${W}: a price looked up is the price table's`, `${third} ${tPrice}: ${await hit.textContent()}`);
    await page.focus('[data-look]'); n = 33; await page.clock.runFor(3500); await page.waitForTimeout(150); await page.clock.runFor(3500); await page.waitForTimeout(150); n = 34; await page.clock.runFor(3500); await page.waitForTimeout(200); ok(await page.evaluate(() => document.activeElement?.dataset.look) === '1' && await page.inputValue('[data-look]') === third.slice(0, 5).toLowerCase() && await hit.count() === 1, `${W}: sales that land leave what I'm looking up`);
    await hit.locator('[data-look-gone]').click(); ok(await page.locator('[data-sale-form]').count() === 1 && await page.inputValue('[data-look]') === '' && await cursor() === 'team', `${W}: Gone beside it opens the form for him`); await page.click('[data-sale-cancel]'); await page.fill('[data-look]', 'zzzz'); ok(/Nobody left by that name/.test(await page.textContent('[data-look-list]')), `${W}: nobody by that name: says so`); await page.fill('[data-look]', '');
    // a player the league names by an id we don't know (ESPN's newest rookies): he's the board's man of that name and position, so my mark goes and he counts once
    const sale = (pick_no, player_id, amount, first_name, position) => sold.push({ pick_no, round: 3, roster_id: Number(rival), player_id, is_keeper: null, metadata: { amount: String(amount), first_name, last_name: 'Jr.', position, team: 'CHI' } }), lands = async text => { n = sold.length; await page.clock.runFor(3500); await page.waitForFunction(t => document.querySelector('[data-log]').textContent.includes(t), text); };
    sale(35, 'espn:77', 4, far, farPos); await lands('$4'); const s4 = await look(); ok(await kept() === null && s4.log.split(far).length === 2 && !s4.table.some(([k]) => k.startsWith(`${far} `)), `${W}: an id we don't know, matched by name and position: sold once, my mark gone`, far);
    const m2 = await firstWr(), name2 = await page.locator(`[data-man="${m2}"] .truncate`).textContent(), last = () => page.locator('[data-last-sale]').textContent(); await page.click(`[data-gone="${m2}"]`); await team.selectOption(mineId); await typed('5'); await save(); ok((await last()).includes(`Last sale: ${name2} to`), `${W}: my mark is the last sale`);
    sale(36, 'zz-two', 1, 'Second', 'K'); await lands('Second'); ok(/Last sale: Second/.test(await last()) && (await kept()).picks.length === 1, `${W}: a later sale from the league is the last one, and my mark stays`, await last());
    await page.click('[data-undo]'); ok(await kept() === null && await page.locator('[data-undo]').count() === 0, `${W}: the last Undo clears them all`);
    // a mark from before the draft was started over doesn't come back
    await page.click(`[data-gone="${m2}"]`); await team.selectOption(mineId); await typed('5'); await save(); await page.evaluate(() => { const v = JSON.parse(localStorage.getItem('rtc_draft_hand_v1')); v.picks[0].after = 90; localStorage.setItem('rtc_draft_hand_v1', JSON.stringify(v)); }); await page.reload(); await page.waitForSelector('[data-money]'); ok(await kept() === null && await page.locator('[data-undo]').count() === 0, `${W}: a draft started over drops the old marks`);
    sold.length = 32; await page.click('[data-gone]'); await save();   // a form with its message stays open for the widths below
    if (width < 500) { await page.addStyleTag({ content: '*{font-family:"DejaVu Sans",sans-serif !important}' }); for (const w of [390, 360]) { await page.setViewportSize({ width: w, height: 900 }); ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${w}, live auction: fits`); } }
    ok(!errors.length, `${width}, live auction: no page errors`, errors.join(' | ')); await ctx.close();
  }
}

await browser.close(); server.close();
console.log(`\n${pass} passed, ${fails.length} failed`);
for (const f of fails) console.log('FAIL:', f);
process.exit(fails.length ? 1 : 0);
