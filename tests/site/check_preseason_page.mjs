// Pre-Season tab in a browser: node tests/site/check_preseason_page.mjs
// Without a league (default 12-team lineup) and with a synced keeper league (one of its 2026 keepers swapped for a
// real board player, so "kept" and "Hide kept players" can be checked). Both widths; no page errors.
import fs from 'node:fs'; import http from 'node:http'; import path from 'node:path';
import { chromium } from 'playwright';
import * as F from '../state/fixtures.mjs';
import { recordTotals, heldBackVerdict, PICKED_AGAIN as PA } from '../../assets/js/engines/preseason.js';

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
const LATE = process.env.LATE === '1', KEYS = ['target', 'avoid', ...(LATE ? ['dart'] : [])]; globalThis.RTC_LATE_LIST = LATE;   // the late dart throws are off the site (Jan 1 2027); LATE=1 tests the pages with them on
const share = (l, k) => `${Math.round(100 * PA[l][k] / PA[l].n)}%`, IDX = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/preseason/index.json'), 'utf8'));
const M = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/preseason_model.json'), 'utf8'));
const B26 = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/preseason/2026.json'), 'utf8'));
// how often each list was right over all 11 seasons, straight from the record: the one percentage the page shows for it
const total = (i, ...ks) => M.record.reduce((x, r) => x + ks.reduce((y, k) => y + r[k][i], 0), 0), pc = v => `${Math.round(100 * v)}%`;
const RATE = { target: share('target', 'by2'), avoid: share('avoid', 'bust'), all2: Math.round(PA.all.n / PA.all.by2), allBust: Math.round(PA.all.n / PA.all.bust), dart: pc(total(0, 'dart') / total(1, 'dart')) };
const first = IDX.boards.find(b => b.status === 'ready' && b.players > 0).season;
const sleeper = F.sleeperBodies();

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
for (const width of [1280, 390]) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  const errors = [];
  let fakeHistory = null;
  await ctx.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.hostname === '127.0.0.1' && fakeHistory && u.pathname.endsWith(`/data/preseason/history/${first}.json`)) return route.fulfill({ contentType: 'application/json', body: JSON.stringify(fakeHistory) });
    if (u.hostname === '127.0.0.1') return route.continue();
    if (u.hostname === 'api.sleeper.app') { const p = u.pathname.replace(/^\/v1/, ''); return sleeper[p] !== undefined ? route.fulfill({ contentType: 'application/json', body: JSON.stringify(sleeper[p]) }) : route.fulfill({ status: 404, body: '' }); }
    return route.abort();
  });
  const page = await ctx.newPage();
  await page.addInitScript(v => { globalThis.RTC_LATE_LIST = v; }, LATE);
  await page.addInitScript(() => { if (!localStorage.getItem('rtc_pre_view_v1')) localStorage.setItem('rtc_pre_view_v1', 'board'); });   // the full board; the guide beside it has its own check (check_guide_page.mjs)
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  const rows = () => page.locator('tr[data-player]').count();

  // on a phone every column shows without scrolling the table sideways (long names and badges have to wrap)
  const tableFits = async (sel, at = [390, 360]) => {
    const over = []; await page.addStyleTag({ content: '*{font-family:"DejaVu Sans",sans-serif !important}' });   // about the widest font a phone would fall back to
    for (const w of at) { await page.setViewportSize({ width: w, height: 900 }); over.push(...await page.$$eval(sel, (t, w) => t.map(x => x.closest('.overflow-x-auto')).filter(b => b.scrollWidth > b.clientWidth + 1).map(b => `${w}: ${b.scrollWidth} in ${b.clientWidth}`), w)); }
    await page.setViewportSize({ width, height: 900 }); return over.join(', ');
  };

  // the shared checks: the newest board (track record, odds, rounds, changes), then the 2026 look-back's lists
  const checks = async tag => {
    const N = Number((await page.textContent('#view')).match(/(\d+)-team/)?.[1] || 12);
    ok(await page.locator('[data-changes-empty]').count() === 1, `${tag}: changes tracker: says tracking started, before a week of snapshots`);
    const text = k => page.textContent(`[data-tile="${k}"]`), note = await page.textContent('[data-order-note]'), shape = Object.keys(M.plans).find(s => note.includes(`in a ${s} league without keepers`));
    const [T, R] = [M.record, M.record.filter(r => r.season >= 2020)].map(x => recordTotals(x, shape)), sg = x => `${Math.abs(x) < 0.05 ? '' : x > 0 ? '+' : '−'}${Math.abs(x).toFixed(1)}`;
    ok(await page.locator('[data-tile]').count() === (LATE ? 4 : 3) && await text('target') === `Targets: ${RATE.target} beat their ADP by 2+ pointseveryone in rounds 1-10: about 1 in ${RATE.all2}` && await text('avoid') === `Avoids: ${RATE.avoid} busted2 or more points a week under. Everyone: about 1 in ${RATE.allBust}` && (!LATE || (await text('dart')).startsWith(`Dart throws: ${RATE.dart} gave a weekly starter's points`)), `${tag}: track record: how often each list was right`, await page.textContent('[data-record]'));
    // one percentage per list and no other anywhere in the box, "Season by season" included (owner, Dec 22: more was confusing)
    ok(((await page.textContent('[data-record]')).match(/\d+(\.\d+)?%/g) || []).join() === KEYS.map(k => RATE[k]).join(), `${tag}: track record: no other percentages`, (await page.textContent('[data-record]')).match(/[^.]*%[^.]*/g)?.join(' | '));
    ok((await page.textContent('[data-luck]')).startsWith('Is it just luck? Partly. These shares come from our strictest test: each season was called with signals picked without looking at it.') && (await page.textContent('[data-luck]')).endsWith('isn\'t proven.') && note.includes(`the order was ${sg(PA.order.diff)} against ADP (full PPR, 2012-2026, somewhere between ${sg(PA.order.lo)} and ${sg(PA.order.hi)}), so treat it as level.`) && /Moving random players by the same amounts averaged [−-]\d\.\d\./.test(note), `${tag}: the luck checks`, await page.textContent('[data-luck]'));
    // the honest discount is in sight, not behind "Season by season", and says what the held-back season really did
    const cav = await page.textContent('[data-caveat]'), lost = Object.values(M.record.at(-1).drafts).every(d => d.board[0] < d.adp[0]);
    ok(await page.locator('[data-caveat]').isVisible() && !(await page.locator('[data-season-row="2026"]').isVisible()) && cav.includes(`The season by season table below is kinder than that: we chose what the calls use already knowing how 2012-2025 turned out. Expect about half its averages in a new season. 2026 was held back and run once, at the end: the calls ${heldBackVerdict(M.check.test.ppr, M.check.earlier.ppr.mean)}, and the order ${lost ? 'lost to ADP.' : ''}`), `${tag}: the caveat about picked signals shows without opening anything`, cav);
    // the order: called no better than its record supports; its margin, and how it has done with Sleeper's own prices, one tap away
    ok(await text('order') === `This order: about level with ADPahead in ${PA.order.better} of 15 seasons of simulated drafts`, `${tag}: the order tile claims no more than its record`, await text('order'));
    ok(note.includes(`On average ${sg(T.order.diff)}, give or take ${T.order.se.toFixed(1)}. Since 2020, when the ADP is Sleeper's own like this board's: ${sg(R.order.diff)}, give or take ${R.order.se.toFixed(1)}.`) && note.includes(`another team finished first in about ${Math.round((100 - T.order.first) / 10)} drafts out of 10.`), `${tag}: and says how sure it is, and how it has done since 2020`, note);
    ok((await page.textContent('[data-record]')).includes('using only the seasons before it, back to 2012.'), `${tag}: says which seasons each call learned from`);
    await page.click('[data-seasons] summary');
    ok(await page.locator('[data-season-row]').count() === M.record.length && await page.locator('[data-season-row="2026"]').isVisible(), `${tag}: season by season, every tested season (losing ones too)`);
    ok(/in seasons left out of the fit, but not of the choosing, players beat their ADP by 2 or more points, and busted, about as often as their odds said\. In the stricter test the highest odds came true less often: about 1 time in 3 when they said nearly 4 in 10\.$/.test(await page.textContent('[data-odds-check]')), `${tag}: says how the odds held up, for busts and for beating his ADP`, await page.textContent('[data-odds-check]'));
    await page.click('[data-seasons] summary');
    const groups = await page.$$eval('[data-group-row]', x => x.map(r => r.dataset.groupRow));
    ok(groups[0] === 'Round 1' && groups[1] === 'Round 2' && groups.length >= 10, `${tag}: overall board split by round`, groups.slice(0, 3).join());
    const shown = await page.$$eval('tr[data-player]', t => t.map(r => ({ move: Number(r.querySelector('[data-move]').dataset.move), beat: r.querySelector('[data-beat]').dataset.beat, flop: r.querySelector('[data-flop]').dataset.flop })));
    ok(shown.slice(0, 100).every(r => r.beat !== '' && r.flop !== '' && +r.beat > 0 && +r.beat < 1) && shown.every(r => Math.abs(r.move) <= N), `${tag}: every early player has his odds; no move over a round`);
    if (width < 500) { await page.click('[data-seasons] summary'); const over = [await tableFits('[data-board]'), await tableFits('[data-seasons] table')].filter(Boolean).join(); await page.click('[data-seasons] summary'); ok(!over, `${tag}: every column fits on a phone, season by season too`, over); }
    // a week-old snapshot (served in place of the real one): one player gone, one new, one moved up 10 picks, and the best call turned bad
    const cur = (await (await page.request.get(`${BASE}data/preseason/${first}.json`)).json()).players;
    const best = [...cur].filter(p => p.adp > 2 && p.adp < 45).sort((x, y) => y.call - x.call)[0];
    const old = cur.slice(1).map(x => ({ ...x, call: x.id === best.id ? -9 : x.call })); const up = old.findIndex((x, i) => i > 4 && x.id !== best.id); old[up].adp += 10; old.push({ id: 'gone1', name: 'Old Player', pos: 'WR', team: 'NYJ', adp: 99, call: 0, start: .3 });
    fakeHistory = [{ date: '2000-01-01', p: Object.fromEntries(old.map(x => [x.id, [x.adp, x.team || '', x.name, x.pos, x.call, x.start, x.adp_sf ?? null, null]])) }];
    await page.reload(); await page.waitForSelector('[data-changes]');
    const txt = await page.textContent('[data-changes]');
    ok(txt.includes('Changes since 2000-01-01') && (await page.textContent('[data-changes-group="added"]')).includes(cur[0].name), `${tag}: changes tracker: a player new on the board`);
    ok((await page.textContent('[data-changes-group="removed"]')).includes('Old Player'), `${tag}: changes tracker: a player off the board`);
    ok((await page.textContent('[data-changes-group="risers"]')).includes(old[up].name), `${tag}: changes tracker: a riser`);
    ok((await page.textContent('[data-changes-group="joined-target"]')).includes(best.name) && (await page.textContent('[data-changes-group="left-avoid"]')).includes(best.name), `${tag}: changes tracker: who joined Targets and left Avoids`);
    const li = g => page.locator(`[data-changes-group="${g}"] li`, { hasText: best.name }).textContent();
    ok(/ADP \d.*call −9\.0 → \+\d\.\d · was an Avoid$/.test(await li('joined-target')) && /call −9\.0 → \+\d\.\d · now a Target$/.test(await li('left-avoid')), `${tag}: changes tracker: says why, and the list he came from`, await li('joined-target'));
    ok(await page.locator('[data-changes-shift]').count() === 0, `${tag}: changes tracker: no word of a refit when none is known`);
    // the same snapshot, from before a refit and before the expert ranks joined: the box says every call shifted
    const now = (await (await page.request.get(`${BASE}data/preseason/${first}.json`)).json()).basis;
    fakeHistory[0].basis = { ...now, model: 'olderfit' }; await page.reload(); await page.waitForSelector('[data-changes]');
    ok((await page.textContent('[data-changes-shift]')).startsWith('Since then the model was refit. That moves every call at once'), `${tag}: changes tracker: a refit is named, not passed off as player news`);
    fakeHistory[0].basis = now; await page.reload(); await page.waitForSelector('[data-changes]');
    ok(now && now.model.length === 8 && await page.locator('[data-changes-shift]').count() === 0, `${tag}: changes tracker: same fit then and now, no such note`);
    fakeHistory = null;

    await page.click('[data-season="2026"]'); await page.waitForSelector('[data-lookback]');
    for (const k of KEYS) {
      await page.click(`[data-list="${k}"]`);
      const b = await page.$$eval('tr[data-player]', trs => trs.map(t => t.querySelector('[data-list-badge]')?.dataset.listBadge || ''));
      const n = Number((await page.textContent(`[data-list="${k}"]`)).match(/\((\d+)\)/)[1]);
      ok(b.length > 0 && b.length === n && b.every(x => x === k), `${tag}: ${k} list shows its ${n} players and only them`, `${b.length} ${b.slice(0, 3)}`);
      const note = await page.textContent('[data-list-note]');
      ok(k === 'dart' ? note.includes(`The weakest list: ${RATE.dart} did it over the last 11 seasons, about the same as taking the next players by ADP.`) : /2016-2026: [+−]\d\.\d points a week against ADP .*right in \d+ of \d+ seasons.*Since 2020: [+−]?\d\.\d and [+−]?\d\.\d\. In our strictest test, all rounds: [+−]\d\.\d\./.test(note), `${tag}: ${k} list says how it has done`, note);
      const rd = await page.$$eval('[data-adp]', t => t.map(x => Number(x.dataset.adp)));
      ok(k === 'dart' ? rd.every(a => a > 10 * N) : rd.every(a => a <= 10 * N) && rd.some(a => a <= 5 * N) && rd.some(a => a > 5 * N), `${tag}: ${k} list covers its rounds`, rd.join());
      if (k === 'dart') ok(await page.locator('[data-start-odds]').count() === n, `${tag}: dart throws show the chance of a starter's points`);
    }
    await page.click('[data-list="all"]');
    const lb = await page.textContent('[data-lookback]');
    ok(/Drafting in this order: [+−]\d/.test(lb) && lb.includes('A losing year for the order') && lb.includes('a model that learned only from 2012-2025') && lb.includes('so nobody saw these at the time'), `${tag}: look-back: made from earlier seasons, and a losing year is said`, lb.slice(0, 400));
    // everyone who would have been flagged, by name, with how it turned out: the same players as the list buttons show
    for (const k of KEYS) {
      const box = `[data-look-list="${k}"]`, n = Number((await page.textContent(`[data-list="${k}"]`)).match(/\((\d+)\)/)[1]);
      const got = await page.$$eval(`${box} [data-flagged]`, t => t.map(x => ({ id: x.dataset.flagged, end: x.dataset.end, sign: x.firstChild.textContent, v: Number(x.lastChild.textContent.replace('−', '-')), text: x.textContent })));
      const raw = new Map(B26.players.map(p => [p.id, p])), score = await page.textContent(`${box} [data-look-score]`), usual = await page.textContent(`${box} [data-look-usual]`), head = await page.textContent(`${box} summary`);
      ok(got.length === n && got.every(g => g.text.includes(raw.get(g.id).name) && g.text.includes('ADP') && Math.abs(g.v - raw.get(g.id).vs_price) < 0.051), `${tag}: look-back names all ${n} on ${k}, with his price and result`, `${got.length}`);
      const end = r => (k === 'dart' ? (r.starter ? 'yes' : 'no') : r.vs_price >= 2 ? 'hi' : r.vs_price <= -2 ? 'lo' : 'mid'), num = e => got.filter(g => g.end === e).length, SIGN = { hi: '▲', lo: '▼', mid: '•', yes: '✓', no: '✗' };
      ok(got.every(g => g.end === end(raw.get(g.id)) && g.sign === SIGN[g.end]) && score === (k === 'dart' ? `${num('yes')} of ${n} gave a weekly starter's points in 2026` : `${num('hi')} of ${n} beat their ADP by 2+ points, ${num('lo')} busted`), `${tag}: ${k}: what happened marked, and counted`, score);
      ok(usual === `Last 11 seasons: ${RATE[k]}${{ target: ' beat theirs by 2+', avoid: ' busted', dart: '' }[k]}` && head.match(/%/g).length === 1, `${tag}: ${k}: one percentage, the list's last 11 seasons, as on the coming season's page`, head);
    }
    const open = await page.$$eval('[data-look-list]', t => t.map(x => x.open));
    ok(width < 500 ? open.join() === KEYS.map((k, i) => !i).join() : open.every(Boolean), `${tag}: look-back lists open (on a phone the first, to keep it short)`, open.join());
  };

  // ---- no league: the default lineup ----
  fakeHistory = [{ date: new Date().toISOString().slice(0, 10), p: {} }];   // the tracker's first day, whatever the real file holds by now
  await page.goto(`${BASE}#preseason`);
  await page.waitForSelector('[data-board]');
  ok(await page.getAttribute(`[data-season="${first}"]`, 'aria-pressed') === 'true', `${width}: opens on the newest board (${first})`);
  ok(await rows() > 100 && await rows() <= 250, `${width}: overall board, up to 250 rows`, String(await rows()));
  await checks(`${width}`);
  ok((await page.textContent('#view')).includes('What this board would have said before the 2026 season'), `${width}: 2026 look-back explains itself`);
  ok(await page.locator('[data-vs-price]').count() > 100, `${width}: look-back shows each player's result against his price`);
  ok(await page.locator('[data-out]').count() > 0, `${width}: players known to miss Week 1 are tagged`);
  await page.click('[data-view="RB"]');
  const pos = await page.$$eval('[data-pos]', t => t.map(x => x.textContent));
  ok(pos.length > 30 && pos.every(p => p === 'RB'), `${width}: RB view lists only RBs`, pos.slice(0, 3).join());
  const tiersShown = await page.$$eval('[data-group-row]', x => x.map(r => r.dataset.groupRow));
  ok(tiersShown[0] === 'Tier 1' && tiersShown.length >= 3 && new Set(tiersShown).size === tiersShown.length, `${width}: position view in tiers`, tiersShown.join());
  await page.click('[data-view="K"]');
  ok(await page.locator('[data-list-box]').isHidden(), `${width}: no draft lists on the kicker view`);
  ok(await page.locator('[data-board="K"] tbody tr').count() >= 10, `${width}: kickers by ADP`);
  await page.click('[data-view="Overall"]');
  await page.check('[data-late]');
  const adps = await page.$$eval('[data-adp]', t => t.map(x => Number(x.dataset.adp)));
  ok(adps.length > 0 && adps.every(a => a > 120), `${width}: late rounds only = ADP after pick 120`, String(Math.min(...adps)));
  await page.uncheck('[data-late]');
  await page.fill('input[type=search]', 'gibbs');
  ok(await rows() === 1, `${width}: search finds one player`);
  await page.fill('input[type=search]', '');
  await page.click('[data-plans] summary');
  ok(await page.locator('[data-plan]').count() === M.plans['12-team PPR, 1 flex'].length - 1 && (await page.textContent('[data-plans]')).includes('12-team PPR, 1 flex') && (await page.textContent('[data-plans]')).includes('called from all the others, later ones too.'), `${width}: draft plans tested, for the closer league shape`);
  await page.click('[data-how] summary');
  const learned = async () => { const y = await page.getAttribute('[data-season][aria-pressed="true"]', 'data-season'); return [y, (await page.textContent('[data-how]')).includes(`It learned from ${M.fit_seasons[y].join('-')}, PPR and half-PPR results together. Its points are full PPR: in half PPR the calls point the same way, worth about ${Math.round(100 * (1 - M.check.slope_half / M.check.slope))}% less.`)]; };
  const [y1, l1] = await learned(); await page.click(`[data-season="${y1 === '2026' ? first : 2026}"]`); await page.waitForSelector(y1 === '2026' ? '[data-record]' : '[data-lookback]'); const [y2, l2] = await learned();
  ok(l1 && l2 && y1 !== y2, `${width}: each board says which seasons it learned from (2026: only through 2025)`, `${y1} ${l1} ${y2} ${l2}`);
  await page.click(`[data-season="${y1}"]`); await page.waitForSelector(y1 === '2026' ? '[data-lookback]' : '[data-changes]'); await page.click('[data-how] summary');
  ok(!!(await page.textContent('[data-how]')).match(/lost to plain ADP in 1\d of 11 seasons, by \d\.\d points a week/), `${width}: how the board works, and why it changed`);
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
  fakeHistory = [{ date: new Date().toISOString().slice(0, 10), p: {} }];   // the tracker's first day, whatever the real file holds by now
  await page.goto(`${BASE}#preseason`); await page.waitForSelector('[data-board]');
  await checks(`${width}, synced league`);
  ok((await page.textContent('#view')).includes('10-team'), `${width}: the league's own lineup (10-team)`);
  ok(await page.locator(`tr[data-player="${real.id}"] [data-kept]`).count() === 1, `${width}: the league's keeper marked kept`);
  const summ = await page.textContent('[data-kept-summary]');
  const parts = [...summ.split(':')[1].matchAll(/(\d+) /g)].map(m => Number(m[1]));
  ok(/^2 kept off the board/.test(summ) && parts.reduce((a, b) => a + b, 0) === 2 && /1 K\b/.test(summ), `${width}: kept count before Round 1 adds up, kicker included`, summ);
  await page.check('[data-hide-kept]');
  ok(await page.locator(`tr[data-player="${real.id}"]`).count() === 0, `${width}: hide kept players`);
  // the prices' date is on the page; a board three days old before kickoff says the daily update is failing
  ok(/draft board · .* · ADP from [A-Z][a-z]{2} \d+/.test(await page.evaluate(first => { document.querySelector(`[data-season="${first}"]`).click(); return new Promise(r => setTimeout(() => r(document.querySelector('#view').textContent), 400)); }, first)) && await page.locator('[data-stale]').count() === 0, `${width}: says when the prices are from; fresh ones raise no alarm`);
  await page.route(`**/data/preseason/${first}.json*`, async route => { const r = await route.fetch(), b = await r.json(); b.built = new Date(Date.now() - 5 * 864e5).toISOString(); return route.fulfill({ response: r, body: JSON.stringify(b) }); });
  await page.reload(); await page.waitForSelector('[data-board]');
  ok(Date.now() > Date.UTC(first, 8, 5) || (await page.locator('[data-stale]').count() === 1 && /something is wrong with the daily update/.test(await page.textContent('[data-stale]'))), `${width}: old prices raise an alarm`);
  await page.unroute(`**/data/preseason/${first}.json*`);
  // draft season: once the league itself is on this board's season, the keepers in its own draft are marked, not our plan
  const next = JSON.parse(fs.readFileSync(path.join(ROOT, `data/preseason/${first}.json`), 'utf8')).players.find(p => p.adp > 20 && p.adp < 40);
  await page.evaluate(([next, first]) => {
    const s = JSON.parse(localStorage.getItem('rtc_league_state')), st = s.state || s, k = st.draft.picks.find(p => p.isKeeper); st.season = first; st.draft.status = 'pre_draft';
    k.playerId = next.id; st.players[next.id] = { name: next.name, pos: next.pos, nflTeam: next.team, ids: { sleeper: next.id, espn: null, fantasycalc: null, gsis: null } }; localStorage.setItem('rtc_league_state', JSON.stringify(s));
  }, [next, first]);
  await page.reload(); await page.waitForSelector('[data-board]'); if (await page.getAttribute(`[data-season="${first}"]`, 'aria-pressed') !== 'true') { await page.click(`[data-season="${first}"]`); await page.waitForSelector('[data-changes]'); }
  const sum27 = await page.textContent('[data-kept-summary]');
  ok(/^2 keepers off the board/.test(sum27) && await page.locator(`tr[data-player="${next.id}"] [data-kept]`).count() === 1 && await page.locator('tr[data-player] [data-kept]').count() === 1, `${width}: ${first} board, league on ${first}: its real keepers are marked, not the planned ones`, sum27);
  ok(errors.length === 0, `${width}: no page errors`, errors.slice(0, 3).join(' | '));
  await ctx.close();
}
await browser.close(); server.close();
console.log(`\n${pass} passed, ${fails.length} failed`);
for (const f of fails) console.log('FAIL:', f);
process.exit(fails.length ? 1 : 0);
