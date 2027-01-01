// The rules behind the Dec 24 tab audit's fixes, on made-up data: node tests/engines/check_tab_audit.mjs [site folder]
// (the folder is this repo unless one is given, so the same checks can be run on an older copy to see them fail). Report: docs/reports/tab-audit-dec24.md
import path from 'node:path'; import { pathToFileURL } from 'node:url';
import * as F from '../state/fixtures.mjs';
import { rosJson, valuesJson, kdstJson, BYE_TEAM } from './fixtures2.mjs';

const ROOT = path.resolve(process.argv[2] || path.join(path.dirname(new URL(import.meta.url).pathname), '../..')), at = f => import(pathToFileURL(path.join(ROOT, 'assets/js', f)));
const [M, LM, EX, V, T, CS, FI, W, SL, ES, PL] = await Promise.all(['model.js', 'engines/leagueMath.js', 'engines/extras.js', 'engines/vorp.js', 'engines/trade.js', 'engines/cheatsheet.js', 'engines/finder.js', 'engines/waivers.js', 'adapters/sleeper.js', 'adapters/espn.js', 'adapters/players.js'].map(at));
let pass = 0; const fails = [], ok = (c, n, x = '') => { if (c) pass++; else fails.push(`${n}${x !== '' ? ` (${String(x).slice(0, 260)})` : ''}`); }, near = (a, b, e = 1e-9) => Math.abs(a - b) < e, J = JSON.stringify;
/** One group: whatever breaks inside it is one failure with its name (an older copy may lack a function). */
const group = async (n, f) => { try { await f(); } catch (e) { ok(false, `${n}: finished`, e.message); } };

