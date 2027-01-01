// Every tab at the moments of a season that break things: games on, playoff weeks, ties, missing or old data (owner, Dec 22 2026:
// "Normal audits read the site on an ordinary day"). Adapted from dynasty-trade-calc's check of the same name. The site is
// loaded with its clock set to a moment, moments.mjs answers for Sleeper, ESPN and every data file as of then, a made-up
// league is synced through the form, and every tab is read at 1280 px (and at 390 px for the phone moments). No network.
//
// Every moment, every tab: no page errors; no NaN / undefined / null / Infinity / Invalid Date on screen; nothing still "Loading";
// no file asked for over and over; at 390 px no sideways scroll. Then, by tab:
//   League      the right week; no player whose game has started is put in or taken out, and he shows his real points; "bye" only for
//               byes; every other number is the data file's in the league's scoring; the total is the sum of its rows and no better
//               legal lineup exists; playoff chances add up, and nobody is at 100% or 0% until it's settled; seeds are Sleeper's
//   K and D/ST  in a league that scores them its own way, every page has the Stats page's number, or says it's standard scoring
//   Waivers     nobody rostered, nobody whose game has started, no position the league doesn't start; the lineup gain is right
//   Trade Calc  what a trade does to each lineup counts the week in progress as it stands
//   Cheat Sheet the weekly sheet leaves out players whose game has started; its numbers are the file's
//   the three   a player on IR (PUP, NFI, suspended) is marked wherever he's in a lineup or offered, on a phone too; one listed Out or Doubtful
//               for this week counts 0, for last week he's marked DNP
//   Stats       Projections marks players who have played, an old file says so, a finished schedule says so
//   Weekly      the report recaps the last finished week
//   Weather     the week with a game still to finish, each game once, a level on every outdoor game; the weather in proj.json is in every page's numbers
//               (League, Cheat Sheet, Waivers), once, for the right team and position
//   all         old or missing data is said on the page, never shown as today's
// DUMP the text and read it too: this only catches what it asks.
// Usage: node tests/site/check_moments.mjs [root]   (root: the copy of the site to check; default this one)
//   ONLY=<moment,...> (a phone one: <moment>-phone)  SHARD=1/2 (every 2nd one, for two jobs side by side)  V=1 (list passes too)
//   DUMP=<folder> (each tab's text; SHOTS=1: a picture too)  OUT=<json of results>
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import { chromium } from 'playwright';
import { buildSeason, kickoffs, cronTimes, cronLines, forecast, LEAGUE_ID, ESPN_ID, HALF, PPR, KD_STD, KD_ODD, etDate } from './moments.mjs';
const FIX = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..'), ROOT = path.resolve(process.argv[2] || FIX);
const { ONLY = '', V, DUMP, SHOTS, OUT } = process.env, only = ONLY.split(',').filter(Boolean);
const HANG = 9e4;   // a moment's 18 tabs take 6 to 20 seconds; a page still busy after 90 is stuck
const DAY = 864e5, MIN = 6e4, sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- the moments (UTC; Eastern is 5 hours behind, 4 before November) ----------
const L = x => ({ league: x });
const MOMENTS = {
  // little data: the rest-of-season model starts in Week 4, so last season's file is still up
  'wk1-sun-mid': { now: '2026-09-13T19:30Z' }, 'wk2-tue-noon': { now: '2026-09-15T17:00Z' }, 'wk2-sun-mid': { now: '2026-09-20T19:30Z' }, 'wk3-mon-noon': { now: '2026-09-28T17:00Z' }, 'wk4-fri': { now: '2026-10-02T15:00Z' },
  'wk8-thu-night': { now: '2026-10-30T02:00Z' }, 'wk10-sun-mid': { now: '2026-11-15T19:30Z' },   // Week 10: four teams on a bye
  // the last week of the regular season
  'wk14-sun-mid': { now: '2026-12-13T19:30Z' }, 'wk14-mon-night': { now: '2026-12-15T02:30Z' }, 'wk14-tue': { now: '2026-12-15T15:00Z' }, 'wk14-tue-late': { now: '2026-12-15T22:00Z' },
  // the playoffs, day by day through this season's Week 16 (games Thursday, Friday, Saturday, Sunday and Monday)
  'wk15-wed': { now: '2026-12-16T18:00Z' }, 'wk15-sun-mid': { now: '2026-12-20T19:30Z' }, 'wk15-bye': { now: '2026-12-20T19:30Z', ...L({ seed: 1 }) }, 'wk15-tue-late': { now: '2026-12-22T22:00Z', unsettled: true },
  'wk16-thu-night': { now: '2026-12-25T02:30Z' }, 'wk16-fri-morn': { now: '2026-12-25T15:00Z' }, 'wk16-sat': { now: '2026-12-26T18:00Z' }, 'wk16-sun-morn': { now: '2026-12-27T15:00Z' },
  'wk16-sun-kickoff': { now: '2026-12-27T18:08Z' },   // 8 minutes into the 1 pm games
  'wk16-sun-mid': { now: '2026-12-27T19:30Z' }, 'wk16-sun-night': { now: '2026-12-28T02:30Z' }, 'wk16-mon-noon': { now: '2026-12-28T18:00Z' }, 'wk16-mon-night': { now: '2026-12-29T02:30Z' },
  'wk16-tue-early': { now: '2026-12-29T07:00Z' }, 'wk16-tue': { now: '2026-12-29T15:00Z' },
  'wk17-sun-mid': { now: '2027-01-03T19:30Z' }, 'wk17-mon-noon': { now: '2027-01-04T18:00Z' }, 'wk17-mon-night': { now: '2027-01-05T02:30Z' }, 'wk17-tue': { now: '2027-01-05T15:00Z' },
  'wk18-final': { now: '2027-01-10T15:00Z', ...L({ pws: 16 }) }, 'wk18-final-mid': { now: '2027-01-10T19:30Z', ...L({ pws: 16 }) }, 'wk18-over': { now: '2027-01-07T18:00Z' },
  'nfl-playoffs': { now: '2027-01-20T18:00Z', week: 2, type: 'post' }, 'february': { now: '2027-02-20T18:00Z', week: 0, type: 'off' },
  'may-new-league': { now: '2027-05-10T18:00Z', season: 2027, week: 0, type: 'off', fresh: 'pre_draft' }, 'aug-preseason': { now: '2027-08-20T18:00Z', season: 2027, week: 2, type: 'pre', fresh: 'in_season' },
  // league shapes
  'reseeded': { now: '2026-12-27T19:30Z', ...L({ reseed: true, field: 6 }) }, 'two-week-rounds': { now: '2026-12-27T19:30Z', ...L({ roundType: 2, field: 4, pws: 14 }) }, 'two-week-rounds-end': { now: '2027-01-03T15:00Z', ...L({ roundType: 2, field: 4, pws: 14 }) },
  'two-week-final': { now: '2027-01-06T18:00Z', ...L({ roundType: 1, field: 4, pws: 16 }) }, 'tied-playoff': { now: '2026-12-29T15:00Z', tie: true }, 'commish-change': { now: '2026-12-29T15:00Z', custom: true },
  'divisions': { now: '2026-12-16T18:00Z', ...L({ div: true }) }, 'divisions-wk10': { now: '2026-11-15T19:30Z', ...L({ div: true }) }, 'divisions-wk14': { now: '2026-12-13T19:30Z', ...L({ div: true }) }, 'divisions-wk14-tue': { now: '2026-12-15T15:00Z', ...L({ div: true }) },
  'eight-teams-in': { now: '2026-12-20T19:30Z', ...L({ teams: 12, field: 8, seed: 5 }) }, 'median-game': { now: '2026-12-13T19:30Z', ...L({ median: true }) },
  'redraft': { now: '2026-12-27T19:30Z', ...L({ keeper: false, scoring: PPR }) }, 'auction': { now: '2026-12-26T18:00Z', ...L({ auction: true }) },
  'superflex': { now: '2026-12-27T19:30Z', ...L({ teams: 12, slots: ['QB', 'RB', 'RB', 'WR', 'WR', 'TE', 'FLEX', 'SUPER_FLEX'], scoring: { ...PPR, pass_td: 6, pass_int: -4, bonus_rec_te: 0.5 } }) },
  'kicker-dst': { now: '2026-12-27T19:30Z', ...L({ kd: KD_STD, slots: ['QB', 'RB', 'RB', 'WR', 'WR', 'TE', 'FLEX'] }) }, 'kicker-dst-fri': { now: '2026-12-25T15:00Z', ...L({ kd: KD_STD, slots: ['QB', 'RB', 'RB', 'WR', 'WR', 'TE', 'FLEX'] }) },
  'kicker-dst-sat': { now: '2026-12-26T18:00Z', ...L({ kd: KD_STD, slots: ['QB', 'RB', 'RB', 'WR', 'WR', 'TE', 'FLEX'] }) }, 'kicker-dst-odd': { now: '2026-12-26T18:00Z', ...L({ kd: KD_ODD, slots: ['QB', 'RB', 'RB', 'WR', 'WR', 'TE', 'FLEX'] }) },
  // (Dec 23, audit) no playoffs (the regular season runs through Week 18); two flexes that only overlap, in a league that pays for first downs
  'no-playoffs-wk10': { now: '2026-11-15T19:30Z', ...L({ field: 0, keeper: false }) }, 'no-playoffs-wk16': { now: '2026-12-27T19:30Z', ...L({ field: 0, keeper: false }) }, 'no-playoffs-over': { now: '2027-01-20T18:00Z', week: 2, type: 'post', ...L({ field: 0, keeper: false }) },
  'part-flexes': { now: '2026-12-26T18:00Z', ...L({ slots: ['QB', 'RB', 'WR', 'TE', 'WRRB_FLEX', 'REC_FLEX', 'WRRB_FLEX'], scoring: { ...PPR, rec_fd: 0.5, rush_fd: 0.5 } }) },
  // players
  'ruled-out': { now: '2026-12-27T17:40Z', out: { mine: 'WR' } }, 'hurt-mid-game': { now: '2026-12-27T19:30Z', hurt: true },
  'ir-return': { now: '2026-12-23T18:00Z', ir: true }, 'ir-return-sat': { now: '2026-12-26T18:00Z', ir: true }, 'ir-return-mon': { now: '2026-12-28T18:00Z', ir: true },   // on IR, and Sleeper projects them to return
  'listed-mon-noon': { now: '2026-12-28T18:00Z', listed: true },   // out of Monday night's game, and the site is on the week after
  // ESPN; -byes: the first playoff week, two teams without a game (no-bye-rows: and ESPN sends nothing about them)
  'espn': { now: '2026-12-27T19:30Z', espn: true }, 'espn-byes': { now: '2026-12-20T19:30Z', espn: true }, 'espn-no-bye-rows': { now: '2026-12-20T19:30Z', espn: true, ...L({ byeRows: false }) }, 'espn-two-week': { now: '2026-12-27T19:30Z', espn: true, ...L({ roundType: 2, field: 4, pws: 14 }) }
};
// (Dec 23, audit) sleeper_week.json is a copy of Sleeper's feed, which every tab reads for the week it's on: without the file nothing changes
const LIVE = f => (f === 'sleeper_week' ? { whole: true } : {});
const re = x => u => x.test(u), F = 'data/', OPT = ['projections_ros', 'sleeper_week', 'proj', 'kdst', 'depth', 'values_redraft', 'usage', 'lines', 'players', 'sleeper-names', 'depth-chart'];
const AT = 'wk16-sat', atOf = f => (f === 'kdst' ? 'kicker-dst-sat' : AT);   // where the file cases run: games played, games to come, playoffs on (the K and D/ST file: a league that starts them)
const FAILS = {
  'sleeper-down': { at: 'wk16-sun-mid', down: re(/api\.sleeper\./), after: true }, 'matchups-down': { at: 'wk14-tue-late', down: re(/\/matchups\/([3-9]|1\d)$/), after: true }, 'state-down': { at: 'wk16-sun-mid', down: re(/\/state\/nfl/), after: true },
  'schedule-down': { at: 'wk16-sun-mid', down: re(/\/schedule\//), file: 'schedule' },
  // the playoffs are on and the bracket never came: by record, and the page says so; in a league with divisions, no claim at all
  'no-bracket': { at: 'wk15-wed', down: re(/\/winners_bracket/), first: true, noBracket: true }, 'divisions-no-bracket': { at: 'divisions', down: re(/\/winners_bracket/), first: true, noBracket: true },
  // a league saved before the site kept lineups, and Sleeper doesn't answer: which spots are used up isn't known (blind: this week can't be counted)
  'lineups-unread': { at: AT, down: re(/\/v1\/(league|state)\//), strip: true, file: 'lineups', blind: true }, 'lineups-unread-wk17': { at: 'wk17-sun-mid', down: re(/\/v1\/(league|state)\//), strip: true, file: 'lineups', blind: true },
  // this week's rows never come (first: from the first sync on): the lineups are known from the rosters, what the starters have scored isn't
  'scores-unread': { at: AT, down: re(/\/matchups\/16(\?|$)/), first: true, noScores: true }, 'scores-unread-mon': { at: 'wk16-mon-noon', down: re(/\/matchups\/16(\?|$)/), first: true, noScores: true }, 'proj-feed-down': { at: AT, down: re(/api\.sleeper\.com/), whole: true }, 'no-sleeper-lines': { at: AT, down: re(/api\.sleeper\.com|data\/sleeper_week\.json/), file: 'sleeper_week' },
  'proj-feed-short': { at: AT, short: true, whole: true },   // Sleeper answers with its first 15 players: no tab goes by it (Dec 23, Gemini)
  ...Object.fromEntries(OPT.map(f => [`no-${f}`, { at: atOf(f), down: re(new RegExp(`${F}${f}\\.json`)), file: f, ...LIVE(f) }])),
  'no-stats': { at: AT, down: re(/data\/stats\//), file: 'stats' }, 'no-stats-own-scoring': { at: 'kicker-dst-odd', down: re(/data\/stats\//), file: 'own-scoring' }, 'no-lines-own-scoring': { at: 'kicker-dst-odd', down: re(/data\/lines\.json/), file: 'own-scoring' }, 'no-reports': { at: AT, down: re(/data\/reports\//), file: 'reports' }, 'no-preseason': { at: AT, down: re(/data\/preseason/), file: 'preseason' },
  ...Object.fromEntries(OPT.map(f => [`empty-${f}`, { at: atOf(f), hollow: re(new RegExp(`${F}${f}\\.json`)), file: f, ...LIVE(f) }])),
  ...Object.fromEntries(['projections_ros', 'sleeper_week', 'proj', 'kdst', 'depth', 'values_redraft', 'usage', 'lines'].map(f => [`old-${f}`, { at: atOf(f), M: { stale: { [`${F}${f}.json`]: 7 } }, file: f, ...LIVE(f) }])),
  'old-everything': { at: AT, M: { staleAll: 7 }, file: 'all' }, 'old-everything-wk17': { at: 'wk17-sun-mid', M: { staleAll: 7 }, file: 'all' },
  'no-ros-wk17': { at: 'wk17-sun-mid', down: re(/data\/projections_ros\.json/), file: 'projections_ros' },
  // the Weather tab (Dec 23): the forecast service, the schedule with its stadiums, the table of what weather has done
  'forecast-down': { at: AT, down: re(/open-meteo/) }, 'no-venues': { at: AT, down: re(/data\/venues\.json/) }, 'no-weather-effect': { at: AT, down: re(/data\/weather-effect\.json/) }
};
const PHONE = ['wk16-sun-mid', 'wk16-mon-noon', 'wk17-tue', 'wk1-sun-mid', 'kicker-dst', 'superflex', 'ruled-out', 'ir-return', 'no-projections_ros', 'old-everything', 'nfl-playoffs', 'lineups-unread', 'divisions-wk14-tue', 'kicker-dst-odd'];

// ---------- the site, its clock and its network ----------
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css' };
const srv = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]), f = path.join(ROOT, u === '/' ? '/index.html' : u);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
});
await new Promise(r => srv.listen(0, '127.0.0.1', r)); const BASE = `http://127.0.0.1:${srv.address().port}/`;
let pass = 0; const fails = [], results = [];
const ok = (m, c, x) => { c = !!c; if (c) pass++; else fails.push([m, x]); results.push({ m, ok: c, ...(c ? {} : { x: x == null ? '' : String(x).slice(0, 600) }) }); if (!c || V) console.log(`${c ? 'ok  ' : 'FAIL'} ${m}${!c && x != null && x !== '' ? ' :: ' + String(x).replace(/\s+/g, ' ').slice(0, 420) : ''}`); return c; };
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});

