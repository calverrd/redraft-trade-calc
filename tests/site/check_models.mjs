// One set of weekly numbers on both sites (Dec 22 2026): node tests/site/check_models.mjs
// Runs stats.html's own script in a sandbox (no browser) and checks
//   1. Role Forecast and the 0-100 score: stats.html's usageScore equals the fitted model on 60 player-weeks (fixtures/role_v3.json, written with the
//      dynasty site's lab), and engines/mispricing.js gives the same two numbers from the usage row scripts/build_usage.py makes; same weights in both files;
//      (Dec 24) and with Sleeper's number for his next game (fixtures/rf4.json), which moves the forecast and never the score; only for the week after the stats, never on a bye;
//   2. Schedule Edge: seEdges equals the fitted model for every offense, position and week (fixtures/sched_edge_v2.json); without last season's file it's off;
//   3. next week's points: engines/vorp.js (Cheat Sheet, lineups, Waivers, trade values) equals Proj on the Stats page, in PPR, half PPR, TE premium and a
//      6-point league; a file with no "m" falls back to the old blend on both; the weather in the file ("wx", Dec 23) moves both by the same percent, his team's
//      and position's, that week only, kickers too and defenses not (every real player in a synced league: check_weather.mjs K);
//   4. kickers and defenses: the page's projection equals scripts/proj/kdst_log.py's, which data/kdst.json is made with, for every team-game left;
//   5. and engines/kdst.js's, in the league's own scoring (My League, Cheat Sheet, Waivers, trade values), in five scorings.
// Break tests that must fail: another weight, another mix rule.
import fs from 'node:fs'; import path from 'node:path'; import vm from 'node:vm'; import { execFileSync } from 'node:child_process';
import { RF3_W, RF3_THIN, RF4_W, ROLE_W, ROLE_W2, roleForecast, withNextGame, mispricing } from '../../assets/js/engines/mispricing.js';
import { buildProjections, DEFAULT_SETTINGS } from '../../assets/js/engines/vorp.js';
import * as EXTRAS from '../../assets/js/engines/extras.js';
import { boxPoints } from '../../assets/js/engines/mispricing.js';
import { uncounted, kdstProjector, leagueKdst, kdstKeys, needsOwnScoring, kdstScoringText, K_STD, DEF_STD } from '../../assets/js/engines/kdst.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..'), rd = f => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
let pass = 0; const fails = [];
const ok = (c, name, extra = '') => { if (c) pass++; else fails.push(`${name}${extra !== '' ? ` (${extra})` : ''}`); };