await group('numbers', () => {
  ok(M.fmt(-0.3) === '0' && M.fmt(-0.02, 1) === '0.0' && M.fmt(0) === '0' && M.fmt(-0.049, 1) === '0.0', 'a number that rounds to nothing has no minus', [M.fmt(-0.3), M.fmt(-0.02, 1)].join());
  ok(M.fmt(-0.6) === '-1' && M.fmt(-0.06, 1) === '-0.1' && M.fmt(-1234.5, 1) === '-1,234.5' && M.fmt(0.04, 1) === '0.0' && M.fmt(null) === '—' && M.fmt(NaN) === '—', 'every other number is as it was', [M.fmt(-0.6), M.fmt(-0.06, 1), M.fmt(-1234.5, 1)].join());
});
await group('what waiting costs on the Draft Board', async () => {
  const { lessBy } = await at('views/draft.js'); ok(lessBy(0.02) === '0.0' && lessBy(0) === '0.0' && lessBy(-0.3) === '0.0' && lessBy(0.94) === '−0.9' && lessBy(0.05) === '−0.1', 'nothing lost has no minus', [lessBy(0.02), lessBy(0.94), lessBy(0.05)].join());
});
await group('scoring names', () => {
  const keys = [...EX.EXTRA_KEYS, ...EX.LINE_KEYS], names = [...new Set(keys)].map(EX.scoringName);
  ok(names.every(n => !/_/.test(n)) && new Set(names).size === names.length, 'every scoring key the projections work out has a name of its own, in words', names.filter(n => /_/.test(n)).join());
  ok(EX.scoringName('bonus_rec_yd_100') === '100-yard receiving games' && EX.scoringName('rush_td_50p') === '50+ yard rushing touchdowns' && EX.scoringName('some_new_key') === 'some new key', 'the ones a real league scores, and one nobody has seen', EX.scoringName('bonus_rec_yd_100'));
});
await group('win chance', () => {
  const c = (t1, l1, t2, l2) => LM.winChance({ total: t1, left: l1 }, { total: t2, left: l2 });
  const a = c(164, 0, 111.6, 8), b = c(111.6, 8, 164, 0); ok(a < 1 && a > 0.995 && b > 0 && b < 0.005 && 1 - b < 1, "52 points up with one of theirs still playing: not won yet, for either side", J([a, b]));
  ok(c(101, 0, 100, 0) === 1 && c(100, 0, 101, 0) === 0 && c(100, 0, 100, 0) === 0.5, 'nobody left to play: won, lost, or a tie');
  ok(near(c(100 + Math.sqrt(LM.WIN_V * 200), 100, 100, 100), 0.841345, 1e-5) && near(c(100, 100, 100, 100), 0.5), 'every other chance is as it was');
});
await group('team names', async () => {
  const b = F.sleeperBodies(), u = b[`/league/${F.SLEEPER_LEAGUE}/users`]; u[0].metadata = { team_name: 'Spaced Out ' }; u[1].metadata = { team_name: '   ' };
  const ix = PL.makeIndex(F.playersJson()), { state } = await SL.syncSleeper(F.SLEEPER_LEAGUE, { fetchJson: F.stubFetchJson(b), index: ix });
  ok(state.teams[0].name === 'Spaced Out' && state.teams[1].name === 'Manager2', 'Sleeper: no space at the end of a name; a blank one is the manager\'s', J(state.teams.slice(0, 2).map(t => t.name)));
  const raw = F.espnRaw(); raw.teams[0].name = ' Spaced Out '; raw.teams[1].name = ' '; const e = ES.espnToState(raw, { index: ix }).state; ok(e.teams[0].name === 'Spaced Out' && e.teams[1].name === 'Loc Nick2', 'ESPN: the same', J(e.teams.slice(0, 2).map(t => t.name)));
});
await group('tapped names', async () => {
  const { nearestName } = await at('views/dom.js'), all = ['Joshua Palmer', 'Carson Palmer', 'Oronde Gadsden', 'Marvin Harrison Jr.', "Ja'Marr Chase"];
  ok(nearestName('Oronde Gadsden II', all) === 'Oronde Gadsden' && nearestName('Josh Palmer', all) === 'Palmer', "a name spelled another way in the report still finds him on the Trade Chart", J([nearestName('Oronde Gadsden II', all), nearestName('Josh Palmer', all)]));
  ok(nearestName('Marvin Harrison Jr.', all) === 'Marvin Harrison Jr.' && nearestName('JaMarr Chase', all) === 'JaMarr Chase' && nearestName('Nobody Atall', all) === 'Nobody Atall' && nearestName('', all) === '', 'one the chart has is searched for as it is');
});
await group('a wrong league ID', async () => {
  const ix = PL.makeIndex(F.playersJson()), say = m => SL.syncSleeper('123', { fetchJson: async p => { throw new Error(m(p)); }, index: ix }).then(() => 'synced', e => e.message);
  ok(await say(p => `Sleeper ${p}: HTTP 404`) === 'Sleeper found no league with that ID.', 'says so in words', await say(p => `Sleeper ${p}: HTTP 404`));
  ok(/HTTP 500/.test(await say(p => `Sleeper ${p}: HTTP 500`)), "and Sleeper being down isn't called a wrong ID");
});