/** A page with the league synced at S.now (or at an earlier moment, S0). D: what the network does, changed as a test goes on. */
async function open(M, { width = 1280, down, hollow, short = false, first, strip, S0 = null, start = 'league' } = {}) {
  const S = buildSeason(ROOT, FIX, M), ctx = await browser.newContext({ viewport: { width, height: 900 }, timezoneId: 'America/Chicago', locale: 'en-US' }), page = await ctx.newPage(), errs = [];
  const D = { S: S0 || S, t: (S0 || S).now, down: () => false, hollow: () => false, short, n: {}, bodies: new Map() };
  await page.clock.setFixedTime(new Date(D.t));
  page.on('pageerror', e => errs.push(String(e.message || e).slice(0, 220)));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load|net::ERR|status of|CORS|access control/i.test(m.text())) errs.push('console: ' + m.text().slice(0, 200)); });
  const js = (route, o) => route.fulfill({ body: JSON.stringify(o), contentType: 'application/json', headers: { 'access-control-allow-origin': '*' } });
  await page.route(/./, route => {
    const url = route.request().url(), u = new URL(url), s = D.S; D.n[u.host + u.pathname + (u.host.startsWith('127') ? '' : u.search)] = (D.n[u.host + u.pathname + (u.host.startsWith('127') ? '' : u.search)] || 0) + 1;
    const own = u.hostname === '127.0.0.1';
    if (D.down(url)) return own ? route.fulfill({ status: 404, body: '' }) : route.abort('internetdisconnected');
    if (D.hollow(url)) return js(route, {});
    if (own) { const f = u.pathname.slice(1); if (!/^data\//.test(f)) return route.continue(); const o = s.file(f, D.t); return o === undefined ? route.continue() : o === null ? route.fulfill({ status: 404, body: '' }) : js(route, o); }
    if (u.hostname === 'api.sleeper.com') return js(route, D.short ? s.projections(url, D.t).slice(0, 15) : s.projections(url, D.t));
    if (u.hostname === 'api.open-meteo.com') return js(route, forecast(url));
    if (u.hostname === 'api.sleeper.app') {
      // Sleeper's servers hand out saved copies: the schedule up to 20 minutes old, scores up to 6 (their cache-control, Dec 22), unless the address is new to them (?t=)
      const saved = !u.searchParams.has('t'); if (/^\/schedule\//.test(u.pathname)) return js(route, s.schedule(+u.pathname.split('/').pop(), D.t - (saved ? 20 : 0) * MIN));
      const t = D.t - (saved && /\/matchups\//.test(u.pathname) ? 6 : 0) * MIN, k = `${s.now}|${t}`; if (!D.bodies.has(k)) D.bodies.set(k, s.sleeper(t)); const b = D.bodies.get(k)[u.pathname.replace('/v1', '')]; return b === undefined ? route.fulfill({ status: 404, body: '' }) : js(route, b);
    }
    if (u.hostname === 'lm-api-reads.fantasy.espn.com') return js(route, s.espn(D.t, +u.searchParams.get('scoringPeriodId') || null));
    return route.abort();
  });
  if (first) D.down = down;
  await page.goto(`${BASE}#league`);
  if (M.espn) await page.selectOption('#f-platform', 'espn');
  await page.fill('#f-league', M.espn ? ESPN_ID : LEAGUE_ID);
  if (M.espn) await page.fill('#f-season', String(S.season));
  await page.click('form button[type=submit]');
  await page.waitForFunction(() => /League synced/.test(document.querySelector('#view')?.textContent || '') || /text-red-600/.test(document.querySelector('#view [role=status]')?.className || ''), null, { timeout: 15000 }).catch(() => {});
  const synced = /League synced(?! with problems)/.test(await page.textContent('#view'));
  await page.evaluate(([lg, me]) => localStorage.setItem('rtc_my_team', JSON.stringify({ [lg]: me })), [M.espn ? ESPN_ID : LEAGUE_ID, S.me]);
  if (strip) await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('rtc_league_state')); delete s.lineups; localStorage.setItem('rtc_league_state', JSON.stringify(s)); });
  if (down) D.down = down; if (hollow) D.hollow = hollow;
  if (S0) { D.S = S; D.t = S.now; await page.clock.setFixedTime(new Date(D.t)); }
  if (start !== 'league') { await page.goto('about:blank'); await page.goto(`${BASE}#${start}`); } else await page.reload();
  return { S, S0, M, D, ctx, page, errs, synced, width, close: async () => { await ctx.close(); S.clean(); if (S0) S0.clean(); } };
}

// ---------- reading a tab ----------
const TABS = [['league', 'weekly'], ['league', 'ros'], ['calc'], ['chart'], ['weekly'], ['stats', 'players'], ['stats', 'stream'], ['stats', 'usage'], ['stats', 'proj'], ['stats', 'proj', 'K'], ['stats', 'proj', 'DST'], ['weather'],
  ['keepers'], ['buysell'], ['waivers'], ['cheatsheet', 'ros'], ['cheatsheet', 'week'], ['draft'], ['preseason']];
