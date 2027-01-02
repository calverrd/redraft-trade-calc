// The draft guide on the Pre-Season tab, in a browser: [PART=a|b|c|d] node tests/site/check_guide_page.mjs
//   a: without a league, phone: every tab against the engines  b: the same on a computer, and the printed sheet  c: a synced keeper league: my own picks, nobody kept
//   d: the 2026 look-back; the summer's weekly updates (a made-up file); the facts file missing
import fs from 'node:fs'; import http from 'node:http'; import path from 'node:path';
import { chromium } from 'playwright';
import * as F from '../state/fixtures.mjs';
import { recordTotals, closestShape, fitFor, expectedPpw, QB_TE, PICKED_AGAIN as PA } from '../../assets/js/engines/preseason.js';
import { boardNow } from '../../assets/js/engines/editions.js';
import { myPicks } from '../../assets/js/engines/plan.js';
import { DEFAULT_SETTINGS } from '../../assets/js/engines/vorp.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..'), PART = process.env.PART || 'abcd';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), f = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/`, read = p => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
let pass = 0; const fails = [];
const ok = (c, n, x = '') => { if (c) pass++; else fails.push(`${n}${x !== '' ? ` (${x})` : ''}`); };
const LATE = process.env.LATE === '1', KEYS = ['target', 'avoid', ...(LATE ? ['dart'] : [])]; globalThis.RTC_LATE_LIST = LATE;   // the late dart throws are off the site (Jan 1 2027); LATE=1 tests the pages with them on
const M = read('data/preseason_model.json'), IDX = read('data/preseason/index.json'), FACTS = read('data/preseason/positions.json'), UP = IDX.boards.find(b => b.kind === 'upcoming'), B27 = read(`data/preseason/${UP.season}.json`), B26 = read('data/preseason/2026.json');
const sleeper = F.sleeperBodies(), pc = v => `${Math.round(100 * v)}%`, SET = DEFAULT_SETTINGS, N = SET.numTeams, KD = SET.starterSlots.filter(s => ['K', 'DST'].includes(s.slot)).reduce((a, s) => a + s.count, 0);
// the made-up league's rosters get real men from the board, so its keepers are men the guide would show: each team's first is its round 1 pick, the rest came off waivers
{ const top = B27.players.filter(p => !p.inj).map(p => p.id), was = sleeper[`/league/${F.SLEEPER_LEAGUE}/rosters`].map(r => [...r.players]), to = new Map(was.flatMap((ps, t) => ps.slice(0, 12).map((id, i) => [id, top[(i % 2 ? was.length - 1 - t : t) + i * was.length]])));
  for (const r of sleeper[`/league/${F.SLEEPER_LEAGUE}/rosters`]) r.players = r.players.map(id => to.get(id) || id);
  for (const p of sleeper[`/draft/${F.SLEEPER_DRAFT}/picks`]) p.player_id = to.get(p.player_id) || p.player_id;
  for (const k in sleeper) if (/matchups/.test(k)) for (const m of sleeper[k]) m.starters = m.starters.map(id => to.get(id) || id); }
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});

async function open({ width = 390, files = {}, league = false, store = {} } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } }), errors = [];
  await ctx.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.hostname === '127.0.0.1') { const k = Object.keys(files).find(f => u.pathname.endsWith(f)); if (!k) return route.continue(); return files[k] === null ? route.fulfill({ status: 404, body: '' }) : route.fulfill({ contentType: 'application/json', body: JSON.stringify(files[k]) }); }
    if (u.hostname === 'api.sleeper.app') { const p = u.pathname.replace(/^\/v1/, ''); return sleeper[p] !== undefined ? route.fulfill({ contentType: 'application/json', body: JSON.stringify(sleeper[p]) }) : route.fulfill({ status: 404, body: '' }); }
    return route.abort();
  });
  const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await page.addInitScript(v => { globalThis.RTC_LATE_LIST = v; }, LATE);
  await page.addInitScript(s => { if (!sessionStorage.getItem('t')) { sessionStorage.setItem('t', '1'); for (const k in s) localStorage.setItem(k, s[k]); } }, store);
  if (league) { await page.goto(`${BASE}#league`); await page.waitForSelector('#sync-id, input[type="text"], input:not([type])'); await page.locator('input[type="text"], input:not([type])').first().fill(F.SLEEPER_LEAGUE); await page.keyboard.press('Enter'); await page.waitForFunction(() => !/No league synced/.test(document.querySelector('#league-pill').textContent), null, { timeout: 15000 }); }
  await page.goto(`${BASE}#preseason`); await page.waitForSelector('[data-guide], [data-board]', { timeout: 15000 });
  const tab = async k => { await page.click(`[data-gtab="${k}"]`); }, text = () => page.textContent('.gd'), men = () => page.$$eval('[data-man]', a => a.map(x => [x.dataset.man, x.dataset.list, x.querySelector('[data-main]').textContent]));
  return { ctx, page, errors, tab, text, men };
}
/** Nothing sticks out sideways, no broken words, on every tab. */
async function sound(o, tag, tabs, widths) {
  for (const k of tabs) { await o.tab(k); const t = await o.text(); ok(!/undefined|NaN|\bnull\b|Infinity|\[object/.test(t), `${tag}, ${k}: no broken words`, t.match(/.{30}(undefined|NaN|\bnull\b|Infinity|\[object).{20}/)?.[0]);
    await o.page.evaluate(() => { for (const d of document.querySelectorAll('.gd details:not([open])')) { d.open = true; d.dataset.tried = '1'; } });   // a line's inside too
    for (const w of widths) { await o.page.setViewportSize({ width: w, height: 900 }); const over = await o.page.evaluate(() => { const W = innerWidth, bad = [...document.querySelectorAll('.gd *')].filter(e => !e.closest('.gd-strip') && !e.closest('.sr-only') && e.getClientRects().length && e.getBoundingClientRect().right > W + 1); return [document.documentElement.scrollWidth - W, bad.length, bad[0]?.className || '']; }); ok(over[0] <= 0 && !over[1], `${tag}, ${k}: fits at ${w}`, over.join(' ')); }
    await o.page.evaluate(() => { for (const d of document.querySelectorAll('.gd details[data-tried]')) d.open = false; }); await o.page.waitForTimeout(60);
    await o.page.setViewportSize({ width: widths[0], height: 900 }); }
}
/** The three lists on the page, man for man and odds for odds, against a board worked out here by the engines. */
async function listsMatch(o, tag, now, kept = new Set()) {
  for (const [k, f] of [['target', 'beat2'], ['avoid', 'flop'], ['dart', 'start']].filter(([k]) => KEYS.includes(k))) { await o.tab(k);
    const got = await o.men(), want = now.ranked.filter(r => now.lists.get(r.id) === k && !kept.has(r.id)).map(r => [r.id, k, pc(r[f])]);
    ok(want.length > 3 && JSON.stringify([...got].sort()) === JSON.stringify([...want].sort()), `${tag}: ${k}s are the engine's, with their odds`, `${got.length} on the page, ${want.length} expected`); }
}
const did = (l, k) => pc(PA[l][k] / PA[l].n), ALL = [...KEYS, 'pos', 'picks', 'news', 'sheet'], now27 = boardNow(B27, null, fitFor(M.curves, UP.season), SET), T = recordTotals(M.record, closestShape(Object.keys(M.plans), SET));
const usual = (r, season = UP.season) => expectedPpw(fitFor(M.curves, season)[r.pos], r.adp);      // what his ADP usually gets, by the one-quarterback ADP

if (/[ab]/.test(PART)) for (const width of [/a/.test(PART) && 390, /b/.test(PART) && 1280].filter(Boolean)) {
  const o = await open({ width }), { page, tab, text } = o, tag = `no league at ${width}`;
  ok(await page.locator('.gd-strip [data-gtab]').count() === ALL.length && await page.getAttribute('[data-mode="guide"]', 'aria-pressed') === 'true' && await page.locator('[data-tile]').count() === 0, `${tag}: opens on the guide, a tab for each part, the late list ${LATE ? 'too' : 'left out'}`);
  await sound(o, tag, ALL, width === 390 ? [390, 360, 320] : [1280, 700]); await listsMatch(o, tag, now27);
  // a man a line: closed at first, his odds, price and worth in sight, the rest under him; a line stays open while the page is
  await tab('target'); const shut = await page.$$eval('[data-man]', a => a.filter(d => d.open).length), m0 = now27.ranked.filter(r => now27.lists.get(r.id) === 'target').sort((a, b) => b.beat2 - a.beat2)[0], line0 = `[data-man="${m0.id}"]`, seen0 = await page.$eval(`${line0} > summary`, e => e.innerText.replace(/\s+/g, ' '));
  ok(shut === 0 && seen0.includes(m0.name) && seen0.includes(`ADP ${Math.max(1, Math.round(m0.price))}, worth ${Math.max(1, Math.round(m0.adjAdp))}`) && seen0.includes(`ADP average ${usual(m0).toFixed(1)} a week`) && seen0.includes(pc(m0.beat2)), `${tag}: his line has his ADP, what it averages, his worth and his odds`, seen0);
  // the three squares: red, yellow, green; the engine's chances in whole numbers that add up to 100; under their headings; the same numbers in the words under him
  for (const [k, main] of [['target', 'beat2'], ['avoid', 'flop'], ['dart', 'start']].filter(([k]) => KEYS.includes(k))) { await tab(k); const by = new Map(now27.ranked.map(r => [r.id, r])), R = await page.$$eval('[data-man]', a => a.map(x => { const q = [...x.querySelectorAll('.gd-sq i')], heads = [...x.closest('.gd-list').querySelectorAll('[data-key] span')], mid = e => { const b = e.getBoundingClientRect(); return b.left + b.width / 2; };
      return { id: x.dataset.man, n: q.map(e => e.textContent), c: q.map(e => getComputedStyle(e).backgroundColor).join('|'), box: q.map(e => { const b = e.getBoundingClientRect(); return [b.width, b.height]; }), fit: q.every(e => e.scrollWidth <= e.clientWidth), main: q.findIndex(e => e.dataset.main), off: heads.length === q.length ? Math.max(...q.map((e, i) => Math.abs(mid(e) - mid(heads[i])))) : 99, heads: heads.map(e => e.textContent), on: heads.findIndex(e => e.className === 'on'), say: x.querySelector('.gd-sq').getAttribute('aria-label'), under: x.querySelector('.gd-more').textContent }; }));
    const bad = R.filter(x => { const r = by.get(x.id), f = pc(r.flop), b = pc(r.beat2), m = `${100 - parseInt(f, 10) - parseInt(b, 10)}%`, u = usual(r), say = `usts (${(u - 2).toFixed(1)} a week or less) ${f}, close to it ${m}, beats it (${(u + 2).toFixed(1)} or more) ${b}`; if (k === 'dart') return x.n.join() !== pc(r.start) || !x.say.endsWith(pc(r.start)) || !x.fit;
      return x.n.join() !== [f, m, b].join() || x.off > 1.5 || x.heads.join() !== 'Busts,Close,Beats' || ![0, 2].includes(x.main) || x.main !== (main === 'flop' ? 0 : 2) || x.on !== x.main || x.say !== `b${say}` || !x.under.includes(`average ${u.toFixed(1)} points a week. B${say}.`) || !x.fit || x.box.some(([w, h]) => Math.abs(w - h) > 1.5 || w < 30); });
    ok(R.length > 3 && !bad.length, `${tag}: ${k}: ${k === 'dart' ? 'one box with his chance to start' : 'three squares that add up to 100 and match the words'}`, JSON.stringify(bad.slice(0, 2)));
    // the colours: red, yellow, green; deeper as the number grows, the same for the same number; the words readable on every one, in light and in dark
    if (k !== 'dart') for (const dark of [false, true]) { await page.evaluate(d => document.documentElement.classList.toggle('dark', d), dark); await page.waitForTimeout(60);
      const Q = await page.$$eval('.gd-sq', a => { const x = document.createElement('canvas').getContext('2d', { willReadFrequently: true }), rgb = c => { x.clearRect(0, 0, 1, 1); x.fillStyle = c; x.fillRect(0, 0, 1, 1); return [...x.getImageData(0, 0, 1, 1).data].slice(0, 3); }; return a.map(q => [...q.children].map(e => { const c = getComputedStyle(e); return { v: parseInt(e.textContent, 10), bg: rgb(c.backgroundColor), ink: rgb(c.color) }; })); });
      const lum = c => { const [r, g, b] = c.map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; }, ratio = (a, b) => (Math.max(lum(a), lum(b)) + .05) / (Math.min(lum(a), lum(b)) + .05), strong = c => Math.max(...c) - Math.min(...c), off = [];
      for (const [i, hue] of [[0, c => c[0] > c[1] + 8 && c[0] > c[2] + 8 && Math.abs(c[1] - c[2]) < 14], [1, c => c[0] >= c[1] && c[1] > c[2] + 8], [2, c => c[1] > c[0] + 8 && c[1] > c[2]]]) { const col = Q.map(q => q[i]).sort((a, b) => a.v - b.v); if (new Set(col.map(c => c.bg.join())).size < 4) off.push([i, 'no shades']);
        col.forEach((c, n) => { if (!hue(c.bg)) off.push([i, 'hue', c]); if (ratio(c.bg, c.ink) < 4) off.push([i, 'words', c, ratio(c.bg, c.ink).toFixed(1)]); const p = col[n - 1]; if (p && (p.v === c.v ? p.bg.join() !== c.bg.join() : strong(c.bg) < strong(p.bg) - 1)) off.push([i, 'not deeper', p, c]); }); }
      ok(Q.length > 3 && !off.length, `${tag}: ${k}: red, yellow and green, deeper as the number grows, and the words read on them (${dark ? 'dark' : 'light'})`, JSON.stringify(off.slice(0, 3))); }
    await page.evaluate(() => document.documentElement.classList.remove('dark')); } await tab('target');
  await page.focus(`${line0} > summary`); await page.keyboard.press('Enter'); await tab('avoid'); await tab('target'); const in0 = await page.$eval(`${line0} .gd-more`, e => (e.checkVisibility() ? e.innerText : '')); ok(in0.includes(`beats it (${(usual(m0) + 2).toFixed(1)} or more) ${pc(m0.beat2)}`) && in0.includes(`Busts (${(usual(m0) - 2).toFixed(1)} a week or less) ${pc(m0.flop)}`) && /Worth/.test(in0), `${tag}: opened by keyboard, it stays open on the way back`, in0.slice(0, 120));
  ok(await page.$$eval('[data-man] > summary', a => a.every(e => e.getBoundingClientRect().height >= 44)), `${tag}: every line is tall enough to tap`);
  // the record in words is the model file's
  await tab('target'); ok((await text()).includes(`beat it by 2 or more ${did('target', 'by2')} of the time in 2016 to 2026 (${PA.target.n} players) and busted ${did('target', 'bust')}, in a test that picked each season’s signals without seeing it. For everyone in rounds 1 to 10 it was ${did('all', 'by2')} and ${did('all', 'bust')}.`) && (await text()).includes('Green is his chance of beating that by 2 or more, yellow of landing within 2, and red of a bust, 2 or more under.'), `${tag}: the targets' record, and what the three colours are`);
  await tab('avoid'); ok((await text()).includes(`These busted ${did('avoid', 'bust')} of the time in 2016 to 2026 (${PA.avoid.n} players) and beat it by 2 or more ${did('avoid', 'by2')}, in a test`), `${tag}: the avoids' record`); ok((await text()).includes(`For everyone in rounds 1 to 10 it was ${did('all', 'bust')} and ${did('all', 'by2')}, so the gap is small and could be luck.`), `${tag}: and how often anybody does`); if (LATE) { await tab('dart'); ok((await text()).includes(`${pc(T.rate.dart)} of our late picks became starters`) && (await text()).includes('No proven edge'), `${tag}: the late list says it has no edge`); }
  // each position's facts are the file's
  await tab('pos'); for (const p of QB_TE) { await page.click(`[data-gpos="${p}"]`); const P = FACTS.pos[p], row = await page.$$eval('.gd-tb tbody tr', a => a.map(r => [...r.querySelectorAll('td')].map(c => c.textContent)));
    ok(JSON.stringify(row) === JSON.stringify(P.parts.map(q => [q.starter, q.top, q.flop, q.missed].map(v => `${v}%`))) && (await text()).includes(`by 2 or more points a week ${P.calls.target2} of ${P.calls.targets} times`) && (await text()).includes(`Avoids busted ${P.calls.avoidBust} of ${P.calls.avoids}`), `${tag}: ${p}: the table and the calls' record are the facts file's`);
    const names = await page.$$eval('[data-short]', a => a.map(x => x.dataset.short)); ok(names.length === now27.ranked.filter(r => r.pos === p && now27.lists.has(r.id)).length, `${tag}: ${p}: his lists in short`, names.length); }
  // my picks: the engine's, for two spots; the spot is remembered
  await tab('picks'); for (const spot of [1, 9]) { await page.click(`[data-spot="${spot}"]`); const want = myPicks(now27.ranked, now27.lists, { spot, numTeams: N, rounds: 15 - KD }), got = await page.$$eval('[data-round]', a => a.map(x => [Number(x.dataset.no), [...x.querySelectorAll('[data-there]')].map(y => y.dataset.there)]));
    ok(want.length === 15 - KD && JSON.stringify(got) === JSON.stringify(want.map(p => [p.no, p.there.map(q => q.r.id)])), `${tag}: spot ${spot}: the engine's picks and names`, got.map(g => g[0]).join()); }
  { const R = await page.$$eval('[data-round]', a => a.map(x => [Number(x.dataset.round), x.open, x.querySelector('[data-few]').textContent, x.querySelector('[data-few]').checkVisibility(), [...x.querySelectorAll('[data-there]')].map(y => y.dataset.there)])), nm = new Map(now27.ranked.map(r => [r.id, r]));
    ok(R.every(r => r[1] === r[0] <= 3 && r[3] === !r[1]), `${tag}: the first three rounds are open, the others one line`, JSON.stringify(R.map(r => r.slice(0, 2)))); const off = R.filter(r => { if (!r[4].length) return false; const t = id => now27.lists.get(id) === 'target', want = [...new Set([r[4][0], ...r[4].filter(t), ...r[4].filter(id => !t(id))])].slice(0, 3); return !r[4].filter(id => want.includes(id)).every(id => r[2].includes(`${t(id) ? '● ' : ''}${nm.get(id).name} `)) || r[4].some(id => !want.includes(id) && r[2].includes(`${nm.get(id).name} `)); }); ok(!off.length, `${tag}: a closed round names our first man and its targets`, off[0]?.[2]);
    const E9 = myPicks(now27.ranked, now27.lists, { spot: 9, numTeams: N, rounds: 15 - KD }), bad9 = E9.filter((p, i) => { const line = R[i][2], t = line.match(/\d+%\+?|<1%/g) || [], n = Math.min(3, p.there.length), ins = [[p.slip.length + p.over.slip, 'who may slip to you'], [p.leave.length + p.over.leave, 'to leave']]; return t.length !== n || t.some(x => x !== '99%+' && x !== '<1%' && parseInt(x, 10) < 50) || ins.some(([k, w]) => (k ? !line.includes(`${k} ${w}`) : line.includes(w))); }); ok(!bad9.length && E9.some(p => p.slip.length) && E9.some(p => p.leave.length), `${tag}: a closed round gives each name his chance, and says who else is inside`, bad9[0] && R[E9.indexOf(bad9[0])][2]);
    await page.click('[data-round="1"] > summary'); await page.click('[data-round="6"] > summary'); await tab('avoid'); await tab('picks'); ok(await page.$eval('[data-round="1"]', d => !d.open) && await page.$eval('[data-round="6"]', d => d.open), `${tag}: a round stays as you left it`); await page.click('[data-round="1"] > summary'); }
  { const L = await page.$$eval('[data-late]', a => a.map(e => [e.checkVisibility(), e.nextElementSibling?.dataset.round, e.closest('details') === null, e.textContent])); ok(L.length === 1 && L[0][0] && L[0][1] === '11' && L[0][2] && /picks 121 to 200 of 12-team drafts/.test(L[0][3]), `${tag}: "nobody has an edge from here on" stands above round 11, in sight with the round closed`, JSON.stringify(L)); } await page.reload(); await page.waitForSelector('[data-guide]'); await tab('picks'); ok(await page.getAttribute('[data-spot="9"]', 'aria-pressed') === 'true', `${tag}: the spot is remembered`);
  await tab('news'); ok((await text()).includes(`The first weekly update comes Saturday, July 17`) && await page.locator('[data-changes]').count() === 1, `${tag}: before July: when the first update comes, and the board's own changes`);
  // the sheet: the four positions in our order
  await tab('sheet'); const sh = await page.$$eval('[data-sheet]', a => a.map(x => x.dataset.sheet)), first = now27.ranked.filter(r => r.pos === 'QB' && !r.out)[0].id; ok(sh.length === 18 + 18 + 54 + 60 && new Set(sh).size === sh.length && sh[0] === first, `${tag}: the sheet: 150 names, once each`, sh.length);
  ok((await page.$$eval('.gd-mine div', a => a.map(x => x.textContent)))[0] === 'Rd 1 pick 9', `${tag}: the sheet has my picks`);
  if (width === 1280) { const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1'), n = (pdf.match(/\/Type\s*\/Page[^s]/g) || []).length; ok(n === 1, `${tag}: it prints on one page`, n); await page.emulateMedia({ media: 'print' }); const seen = await page.evaluate(() => [...document.querySelectorAll('header, #bar, footer, .gd-strip, .gd-top, .gd-foot, .gd-go, [data-mode], [data-season], [data-note]')].filter(e => e.getClientRects().length).length); ok(seen === 0, `${tag}: only the sheet prints`, seen); await page.emulateMedia({ media: 'screen' }); }
  // the full board is one tap away, remembered, and has the same lists
  await page.click('.gd-foot .gd-link'); await page.waitForSelector('tr[data-player]'); ok(await page.locator('.gd').count() === 0 && await page.locator('[data-tile]').count() === (LATE ? 4 : 3), `${tag}: the full board`); await page.reload(); await page.waitForSelector('tr[data-player]'); ok(await page.getAttribute('[data-mode="board"]', 'aria-pressed') === 'true', `${tag}: and it stays`);
  ok(!o.errors.length, `${tag}: no errors`, o.errors.join(' | ')); await o.ctx.close();
}

if (/c/.test(PART)) {
  const o = await open({ league: true }), { page, tab, text } = o;
  await sound(o, 'keeper league', ALL, [390, 360]); await tab('picks');
  const own = await page.locator('[data-spot="own"]').count(), nos = await page.$$eval('[data-round]', a => a.map(x => [Number(x.dataset.round), Number(x.dataset.no)])), there = await page.$$eval('[data-there]', a => a.map(x => x.dataset.there));
  ok(own === 1 && await page.getAttribute('[data-spot="own"]', 'aria-pressed') === 'true' && nos.length > 5 && nos.every((x, i) => !i || x[1] > nos[i - 1][1]), 'keeper league: opens on my own picks, in order', JSON.stringify(nos));
  await page.click('[data-mode="board"]'); await page.waitForSelector('tr[data-player]'); const kept = await page.$$eval('tr[data-player]', a => a.filter(r => r.querySelector('[data-kept]')).map(r => r.dataset.player)); await page.click('[data-mode="guide"]'); await page.waitForSelector('[data-guide]');
  ok(kept.length > 0 && !there.some(id => kept.includes(id)), 'keeper league: nobody who is kept should be there', kept.length);
  for (const k of [...KEYS, 'sheet']) { await tab(k); const ids = await page.$$eval('[data-man], [data-sheet]', a => a.map(x => x.dataset.man || x.dataset.sheet)); ok(!ids.some(id => kept.includes(id)), `keeper league: ${k}: nobody who is kept`); }
  await tab('picks'); await page.click('[data-spot="3"]'); ok(await page.locator('[data-kept-note]').count() === 1 && (await page.$$eval('[data-round]', a => a.map(x => Number(x.dataset.no))))[0] === 3, 'keeper league: a plain spot says whose picks it leaves in');
  ok(!o.errors.length, 'keeper league: no errors', o.errors.join(' | ')); await o.ctx.close();
  // a pick traded for: two in one round, and each card opens by itself
  const T0 = sleeper[`/league/${F.SLEEPER_LEAGUE}/traded_picks`]; sleeper[`/league/${F.SLEEPER_LEAGUE}/traded_picks`] = [...T0, { season: String(UP.season), round: 8, roster_id: 3, owner_id: 1, previous_owner_id: 3 }];
  const q = await open({ league: true }); await q.tab('picks'); const two = '[data-round="8"]', state = () => q.page.$$eval(two, a => a.map(d => d.open)); ok(await q.page.locator(two).count() === 2 && (await state()).join() === 'false,false', 'keeper league, a traded pick: two picks in round 8', await q.page.locator(two).count());
  await q.page.locator(`${two} > summary`).first().click(); await q.tab('avoid'); await q.tab('picks'); ok((await state()).join() === 'true,false', 'two picks in one round: one opened leaves the other shut, also on the way back', (await state()).join()); ok(!q.errors.length, 'traded pick: no errors', q.errors.join(' | ')); await q.ctx.close(); sleeper[`/league/${F.SLEEPER_LEAGUE}/traded_picks`] = T0;
}

if (/d/.test(PART)) {
  const o = await open(), { page, tab, text } = o; await page.click('[data-season="2026"]'); await page.waitForSelector('[data-guide="2026"]');
  ok(await page.locator('[data-gtab="news"]').count() === 0, 'look-back: no weekly updates'); await sound(o, 'look-back', ALL.filter(k => k !== 'news'), [390, 360]); const now26 = boardNow(B26, null, fitFor(M.curves, 2026), SET); await listsMatch(o, 'look-back', now26);
  const by = new Map(now26.ranked.map(r => [r.id, r]));
  // what happened: the square that came true is ringed, his points against his ADP stand beside it, and the words under him agree. A late man became a starter or didn't
  for (const dark of [false, true]) for (const k of KEYS) { await page.evaluate(d => document.documentElement.classList.toggle('dark', d), dark); await tab(k); const m = await page.$$eval('[data-man]', a => a.map(x => ({ id: x.dataset.man, w: x.querySelector('[data-went]')?.dataset.went, t: x.querySelector('[data-went]')?.textContent, mark: x.querySelector('summary .gd-went').textContent, ring: [...x.querySelectorAll('.gd-sq i')].map((e, n) => (e.dataset.end ? n : -1)).filter(n => n >= 0).join(), shadow: [...x.querySelectorAll('.gd-sq i')].map((e, n) => { const c = getComputedStyle(e); return c.outlineStyle === 'solid' && parseFloat(c.outlineWidth) >= 2 && !/, 0\)$/.test(c.outlineColor) ? n : -1; }).filter(n => n >= 0).join() })));
    const want = r => (r.vs_price >= 2 ? ['beat2', 'Beat it.', '2'] : r.vs_price <= -2 ? ['flop', 'Busted.', '0'] : ['near', 'Close.', '1']), sg = v => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}`;
    const off = m.filter(x => { const r = by.get(x.id); if (k === 'dart') return x.w !== (r.starter ? '1' : '0') || !x.mark.startsWith(r.starter ? '✓' : '✗') || x.ring; const [key, said, n] = want(r); return x.w !== key || !x.t.startsWith(said) || !x.mark.startsWith(sg(r.vs_price)) || x.ring !== n || x.shadow !== n; });
    ok(m.length && !off.length && new Set(m.map(x => x.w)).size >= (k === 'dart' ? 2 : 3), `look-back: ${k}: what happened, ringed and in words (${dark ? 'dark' : 'light'})`, JSON.stringify(off.slice(0, 2))); }
  await page.evaluate(() => document.documentElement.classList.remove('dark'));
  // a late name's mark is about becoming a starter, whatever his points did against his price
  if (LATE) { await tab('dart'); const D = await page.$$eval('[data-man]', a => a.map(x => [x.dataset.man, x.querySelector('[data-went]').textContent])); ok(D.every(([id, t]) => t.includes(by.get(id).starter ? '✓ He became a weekly starter.' : '✗ He didn’t become a weekly starter.')) && D.some(([id, t]) => !by.get(id).starter && /\+\d/.test(t)), 'look-back: late round: right or wrong goes by becoming a starter, and says so', D[0]?.[1]); }
  // men who were out for Week 1: no advice, but named, on My picks and on the sheet
  const gone = now26.ranked.filter(r => r.out); await tab('picks'); await page.click('[data-spot="5"]'); const E5 = myPicks(now26.ranked, now26.lists, { spot: 5, numTeams: N, rounds: 15 - KD }), hurt = await page.$$eval('[data-round]', a => a.map(x => x.querySelector('[data-line="hurt"]')?.textContent || ''));
  ok(gone.length > 5 && E5.some(p => p.hurt.length) && E5.every((p, i) => (p.hurt.length ? p.hurt.every(q => hurt[i].includes(q.r.name)) && hurt[i].startsWith('Out for Week 1') : hurt[i] === '')) && !(await page.$$eval('[data-there]', a => a.map(x => x.dataset.there))).some(id => by.get(id).out), 'look-back: who was out for Week 1 is named, and not among who should be there', hurt.filter(Boolean)[0]);
  await tab('sheet'); const sh = await page.$$eval('[data-sheet]', a => a.map(x => [x.dataset.sheet, x.textContent])), on = sh.filter(x => by.get(x[0]).out); ok(on.length > 2 && on.every(x => x[1].includes('(out)')) && sh.every(x => by.get(x[0]).out || !x[1].includes('(out)')), 'look-back: on the sheet too, marked out', on.length);
  ok(!o.errors.length, 'look-back: no errors', o.errors.join(' | ')); await o.ctx.close();

  // a summer with two updates out. Since the second, one Target went on IR and one Avoid's price halved
  const FIELDS = ['id', 'name', 'pos', 'team', 'adp', 'adp_sf', 'call', 'beat', 'beat2', 'flop', 'start', 'inj', 'experts', 'price_place', 'reasons', 'moves'], seen = {}, base = B27.players.filter(p => p.adp <= 300).map(p => { seen[p.pos] = (seen[p.pos] || 0) + 1; return { ...p, experts: null, price_place: seen[p.pos], reasons: [0], moves: null }; });
  const inOrder = now27.ranked.filter(r => now27.lists.get(r.id)), t = inOrder.find(r => now27.lists.get(r.id) === 'target'), v = inOrder.find(r => now27.lists.get(r.id) === 'avoid' && r.price > 30), was = inOrder.filter(r => now27.lists.get(r.id) === 'target')[1];
  const ed = (no, due, players) => ({ no, due, built: due, experts: due, basis: { model: 'a', experts: true, routes: true }, last: false, p: players.map(p => FIELDS.map(f => p[f] ?? null)) });
  const file = { season: UP.season, fields: FIELDS, words: ['big target share for his ADP ▲'], dates: ['2027-07-17', '2027-07-24', '2027-07-31'], editions: [ed(1, '2027-07-17', base.map(p => (p.id === was.id ? { ...p, call: -.05, beat: .4, beat2: .15 } : p))), ed(2, '2027-07-24', base.map(p => (p.id === was.id ? { ...p, experts: 1, moves: [p.call + .05, 0, 0, 0, 0, 0] } : p)))] };
  const board = { ...B27, built: '2027-07-27T10:00:00Z', players: B27.players.map(p => (p.id === t.id ? { ...p, inj: 'IR' } : p.id === v.id ? { ...p, adp: p.adp / 2 } : p)) }, files = { [`/data/preseason/${UP.season}.json`]: board, [`/data/preseason/editions/${UP.season}.json`]: file, '/data/preseason/index.json': { ...IDX, boards: IDX.boards.map(b => (b === UP ? { ...b, editions: true } : b)) } };
  const s = await open({ files }), want = boardNow(board, file, fitFor(M.curves, UP.season), SET); ok(!want.lists.has(t.id) && want.lists.get(v.id) === 'avoid', 'summer: the made-up file does what it should'); await sound(s, 'summer', ALL, [390, 360]); await listsMatch(s, 'summer', want);
  // a hurt man carries his tag on a closed round's one line too
  { await s.tab('picks'); let seen = 0, off = ''; for (let k = 1; k <= N; k++) { await s.page.click(`[data-spot="${k}"]`); for (const line of await s.page.$$eval('[data-few]', a => a.map(e => [...e.querySelectorAll('[data-inj]')].length + '|' + e.textContent))) if (line.includes(t.name)) { seen++; if (!line.startsWith('1|') || !line.includes('IR')) off = line; } } ok(seen > 0 && !off, 'summer: a hurt man has his tag on the closed line', off || seen); }
  await s.tab('news'); const w = await s.text(); ok(w.includes('Updated Saturday, July 24.') && w.includes('Next update Saturday, July 31.') && await s.page.locator('[data-edition]').count() === 2, 'summer: both updates, and when the next one comes', w.slice(0, 160));
  const e1 = await s.page.textContent('[data-edition="1"]'); ok(/^\d+ targets(, \d+ avoids and \d+ late-round names| and \d+ avoids) to start from\.$/.test(e1) && /late-round/.test(e1) === !!process.env.LATE, 'summer: the first update counts the lists that are on', e1);
  const last = await s.page.textContent('[data-edition="2"]'), since = await s.page.textContent('[data-since]'); ok(last.includes(was.name) && last.includes('Joined Targets') && last.includes('The experts moved him up.') && !/moved him up from/.test(last), 'summer: who joined, and why', last.slice(0, 200)); ok(since.includes(t.name) && since.includes('Off his list at once') && since.includes(v.name) && since.includes('Going earlier'), 'summer: what has happened since', since);
  ok(await s.page.locator('[data-close]').count() === 1, 'summer: close calls'); await s.page.click('[data-mode="board"]'); await s.page.waitForSelector('tr[data-player]'); await s.page.click('[data-list="avoid"]');
  ok((await s.page.$$eval('tr[data-player]', a => a.map(r => r.dataset.player))).includes(v.id), "summer: the full board keeps the update's lists too"); ok(!s.errors.length, 'summer: no errors', s.errors.join(' | ')); await s.ctx.close();

  const m = await open({ files: { '/data/preseason/positions.json': null } }); ok(await m.page.locator('[data-gtab="pos"]').count() === 0 && await m.page.locator('[data-gtab]').count() === ALL.length - 1, 'no facts file: no Positions tab, the rest works'); await sound(m, 'no facts', ALL.filter(k => k !== 'pos'), [390]); ok(!m.errors.length, 'no facts: no errors', m.errors.join(' | ')); await m.ctx.close();
}
await browser.close(); server.close();
if (fails.length) { console.log(fails.map(f => `FAIL ${f}`).join('\n')); }
console.log(`${pass} passed, ${fails.length} failed`); process.exit(fails.length ? 1 : 0);