// ---------- players: the team he's on today, and one who hasn't played this season ----------
const P0 = F.playersJson().p, settings = V.DEFAULT_SETTINGS, news = (lines, more = {}) => ({ sleeper: { season: 2026, built: 'x', weeks: { 15: lines } }, depth: null, week: null, edges: null, ...more });
const names = (over = {}) => id => { const r = { ...P0, ...over }[id]; return r ? { name: r[0], pos: r[1], nflTeam: r[2] } : null; };
const table = (over = {}, o = {}) => T.buildValueTable({ ros: o.ros || rosJson(), values: valuesJson(), names: names(over), settings, kdst: o.kdst || null, news: o.news || null, state: o.state || null });
await group('team today', () => {
  // 1002, a back, is on ATL (off in Week 16) in the file; Sleeper has him on DEN now. 1003, on BAL in the file, has no team. 1034 (ATL too) hasn't moved
  const was = table(), now = table({ 1002: [P0[1002][0], 'RB', 'DEN'], 1003: [P0[1003][0], 'RB', ''] }), r = id => now.byId.get(id), p = id => now.proj.players[id];
  ok(P0[1002][2] === BYE_TEAM && r('1002').nflTeam === 'DEN' && r('1003').nflTeam === '' && r('1034').nflTeam === BYE_TEAM, "beside his name: today's team, or none", J([r('1002').nflTeam, r('1003').nflTeam]));
  ok(p('1002').weekly[16] > 0 && was.proj.players['1002'].weekly[16] === 0 && p('1034').weekly[16] === 0, "his old team's bye isn't his any more", J(p('1002').weekly));
  ok(p('1002').nflTeam === 'DEN' && p('1003').nflTeam === 'BAL' && Object.entries(p('1003').weekly).every(([w, x]) => Math.abs(x - V.NO_TEAM * was.proj.players['1003'].weekly[w]) < 1e-9), 'a player without a team keeps the weeks of the one he left, at a share of the points (Dec 31, J125)');
  const others = Object.keys(was.proj.players).filter(i => i !== '1002' && i !== '1003'); ok(others.every(i => J(was.proj.players[i].weekly) === J(now.proj.players[i].weekly)), 'and nobody else moves');
  const back = table({ 1003: [P0[1003][0], 'RB', BYE_TEAM] }); ok(back.proj.players['1003'].weekly[16] === 0 && was.proj.players['1003'].weekly[16] > 0, "a new team's bye is his");
  // the matchup in later weeks: the edge of the team he's on
  const lines = { cols: ['rush_yd', 'rec'], p: Object.fromEntries(Object.keys(rosJson().players).map(i => [i, [60, 2]])) }, ed = { season: 2026, e: { RB: { DEN: { 16: 10 }, ATL: { 16: -10 } } } };
  const e0 = table({ 1002: [P0[1002][0], 'RB', 'DEN'] }, { news: news(lines) }), e1 = table({ 1002: [P0[1002][0], 'RB', 'DEN'] }, { news: news(lines, { edges: ed }) }); ok(e1.proj.players['1002'].weekly[16] > e0.proj.players['1002'].weekly[16] + 0.5, "and its matchups", J([e0.proj.players['1002'].weekly[16], e1.proj.players['1002'].weekly[16]]));
});
await group("the Rams' bye", () => {
  const ros = rosJson(); for (const p of Object.values(ros.players)) if (p.team === 'LAR') { p.team = 'LA'; p.games = p.games.filter(w => w !== 17); }
  ros.byes = { ...Object.fromEntries(F.TEAMS.map(t => [t, t === BYE_TEAM ? [16] : []])), LA: [17] }; delete ros.byes.LAR; const t = table({}, { ros, kdst: kdstJson({ lafix: true }) });
  ok(J(t.proj.byes.LAR) === '[17]' && J(t.proj.byes.LA) === '[17]', "under both of their codes: the file's, and the one their kicker and defense carry", J([t.proj.byes.LA, t.proj.byes.LAR]));
  ok([...t.rows].filter(r => r.nflTeam === 'LA').length === 0 && [...t.rows].some(r => r.nflTeam === 'LAR' && r.pos === 'RB'), "one code beside every Ram's name");
});
await group("hasn't played this season", async () => {
  // 1001 (QB, ARI, on team 1) and 1392 (a kicker) aren't in the rest-of-season file; Sleeper projects them
  const gone = ['1001', '1392'], ros = rosJson(), pos = i => P0[i][1]; for (const i of gone) delete ros.players[i];
  const lines = { cols: ['pass_yd', 'pass_td', 'rush_yd', 'rec', 'rec_yd'], p: Object.fromEntries([...Object.keys(ros.players), ...gone].map(i => [i, pos(i) === 'QB' ? [250, 1.5, 10, 0, 0] : pos(i) === 'RB' ? [0, 0, 60, 2, 15] : [0, 0, 0, 4, 45]])) };
  const { state } = await SL.syncSleeper(F.SLEEPER_LEAGUE, { fetchJson: F.stubFetchJson(F.sleeperBodies()), index: PL.makeIndex(F.playersJson()) });
  const no = { ...lines, p: Object.fromEntries(Object.entries(lines.p).filter(([i]) => !gone.includes(i))) }, A = table({}, { ros, news: news(no), state }), B = table({}, { ros, news: news(lines), state }), q = B.proj.players['1001'];
  ok(gone[1] === '1392' && pos('1392') === 'K', 'the made-up kicker is there to be left out'); ok(!B.proj.players['1392'], "a kicker's line isn't read here (they have a file of their own)");
  ok(q && near(q.weekly[15], 17) && q.next === 'sleeper' && q.nflTeam === 'ARI', "a quarterback's first game: this week's number, by the same rule as everyone's", J(q?.weekly));
  ok(q && [16, 17].every(w => q.weekly[w] === 0) && near(q.ros, q.weekly[15]), 'and nothing after it', J(q?.weekly));
  const val = t => J(t.rows.map(r => [r.id, r.value, r.vorp, r.ppg, r.rank])); ok(val(A) === val(B) && J(A.vorp.baseline) === J(B.vorp.baseline) && A.scale === B.scale, 'no value, rank, replacement level or rate moves');
  const others = Object.keys(A.proj.players); ok(others.every(i => J(A.proj.players[i].weekly) === J(B.proj.players[i].weekly)), "nor anybody else's week");
  const wk = CS.cheatSheet(B, { mode: 'week', week: 15 }).byPos.QB.find(x => x.id === '1001'), rs = CS.cheatSheet(B, { mode: 'ros' }).byPos.QB.find(x => x.id === '1001'); ok(wk && near(wk.pts, 17) && !rs, "on the week's Cheat Sheet, not on the rest-of-season one: there's no number for that", J([wk?.pts, rs?.pts]));
  ok(!FI.offers(state.teams[0], B).includes('1001') && FI.offers(state.teams[0], B).length > 0, 'the trade finder leaves him out: one week would make him look free to give away');
  const free = { ...state, teams: state.teams.map((t, i) => (i ? t : { ...t, roster: t.roster.filter(x => x !== '1001') })) }, C = table({}, { ros, news: news(lines), state: free }), b = W.waiverBoards({ state: free, table: C, usage: null, teamId: '2' });
  ok(C.byId.has('1001') && b.fa.some(r => r.id === '1001') && b.streamers.QB.some(x => x.r.id === '1001') === (b.streamers.QB.length < W.STREAM_SIZE || b.streamers.QB.at(-1).next <= 17), 'on Waivers, he streams like anyone');
  const out = table({}, { ros, news: news(lines, { depth: { updatedAt: '2026-12-17T12:00:00Z', inj: { 1001: ['Out', 'Knee', ''] }, out: {} } }), state }).proj.players['1001']; ok(out && out.weekly[15] === 0 && out.injury === 'Out', 'ruled out: no points, and it says why', J(out));
  // the Tuesday after his first start, before the morning's file: Week 15 is behind, and Sleeper has nothing for him in 16
  const tue = T.buildValueTable({ ros, values: valuesJson(), names: names(), settings, state, news: { ...news(lines), sleeper: { season: 2026, built: 'x', weeks: { 15: lines, 16: no } } }, clock: { weekOver: w => w === 15 } }).proj, t1 = tue.players['1001'];
  ok(tue.nextWeek === 16 && t1 && t1.weekly[16] === 0 && near(t1.over, 17) && t1.next === 'sleeper-out', 'his first start is behind him and the regular one is back: "not expected to play", not "no game left this week"', J([tue.nextWeek, t1]));
  const low = table({}, { ros, news: news({ ...lines, p: { ...lines.p, 1001: [10, 0, 0, 0, 0] } }), state }); ok(!low.proj.players['1001'], 'Sleeper has him under a point: nobody, as before');
});

console.log(`\n${pass} passed, ${fails.length} failed`); for (const f of fails) console.log('FAIL:', f);
process.exit(fails.length ? 1 : 0);