const frameOf = (page, tab) => page.frames().find(f => f.url().includes({ stats: 'stats.html', weekly: 'report.html', weather: 'view=weather' }[tab] || '#none'));
const text = async (page, tab) => { const o = [await page.evaluate(() => document.querySelector('#view')?.innerText || '')]; const fr = frameOf(page, tab); if (fr) { try { o.push(await fr.evaluate(() => document.body.innerText)); } catch { /* reloading */ } } return o.join('\n'); };
const BUSY = /Loading|Syncing…/;
async function settle(page, tab) { let last = '', same = 0; for (let i = 0; i < 45; i++) { const x = await text(page, tab); if (x === last && !BUSY.test(x) && x.length > 60) { if (++same >= 2) return x; } else same = 0; last = x; await sleep(110); } return last; }
async function show(X, [tab, sub, pos]) {
  const { page } = X;
  if (X.shown === tab && tab !== 'stats') { await page.evaluate(() => { location.hash = '#preseason'; }); await sleep(60); }   // draw it again, by way of a tab that reads no league
  X.shown = tab;
  await page.evaluate(h => { if (location.hash !== h) location.hash = h; }, `#${tab}`);
  await page.waitForFunction(t => document.querySelector(`#tabs a[data-tab="${t}"]`)?.getAttribute('aria-current') === 'page', tab, { timeout: 8000 }).catch(() => {});
  if (tab === 'league') { await page.waitForSelector('#league-dash [data-view]', { timeout: 6000 }).catch(() => {}); await page.evaluate(s => document.querySelector(`#league-dash [data-view="${s}"]`)?.click(), sub); }
  if (tab === 'cheatsheet') { await page.waitForSelector('[data-mode], [data-cheat-empty], [role=status].text-red-600', { timeout: 6000 }).catch(() => {}); await page.evaluate(s => document.querySelector(`[data-mode="${s}"]`)?.click(), sub); }
  if (tab === 'stats') { for (let i = 0; i < 40; i++) { const fr = frameOf(page, 'stats'); if (fr && await fr.evaluate(s => { const b = document.querySelector(`[data-statssub="${s}"]`); if (!b) return false; b.click(); return true; }, sub).catch(() => false)) break; await sleep(100); }
    if (sub === 'proj') { const fr = frameOf(page, 'stats'); for (let i = 0; i < 40; i++) { if (await fr.evaluate(p => { const b = document.querySelector(`[data-projpos="${p}"]`); if (!b) return false; b.click(); return true; }, pos || 'ALL').catch(() => false)) break; await sleep(100); } } }
  return settle(page, tab);
}
const JUNK = /\bNaN\b|\bundefined\b|\[object |\bInfinity\b|Invalid Date|(?<![A-Za-z] )\bnull\b(?! )/;
// said on the page: this data is old, missing or not up yet (any plain wording: a date with "from" or "as of", "hasn't updated", "last synced"...)
const SAYS_OLD = /\b(old|older|out of date|behind|last season's|hasn't (?:been )?(?:updated|run|synced)|haven't (?:been )?updated|weren't updated|wasn't updated|last (?:synced|updated)|isn't available|aren't available|not available|couldn't (?:be )?(?:load|read|reach|refresh)|didn't load|missing|no weekly report yet|no projections for this season)/i;

// ---------- what the numbers should be ----------
const PCT = s => (/^—$/.test(s) ? null : /^>/.test(s) ? 99.75 : /^</.test(s) ? 0.25 : parseFloat(s));
/** Best legal lineup by trying every assignment (slot masks), not the site's method. slots: [[pos...]...]; players: [{pos, v}]. */
function bestTotal(slots, players) {
  let dp = new Map([[0, 0]]);
  for (const p of players) { const nx = new Map(dp); for (const [m, v] of dp) slots.forEach((ok, i) => { if (!(m >> i & 1) && ok.includes(p.pos)) { const k = m | 1 << i, t = v + p.v; if (!(nx.get(k) >= t)) nx.set(k, t); } }); dp = nx; }
  return Math.max(...dp.values());
}
const SLOTS = { QB: ['QB'], RB: ['RB'], WR: ['WR'], TE: ['TE'], K: ['K'], DEF: ['DST'], FLEX: ['RB', 'WR', 'TE'], WRRB_FLEX: ['RB', 'WR'], REC_FLEX: ['WR', 'TE'], SUPER_FLEX: ['QB', 'RB', 'WR', 'TE'] };
const QB6 = { pass_yd: 0.04, pass_td: 6, pass_int: -4, rush_yd: 0.1, rush_td: 6, fum_lost: -2 };
/** Does Sleeper's projection feed answer, and in full? Without it Stats, like the other tabs, has the morning's file, but no kickers to list. */
const feedUp = D => !D.short && !D.down('https://api.sleeper.com/projections/nfl/');
/** What the injury file on the site says about him. LONG: out for a while, whatever last week's report was. */
const tagIn = (S, D, id) => { const d = S.file('data/depth.json', D.t); return d?.inj?.[id]?.[0] || d?.out?.[id] || ''; }, LONG = /^(IR|PUP|NFI|Sus)/i;
/** The injury file's day as the pages write it (Central time here): "Wed, Dec 23". */
const tagDate = (S, D) => new Date(S.file('data/depth.json', D.t).updatedAt).toLocaleString('en-US', { timeZone: 'America/Chicago', weekday: 'short', month: 'short', day: 'numeric' });
/** Is an Out or Doubtful tag of his about week W's game? Not while his team still has an earlier one to play (Monday night's teams, once the site is on
 *  the next week), and not before the first Thursday at least two days after its last one (accuracy.md: practice reports start on Wednesday).
 *  (Dec 24) Nor once his team has played week W: in the league's last week there is no next one to move on to, so on its Monday a tag is about the game he missed. */
function aboutWeek(S, D, id, W) {
  const B = Date.parse(S.file('data/depth.json', D.t).updatedAt), tm = S.file('data/projections_ros.json', D.t)?.players?.[id]?.team || S.tmOf(id), G = Array.from({ length: W - 1 }, (_, i) => S.gameOf(i + 1, tm)).filter(Boolean);
  if (G.some(g => !S.games_done(g, B))) return false; const own = S.gameOf(W, tm); if (own && S.games_done(own, B)) return false;
  let d = G.length ? Math.floor(Date.parse(G.at(-1).date) / DAY) + 2 : 0; while (new Date(d * DAY).getUTCDay() !== 4) d++; return Math.floor(B / DAY) >= d;
}
/** Whoever is on IR is marked in every list that says whom to start or add, and nobody else is. rows: [[id, the text beside him that a phone shows too]].
 *  W: that week, where whoever is listed Out or Doubtful has to be marked too: O or D for this week, DNP when it's about last week's game. */
function marked(at, { S, D }, rows, W) {
  const L = rows.filter(r => r[0]), is = r => LONG.test(tagIn(S, D, r[0])), says = r => /\b(IR|PUP|NFI|SUS)\b/i.test(r[1]), no = L.filter(r => is(r) && !says(r)), un = L.filter(r => !is(r) && says(r));
  ok(`${at}: players on IR are marked (${L.filter(is).length} of ${L.length})`, !no.length && !un.length, `${no.length} aren't: ${no.slice(0, 5).map(r => `${S.nameOf(r[0])} "${r[1]}"`).join(', ')}${un.length ? `; marked for no reason: ${un.map(r => S.nameOf(r[0])).join(', ')}` : ''}`);
  const out = W == null ? [] : L.filter(r => /^(Out|Doubt)/i.test(tagIn(S, D, r[0]))), want = r => (!aboutWeek(S, D, r[0], W) ? 'DNP' : /^Out/i.test(tagIn(S, D, r[0])) ? 'O' : 'D'), bad = out.filter(r => r[1].trim() !== want(r));
  if (out.length) ok(`${at}: players listed Out or Doubtful are marked for the right week (${out.length})`, !bad.length, bad.slice(0, 5).map(r => `${S.nameOf(r[0])} "${r[1].trim()}", not ${want(r)}`).join(', '));
}
/** One player's points for week w from the files on the site (docs/reports/weekly-models.md): Sleeper's line in the league's scoring plus the
 *  learned mix (Dec 23: its line as it is now, for the week the site is on; the file's when the feed is down); the Schedule Edge number for kickers and defenses, in a league that scores them its own way the Stats page's (kdOnStats). null when
 *  the file has no mix for him (other rules apply). */
function oracle({ S, D, M, KD = {} }, id, w) {
  const sc = M.espn ? { ...S.LG.scoring, fum: 0, fum_lost: -2 } : S.LG.scoring, kd = S.file('data/kdst.json', D.t), pos = S.posOf(id), num = x => (Number.isFinite(x) ? x : null);
  if ((pos === 'K' || pos === 'DST') && kdOdd(S)) return num(KD[`${w}|${id}`]);
  const pj = S.file('data/proj.json', D.t), wet = (tm, p) => 1 + (pj?.season === S.season && pj.week === w ? pj.wx?.adj?.[{ LAR: 'LA' }[tm] || tm]?.[p] || 0 : 0) / 100;   // the forecast in the projections file, for his team's game that week
  if (pos === 'DST') return num(kd?.teams?.[id]?.dst?.[w]); if (pos === 'K') { const e = Object.entries(kd?.teams || {}).find(([, x]) => String(x.kicker) === id); return e && num(e[1].k?.[w]) != null ? e[1].k[w] * wet(e[0], 'K') : null; }
  const live = w === rightWeek(S, D.t) && feedUp(D), sw = live ? S.linesNow(w, D.t) : S.file('data/sleeper_week.json', D.t)?.weeks?.[w]; const mix = pj?.week === w ? pj.m?.[id] : pj?.week === w - 1 ? 0 : null; if (!sw?.p?.[id] || mix == null) return null;   // the week after the model's: Sleeper alone
  if (/^(Out|Doubt)/i.test(tagIn(S, D, id))) return null;   // on IR with a line from Sleeper: his projection decides (accuracy.md), so it's checked like anyone's
  const at = m => sw.cols.reduce((a, c, i) => a + (m[c] || 0) * sw.p[id][i], 0), ppr = at(PPR); if (ppr < 1) return null;
  const k = pos === 'QB' && sc.pass_td >= 5 ? Math.max(0.8, Math.min(1.6, at(QB6) / ppr)) : 1;
  // (Dec 24) first downs aren't Sleeper's column (a tenth of the yards for everyone) but what players at his position get from their carries, catches and yards (engines/extras.js; the rates written out again here)
  const col = c => { const i = sw.cols.indexOf(c); return i < 0 ? 0 : sw.p[id][i]; }, F = { QB: [0.2672, 0.0089, 0, 0], RB: [0.082, 0.0251, 0.0119, 0.1974], WR: [0, 0.0401, 0.0236, 0.2079], TE: [0, 0.0921, 0.0382, 0.046] }[S.file('data/projections_ros.json', D.t)?.players?.[id]?.pos || pos] || [0, 0, 0, 0];
  const fd = (sc.rush_fd || 0) * (F[0] * col('rush_att') + F[1] * col('rush_yd')) + (sc.rec_fd || 0) * (F[2] * col('rec_yd') + F[3] * col('rec')) + (sc.pass_fd || 0) * (pos === 'QB' ? 0.04 * col('pass_yd') : 0);
  return Math.max(0, at({ ...sc, rush_fd: 0, rec_fd: 0, pass_fd: 0 }) + fd + k * mix) * wet(S.tmOf(id), S.file('data/projections_ros.json', D.t)?.players?.[id]?.pos || pos);   // a back Sleeper lists as a receiver: the site has him as the projections do
}
/** The week the site should be on: the first one whose games weren't all final at the last morning build, or the next once under half its teams were left
 *  (docs/reports/accuracy.md, the owner's rule), never past the league's last week. null: the league's season is over. */
function rightWeek(S, t = S.now) {
  if (S.nfl.type !== 'regular') return null; const B = S.daily(t), { asof } = S.clock(B); let w = asof + 1; if (w > S.lastWeek) return null;
  const G = S.games(w), left = G.filter(g => !S.games_done(g, B)).length; if (left < G.length / 2 && w < S.lastWeek) w++; return w;
}

/** That league scores fourth-down stops. The stats file has a column for them from Dec 24 on, and then the D/ST numbers count them; with a file from before, the pages have to say they don't. */
const NOT4TH = /not counting fourth-down stops/i, right4th = ({ S, D }, x) => NOT4TH.test(x) === !S.file(`data/stats/${S.season}.json`, D.t)?.def?.cols?.includes('stop4');
/** Does the league start a kicker or a D/ST, in scoring of its own? */
const kdOdd = S => !!S.LG.kd && S.LG.kd !== KD_STD;
/** This week's kickers and defenses as Stats → Projections has them, in the league's scoring: {"16|HOU": 12.3, "16|<kicker's id>": 9.1}. */
async function kdOnStats(X) {
  const { S, page, D } = X, out = {}, kick = Object.fromEntries(Object.values(S.file('data/kdst.json', D.t)?.teams || {}).filter(t => t.kicker).map(t => [S.nameOf(String(t.kicker)), String(t.kicker)]));
  for (const pos of ['K', 'DST']) { await show(X, ['stats', 'proj', pos]); await sleep(400); const R = await frameOf(page, 'stats').evaluate(() => ({ w: +(document.body.innerText.match(/Week (\d+) projections/) || [])[1], rows: [...document.querySelectorAll('table tbody tr')].map(r => [...r.cells].map(c => c.textContent.trim().replace(/\s+/g, ' '))) }));
    for (const r of R.rows) { const t = r[1] || '', id = pos === 'DST' ? (t.match(/^([A-Z]{2,3}) D\/ST/) || [])[1] : kick[Object.keys(kick).find(n => t.startsWith(n))], v = r.slice(2).map(parseFloat).find(Number.isFinite); if (id && v != null) out[`${R.w}|${id}`] = v; } }
  return out;
}

// ---------- League ----------
const readLineup = page => page.evaluate(() => { const dash = document.querySelector('#league-dash'), h = dash && [...dash.querySelectorAll('h3')].find(x => /lineup/i.test(x.textContent)); if (!h) return null; const box = h.parentElement, tb = box.querySelector('table tbody');
  return { title: h.textContent, week: +(h.textContent.match(/week (\d+)/i) || [])[1] || null, rows: tb ? [...tb.rows].map(r => [...r.cells].map(c => c.textContent.trim())) : [], total: +((box.textContent.match(/Projected:? ([\d.,]+)/) || [])[1] || '').replace(/,/g, '') || 0,
    bench: [...(box.querySelector('ul')?.children || [])].map(li => [...li.children].map(c => c.textContent.trim())), text: box.innerText, moves: (b => (b ? { gain: +b.dataset.moves, text: b.textContent } : null))(box.querySelector('[data-moves]')) }; });
const readStandings = page => page.evaluate(() => { const t = document.querySelector('#league-dash table'); if (!t) return null; const H = [...t.querySelectorAll('thead th')].map(x => x.textContent.trim()); return [...t.querySelectorAll('tbody tr')].map(r => Object.fromEntries([...r.cells].map((c, i) => [H[i], c.textContent.trim()]))); });
const bare = s => s.replace(/ \((QB|RB|WR|TE|K|DST)\).*$/, '');
async function league(at, X) {
  const { S, page, M, D } = X, W = rightWeek(S, D.t), lu = await readLineup(page), all = await text(page, 'league'), my = S.rosters[+S.me - 1], byName = Object.fromEntries([...my, S.story.ir].filter(Boolean).map(id => [S.nameOf(id), id]));
  const live = S.nfl.type === 'regular' && !M.fresh, files = !X.F;   // X.F: a file case (its own checks come after)
  if (!live || W == null) {
    ok(`${at}: no lineup advice once the league's season is over or before it starts`, !lu?.rows?.length, lu?.title);
    if (!M.fresh) ok(`${at}: says the season is over`, /season is over|No fantasy weeks left/i.test(all) && !/hasn't started/i.test(all), all.slice(-400)); else ok(`${at}: says the season hasn't started`, /hasn't started/i.test(all) && !/season over|season is over/i.test(all), all.slice(0, 700));
  } else if (S.file('data/projections_ros.json', D.t)?.season !== S.season) {   // Weeks 1-3
    ok(`${at}: no projections yet: no empty lineup, no other week`, (!lu?.rows.length || (lu.week === S.nfl.week && !lu.rows.every(r => /empty/.test(r[1])))) && !new RegExp(`week ${S.nfl.week + 1}\\b`, 'i').test(lu?.title || ''), lu ? `${lu.title}: ${lu.rows.map(r => r[1]).join(' | ')}` : all.slice(-200));
  } else if (files && ok(`${at}: the lineup is for Week ${W}`, lu?.week === W, lu ? lu.title : all.slice(-300))) {
    const started = id => S.startedAt(id, W, D.t), mineNow = W === S.W ? S.lineups[+S.me] : [], locked = mineNow.filter(id => id !== '0' && started(id));
    const shown = lu.rows.map(r => ({ slot: r[0], id: byName[bare(r[1])] || null, v: parseFloat(r[2]), note: r[3] || '', raw: r[1] })), ids = shown.map(x => x.id).filter(Boolean);
    ok(`${at}: every starter whose game has started stays in (${locked.length})`, locked.every(id => ids.includes(id)), locked.filter(id => !ids.includes(id)).map(S.nameOf).join(', '));
    const late = ids.filter(id => started(id) && !locked.includes(id)); ok(`${at}: nobody whose game has started is put in`, !late.length, late.map(S.nameOf).join(', '));
    const bye = [...shown.map(x => [x.id, x.note]), ...lu.bench.map(b => [byName[bare(b[0] || '')], b.slice(1).join(' ')])].filter(([id, s]) => id && /\bbye\b/i.test(s) && S.gameOf(W, S.tmOf(id))); ok(`${at}: "bye" only for a team on a bye`, !bye.length, bye.map(([id]) => S.nameOf(id)).join(', '));
    const mis = shown.filter(x => x.id && locked.includes(x.id) && Math.abs(x.v - S.pts(x.id, W, D.t)) > 0.06); ok(`${at}: players who have started show their points so far`, !mis.length, mis.map(x => `${x.raw} ${x.v}, really ${S.pts(x.id, W, D.t)}`).join('; '));
    let seen = 0; const off = []; shown.concat(lu.bench.map(b => ({ id: byName[bare(b[0] || '')], v: parseFloat(b[1]), raw: b[0] }))).forEach(x => { if (!x.id || started(x.id)) return; const o = oracle(X, x.id, W); if (o == null) return; seen++; if (Math.abs(o - x.v) > 0.06) off.push(`${x.raw} ${x.v}, file ${o.toFixed(2)}`); });
    ok(`${at}: numbers are the files' in the league's scoring (${seen} players)`, seen >= Math.min(3, my.filter(id => !started(id) && S.gameOf(W, S.tmOf(id))).length / 2) && !off.length, off.join('; ') || `only ${seen} could be checked`);
    if (kdOdd(S)) ok(`${at}: says its kicker and D/ST numbers are in this league's scoring`, /K and D\/ST: [^.]*in your league's scoring/i.test(lu.text) && right4th(X, lu.text), lu.text.slice(-300));
    ok(`${at}: the total is the sum of the rows`, Math.abs(shown.reduce((a, x) => a + (x.v || 0), 0) - lu.total) <= 0.05 * shown.length + 0.06, `${lu.total} vs ${shown.reduce((a, x) => a + (x.v || 0), 0).toFixed(1)}`);
    // no better legal lineup from players who can still go in: every value as shown on the page
    const val = Object.fromEntries([...shown.filter(x => x.id).map(x => [x.id, x.v]), ...lu.bench.map(b => [byName[bare(b[0] || '')], parseFloat(b[1]) || 0])]), open = my.filter(id => !started(id) && id in val).map(id => ({ pos: S.posOf(id), v: val[id] }));
    const lockSlots = mineNow.map((id, i) => (id !== '0' && locked.includes(id) ? i : -1)).filter(i => i >= 0), free = S.LG.slots.filter((_, i) => !lockSlots.includes(i)).map(s => SLOTS[s]), got = shown.filter(x => x.id && !started(x.id)).reduce((a, x) => a + x.v, 0);
    ok(`${at}: no better lineup from the players who can still play`, bestTotal(free, open) <= got + 0.05 * S.LG.slots.length, `best ${bestTotal(free, open).toFixed(1)}, shown ${got.toFixed(1)}`);
    const at3 = shown.filter(x => x.id && !started(x.id)).map(x => ({ ...x, el: SLOTS[Object.keys(SLOTS).find(k => S.LG.slots.includes(k) && (x.slot === k || x.slot === { DEF: 'DST', WRRB_FLEX: 'RB_WR_FLEX', REC_FLEX: 'WR_TE_FLEX', SUPER_FLEX: 'SF' }[k]))] || [], d: S.gameOf(W, S.tmOf(x.id))?.date || '' }));
    const early = at3.flatMap(a => at3.filter(b => a.d && b.d && a.el.length > b.el.length && a.d < b.d && b.el.includes(S.posOf(a.id)) && a.el.includes(S.posOf(b.id))).map(b => `${a.raw} ${a.d} at ${a.slot}, ${b.raw} ${b.d} at ${b.slot}`)); ok(`${at}: the latest game is in the FLEX`, !early.length, early.join('; '));
    if (lu.moves && W === S.W) {   // the lineup set in the app: every change named, nobody who has started, and the points between the two
      const set = mineNow.filter(id => id !== '0' && !started(id)), go = shown.filter(x => x.id && !started(x.id)).map(x => x.id), inn = go.filter(id => !set.includes(id)), out = set.filter(id => !go.includes(id)), v = id => val[id] || 0, gap = go.reduce((a, id) => a + v(id), 0) - set.reduce((a, id) => a + v(id), 0);
      ok(`${at}: changes from the lineup set in the app add up (${inn.length} in, ${out.length} out)`, Math.abs(gap - lu.moves.gain) <= 0.05 * S.LG.slots.length + 0.06 && [...inn, ...out].every(id => lu.moves.text.includes(S.nameOf(id))) && !my.some(id => started(id) && new RegExp(`\\b${S.nameOf(id)} \\(`).test(lu.moves.text)), `${lu.moves.gain} shown, ${gap.toFixed(1)} by hand: ${lu.moves.text.slice(0, 200)}`);
    } else if (lu.moves) ok(`${at}: no lineup changes for a week whose lineups aren't read`, false, lu.moves.text.slice(0, 100));
    const rowsNow = [...shown.map(x => [x.id, x.raw.replace(/^.* \((?:QB|RB|WR|TE|K|DST)\)/, ''), x.v]), ...lu.bench.map(b => [byName[bare(b[0] || '')], b.join(' ').replace(/^.* \((?:QB|RB|WR|TE|K|DST)\)/, ''), parseFloat(b[1]) || 0])].filter(([id]) => id && !started(id)); marked(at, X, rowsNow);
    const listed = rowsNow.filter(r => /^(Out|Doubt)/i.test(tagIn(S, D, r[0]))), wrongOut = listed.filter(([id, s, v]) => (aboutWeek(S, D, id, W) ? v > 0 : v > 0 ? !/\bDNP\b/.test(s) : (S.file('data/sleeper_week.json', D.t)?.weeks?.[W]?.p?.[id] && S.gameOf(W, S.tmOf(id)) && S.story.listed === id)));
    if (listed.length) ok(`${at}: a player listed Out or Doubtful counts 0 when that's about Week ${W}; else his projection stands, marked DNP (${listed.length})`, !wrongOut.length, wrongOut.map(([id, s, v]) => `${S.nameOf(id)} "${s.trim()}" ${v}`).join('; '));
    if (S.story.listed && !started(S.story.listed)) ok(`${at}: the starter listed Out is one of them`, listed.some(r => r[0] === S.story.listed), S.nameOf(S.story.listed));
    const ir = shown.filter(x => x.id && !started(x.id) && LONG.test(tagIn(S, D, x.id))); if (ir.length) ok(`${at}: a starter on IR: says since when, and to check that he's active`, new RegExp(`as of ${tagDate(S, D)}[^.]*\\. [^.]*\\. Check that (?:he's|they're) active`, 'i').test(lu.text.replace(/\u2019/g, "'")), lu.text.slice(-500));
    if (S.story.back && !started(S.story.back)) ok(`${at}: the starter on IR is one of them`, [...shown.map(x => x.id), ...lu.bench.map(b => byName[bare(b[0] || '')])].includes(S.story.back), S.nameOf(S.story.back));
    if (S.story.out) { const x = shown.find(z => z.id === S.story.out); ok(`${at}: a starter ruled out with the inactives isn't started`, !x, x && `${x.raw} ${x.v} ${x.note}`); }
    if (S.story.hurt) { const x = shown.find(z => z.id === S.story.hurt); ok(`${at}: a starter hurt in his game keeps his place and points`, x && Math.abs(x.v - S.pts(S.story.hurt, W, D.t)) < 0.06, x && `${x.raw} ${x.v}`); }
  }
  // standings, playoff chances, seeds
  const T = await readStandings(page); if (!T || M.fresh === 'pre_draft') return; const LG = S.LG, col = T[0]['Playoff %'] != null ? 'Playoff %' : 'Playoffs', done = S.nfl.type !== 'regular' || S.nfl.week > S.regEnd, tid = r => +r.Team.replace(/\D/g, '');
  ok(`${at}: standings list ${LG.teams} teams`, T.length === LG.teams, T.length);
  { const pill = await page.textContent('#league-pill'), kind = LG.keeper === false ? 'redraft' : 'keeper'; if (!M.espn) ok(`${at}: a ${kind} league is called one`, new RegExp(`· ${kind}`).test(pill), pill); }
  if (!LG.field) { ok(`${at}: a league without playoffs: no odds, no byes, and it says so`, !['Playoff %', 'Playoffs', 'Bye %'].some(k => k in T[0]) && /no playoffs/i.test(all), Object.keys(T[0]).join()); return; }
  if (M.fresh) return;
  if (done) {
    ok(`${at}: the regular season reads as over`, col === 'Playoffs' && /Regular season over|season is over/i.test(all), col);
    if (X.F?.noBracket) ok(`${at}: says the bracket hasn't been read`, /bracket (?:hasn't been read|is read)/i.test(all.replace(/\u2019/g, "'")), (all.match(/Regular season over.{0,160}/) || [])[0]);
    if (X.F?.noBracket && LG.div) ok(`${at}: a league with divisions waits for its bracket to say who's in`, T.every(r => r[col] === '—' && r['Bye %'] === '—') && /once (?:the|your league's) bracket is/i.test(all), T.map(r => `${r.Team} ${r[col]}`).join('; '));
    else if (col === 'Playoffs') { const seeds = Object.fromEntries(T.map(r => [tid(r), +(r.Playoffs.match(/#(\d+)/) || [])[1] || null])), want = Object.fromEntries(S.order.map((r, i) => [r, i < LG.field ? i + 1 : null])); ok(`${at}: seeds are the bracket's`, Object.keys(want).every(k => seeds[k] === want[k]), JSON.stringify(T.map(r => [r.Team, r.Playoffs]))); }
  } else {
    if (LG.div) { const sure = T.filter(r => [r[col], r['Bye %']].some(v => /^(100|0)%$/.test(v))); ok(`${at}: a league with divisions: nobody is at 100% or 0% before the bracket is set`, !sure.length, sure.map(r => `${r.Team} ${r[col]} / ${r['Bye %']}`).join('; '));
      if (Array.from({ length: S.regEnd - S.nfl.week + 1 }, (_, i) => S.nfl.week + i).every(w => S.games(w).every(g => S.games_done(g, S.now)))) { ok(`${at}: its last games are over: who's in waits for the bracket, and the page says so`, T.every(r => r[col] === '—') && /once (?:the|your league's) bracket is/i.test(all), T.map(r => `${r.Team} ${r[col]}`).join('; ')); return; } }
    const p = T.map(r => PCT(r[col])), b = T.map(r => PCT(r['Bye %'])); if (p.every(x => x == null)) { ok(`${at}: playoff chances are up`, S.nfl.week <= 1, 'all —'); return; }
    const byes = LG.field === 6 ? 2 : 0; ok(`${at}: playoff chances add up to ${LG.field} spots, byes to ${byes}`, Math.abs(p.reduce((a, x) => a + x, 0) - 100 * LG.field) <= LG.teams / 2 + 1 && Math.abs(b.reduce((a, x) => a + x, 0) - 100 * byes) <= LG.teams / 2 + 1, `${p.join()} | ${b.join()}`);
    const early = T.filter(r => /^(100|0)%$/.test(r[col])).filter(r => { const s = settled(S, tid(r), LG.field); return s !== (r[col] === '100%' ? 'in' : 'out'); }); if (!LG.div) ok(`${at}: nobody is at 100% or 0% until it's settled`, !early.length, early.map(r => `${r.Team} ${r['W-L']} ${r[col]}`).join('; '));
    const earlyB = byes ? T.filter(r => /^(100|0)%$/.test(r['Bye %'])).filter(r => settled(S, tid(r), byes) !== (r['Bye %'] === '100%' ? 'in' : 'out')) : []; ok(`${at}: nobody has or misses a bye for certain until it's settled`, !earlyB.length, earlyB.map(r => `${r.Team} ${r['W-L']} ${r['Bye %']}`).join('; '));
  }
}
/** 'in' / 'out' when no result left can change it, else null: the most and fewest wins each team can finish with, ties going either way. */
function settled(S, rid, spots) {
  const rec = S.recordsThru(Math.min(S.regEnd, S.nfl.week - 1), S.now), weeks = []; for (let w = S.nfl.week; w <= S.regEnd; w++) weeks.push(w);
  const per = S.LG.median ? 2 : 1, final = weeks.filter(w => S.games(w).every(g => S.games_done(g, S.now)));   // a week that's all over counts as played
  const lo = {}, hi = {}; for (let r = 1; r <= S.LG.teams; r++) lo[r] = hi[r] = rec[r].w;
  for (const w of weeks) { if (final.includes(w)) { const f = S.recordsThru(w, S.now), g = S.recordsThru(w - 1, S.now); for (let r = 1; r <= S.LG.teams; r++) { lo[r] += f[r].w - g[r].w; hi[r] += f[r].w - g[r].w; } } else for (let r = 1; r <= S.LG.teams; r++) hi[r] += per; }
  if (weeks.length === final.length) { const pf = S.recordsThru(S.regEnd, S.now), o = Object.keys(lo).map(Number).sort((a, b) => lo[b] - lo[a] || pf[b].pf - pf[a].pf); return o.indexOf(rid) < spots ? 'in' : 'out'; }
  const others = Object.keys(lo).map(Number).filter(r => r !== rid);
  // one week left, one result each: go through every set of results (a finer answer than the bounds)
  if (weeks.length === 1 && per === 1) { const P = S.weekRows(weeks[0], S.now), by = {}; P.forEach(x => (by[x.matchup_id] ||= []).push(x.roster_id)); const G = Object.values(by); let always = true, never = true;
    for (let m = 0; m < 1 << G.length; m++) { const w = { ...lo }; G.forEach(([a, b], i) => { w[m >> i & 1 ? a : b]++; }); const ahead = others.filter(r => w[r] > w[rid]).length, level = others.filter(r => w[r] === w[rid]).length; if (ahead + level >= spots) always = false; if (ahead < spots) never = false; } return always ? 'in' : never ? 'out' : null; }
  return others.filter(r => hi[r] >= lo[rid]).length < spots ? 'in' : others.filter(r => lo[r] > hi[rid]).length >= spots ? 'out' : null;
}
const COLS = {};
/** Rest of season: the week in progress is points so far plus what's left to play, never a partial score shown as the final one. */
async function rosView(at, X) {
  const { S, page, D, M } = X; if (X.F?.blind || X.F?.noScores) {   // a week the page can't count: no number for it (a team none of whose starters has played yet still has one), and the averages leave it out
    const R = await page.evaluate(() => { const h = [...document.querySelectorAll('#league-dash h3')].find(x => /Power rankings/.test(x.textContent)), t = h?.parentElement.querySelector('table'), H = t && [...t.querySelectorAll('thead th')].map(x => x.textContent.trim()); return t && { rows: [...t.querySelectorAll('tbody tr')].map(r => Object.fromEntries([...r.cells].map((c, i) => [H[i], c.textContent.trim()]))), text: h.parentElement.innerText.replace(/\u2019/g, "'") }; });
    if (!ok(`${at}: power rankings are up`, R && R.rows.length === S.LG.teams, R && R.rows.length)) return; const mod = await modelIn(page), w = S.W, rid = r => +r.Team.replace(/\D/g, ''), can = r => !X.F.blind && !S.lineups[rid(r)].some(id => id !== '0' && S.startedAt(id, w, D.t));
    const bad = R.rows.filter(r => !can(r) && r[`Wk ${w}`] !== '—'); ok(`${at}: no number for a week that can't be counted`, `Wk ${w}` in R.rows[0] && !bad.length, bad.slice(0, 4).map(r => `${r.Team} ${r[`Wk ${w}`]}`).join(', '));
    ok(`${at}: says Week ${w} isn't counted, and why`, new RegExp(`Week ${w}[^.]*(?:lineups|points)[^.]*haven't been read`, 'i').test(R.text), R.text.slice(0, 500));
    const wks = mod.weeks.filter(z => z !== w), off = R.rows.map(r => { const own = [...S.rosters[rid(r) - 1], ...(rid(r) === +S.me && S.story.ir ? [S.story.ir] : [])], want = wks.length ? wks.reduce((a, z) => a + bestAround(X, mod, rid(r), own, z), 0) / wks.length : null; return [r, want]; }).filter(([r, want]) => (want == null ? r['Proj / wk'] !== '—' : Math.abs(parseFloat(r['Proj / wk']) - want) > 0.06));
    ok(`${at}: every team's average is over the same weeks (${wks.join(', ') || 'none'})`, !off.length, off.slice(0, 4).map(([r, want]) => `${r.Team} ${r['Proj / wk']}, really ${want == null ? 'none' : want.toFixed(1)}`).join('; ')); return; }
  if (S.nfl.type !== 'regular' || M.fresh || X.F) return;
  if (S.file('data/projections_ros.json', D.t)?.season !== S.season) { ok(`${at}: no projections yet: no table of zeros`, !/\b0\.0\b/.test((await text(page, 'league')).split('Power rankings')[1] || '')); return; }
  const R = await page.evaluate(() => { const h = [...document.querySelectorAll('#league-dash h3')].find(x => /Power rankings/.test(x.textContent)); if (!h) return null; const t = h.parentElement.querySelector('table'), H = [...t.querySelectorAll('thead th')].map(x => x.textContent.trim()); return { rows: [...t.querySelectorAll('tbody tr')].map(r => Object.fromEntries([...r.cells].map((c, i) => [H[i], c.textContent.trim()]))), text: h.parentElement.innerText }; });
  if (!ok(`${at}: power rankings are up`, R && R.rows.length === S.LG.teams, R && R.rows.length)) return; const w = S.W, key = `Wk ${w}`;
  // each team's average, worked out a second way: its best lineup in every week left, this week around the starters who have played. When ESPN
  // sends nothing about teams without a game, the week under way is out of everybody's average
  { const mod = await modelIn(page), noGame = S.LG.byeRows === false && Object.entries(S.lineups).some(([rid, l]) => !(S.sleeper(D.t)[`/league/${LEAGUE_ID}/matchups/${w}`] || []).find(z => z.roster_id === +rid)?.matchup_id && l.some(id => id !== '0' && S.startedAt(id, w, D.t))), wks = noGame ? mod.weeks.filter(z => z !== w) : mod.weeks, cell = r => (r['Proj / wk'] === '—' ? null : parseFloat(r['Proj / wk']));
    const off = R.rows.map(r => { const rid = +r.Team.replace(/\D/g, ''), own = [...S.rosters[rid - 1], ...(rid === +S.me && S.story.ir ? [S.story.ir] : [])]; return [r, wks.length ? wks.reduce((a, z) => a + bestAround(X, mod, rid, own, z), 0) / wks.length : null]; }).filter(([r, want]) => (want == null) !== (cell(r) == null) || (want != null && Math.abs(cell(r) - want) > 0.06));
    ok(`${at}: every team's average is its best lineups over weeks ${wks.join(', ') || 'none'}`, !off.length, off.slice(0, 4).map(([r, want]) => `${r.Team} ${r['Proj / wk']}, really ${want == null ? 'none' : want.toFixed(1)}`).join('; ')); }
  // (Jan 1 2027) from Week 4 to the end of the regular season the order is by Exp / wk; in the playoffs and before Week 4 that column isn't there and the order is by Proj / wk
  { const col = 'Exp / wk' in R.rows[0] ? 'Exp / wk' : 'Proj / wk', v = R.rows.map(r => parseFloat(r[col])), early = !!S.file('data/projections_ros.json', D.t)?.early, over = S.nfl.week > S.regEnd; if (v.every(Number.isFinite)) ok(`${at}: power rankings by ${col}`, v.every((x, i) => !i || v[i - 1] >= x - 0.051) && !(col === 'Exp / wk' && (early || over)), v.join(' ')); COLS[col] = (COLS[col] || 0) + 1; }
  if (!(key in R.rows[0])) return;
  const G = S.games(w), any = G.some(g => S.st(g, D.t) !== 'pre_game'); if (!any) return; const modNow = await modelIn(page), rows = S.sleeper(D.t)[`/league/${LEAGUE_ID}/matchups/${w}`], bad = [];
  for (const r of R.rows) { const rid = +r.Team.replace(/\D/g, ''), x = rows.find(z => z.roster_id === rid), v = parseFloat(r[key]); if (!x || !Number.isFinite(v)) continue; const left = x.starters.filter(id => id !== '0' && S.gameOf(w, S.tmOf(id)) && !S.startedAt(id, w, D.t) && (modNow.p[id]?.w?.[w] ?? 1) > 0.05), sofar = x.points;   // left: starters still to play who are projected for something (one ruled out adds nothing)
    if (left.length ? !(v > sofar + 0.05) : S.nfl.week > w && Math.abs(v - sofar) > 0.06) bad.push(`${r.Team} ${v}: ${sofar} so far, ${left.length} starters to play`); }
  ok(`${at}: Week ${w} counts points so far and the starters still to play`, !bad.length, bad.join('; '));
}

// ---------- Waivers, Cheat Sheet, Stats, Weekly ----------
const modelIn = page => page.evaluate(async () => { const v = (await (await fetch('./assets/js/views/waivers.js')).text()).match(/model\.js\?v=\w+/)[0], m = await (await import(new URL(`./assets/js/${v}`, location.href).href)).getModel(); return { weeks: m.table.proj.weeks, p: Object.fromEntries(Object.entries(m.table.proj.players).map(([id, x]) => [id, { pos: x.pos, w: x.weekly }])) }; });
async function waivers(at, X, x) {
  const { S, page, M, D } = X, W = rightWeek(S, D.t); if (M.fresh === 'pre_draft') return;
  const B = await page.evaluate(() => { const secs = [...document.querySelectorAll('#view section[aria-label$="streamers"]')].map(s => [s.getAttribute('aria-label').split(' ')[0], [...s.querySelectorAll('li')].map(li => [li.querySelector('.font-medium').textContent.trim(), li.querySelector('.text-xs').textContent.trim(), parseFloat(li.lastElementChild.textContent), li.firstElementChild.textContent])]);
    const t = [...document.querySelectorAll('#view table')].find(z => /Lineup gain/.test(z.textContent)), st = [...document.querySelectorAll('#view table')].find(z => /Role Forecast/.test(z.textContent)), nm = r => r.querySelector('.font-medium')?.textContent.trim();
    return { h: [...document.querySelectorAll('#view h3')].map(z => z.textContent), stream: Object.fromEntries(secs), bids: t ? [...t.tBodies[0].rows].map(r => [nm(r), r.cells[1].querySelector('.text-xs').textContent.trim(), parseFloat(r.cells[2].textContent), r.cells[1].textContent, r.querySelector('[data-drop]')?.dataset.drop || null, !!r.querySelector('[data-later]')]) : [], stash: st ? [...st.tBodies[0].rows].map(r => [nm(r), r.cells[0].querySelector('.text-xs').textContent.trim(), [...r.cells[0].childNodes].filter(z => !z.dataset?.seen).map(z => z.textContent).join(''), parseFloat(r.cells[1].textContent), r.cells[0].querySelector('[data-seen]')?.textContent || '']) : [] }; });
  const all = [...new Set([...S.rosters.flat(), S.story.ir].filter(Boolean))], rosT = S.file('data/projections_ros.json', D.t)?.players || {},   // the page shows the projection's team: "LA" for the Rams, and his last one for a man who has moved
    ids = Object.fromEntries(Object.entries(S.file('data/players.json', D.t).p).flatMap(([id, z]) => [rosT[id]?.team, S.tmOf(id), z[2] ? '' : 'FA'].filter(Boolean).map(t => [`${S.nameOf(id)}|${S.posOf(id)}|${t}`, id]))), idOf = (n, s) => ids[`${n}|${s.split(' · ')[0]}|${s.split(' · ')[1]}`];
  if (S.nfl.type !== 'regular' || W == null) { if (!M.fresh) ok(`${at}: the season is over, so nothing to bid on or stream`, !B.bids.length && Object.values(B.stream).every(z => !z.length) && /season is over|No fantasy weeks left/i.test(x), x.slice(0, 500)); return; }
  const noRos = S.file('data/projections_ros.json', D.t)?.season !== S.season; if (noRos) { ok(`${at}: no projections yet: says so instead of a week's streamers`, !B.h.some(h => /Week \d+ streamers/.test(h)) || Object.values(B.stream).some(z => z.length), B.h.join(' | ')); return; }
  if (X.F && !X.F.blind && !X.F.noScores) return;
  ok(`${at}: streamers are for Week ${W}`, B.h.some(h => new RegExp(`Week ${W} streamers`).test(h)), B.h.join(' | '));
  const str = Object.entries(B.stream).flatMap(([p, z]) => z.map(r => [p, r[0], r[1], r[2], idOf(r[0], r[1])])), started = id => id && S.startedAt(id, W, D.t);
  const mk = (r, cell) => [idOf(r[0], r[1]), cell.replace(r[0], '').replace(r[1], '')]; marked(at, X, [...Object.values(B.stream).flat().map(r => mk(r, r[3])), ...B.bids.map(r => mk(r, r[3])), ...B.stash.map(r => mk(r, r[2]))], W); if ([...Object.values(B.stream).flat().map(r => r[3]), ...B.bids.map(r => r[3]), ...B.stash.map(r => r[2])].some(c => / (IR|PUP|NFI|SUS|O|D|DNP) /.test(c))) ok(`${at}: the marks are explained, with their date`, x.includes(`as of ${tagDate(S, D)}`), x.slice(-500));
  ok(`${at}: no streamer whose game has started`, !str.some(z => started(z[4])), str.filter(z => started(z[4])).map(z => `${z[0]} ${z[1]} ${z[3]}`).join(', '));
  const owned = [...str.map(z => z[4]), ...B.bids.map(z => idOf(z[0], z[1]))].filter(id => all.includes(id)); ok(`${at}: nobody on a roster is offered`, !owned.length, owned.map(S.nameOf).join(', '));
  // (Dec 24) the small print under a stash, counted here from the stats file's rows: how few games he has, and the week he last played once he has missed two finished ones
  const sf = S.file(`data/stats/${S.season}.json`, D.t), wks = {}; for (const p of Object.values(sf?.players || {})) if (p.sl && /^(QB|RB|WR|TE)$/.test(p.pos)) (wks[p.sl] ||= []).push(...p.rows.map(r => r[sf.cols.indexOf('w')]));
  const small = id => { const w = wks[id] || [], l = Math.max(...w); return !w.length ? '' : [w.length < 4 ? `${w.length} game${w.length === 1 ? '' : 's'}` : null, Math.min(sf.weeks, W - 1) - l >= 2 ? `last played week ${l}` : null].filter(Boolean).join(' · '); };
  const odd = B.stash.map(r => [r[0], r[4], small(idOf(r[0], r[1]))]).filter(([, a, b]) => a !== b); ok(`${at}: a stash says how few games he has and when he last played (${B.stash.filter(r => r[4]).length} of ${B.stash.length})`, !odd.length, odd.slice(0, 5).map(([n, a, b]) => `${n} "${a}", not "${b}"`).join('; '));
  const fc = B.stash.map(r => r[3]); ok(`${at}: stashes are in order of their forecast (${fc.length})`, fc.every((z, i) => !i || fc[i - 1] >= z), fc.join(', '));
  const starts = new Set(S.LG.slots.flatMap(s => SLOTS[s])), un = Object.keys(B.stream).filter(p => !starts.has(p) && B.stream[p].length); ok(`${at}: no streamers at a position the league doesn't start`, !un.length, un.join(', '));
  const off = str.filter(z => !started(z[4])).map(z => [z, oracle(X, z[4], W)]).filter(([z, o]) => o != null && Math.abs(o - z[3]) > 0.06); ok(`${at}: streamer numbers are the files'`, !off.length, off.map(([z, o]) => `${z[1]} ${z[3]}, file ${o.toFixed(2)}`).join('; '));
  if (kdOdd(S)) ok(`${at}: says its kicker and D/ST streamers are in this league's scoring`, /K and DST: [^.]*in your league's scoring/i.test(x) && right4th(X, x), (x.match(/K and DST: .{0,200}/) || [])[0]);
  // a bid's gain: what he adds to your best lineup, this week only if his game hasn't started, around the starters already locked
  const mod = await modelIn(page), my = S.rosters[+S.me - 1]; if (X.F?.blind) mod.weeks = mod.weeks.filter(w => w !== W);   // lineups unread: from next week on
  const mineNow = W === S.W ? S.lineups[+S.me] : [], best = (list, w) => { const lk = w === W ? mineNow.map(id => id !== '0' && started(id)) : [], sl = S.LG.slots.filter((_, i) => !lk[i]).map(s => SLOTS[s]); return bestTotal(sl, list.filter(id => mod.p[id] && !(w === W && started(id))).map(id => ({ pos: mod.p[id].pos, v: mod.p[id].w[w] || 0 }))); };
  const base = Object.fromEntries(mod.weeks.map(w => [w, best(my, w)])), gain = (id, drop = null, later = false) => mod.weeks.filter(w => !(later && w === W)).reduce((a, w) => a + best([...my.filter(q => q !== drop), id], w) - base[w], 0), wrong = B.bids.map(z => [z, gain(idOf(z[0], z[1]), z[4], z[5])]).filter(([z, g]) => Math.abs(g - z[2]) > 0.11);
  if (X.F?.blind && !mod.weeks.length) ok(`${at}: lineups unread in the last week: no bids`, !B.bids.length, B.bids.map(z => `${z[0]} +${z[2]}`).join('; '));
  else ok(`${at}: each bid's lineup gain is what he can still add (${B.bids.length} bids)`, !wrong.length, wrong.slice(0, 5).map(([z, g]) => `${z[0]} +${z[2]}, really +${g.toFixed(1)}`).join('; '));
  // (Dec 23) a full roster: every bid names somebody on it to drop, who hasn't played this week, and nobody else on it would cost less
  if (!B.bids.length) return;
  const on = mod.weeks.includes(W) && !X.F?.blind, free = my.filter(id => !on || !started(id)), named = B.bids.filter(z => z[4]);
  ok(`${at}: a bid names a drop on every line or on none (${named.length} of ${B.bids.length})`, named.length === 0 || named.length === B.bids.length, B.bids.map(z => `${z[0]}: ${z[4]}`).join('; '));
  // either now, for somebody who hasn't played, or after this week, for anybody
  // (Dec 24) the last backup QB is a point dearer to drop, unless a QB is coming in (engines/waivers.js QB_KEEP)
  const spare = my.filter(q => S.posOf(q) === 'QB').length - 1 <= S.LG.slots.filter(s => SLOTS[s].includes('QB')).length;
  const badDrop = named.map(z => { const id = idOf(z[0], z[1]), dear = q => (spare && z[1] !== 'QB' && S.posOf(id) !== 'QB' && S.posOf(q) === 'QB' ? 1 : 0), mine0 = gain(id, z[4], z[5]) - dear(z[4]), alt = [...free.map(q => gain(id, q) - dear(q)), ...(on && mod.weeks.some(w => w !== W) ? my.map(q => gain(id, q, true) - dear(q)) : [])], bestAlt = Math.max(...alt);
    return !my.includes(z[4]) || (on && !z[5] && started(z[4])) || (z[5] && !on) ? `${z[0]}: ${S.nameOf(z[4])} can't be dropped then` : bestAlt - mine0 > 0.16 ? `${z[0]}: ${S.nameOf(z[4])} leaves +${mine0.toFixed(1)}, another +${bestAlt.toFixed(1)}` : null; }).filter(Boolean);
  ok(`${at}: the player to drop is yours, can be dropped then, and costs your lineup least`, !badDrop.length, badDrop.slice(0, 4).join('; '));
}
/** A team's best total for week w from the page's own projections: around its starters whose games have started, who count their real points. */
function bestAround({ S, D }, mod, rid, list, w) {
  const now = w === S.W && w === rightWeek(S, D.t), line = now ? S.lineups[rid] : [], started = id => now && S.startedAt(id, w, D.t), lk = line.map(id => id !== '0' && started(id));
  return line.reduce((a, id, i) => a + (lk[i] ? S.pts(id, w, D.t) : 0), 0) + bestTotal(S.LG.slots.filter((_, i) => !lk[i]).map(s => SLOTS[s]), list.filter(id => mod.p[id] && !started(id)).map(id => ({ pos: mod.p[id].pos, v: mod.p[id].w[w] || 0 })));
}
/** A trade: your best player for the other team's. Each side's lineup, before and after, over the weeks left. */
async function calc(at, X) {
  const { S, page, D, M } = X, blind = !!X.F?.blind, noScores = !!X.F?.noScores; if ((X.F && !blind && !noScores) || M.fresh === 'pre_draft') return; const early = S.file('data/projections_ros.json', D.t)?.season !== S.season, over = S.nfl.type !== 'regular' || rightWeek(S, D.t) == null;
  const pick = i => page.evaluate(i => { const s = document.querySelector(`section[aria-label="Side ${i ? 'B' : 'A'}"] select[aria-label^="From "]`); if (!s || s.options.length < 2) return null; s.value = s.options[1].value; s.dispatchEvent(new Event('change')); return s.value; }, i);
  const inA = await pick(0), inB = await pick(1); await sleep(120); const R = await page.evaluate(() => { const h = [...document.querySelectorAll('#view .font-semibold')].find(e => /^Projected starting lineup/.test(e.textContent)); return h && { h: h.textContent, rows: [...h.parentElement.querySelectorAll('.justify-between')].filter(r => !r.closest('[data-odds]')).map(r => r.lastElementChild.textContent), text: h.parentElement.innerText.replace(/\u2019/g, "'") }; });
  if (S.file('data/projections_ros.json', D.t)?.early) ok(`${at}: Weeks 1 to 3: no trade finder, no record, no playoff odds for the trade (tested on later weeks only)`, await page.evaluate(() => !document.querySelector('[data-find], [data-record], [data-odds]') && !!document.querySelector('[data-verdict]')));
  if (early || over) { ok(`${at}: no lineup totals without projections`, !R, R && `${R.h}: ${R.rows.join(' | ')}`); return; }
  const mod = await modelIn(page); if (blind) { mod.weeks = mod.weeks.filter(w => w !== S.W); if (!mod.weeks.length) { ok(`${at}: lineups unread in the last week: no lineup totals`, !R, R && `${R.h}: ${R.rows.join(' | ')}`); return; } }
  if (!ok(`${at}: shows what the trade does to both lineups`, R && R.rows.length === 2 && inA && inB, R && R.h)) return;
  if (blind) ok(`${at}: lineups unread: the totals say they start next week`, new RegExp(`weeks? ${mod.weeks[0]}\\b`).test(R.h) && !/s \d+–(\d+)/.test(R.h) === (mod.weeks.length === 1), R.h);
  const rid = [+S.me, S.rosters.findIndex((r, i) => i !== +S.me - 1 && r.includes(inA)) + 1]; let missing = 0; const unsent = id => S.LG.byeRows === false && mod.weeks.includes(S.W) && !(S.sleeper(D.t)[`/league/${LEAGUE_ID}/matchups/${S.W}`] || []).find(z => z.roster_id === id)?.matchup_id;      // ESPN sent nothing about his bye: no points for his starters who have played
  const ir = S.story.ir ? [S.story.ir] : [], own = i => [...S.rosters[rid[i] - 1], ...(i ? [] : ir)], tot = (i, l) => mod.weeks.reduce((a, w) => a + bestAround(X, mod, rid[i], l, w), 0), bad = [];
  R.rows.forEach((r, i) => { const [b, a] = (r.replace(/,/g, '').match(/([\d.]+) → ([\d.]+)/) || []).slice(1).map(Number), l = own(i), out = i ? inA : inB, inn = i ? inB : inA, want = [tot(i, l), tot(i, [...l.filter(z => z !== out), inn])]; if (noScores || unsent(rid[i])) { const had = mod.weeks.includes(S.W) ? S.lineups[rid[i]].reduce((a, id) => a + (id !== '0' && S.startedAt(id, S.W, D.t) ? S.pts(id, S.W, D.t) : 0), 0) : 0; want[0] -= had; want[1] -= had; missing += had > 0; } if (!(Math.abs(b - want[0]) < 0.11 && Math.abs(a - want[1]) < 0.11)) bad.push(`Team ${rid[i]} ${r}, really ${want.map(z => z.toFixed(1)).join(' → ')}`); });
  ok(`${at}: lineup totals count what's played and who's left`, !bad.length, bad.join('; '));
  if (missing) ok(`${at}: says the totals leave out points that haven't been read`, /points[^.]*haven't been read/i.test(R.text), R.text.slice(-400));
}
async function cheat(at, X, x) {
  const { S, page, M, D } = X, W = rightWeek(S, D.t); if (S.nfl.type !== 'regular' || W == null || M.fresh) { if (!M.fresh) ok(`${at}: no weekly ranks after the season`, /No fantasy weeks left|season is over/i.test(x), x.slice(0, 300)); return; }
  const C = await page.evaluate(() => ({ wk: +document.querySelector('[data-week]')?.value || null, rows: [...document.querySelectorAll('[data-player]')].map(l => [l.dataset.player, l.dataset.status, parseFloat(l.children[2].textContent), l.parentElement.closest('[data-col]')?.dataset.col, l.querySelector('[data-injury],[data-missed]')?.textContent || '']) }));
  if (S.file('data/projections_ros.json', D.t)?.season !== S.season) { ok(`${at}: no projections yet: says so`, C.wk === S.nfl.week || !C.rows.length, `week ${C.wk}, ${C.rows.length} players`); return; }
  if (X.F) return;
  if (!ok(`${at}: the weekly sheet opens on Week ${W}`, C.wk === W, C.wk)) return;
  const late = C.rows.filter(r => S.startedAt(r[0], W, D.t)); ok(`${at}: nobody whose game has started is ranked to start (${C.rows.length} ranked)`, !late.length, `${late.length}: ${late.slice(0, 6).map(r => S.nameOf(r[0])).join(', ')}`);
  marked(at, X, C.rows.map(r => [r[0], r[4]]), W); const ir = C.rows.filter(r => LONG.test(tagIn(S, D, r[0]))); if (ir.length) ok(`${at}: doesn't say that players on IR score 0 when ${ir.length} of them are ranked`, !/IR and Doubtful players score 0/i.test(x), `${S.nameOf(ir[0][0])} ${ir[0][2]}; ${(x.match(/Out, IR.{0,60}/) || [])[0]}`);
  const out0 = S.story.listed; if (out0 && !S.startedAt(out0, W, D.t)) { const on = C.rows.some(r => r[0] === out0), wk = aboutWeek(S, D, out0, W); ok(`${at}: a starter listed Out is ${wk ? 'not ranked for that week' : "still ranked when that was about the week before"}`, on !== wk, S.nameOf(out0)); }
  if (X.projShown?.w === W) { const V = X.projShown.v, both = C.rows.filter(r => S.nameOf(r[0]) in V && !S.startedAt(r[0], W, D.t) && !/^(Out|Doubt|IR|PUP|NFI|Sus)/i.test(tagIn(S, D, r[0]))), two = both.filter(r => Math.abs(V[S.nameOf(r[0])] - r[2]) > 0.11);
    ok(`${at}: the same number as on Stats → Projections (${both.length} players on both)`, !two.length && (both.length > 0 || !C.rows.some(r => !S.startedAt(r[0], W, D.t))), two.slice(0, 5).map(r => `${S.nameOf(r[0])} ${r[2]}, Stats ${V[S.nameOf(r[0])]}`).join('; ')); }
  let n = 0; const off = C.rows.filter(r => !S.startedAt(r[0], W, D.t)).map(r => { const o = oracle(X, r[0], W); if (o != null) n++; return [r, o]; }).filter(([r, o]) => o != null && Math.abs(o - r[2]) > 0.06); ok(`${at}: every number is the files' in the league's scoring (${n} checked)`, (n > 0 || S.games(W).every(g => S.st(g, D.t) !== 'pre_game')) && !off.length, off.slice(0, 5).map(([r, o]) => `${S.nameOf(r[0])} ${r[2]}, file ${o.toFixed(2)}`).join('; '));
  if (kdOdd(S)) { ok(`${at}: says its kicker and D/ST ranks are in this league's scoring`, /K and DST in season: [^.]*in your league's scoring/i.test(x) && right4th(X, x), x.slice(-420)); const kd = C.rows.filter(r => /^(K|DST)$/.test(r[3]) && oracle(X, r[0], W) != null); ok(`${at}: kickers and defenses were compared with the Stats page (${kd.length})`, kd.length >= 20, kd.length); }
}
/** Stats → Projections as shown, by name: {w, v: {name: points}} (Dec 23, audit: it and the Cheat Sheet had two numbers for one player). */
const projShown = async X => { const R = await frameOf(X.page, 'stats').evaluate(() => ({ w: +(document.body.innerText.match(/Week (\d+) projections/) || [])[1], rows: [...document.querySelectorAll('table tbody tr')].map(r => [...r.cells].map(c => c.textContent.trim().replace(/\s+/g, ' '))) })), v = {}; for (const r of R.rows) { const n = (r[1] || '').match(/^(.+?) (?:QB|RB|WR|TE)\d+ ·/), x = r.slice(2).map(parseFloat).find(Number.isFinite); if (n && x != null) v[n[1]] = x; } return { w: R.w, v }; };
async function stats(at, X, sub, pos, x) {
  const { S, D, M } = X, reg = S.nfl.type === 'regular'; if (X.F && !/^(old|no)-(proj|everything)/.test(X.name)) return;
  if (sub === 'proj' && !pos && !X.F) X.projShown = await projShown(X);
  if (sub === 'proj' && !pos && !X.F) ok(`${at}: ${feedUp(D) ? 'no word of a feed that is down' : "says that Sleeper's projections didn't load, and how old its numbers are"}`, /Sleeper's projections didn't load just now, so its numbers here are the ones saved/.test(x) === !feedUp(D), x.slice(0, 700));
  if (sub === 'proj') { const pj = S.file('data/proj.json', D.t), wk = +(x.match(/Week (\d+) projections/) || [])[1] || null; if (X.F) return;
    if (pos === 'DST' && kdOdd(S)) ok(`${at}: says what the D/ST scoring leaves out, and only that`, right4th(X, x), (x.match(/.{0,60}DEF scoring.{0,120}/) || [])[0]);
    if (!reg || pj.season !== S.season) ok(`${at}: old projections say so`, /last season's Week \d+ projections|season is over/i.test(x), x.slice(0, 300));
    else { ok(`${at}: Week ${pj.week} projections`, wk === pj.week, wk); const begun = S.games(pj.week).filter(g => S.st(g, D.t) !== 'pre_game').flatMap(g => [g.home, g.away]); if (begun.length && !pos) { const R = await frameOf(X.page, 'stats').evaluate(() => { PROJ.show = 600; renderProj(); const r = [...document.querySelectorAll('#projPane table tbody tr')].map(z => z.innerText.replace(/\s+/g, ' ')); PROJ.show = 60; renderProj(); return r; }), tm = r => { const t = (r.match(/ · ([A-Z]{2,3})\b/) || [])[1]; return t === 'LA' ? 'LAR' : t; }   /* with Sleeper's projections down: no opponent beside it, and the Rams as LA */, on = R.filter(r => begun.includes(tm(r))), bad = R.filter(r => tm(r) && begun.includes(tm(r)) !== / · (played|playing now)/.test(r));
      ok(`${at}: players who have started are marked, nobody else is (${on.length} of ${R.length})`, on.length > 0 && !bad.length, `${on.length}; ${bad.slice(0, 3).join(' | ')}`); } } }
  if (sub === 'stream' && !reg && !M.fresh) ok(`${at}: a finished schedule says so`, /regular season is over/i.test(x), x.slice(0, 300));
  if (sub === 'stream' && reg && !X.F && !M.fresh) { const fr = frameOf(X.page, 'stats'), press = async k => { await fr.evaluate(z => document.querySelector(`[data-sfpre="${z}"]`)?.click(), k); await sleep(250); }; await press('this'); const thisWk = +((await fr.evaluate(() => document.body.innerText)).match(/Weeks? (\d+)(?:–(\d+))? · /) || [])[1]; await press('playoffs');
    const w = (await fr.evaluate(() => document.body.innerText)).match(/Weeks? (\d+)(?:–(\d+))? · /); if (!S.LG.field) ok(`${at}: no "Playoffs" in a league without them`, !(await fr.evaluate(() => !!document.querySelector('[data-sfpre="playoffs"]'))));
    else { const from = Math.min(S.lastWeek, Math.max(S.regEnd + 1, thisWk)); ok(`${at}: "Playoffs" is this league's playoff weeks still to play (${from} to ${S.lastWeek})`, w && +w[1] === from && +(w[2] || w[1]) === S.lastWeek, w && w[0]); } await press('next4');
    const n4 = (await fr.evaluate(() => document.body.innerText)).match(/Weeks? (\d+)(?:–(\d+))? · /), end4 = n4 && +(n4[2] || n4[1]); ok(`${at}: "Next 4" doesn't run past this league's last week (${S.lastWeek})`, end4 != null && end4 === Math.min(thisWk + 3, Math.max(thisWk, S.lastWeek)), n4 && n4[0]); }
  if (sub === 'players') ok(`${at}: players are listed`, !/No players match|\b0 players/.test(x) && x.length > 1500, x.slice(0, 300));
}
/** The Weather tab: the week with a game still to finish, each game of it once (a card outdoors, a row under Indoors, or the line of games already played); after the last
 *  one it says the season is over, until the next season's schedule is up. */
async function weather(at, X, x) {
  const { S, D, page, name } = X, V = S.file('data/venues.json', D.t), key = z => ({ LA: 'LAR' }[z] || z), end4 = g => Date.parse(g[3]) + 4 * 36e5, wk = Math.min(...V.g.filter(g => end4(g) > D.t).map(g => g[0])), fr = frameOf(page, 'weather');
  if (!ok(`${at}: its page is there`, fr, page.frames().map(f => f.url()).join(' '))) return;
  if (name.startsWith('no-venues')) return ok(`${at}: says the schedule didn't load`, /The schedule didn't load\. Try again/.test(x), x.slice(0, 200));
  if (!isFinite(wk)) return ok(`${at}: says the season is over`, /The regular season is over/.test(x) && /What weather has done to fantasy points/.test(x), x.slice(0, 200));
  const L = await fr.evaluate(() => ({ out: [...document.querySelectorAll('#wxRoot [data-wxgame]')].map(e => e.dataset.wxgame), roof: [...document.querySelectorAll('#wxRoot [data-wxin]')].map(e => e.dataset.wxin), done: ((document.querySelector('#wxRoot [data-wxdone]') || { textContent: '' }).textContent.match(/@ [A-Z]+/g) || []).map(z => z.slice(2)), lv: document.querySelectorAll('#wxRoot [data-wxlevel]').length, wide: document.documentElement.scrollWidth - innerWidth, stats: document.getElementById('view-stats').getClientRects().length })), W = V.g.filter(g => g[0] === wk), srt = a => JSON.stringify([...a].sort());
  ok(`${at}: Week ${wk}, every game once, the finished ones in their line`, new RegExp(`Weather · Week ${wk}\\b`).test(x) && srt([...L.out, ...L.roof, ...L.done]) === srt(W.map(g => key(g[1]))) && srt(L.done) === srt(W.filter(g => end4(g) <= D.t).map(g => key(g[1]))), JSON.stringify(L));
  ok(`${at}: the Stats card isn't on it, and nothing is wider than the page`, !L.stats && L.wide <= 1, JSON.stringify(L));
  if (name.startsWith('forecast-down')) return ok(`${at}: says the forecast didn't load`, /The forecast didn't load\. Try again/.test(x) && !L.lv, x.slice(0, 200));
  if (name.startsWith('no-weather-effect')) return ok(`${at}: the forecast without levels`, !L.lv && /Updated/.test(x), x.slice(0, 200));
  const far = Math.min(...W.map(g => Date.parse(g[3]))) - D.t > 15 * 864e5; ok(`${at}: a level on every outdoor game within two weeks`, L.lv === (far ? 0 : L.out.length), JSON.stringify(L));
  if (/^no-proj(-phone)?$/.test(name)) ok(`${at}: no projections file: it says so, and names no run`, /this week's projections file didn't load/.test(x.replace(/\u2019/g, "'")) && !/projections run \(/.test(x), x.slice(0, 300));
  // what it says is in the projections is what the file has, for this week's games
  if (S.nfl.type !== 'regular' || (X.F && !/^(forecast-down|no-ros|no-kdst)/.test(name))) return; const pj = S.file('data/proj.json', D.t); if (pj.season !== S.season || pj.week !== wk) return;
  const T = await fr.evaluate(() => Object.fromEntries([...document.querySelectorAll('#wxRoot [data-wxgame]')].map(c => [c.dataset.wxgame, (c.querySelector('[data-wxproj]') || { textContent: '' }).textContent]))), sg = v => { const r = Math.sign(v) * Math.round(Math.abs(v)); return `${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r)}%`; };
  const bad = W.filter(g => T[key(g[1])]).filter(g => { const a = pj.wx.adj[g[1]], t = T[key(g[1])]; return a ? !Object.entries(a).filter(([, v]) => v).every(([p, v]) => t.includes(`${p} ${sg(v)}`)) || !/^(In Proj already|Still in Proj)/.test(t) : /^(In Proj already|Still in Proj)/.test(t); }), miss = W.filter(g => pj.wx.adj[g[1]] && key(g[1]) in T && !T[key(g[1])]);
  ok(`${at}: what it says is in Proj is what the file has (${Object.values(T).filter(Boolean).length} games)`, !bad.length && !miss.length, [...bad, ...miss].map(g => `${g[1]}: ${T[key(g[1])]} / ${JSON.stringify(pj.wx.adj[g[1]])}`).join('; '));
}
function weekly(at, { S, D }, x) { const { asof } = S.clock(S.daily(D.t)), wk = +(x.match(/Week (\d+)/) || [])[1]; if (S.nfl.type !== 'regular' || asof < 3) return; ok(`${at}: the report recaps the last finished week (${asof})`, wk === asof + 1 || wk === asof, (x.match(/.{0,60}Week \d+.{0,60}/) || [])[0]); }

// ---------- one moment ----------
async function read(name, X) {
  const { page, errs, D, width } = X, ph = width < 640 ? ' (phone)' : ''; if (kdOdd(X.S) && !X.F) X.KD = await kdOnStats(X);
  for (const T of TABS) {
    const [tab, sub, pos] = T, at = `${name} ${tab}${sub ? ` → ${sub}` : ''}${pos ? ` ${pos}` : ''}${ph}`, n0 = errs.length; D.n = {}; let x = '';
    try { x = await show(X, T); } catch (e) { ok(`${at}: opens`, false, e.message.split('\n')[0]); continue; }
    if (tab === 'league') await (sub === 'weekly' ? league(at, X) : rosView(at, X)); if (tab === 'calc') await calc(at, X); if (tab === 'waivers') await waivers(at, X, x); if (tab === 'cheatsheet' && sub === 'week') await cheat(at, X, x); if (tab === 'stats') await stats(at, X, sub, pos, x); if (tab === 'weather') await weather(at, X, x); if (tab === 'weekly' && !X.F) weekly(at, X, x);
    if (X.F) fileCase(at, X, T, x);
    else { const w = (await page.evaluate(() => [...document.querySelectorAll('#view [data-warnings] p')].map(p => p.textContent))).filter(t => !/^No projections for this season yet/.test(t) && !(X.S.LG.byeRows === false && /^Week \d+ isn't counted here: some starters' points/.test(t)));
      ok(`${at}: no warning when the data is today's`, !w.length, w.join(' | ')); }
    ok(`${at}: no page errors`, errs.length === n0, errs.slice(n0, n0 + 2).join(' | '));
    const j = x.match(JUNK); ok(`${at}: no junk values`, !j, j && x.slice(Math.max(0, j.index - 80), j.index + 60)); const s = x.match(/^.*\bLoading\b.*$/m); ok(`${at}: nothing stuck loading`, !s, s && s[0]);
    const loop = Object.entries(D.n).filter(([, c]) => c > 12); ok(`${at}: no file asked for over and over`, !loop.length, loop.map(([u, c]) => `${u} x${c}`).join(', '));
    if (loop.some(([, c]) => c > 400)) return;   // a page asking without pause: nothing more to read
    if (ph) { const [o, who] = await page.evaluate(() => { const o = document.documentElement.scrollWidth - innerWidth, box = e => { for (let p = e.parentElement; p; p = p.parentElement) if (/auto|scroll|hidden/.test(getComputedStyle(p).overflowX)) return true; return false; };
      const e = o > 1 && [...document.querySelectorAll('#view *')].filter(x => x.getBoundingClientRect().right > innerWidth + 1 && !box(x)).pop(); return [o, e ? `${e.tagName}.${String(e.className).slice(0, 60)}: ${e.textContent.slice(0, 80)}` : '']; }); ok(`${at}: no sideways scroll`, o <= 1, `${o} px ${who}`); }
    if (DUMP) { fs.mkdirSync(DUMP, { recursive: true }); const f = path.join(DUMP, `${name}${ph ? '-phone' : ''}__${T.join('-')}`); fs.writeFileSync(`${f}.txt`, x); if (SHOTS) await page.screenshot({ path: `${f}.png`, fullPage: true }); }
  }
}
// a data file missing, empty or a week old: the tabs that use it say so (or read it live), and never pass old numbers off as this week's
const WEEK = ['league', 'waivers', 'cheatsheet', 'calc'];   // the tabs with this week's points in them
const USES = { projections_ros: [...WEEK, 'chart'], sleeper_week: WEEK, proj: WEEK, kdst: WEEK, depth: WEEK, schedule: WEEK, values_redraft: ['chart', 'calc', 'buysell', 'keepers', 'draft'], usage: ['buysell', 'waivers'], lineups: ['league', 'waivers', 'calc'], lines: [], stats: ['stats'], 'own-scoring': WEEK, reports: ['weekly'], preseason: ['preseason'],
  players: ['league', 'chart'], all: [...WEEK, 'chart', 'buysell'] };
function fileCase(at, X, [tab, sub], x) {
  const f = X.F.file; if (!f || !(USES[f] || []).includes(tab) || (tab === 'stats' && sub !== 'players')) return;
  ok(`${at}: ${X.F.M ? 'old' : 'missing'} data is said on the page`, (f === 'lineups' ? /lineups haven't been read/i : f === 'schedule' ? /schedule didn't load/i : SAYS_OLD).test(x.replace(/\u2019/g, "'")), x.slice(0, 160) + ' … ' + x.slice(-260));
}

const [SI, SN] = (process.env.SHARD || '1/1').split('/').map(Number); let unit = 0; const skip = nm => (only.length ? !only.includes(nm) : unit++ % SN !== SI - 1);
const T0 = Date.now(), log = name => console.log(`-- ${name} (${pass} ok, ${fails.length} failed, ${Math.round((Date.now() - T0) / 1000)} s)`);
const run = async (name, M, o, f) => { let X; try { X = await open(M, o); X.name = name; X.F = o.F || null; ok(`${name}: the league syncs`, X.synced, (await X.page.textContent('#view')).slice(0, 300)); await Promise.race([f(X), new Promise((_, no) => { setTimeout(() => no(new Error(`the page hangs (no answer in ${HANG / 1000} s)`)), HANG).unref(); })]); } catch (e) { ok(`${name}: runs`, false, e.stack || e.message); } finally { if (X) await Promise.race([X.close().catch(() => {}), sleep(8000)]); } log(name); };
try {
  if (!skip('refresh-times')) refreshTimes();
  for (const [name, M] of Object.entries(MOMENTS)) if (!skip(name)) await run(name, M, {}, X => read(name, X));
  for (const [name, C] of Object.entries(FAILS)) if (!skip(name)) await run(name, { ...MOMENTS[C.at], ...(C.M || {}) }, { down: C.down, hollow: C.hollow, short: C.short, first: C.first, strip: C.strip, F: C.whole ? null : C }, X => read(name, X));
  for (const name of PHONE) if (!skip(`${name}-phone`)) { const C = FAILS[name]; await run(name, C ? { ...MOMENTS[C.at], ...(C.M || {}) } : MOMENTS[name], { width: 390, ...(C ? { down: C.down, hollow: C.hollow, first: C.first, strip: C.strip, F: C } : {}) }, X => read(name, X)); }
  // a league saved days ago, opened straight on another tab: the rosters are read again, or the page says how old they are
  if (!skip('saved-days-ago')) for (const espn of [false, true]) { const nm = `saved-days-ago${espn ? ' (ESPN)' : ''}`, M = { now: '2026-12-26T18:00Z', espn, moves: true }; await run(nm, M, { S0: buildSeason(ROOT, FIX, { now: '2026-12-22T22:00Z', espn }), start: 'waivers' }, async X => {
    for (const T of [['waivers'], ['cheatsheet', 'week'], ['calc'], ['league', 'weekly']]) { const x = await show(X, T); if (T[0] === 'league') await sleep(1200); const own = X.S.rosters.map(r => r.slice().sort().join()).join('|'), saved = await X.page.evaluate(() => JSON.parse(localStorage.getItem('rtc_league_state')).teams.map(t => t.roster.slice().sort().join()).join('|'));
      ok(`${nm} ${T.join(' → ')}: rosters are read again, or their age is said`, saved === own || /rosters and lineups are from (?:\w+, )?Dec 22/i.test(x), x.slice(0, 300)); } }); }
  // the same with Sleeper down: an old lineup says how old it is, and nobody's points from before his kickoff pass for his score
  if (!skip('saved-and-down')) await run('saved-and-down', { now: '2026-12-26T18:00Z' }, { S0: buildSeason(ROOT, FIX, { now: '2026-12-22T22:00Z' }), start: 'waivers', down: re(/api\.sleeper\./) }, async X => {
    for (const T of [['waivers'], ['league', 'weekly']]) { const x = await show(X, T); if (T[0] === 'league') await sleep(800); const y = await text(X.page, T[0]); ok(`saved-and-down ${T.join(' → ')}: says how old the league is`, /Dec 22/.test(y) && /didn't answer|Couldn't reach Sleeper/.test(y), x.slice(0, 400)); }
    const lu = await readLineup(X.page), zero = (lu?.rows || []).filter(r => /played|playing/.test(r[1]) && parseFloat(r[2]) === 0); ok('saved-and-down: no 0.0 for a player who has played since', lu && !zero.length, zero.map(r => r.join(' ')).join(' | ')); });
  // an ESPN league, which the site can't read again by itself: last synced in Week 15, so Week 16's lineups aren't known; or on Tuesday, so the lineups
  // are and what Thursday's and Friday's players scored isn't
  for (const [nm, was, F] of [['espn-last-week', '2026-12-21T18:00Z', { file: 'lineups', blind: true }], ['espn-synced-tuesday', '2026-12-22T22:00Z', { noScores: true }]]) if (!skip(nm)) await run(nm, { now: '2026-12-26T18:00Z', espn: true }, { S0: buildSeason(ROOT, FIX, { now: was, espn: true }), F }, X => {
    X.S.rosters.forEach((r, i) => r.splice(0, r.length, ...X.S0.rosters[i])); Object.assign(X.S.lineups, X.S0.lineups); return read(nm, X); });   // the page has that sync's rosters and lineups
  // a page left open from Sunday morning to Monday noon: the next tab you open is on today's data
  if (!skip('left-open')) await run('left-open', { now: '2026-12-27T15:00Z' }, {}, async X => {
    await show(X, ['league', 'weekly']); await show(X, ['cheatsheet', 'week']); const S2 = buildSeason(ROOT, FIX, { now: '2026-12-28T18:00Z' }); X.D.S = S2; X.D.t = S2.now; await X.page.clock.setFixedTime(new Date(S2.now));
    const x = await show(X, ['league', 'weekly']), lu = await readLineup(X.page); ok('left-open league: Monday noon shows Monday\'s data', lu?.week === rightWeek(S2), lu?.title); S2.clean();
    const c = await show(X, ['cheatsheet', 'week']); ok('left-open cheatsheet: Monday noon shows Monday\'s data', new RegExp(`Week ${rightWeek(S2)}: projected`).test(c), (c.match(/Week \d+: projected.{0,40}/) || [])[0]); });
  // a file that fails once is asked for again on the next tab, not remembered as missing for the whole visit
  if (!skip('one-failure')) await run('one-failure', MOMENTS[AT], { down: re(/data\/(projections_ros|sleeper_week|proj)\.json/) }, async X => { await show(X, ['chart']); X.D.down = () => false; await X.page.evaluate(() => { /* the next tab, a minute later */ }); await X.page.clock.setFixedTime(new Date(X.S.now + 2 * MIN)); await show(X, ['league', 'weekly']); const lu = await readLineup(X.page); ok('one-failure: the next tab loads the file again', lu?.week === rightWeek(X.S) && !lu.rows.every(r => /empty/.test(r[1])), lu && `${lu.title}: ${lu.rows.slice(0, 3).map(r => r[1]).join(' | ')}`); });
  // Sleeper stops answering part of a sync: the good saved league stays, and the page says what's missing
  if (!skip('half-sync')) await run('half-sync', MOMENTS['wk14-tue-late'], {}, async X => { await show(X, ['league', 'weekly']); const before = await readStandings(X.page), n0 = await X.page.evaluate(() => JSON.parse(localStorage.getItem('rtc_league_state')).matchups.length); X.D.down = re(/\/matchups\/([3-9]|1\d)$/); await X.page.click('form button[type=submit]'); await sleep(1500); const x = await settle(X.page, 'league'), after = await readStandings(X.page), n1 = await X.page.evaluate(() => JSON.parse(localStorage.getItem('rtc_league_state')).matchups.length);
    ok('half-sync: weeks Sleeper didn\'t send aren\'t dropped without a word', n1 === n0 || /week/i.test((x.match(/(?:couldn't|didn't|missing).{0,120}/i) || [''])[0]), `${n0} rows before, ${n1} after`); ok('half-sync: all-play records don\'t change', JSON.stringify(before?.map(r => r['All-play'])) === JSON.stringify(after?.map(r => r['All-play'])) || /couldn't|missing/i.test(x), after?.map(r => r['All-play']).join()); });
} finally { await browser.close(); srv.close(); }

/** week-refresh.yml rebuilds Sleeper's lines before kickoffs; a player is ruled out 90 minutes before his game (the inactives list). Each group of
 *  games needs a run that starts after the list and is up before kickoff, whether GitHub starts it on time or 50 minutes late (the most it has been
 *  late here is 47). */
function refreshTimes() {
  const KO = kickoffs(FIX, 2026), runs = cronLines(ROOT, 'week-refresh.yml').flatMap(c => cronTimes(c, KO[0].ko - DAY, KO.at(-1).ko + DAY)), slots = [...new Set(KO.filter(g => g.week > 3).map(g => g.ko))].sort((a, b) => a - b), RUN = 5 * MIN;   // the job, then GitHub Pages
  const miss = slots.filter(k => ![0, 50 * MIN].every(late => runs.some(r => r + late >= k - 88 * MIN && r + late + RUN <= k))); const f = t => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(t);
  ok(`refresh-times: a refresh lands between the inactives and every kickoff from Week 4 on (${slots.length} kickoff times)`, !miss.length, `none for ${miss.map(t => `${f(t)} ET`).join(', ')}`);
}
console.log(`\n${pass} passed, ${fails.length} failed`); if (OUT) fs.writeFileSync(OUT, JSON.stringify(results)); process.exitCode = fails.length ? 1 : 0;