// stats.html's script, with files read from the repo and no screen to draw on
const html = fs.readFileSync(path.join(ROOT, 'stats.html'), 'utf8'), js = html.slice(html.indexOf('<script>\n') + 9, html.lastIndexOf('</script>'));
const doc = { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, documentElement: { classList: { contains: () => false, toggle() {}, add() {} }, style: {} }, body: { classList: { toggle() {} } } };
const sb = { document: doc, location: { origin: 'http://x', search: '' }, localStorage: { getItem: () => null, setItem() {} }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} }, console: { log() {}, warn() {}, error() {} }, setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0,
  fetch: u => { const f = path.join(ROOT, String(u).split('?')[0].replace(/^\.\//, '')); return Promise.resolve(/^https?:/.test(String(u)) || !fs.existsSync(f) ? { ok: false, status: 404, json: () => Promise.reject(new Error('404')) } : { ok: true, json: async () => JSON.parse(fs.readFileSync(f, 'utf8')) }); } };
sb.window = Object.assign(sb, { innerWidth: 1280, addEventListener() {}, postMessage() {} }); sb.window.parent = sb.window;
const ctx = vm.createContext(sb); vm.runInContext(js, ctx, { timeout: 10000 });
sb.__x = EXTRAS; ok(/import \{ extraPoints, EXTRA_KEYS \} from '\.\/assets\/js\/engines\/extras\.js/.test(html), 'the Stats page takes its first downs and bonuses from engines/extras.js');
vm.runInContext('setExtras(__x)', ctx);
const ev = s => vm.runInContext(s, ctx), J = s => JSON.parse(ev(`JSON.stringify(${s})`)), give = (k, v) => { sb[k] = JSON.parse(JSON.stringify(v)); };

// ---------- 0. real games: first downs and bonuses as Sleeper counts them (Dec 24, checked against its points in 1,003 leagues) ----------
{
  const P = (r, pos, sc) => { give('__r', r); give('__s', sc); return J(`statsPoints(__r, '${pos}', __s)`); };
  ok(P({ rec: 7, cy: 90, ctd: 2, cfd: 6 }, 'WR', { rec_fd: 1 }) === 4 && P({ car: 18, ry: 70, rtd: 1, rfd: 5, rec: 2, cy: 12, cfd: 1 }, 'RB', { rush_fd: 0.5, rec_fd: 1 }) === 3 && P({ py: 250, ptd: 3, pfd: 14 }, 'QB', { pass_fd: 0.5 }) === 5.5, 'a touchdown is not a first down on Sleeper (nflverse counts it as one)');
  ok(boxPoints([7, 90, 2, 6, 14, 3, 5, 1], ['rec', 'cy', 'ctd', 'cfd', 'pfd', 'ptd', 'rfd', 'rtd'], 'WR', { rec_fd: 1, pass_fd: 0.5, rush_fd: 2 }) === 4 + 5.5 + 8, "the same on Buy & Sell's side (engines/mispricing.js)");
  ok(P({ pfd: 14, ptd: 3, rfd: 2, rtd: 1 }, 'QB', { bonus_fd_qb: 1 }) === 12 && P({ cfd: 6, ctd: 2, rfd: 1 }, 'WR', { bonus_fd_wr: 1, bonus_fd_te: 5 }) === 5, 'extra points a first down by position: his own position only, a passer\'s count his passes');
  ok(P({ cy: 205 }, 'WR', { bonus_rec_yd_100: 3 }) === 0 && P({ cy: 205 }, 'WR', { bonus_rec_yd_100: 3, bonus_rec_yd_200: 5 }) === 5 && P({ cy: 199 }, 'WR', { bonus_rec_yd_100: 3, bonus_rec_yd_200: 5 }) === 3, 'the 100-yard bonus is for 100-199 yards');
  ok(P({ car: 20 }, 'RB', { bonus_rush_att_20: 2 }) === 2 && P({ car: 19 }, 'RB', { bonus_rush_att_20: 2 }) === 0 && P({ cmp: 25 }, 'QB', { bonus_pass_cmp_25: 1 }) === 1 && P({ rtd: 2 }, 'QB', { bonus_rush_td_qb: 1 }) === 2 && P({ rtd: 2 }, 'RB', { bonus_rush_td_qb: 1 }) === 0, '20-carry and 25-completion games, and a quarterback\'s rushing touchdowns');
  ok(J("statsScoringGaps({ rec: 1, bonus_fd_te: 1, bonus_rush_att_20: 1, rec_40p: 1 })").join() === 'rec_40p', 'what still cannot be counted is said');
}

// ---------- 1. Role Forecast and the score ----------
{
  const FX = rd('tests/site/fixtures/role_v3.json').rows, KEYS = ['snpp', 'rsh', 'tsh', 'aysh'];
  // a game's points as receiving yards, so the page scores them itself
  give('__fx', FX.map(x => ({ ...x, h: x.h.map(g => ({ w: g.w, snpp: g.snpp, rsh: g.rsh, tsh: g.tsh, aysh: g.aysh, cy: g.pts * 10, tgt: g.touch ? 1 : 0, car: 0, att: 0 })) })));
  const page = J('__fx.map(x => { const u = usageScore(x.pos, x.h, x.h, x.rf); return { v: u.v, proj: u.proj, score: u.score, role: u.score * RF3_W[x.pos].top / 100 }; })');
  const gap = (k, w) => Math.max(...page.map((r, i) => Math.abs(r[k] - FX[i][w])));
  ok(FX.length === 60 && page.every(r => r.v === 3) && gap('proj', 'proj') < 0.005, "page: the forecast equals the fitted model's on 60 player-weeks", gap('proj', 'proj'));
  ok(gap('role', 'role') < 0.005, "page: the 0-100 score equals the fitted model's", gap('role', 'role'));
  ok(JSON.stringify(J('RF3_W')) === JSON.stringify(RF3_W) && J('RF3_THIN') === RF3_THIN, 'the forecast has the same weights in stats.html and engines/mispricing.js');
  ok(JSON.stringify(J('UTIL_W')) === JSON.stringify(ROLE_W) && JSON.stringify(J('UTIL_W2')) === JSON.stringify(ROLE_W2), 'and so does its second version (role rising / shrinking, and files without "rf")');
  const mean = (h, k) => h.reduce((a, g) => a + (k === 'ppr' ? g.pts : g[k]), 0) / h.length, m = h => [...KEYS, 'ppr'].map(k => mean(h, k)), mv = h => ['snpp', 'rsh', 'tsh'].map(k => mean(h, k));
  const row = x => ({ s: { g: x.h.length, m: m(x.h) }, l4: { g: Math.min(4, x.h.length), m: m(x.h.slice(-4)) }, l2: mv(x.h.slice(-2)), l1: mv(x.h.slice(-1)), rf: x.rf });
  const long = FX.map((x, i) => [x, i]).filter(([x]) => x.h.length >= 4), eng = long.map(([x]) => roleForecast(x.pos, row(x)));
  const g2 = Math.max(...eng.map((r, k) => Math.max(Math.abs(r.pred - page[long[k][1]].proj), Math.abs(r.score - page[long[k][1]].score))));
  ok(long.length >= 20 && eng.every(r => r.v === 3) && g2 < 1e-6, `Buy & Sell and Waivers read the same forecast as the Stats page (${long.length} player-weeks)`, g2);
  const x0 = long[0][0], old = roleForecast(x0.pos, { ...row(x0), rf: undefined });
  ok(old.v === 2 && Math.abs(old.pred - J(`usageScore('${x0.pos}', __fx[${long[0][1]}].h, __fx[${long[0][1]}].h).proj`)) < 1e-9, 'a usage file without "rf": the second version, as on the Stats page');
  ok(long.some(([x], k) => Math.abs(eng[k].pred - eng[k].old) > 0.5), 'break test: the two versions differ, so the checks above can tell them apart');
  // 1b. his next game's number
  const N4 = rd('tests/site/fixtures/rf4.json').rows; give('__nx', N4.map(x => x.nx));
  const p4 = J('__fx.map((x, i) => { const u = usageScore(x.pos, x.h, x.h, x.rf, __nx[i]); return [u.proj, u.score]; })'), e4 = FX.map((x, i) => roleForecast(x.pos, { ...row(x), nx: N4[i].nx }));
  ok(Math.max(...p4.map((r, i) => Math.abs(r[0] - N4[i].want))) < 0.006, "page: with his next game's number the forecast equals the lab's fit on the same 60");
  ok(JSON.stringify(J('RF4_W')) === JSON.stringify(RF4_W) && Math.max(...e4.map((r, i) => Math.abs(r.pred - p4[i][0]))) < 1e-6, 'and Buy & Sell and Waivers show the same number');
  ok(p4.every((r, i) => r[1] === page[i].score) && e4.every((r, i) => { const b = roleForecast(FX[i].pos, row(FX[i])); return r.score === b.score && r.base === b.pred && b.base === b.pred; }) && e4.some(r => Math.abs(r.pred - r.base) > 0.5), "the 0-100 score and the number the Buy & Sell score reads don't move");
  const US = { season: 2026, throughWeek: 15, players: { a: { tm: 'KC', s: 1 }, b: { tm: 'KC' }, c: { tm: 'SF' } } }, NG = { season: 2026, week: 16, teams: ['KC'], p: { a: 9.5, c: 4 } }, w = withNextGame(US, NG);
  ok(w.players.a.nx === 9.5 && w.players.b.nx === null && !('nx' in w.players.c) && !('nx' in US.players.a), 'his number, null when Sleeper has none for him, nothing when his team is off');
  ok([null, { ...NG, week: 15 }, { ...NG, season: 2025 }, { ...NG, teams: null }].every(n => withNextGame(US, n) === US) && withNextGame(null, NG) === null, "last week's file, another season's, a broken one or none: as before");
  // (Dec 24) the range drawer: under 5 points it says its floor leaves out weeks without the ball
  give('__pd', { season: 2026, week: 16, built: '2026-12-24T15:07Z', r: { x: [1, 3, 9, 4.5] }, r_info: { method: { WR: 'qgbm_swap' }, kdst: { K: { q: [0.5, 1, 1.5] } } } });
  const dr = J(`(() => { const d0 = PROJ.doc; PROJ.doc = __pd; try { return [['WR', 4.9], ['QB', 4.9], ['WR', 5]].map(([pos, v]) => projRangeHtml({ sid: 'x', nm: 'X', pos, v, inj: '' }, STATS_STD_SC, null, false)); } finally { PROJ.doc = d0; } })()`);
  ok(dr.every(h => /Floor/.test(h)) && dr.map(h => /a receiver finishes under it nearly 1 week in 2/.test(h)).join() === 'true,false,false', 'the range drawer: a receiver shown under 5 points gets the line about his floor; a QB and one at 5 do not', dr.map(h => h.replace(/<[^>]+>/g, ' ').slice(0, 160)).join(' || '));
}

// ---------- 2. Schedule Edge ----------
{
  const FX = rd('tests/site/fixtures/sched_edge_v2.json');
  const mk = (rows, season, weeks) => { const by = {}; rows.forEach(([w, tm, opp, pos, pts]) => { (by[`${tm}|${pos}`] ||= { gid: `${tm}${pos}`, n: `${tm} ${pos}`, pos, sl: '', rows: [] }).rows.push({ w, tm, opp, cy: pts * 10 }); }); return { season, weeks, players: Object.values(by) }; };
  give('__now', mk(FX.now, 2026, FX.t - 1)); give('__last', mk(FX.last, 2025, 18)); give('__lines', { season: 2026, built: 'fixture', g: FX.lines });
  const R = J(`(() => { LINES.data = __lines; LINES.cache = null; STATS.files[2025] = __last; SF.cache = {}; const o = {}; ['QB', 'RB', 'WR', 'TE'].forEach(p => { o[p] = seEdges(__now, STATS_STD_SC, p, ${FX.t}).by; }); return o; })()`);
  const tk = J(`Object.fromEntries(${JSON.stringify([...new Set(FX.want.map(x => x[1]))])}.map(t => [t, teamKey(t)]))`);
  const gaps = FX.want.map(([w, tm, pos, e]) => [Math.abs((R[pos][`${tk[tm]}|${w}`] || {}).e - e), `${pos} ${tm} W${w}`]).sort((a, b) => b[0] - a[0]);
  ok(gaps.length === 464 && gaps[0][0] < 0.005, 'Schedule Edge: the rating equals the fitted model on 464 offense-games', gaps[0]);
  ok(ev(`(() => { delete STATS.files[2025]; STATS.fail[2025] = Date.now(); Object.keys(SE2_CACHE).forEach(k => delete SE2_CACHE[k]); return seEdges(__now, STATS_STD_SC, 'WR', ${FX.t}) === null; })()`), "without last season's file it stays off (the page then sorts by points allowed)");
  const last = rd('data/stats/2025.json'); ok(last.final && last.season === 2025 && Object.keys(last.players).length > 400, "data/stats/2025.json: last season's finished file is here for it");
  ok(!rd('data/stats/index.json').seasons.some(s => s.season === 2025), 'and the Season menu still lists this season only');
  // (Dec 24) the kicker and defense rows on their own (scripts/slim_stats.py): the same rows as the season's file
  const cur = rd('data/stats/index.json').current, few = rd(`data/stats/kdst-${cur}.json`), all = rd(`data/stats/${cur}.json`); ok(few && !few.players && ['season', 'built', 'weeks', 'k_cols', 'k', 'def'].every(k => JSON.stringify(few[k]) === JSON.stringify(all[k])), `data/stats/kdst-${cur}.json: the same kicker and defense rows as the season's file`);
  ev('LINES.data = null; LINES.cache = null; SF.cache = {}; delete STATS.fail[2025];');
}

// ---------- 3. next week's points: the engine against Proj on the Stats page ----------
{
  const COLS = ['pass_yd', 'pass_td', 'pass_int', 'rush_yd', 'rush_td', 'rec', 'rec_yd', 'rec_td', 'fum_lost'], S = { 1: ['QB', [251, 1.7, 0.8, 18, 0.2, 0, 0, 0, 0.2]], 2: ['WR', [0, 0, 0, 2, 0, 5.9, 78, 0.5, 0.1]], 3: ['TE', [0, 0, 0, 0, 0, 4.8, 51, 0.4, 0]], 4: ['RB', [0, 0, 0, 68, 0.6, 2.9, 21, 0.1, 0.1]], 5: ['WR', [0, 0, 0, 0, 0, 3.1, 40, 0.2, 0]] };
  const P = { 1: [19.4, 22.8], 2: [13.1], 3: [11.6], 4: [14.2], 5: [8.8] }, blend = { QB: 0.6, RB: 0.25, WR: 0.3, TE: 0.45 }, m = { 1: 2.1, 2: -2.4, 3: 1.5, 4: -1.3 };   // 5: no mix for him
  const STATS_ = ['pass_att', 'pass_yd', 'pass_td', 'pass_int', 'carries', 'rush_yd', 'rush_td', 'targets', 'rec', 'rec_yd', 'rec_td', 'fum_lost', 'two_pt'];
  const ros = { season: 2026, asofWeek: 15, stats: STATS_, byes: {}, lastGame: {}, players: Object.fromEntries(Object.entries(S).map(([id, [pos]]) => [id, { pos, team: 'KC', avail: 0.9, pg: STATS_.map(() => 1), games: [16, 17, 18] }])) };
  const PPR = { pass_yd: 0.04, pass_td: 4, pass_int: -2, rush_yd: 0.1, rush_td: 6, rec: 1, rec_yd: 0.1, rec_td: 6, fum_lost: -2 };
  const LG = { 'full PPR': PPR, 'half PPR': { ...PPR, rec: 0.5 }, '1.5 TEP': { ...PPR, bonus_rec_te: 0.5 }, '6-point passing TDs': { ...PPR, pass_td: 6, pass_int: -4 }, '5-point passing TDs': { ...PPR, pass_td: 5 }, 'first downs, long plays and yardage bonuses': { ...PPR, rush_fd: 1, rec_fd: 1, pass_fd: 0.5, bonus_fd_te: 0.5, rec_40p: 2, rush_40p: 2, rec_td_40p: 2, bonus_rec_yd_100: 3, bonus_rush_yd_100: 3, bonus_pass_yd_300: 3 } };
  const FD = { rec_fd: 30, rush_fd: 20, rec_40p: 9 };   // Sleeper's own first downs, made absurd: neither side may use them
  const raw = Object.fromEntries(Object.entries(S).map(([id, [pos, v]]) => { const st = { ...Object.fromEntries(COLS.map((c, i) => [c, v[i]])), ...FD }; st.pts_ppr = COLS.reduce((a, c, i) => a + (c === 'pass_int' ? -1 : PPR[c]) * v[i], 0); if (pos === 'TE') st.bonus_rec_te = st.rec; return [id, { stats: st, player: { position: pos }, team: 'KC', opponent: 'DEN' }]; }));
  const run = (doc, sc) => { give('__doc', doc); give('__sl', raw); give('__sc', sc);
    const a = J('(() => { PROJ.doc = __doc; PROJ.sl = __sl; return Object.keys(__sl).map(i => [i, projOf(i, __sc).v]); })()');
    const cols = [...COLS, 'bonus_rec_te', ...Object.keys(FD)], slp = Object.fromEntries(Object.entries(S).map(([id, [pos, v]]) => [id, [...v, pos === 'TE' ? v[5] : 0, ...Object.values(FD)]]));
    const b = buildProjections({ ros, settings: { ...DEFAULT_SETTINGS, scoring: sc }, news: { week: doc, sleeper: { season: 2026, weeks: { 16: { cols, p: slp } } }, depth: { inj: {} } } });
    return a.map(([i, v]) => [i, v, b.players[i].weekly[16], b.players[i].next]); };
  const doc = { season: 2026, week: 16, blend, p: P, m, mix: { form: 'test' }, teams: ['KC', 'DEN'] };
  for (const [lab, sc] of Object.entries(LG)) { const r = run(doc, sc), bad = r.filter(([, v, w]) => Math.abs(v - w) > 0.0501); ok(!bad.length && r.slice(0, 4).every(x => x[3] === 'mix') && r[4][3] === 'blend', `${lab}: the engine's next week = Proj on the Stats page (rounded to 0.1)`, JSON.stringify(r)); }
  const { m: _, mix: __, ...noMix } = doc; { const r = run(noMix, PPR); ok(r.every(([, v, w, n]) => Math.abs(v - w) <= 0.0501 && n === 'blend'), 'a file with no mix: the old blend on both', JSON.stringify(r)); }
  { const a = run(doc, PPR), b = run(noMix, PPR); ok(a.slice(0, 4).every((x, i) => Math.abs(x[2] - b[i][2]) > 0.1), 'break test: the mix and the old blend differ for each of the four'); }
  // the weather in his game (proj.json "wx"): the same percent on both, once
  { const wx = { built: '2026-12-24T17:13Z', games: { 'DEN@KC': { lead: 7, roof: 'open', parts: ['rain', 'w10'] } }, adj: { KC: { QB: -9.4, RB: -2.3, WR: -8.5, TE: -6.9, K: -6.3 }, DEN: { QB: -9.4, RB: -2.3, WR: -8.5, TE: -6.9, K: -6.3 } } }, a = run(doc, PPR), pc = i => wx.adj.KC[S[i][0]];
    for (const [lab, sc] of Object.entries(LG)) { const r = run({ ...doc, wx }, sc), dry = run(doc, sc), bad = r.filter(([i, v, w], k) => Math.abs(v - w) > 0.0501 || Math.abs(w - dry[k][2] * (1 + pc(i) / 100)) > 1e-9); ok(!bad.length, `${lab}, with weather: the engine's next week = Proj on the Stats page, each moved by his position's percent`, JSON.stringify(r)); }
    { const { m: _, mix: __, ...no } = doc, r = run({ ...no, wx }, PPR); ok(r.every(([, v, w, n]) => Math.abs(v - w) <= 0.0501 && n === 'blend'), 'with weather and no mix: the same on both', JSON.stringify(r)); }
    { const r = run({ ...doc, wx: { ...wx, adj: { DEN: wx.adj.DEN } } }, PPR); ok(r.every((x, k) => x[1] === a[k][1] && x[2] === a[k][2]), "weather in somebody else's game moves nobody here", JSON.stringify(r)); }
    { const last = { ...doc, week: 15, wx }, r = run(last, PPR), dry = run({ ...last, wx: undefined }, PPR); ok(r.every((x, k) => x[2] === dry[k][2]), "last week's file: its weather isn't this week's", JSON.stringify([r, dry])); }
    { const kd = { season: 2026, weeks: [16, 17, 18], teams: { KC: { kicker: '77', k: { 16: 9, 17: 8, 18: 7 }, dst: { 16: 7, 17: 6, 18: 5 } }, LA: { kicker: '78', k: { 16: 8 }, dst: { 16: 4 } } } }, b = d => buildProjections({ ros, settings: { ...DEFAULT_SETTINGS, scoring: PPR }, news: { week: d, depth: { inj: {} } }, kdst: kd }).players, w = b({ ...doc, wx: { ...wx, adj: { ...wx.adj, LA: { K: -10, DST: -50 } } } }), d = b(doc);
      ok(Math.abs(w[77].weekly[16] - 9 * (1 - 0.063)) < 1e-9 && w[77].weekly[17] === 8 && w.KC.weekly[16] === 7 && Math.abs(w[78].weekly[16] - 7.2) < 1e-9 && w.LAR.weekly[16] === 4 && d[77].weekly[16] === 9, 'kickers: this week alone, by their own percent, the Rams under either code; defenses not at all', JSON.stringify([w[77], w.KC, w[78], w.LAR].map(x => x && x.weekly))); }
    { const r2 = { ...ros, players: { ...ros.players, 9: { ...ros.players[2] } } }, b = d => buildProjections({ ros: r2, settings: { ...DEFAULT_SETTINGS, scoring: PPR }, news: { week: d, depth: { inj: {} } } }).players[9], x = b({ ...doc, wx }), y = b(doc); ok(x.next === 'ros' && x.weekly[16] === y.weekly[16] && !x.wx, 'nobody projects him this week: his flat rate has no weather in it', JSON.stringify([x, y])); }
    ok(J("[projWx('WR', 'LAR', 16, 2026), projWx('WR', 'KC', 17, 2026), projWx('WR', 'KC', 16, 2025)]").join() === '0,0,0', 'the page: no other week, no other season'); }
  ev('PROJ.doc = null; PROJ.sl = null;');
}

// ---------- 4. kickers and defenses: page = scripts/proj/kdst_log.py, on the repo's own files ----------
{
  ev('LINES.err = 0; LINES.loading = false;'); await ev('(async () => { await statsLoad(); await statsLoad(STATS.index.current); linesLoad(); })()');
  for (let i = 0; i < 200 && !ev('!!LINES.data'); i++) await new Promise(r => setTimeout(r, 25));
  const season = J('STATS.index.current'), lines = rd('data/lines.json'), left = [...new Set(lines.g.filter(g => g[6] == null).map(g => g[0]))].sort((a, b) => a - b);
  if (!left.length || Number(lines.season) !== season) ok(true, '');
  else {
    const py = `import sys, json, importlib.util\nsys.argv = ['kdst_log.py', '/none', 'data']\ns = importlib.util.spec_from_file_location('m', 'scripts/proj/kdst_log.py'); m = importlib.util.module_from_spec(s); s.loader.exec_module(m)\nprint(json.dumps({w: m.ours(${season}, w) for w in ${JSON.stringify(left)}}))`;
    const K = JSON.parse(execFileSync('python3', ['-c', py], { cwd: ROOT, maxBuffer: 16 << 20 }).toString());
    const page = J(`(() => { const F = STATS.files[${season}], K = kProjector(F, K_STD_SC, false), D = dstProjector(F, DEF_STD_SC, false, linesIdx()), o = {};
      LINES.data.g.filter(g => ${JSON.stringify(left)}.includes(g[0])).forEach(g => [[g[1], g[2]], [g[2], g[1]]].forEach(([t, u]) => { const k = K.projOf(teamKey(t), teamKey(u), g[0]), d = D.projOf(teamKey(t), teamKey(u), g[0]); o[g[0] + '|' + t] = [k && k.pj, d && d.pj]; })); return o; })()`);
    const rows = Object.entries(page).map(([k, v]) => { const [w, t] = k.split('|'); return [k, v, (K[w] || {})[t]]; }), bad = rows.filter(([, v, s]) => !s || !v || Math.abs(v[0] - s[0]) > 0.00501 || Math.abs(v[1] - s[1]) > 0.00501);
    ok(rows.length >= 24 && !bad.length, `kickers and defenses: page = script for all ${rows.length} team-games left`, JSON.stringify(bad.slice(0, 3)));
  }
}

// ---------- 5. kickers and defenses in the league's own scoring: engines/kdst.js = page ----------
{
  const season = J('STATS.index.current'), stats = rd(`data/stats/${season}.json`), lines = rd('data/lines.json'), left = [...new Set(lines.g.filter(g => g[6] == null).map(g => g[0]))].sort((a, b) => a - b);
  ok(JSON.stringify(J('K_STD_SC')) === JSON.stringify(K_STD) && JSON.stringify(J('DEF_STD_SC')) === JSON.stringify(DEF_STD), 'the same standard scoring in stats.html and engines/kdst.js');
  const allow = { sack: 1, int: 2, fum_rec: 2, ff: 1, safe: 2, blk_kick: 2, def_td: 6, def_st_td: 6, def_st_ff: 1, def_st_fum_rec: 1, pts_allow_0: 10, pts_allow_1_6: 9, pts_allow_7_13: 8, pts_allow_14_20: 6, pts_allow_21_27: 3, pts_allow_35p: -2 };
  const SC = { standard: [K_STD, DEF_STD], 'more for few points allowed': [{ ...K_STD, fgm_50p: 6, fgm_40_49: 5 }, allow], 'yards allowed and per yard kicked': [{ fgm_yds: 0.1, xpm: 1, fgmiss_0_19: -3, fgmiss_40_49: -1 }, { ...allow, yds_allow_0_100: 5, yds_allow_300_349: -1, yds_allow_550p: -7, pts_allow: -0.1 }],
    'per yard over 30, longer makes': [{ fgm: 3, fgm_yds_over_30: 0.1, fgm_50_59: 1, fgm_60p: 2, xpm: 1, xpmiss: -2, fgmiss: -1 }, { sack: 2, int: 3, fum_rec: 3, def_td: 6, pts_allow_0: 12 }], 'little for anything': [{ ...K_STD, fgm_50p: 3, fgm_40_49: 3 }, { sack: 0.5, int: 1, fum_rec: 1, def_td: 6 }] };
  if (left.length && Number(lines.season) === season) for (const [lab, [K, DST]] of Object.entries(SC)) {
    give('__k', K); give('__d', DST);
    const page = J(`(() => { const F = STATS.files[${season}], K = kProjector(F, __k, false), D = dstProjector(F, __d, false, linesIdx()), o = [];
      LINES.data.g.filter(g => ${JSON.stringify(left)}.includes(g[0])).forEach(g => [[g[1], g[2]], [g[2], g[1]]].forEach(([t, u]) => { const k = K.projOf(teamKey(t), teamKey(u), g[0]), d = D.projOf(teamKey(t), teamKey(u), g[0]); o.push([t, g[0], k && k.pj, d && d.pj]); })); return o; })()`);
    const P = kdstProjector(stats, lines, { K, DST }), bad = page.filter(([t, w, k, d]) => !(Math.abs(P.K(t, w) - k) < 1e-9 && Math.abs(P.DST(t, w) - d) < 1e-9));
    ok(page.length >= 24 && !bad.length, `${lab}: engine = page for all ${page.length} team-games left`, JSON.stringify(bad.slice(0, 2)));
  }
  const kd = rd('data/kdst.json'), slot = (...e) => e.map(p => ({ slot: p, count: 1, eligible: [p] })), set = (scoring, ...pos) => ({ scoring: { rec: 1, ...scoring }, starterSlots: slot('QB', ...pos) }), at = (d, f) => d.teams.PHI[f];
  if (Number(kd.season) === season) {
    const own = leagueKdst(kd, set({ ...K_STD, ...allow }, 'DST'), stats, lines), w = Object.keys(kd.teams.PHI.dst)[0], P = kdstProjector(stats, lines, { DST: allow });
    ok(own.inLeague.DST && !own.inLeague.K && at(own, 'dst')[w] === P.DST('PHI', +w) && at(own, 'k')[w] === at(kd, 'k')[w] && own.teams.PHI.kicker === kd.teams.PHI.kicker, "a league that starts a D/ST only: its D/ST in its scoring, kickers left standard, as on the Stats page");
    ok(at(kd, 'dst')[w] === rd('data/kdst.json').teams.PHI.dst[w], "the file's own numbers aren't changed in place");
    for (const [s, l, lab] of [[null, lines, 'no stats'], [stats, null, 'no lines'], [{ ...stats, season: season - 1 }, lines, "last season's stats"], [{ ...stats, def: { cols: stats.def.cols, rows: stats.def.rows.filter(r => r[1] !== 'PHI') } }, lines, 'a team missing']]) { const x = leagueKdst(kd, set(allow, 'DST'), s, l); ok(!x.inLeague.DST && at(x, 'dst')[w] === at(kd, 'dst')[w], `${lab}: the standard numbers stay, and say so`); }
  }
  ok(!needsOwnScoring(set({ ...K_STD, ...DEF_STD }, 'K', 'DST')) && leagueKdst({ season, teams: {} }, set({ ...K_STD, ...DEF_STD }, 'K', 'DST'), null, null).inLeague.DST === true, "a league in standard scoring needs nothing more, and is in its own scoring already");
  ok(!needsOwnScoring(set(allow, 'K')) && kdstKeys(set(allow, 'K')).DST === null && kdstKeys(set({}, 'DST')).DST === null, 'keys for a position the league doesn\'t start, or none sent (ESPN): standard');
  const say = (L, ...p) => kdstScoringText({ kdstInLeague: L }, p.length ? p : undefined);
  ok(say({ K: true, DST: true }) === "your league's scoring" && say(null) === 'standard scoring' && say({ K: false, DST: true }, 'DST') === "your league's scoring" && say({ K: false, DST: true }) === "your league's scoring for D/ST, standard scoring for K", 'the page says which scoring it is');
  // what the league scores and no number here counts is named: every key either moves the projections or is on that list, never neither
  if (left.length && Number(lines.season) === season) {
    const all = sc => { const P = kdstProjector(stats, lines, { K: { xpm: 1, ...sc }, DST: { sack: 1, ...sc } }); return left.flatMap(w => lines.g.filter(g => g[0] === w).flatMap(g => [P.K(g[1], w), P.DST(g[1], w)])).join(); }, base = all({});
    const KEYS = ['def_4_and_stop', 'def_3_and_out', 'def_forced_punts', 'def_pass_def', 'def_kr_yd', 'def_st_tkl_solo', 'sack_yd', 'int_ret_yd', 'fum_ret_yd', 'blk_kick_ret_yd', 'fg_ret_yd', 'tkl_loss', 'qb_hit', 'fga', 'xpa', 'int', 'fum_rec', 'ff', 'def_td', 'blk_kick', 'def_st_fum_rec', 'pts_allow_7_13', 'yds_allow_300_349', 'pts_allow', 'yds_allow', 'fgm', 'fgm_20_29', 'fgm_50p', 'fgm_50_59', 'fgm_yds', 'fgm_yds_over_30', 'fgmiss', 'fgmiss_40_49', 'xpmiss'];
    const wrong = KEYS.filter(k => { const u = uncounted(set({ [k]: 3 }, 'K', 'DST'), stats); return (all({ [k]: 3 }) !== base) === (u.K.length + u.DST.length > 0); }); ok(!wrong.length, 'a K or D/ST key either counts or is named as left out', wrong.join(', '));
  }
  const U = uncounted(set({ def_4_and_stop: 2, sack: 1, idp_tkl: 1, st_td: 6, fum_rec_td: 6, def_3_and_out: 0 }, 'DST')); ok(JSON.stringify(U) === '{"K":[],"DST":["fourth-down stops"]}' && !uncounted(set({ def_4_and_stop: 2 }, 'K')).DST.length, "only what the league gives points for, at a position it starts; players' own keys aren't a defense's", JSON.stringify(U));
  // (Dec 23, audit) a stats file with the fourth-down stops column (scripts/build_stats.py) counts them, on the page and in the engine alike; one from before still names them
  {
    const s4 = { ...stats, def: stats.def.cols.includes('stop4') ? stats.def : { cols: [...stats.def.cols, 'stop4'], rows: stats.def.rows.map((r, i) => [...r, i % 3]) } }, s0 = { ...stats, def: { cols: stats.def.cols.filter(c => c !== 'stop4'), rows: stats.def.rows.map(r => r.slice(0, stats.def.cols.filter(c => c !== 'stop4').length)) } };
    const sc = { ...DEF_STD, def_4_and_stop: 2 }, L4 = set({ def_4_and_stop: 2, sack: 1 }, 'DST'), w = left[0], tm = lines.g.find(g => g[0] === w)?.[1];
    ok(!uncounted(L4, s4).DST.length && uncounted(L4, s0).DST.join() === 'fourth-down stops', 'fourth-down stops: counted once the stats file has them, named until then', JSON.stringify([uncounted(L4, s4), uncounted(L4, s0)]));
    if (tm) {
      const a = kdstProjector(s4, lines, { DST: sc }).DST(tm, w), b = kdstProjector(s4, lines, { DST: DEF_STD }).DST(tm, w), old = kdstProjector(s0, lines, { DST: sc }).DST(tm, w), old0 = kdstProjector(s0, lines, { DST: DEF_STD }).DST(tm, w); give('__r', s4.def.rows.map(r => Object.fromEntries(s4.def.cols.map((c, i) => [c, r[i]])))); give('__d', sc);   // the page keeps a season's rows as objects
      const pg = J(`(() => { const D = dstProjector({ ...STATS.files[${season}], def: __r }, __d, false, linesIdx()), g = LINES.data.g.find(x => x[0] === ${w} && x[1] === '${tm}'); const r = D.projOf(teamKey(g[1]), teamKey(g[2]), g[0]); return r && r.pj; })()`);
      ok(a > b + 0.5 && Math.abs(old - old0) < 1e-9 && Math.abs(pg - a) < 1e-9, 'and they move the projection, the same on the page', [a, b, old, old0, pg].map(x => x?.toFixed?.(2)).join());
    }
  }
  const said = (...p) => kdstScoringText({ kdstInLeague: { K: true, DST: true }, kdstUncounted: U }, p); ok(said('K', 'DST') === "your league's scoring (not counting fourth-down stops)" && said('K') === "your league's scoring" && kdstScoringText({ kdstInLeague: { K: false, DST: false }, kdstUncounted: U }) === 'standard scoring' && kdstScoringText({ kdstInLeague: { K: false, DST: true }, kdstUncounted: U }) === "your league's scoring for D/ST (not counting fourth-down stops), standard scoring for K", 'and the page says so', said('K', 'DST'));
}

console.log(`\n${pass} passed, ${fails.length} failed`);
for (const f of fails) console.log('FAIL:', f);
process.exit(fails.length ? 1 : 0);
