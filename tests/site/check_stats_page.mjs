// Stats tab port (stats.html, views/stats.js), offline: node tests/site/check_stats_page.mjs
// 1. leaguePack: what the Stats tab sends the copied page (made-up Sleeper league)
// 2. stats.html itself: its script compiles, no hub dependency is left undefined, no dynasty wording or blue is left
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { Linter } from 'eslint';
import { leaguePack } from '../../assets/js/views/stats.js';
import { syncSleeper } from '../../assets/js/adapters/sleeper.js';
import { makeIndex } from '../../assets/js/adapters/players.js';
import { buildValueTable } from '../../assets/js/engines/trade.js';
import * as F from '../state/fixtures.mjs';
import { rosJson, valuesJson } from '../engines/fixtures2.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
let pass = 0; const fails = [];
const ok = (c, name, extra = '') => { if (c) pass++; else fails.push(`${name}${extra ? ` (${extra})` : ''}`); };

// ---------- 1. the league pack ----------
{
  const index = makeIndex(F.playersJson());
  const { state } = await syncSleeper(F.SLEEPER_LEAGUE, { fetchJson: F.stubFetchJson(F.sleeperBodies()), index, now: new Date('2026-12-18T12:00:00Z') });
  const table = buildValueTable({ ros: rosJson(), values: valuesJson(), names: id => index.player(id), settings: state.settings, state });
  const m = leaguePack(state, table);
  ok(m.type === 'rtc-stats-league' && m.teams.length === state.teams.length && m.teams.filter(t => t.me).length === 1, 'pack: every team, exactly one is yours');
  ok(m.sc === state.settings.scoring, "pack: the league's own scoring");
  const slots = state.settings.starterSlots.filter(s => s.count > 0).map(s => s.slot);
  const nStart = state.settings.starterSlots.reduce((a, x) => a + x.count, 0);
  ok(m.startSlots.length === nStart && (!slots.includes('DST') || m.startSlots.includes('DEF')) && !m.startSlots.includes('DST'), 'pack: one entry per starter (Sleeper\'s roster_positions), D/ST named DEF', m.startSlots.join());
  // Sleeper's names for the flex slots, a count of 2 listed twice (Gemini, Dec 19)
  const st2 = { ...state, settings: { ...state.settings, starterSlots: [{ slot: 'QB', count: 1, eligible: ['QB'] }, { slot: 'RB', count: 2, eligible: ['RB'] }, { slot: 'SF', count: 1, eligible: ['QB', 'RB', 'WR', 'TE'] }, { slot: 'RB_WR_FLEX', count: 1, eligible: ['RB', 'WR'] }, { slot: 'WR_TE_FLEX', count: 1, eligible: ['WR', 'TE'] }, { slot: 'K', count: 0, eligible: ['K'] }, { slot: 'DST', count: 1, eligible: ['DST'] }] } };
  ok(leaguePack(st2, table).startSlots.join() === 'QB,RB,RB,SUPER_FLEX,WRRB_FLEX,REC_FLEX,DEF', 'pack: superflex and partial flexes in Sleeper\'s names; no K when it starts none', leaguePack(st2, table).startSlots.join());
  const rostered = state.teams.flatMap(t => [...t.roster, ...t.ir]).filter(id => !String(id).startsWith('espn:'));
  const bySl = new Map(m.players.map(p => [p.sl, p]));
  ok(rostered.every(id => bySl.has(id)), 'pack: every rostered and IR player is in it');
  const owner = new Map(); state.teams.forEach(t => [...t.roster, ...t.ir].forEach(id => owner.set(id, t.teamId)));
  ok(m.players.every(p => (p.owner || null) === (owner.get(p.sl) || null)), 'pack: owners match the league (free agents have none)');
  ok(m.players.length === bySl.size, 'pack: no player twice');
  const r0 = table.rows.find(r => r.value > 0);
  ok(r0 && bySl.get(r0.id).value === r0.value, "pack: value = the Trade Chart's blended value");
  ok(m.players.every(p => Number.isFinite(p.value)), 'pack: no NaN value');
  ok(m.playoffWeekStart === state.settings.playoffs.startWeek && m.playoffTeams === state.settings.playoffs.teams, 'pack: playoff start and field');
  ok(leaguePack(null, table) === null, 'pack: no league, nothing sent (the page stays on standard PPR)');
}

// ---------- 2. the page ----------
const html = fs.readFileSync(path.join(ROOT, 'stats.html'), 'utf8');
const js = html.slice(html.indexOf('<script>\n') + 9, html.lastIndexOf('</script>'));
let compiled = true; try { new vm.Script(js); } catch (e) { compiled = false; ok(false, 'page: script compiles', e.message); }
if (compiled) pass++;
// run it in a bare sandbox far enough to catch a missing name at the top level (functions called at start-up included)
{
  const el = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'options' ? [] : el()), apply: () => el(), set: () => true });
  const doc = { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, documentElement: { classList: { contains: () => false, toggle() {}, add() {} }, style: {} }, body: el() };
  const sb = { window: null, document: doc, location: { origin: 'http://x', search: '' }, localStorage: { getItem: () => null, setItem() {} }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    fetch: () => new Promise(() => {}), console, setTimeout, clearTimeout, setInterval: () => 0, Map, Set, Date, Math, JSON, Number, String, Object, Array, Promise, RegExp, isFinite, parseInt, parseFloat, Symbol, Proxy, Error, Intl };
  sb.window = Object.assign(sb, { innerWidth: 1280, parent: null, addEventListener() {}, postMessage() {} }); sb.window.parent = sb.window;
  let err = '';
  const ctx = vm.createContext(sb);
  try { vm.runInContext(js, ctx, { timeout: 5000 }); } catch (e) { err = String(e && e.message || e); }
  ok(!/is not defined/.test(err), 'page: start-up finds every name it uses (the shim covers the hub)', err);
  // the shim splits a league's scoring as the dynasty hub did: offensive keys for the Players table (so its "not counted"
  // note doesn't list K / D/ST keys, found on the real league Dec 19), D/ST and K keys for Schedule Edge
  try {
    vm.runInContext(`rtcSetLeague({ id: 'L', teams: [{ id: 't1', n: 'A', me: true }, { id: 't2', n: 'B' }], players: [{ sl: '1', name: 'X', pos: 'WR', team: 'KC', value: 5, owner: 't2' }],
      sc: { rec: 1, pass_td: 4, bonus_rec_te: 0.5, sack: 1, int: 2, pts_allow_0: 10, def_st_td: 6, fgm_50p: 5, xpm: 1, st_ff: 1, fum_rec_td: 6 }, startSlots: ['QB', 'K', 'DEF'] })`, ctx);
    const L = JSON.parse(vm.runInContext('JSON.stringify(activeLeague)', ctx));
    ok(Object.keys(L.sc).sort().join() === 'bonus_rec_te,pass_td,rec' && Object.keys(L.defSc).sort().join() === 'def_st_td,int,pts_allow_0,sack' && Object.keys(L.kSc).sort().join() === 'fgm_50p,xpm',
      'shim: scoring split as the hub did (offense / D/ST / K)', JSON.stringify(L));
    ok(vm.runInContext("JSON.stringify([ME, owners, OWN[0], SID_OWNER['1'], V[0], P[0].name])", ctx) === '["t1",["t1","t2"],"t2","t2",5,"X"]', 'shim: teams, you, owners and values from the message');
    ok(vm.runInContext('statsScoringGaps(statsScoringNow().sc).join()', ctx) === '', 'shim: the Players table lists no "not counted" keys for that league');
  } catch (e) { ok(false, 'shim: league message', e.message); }
}
// every name the copied code uses is defined somewhere on the page (the dynasty hub defined some 50 of them; the shim
// stands in for those), and nothing is declared twice
{
  const msgs = new Linter().verify(js, { env: { browser: true, es2022: true }, parserOptions: { ecmaVersion: 2022, sourceType: 'script' }, rules: { 'no-undef': 2, 'no-redeclare': 2 } });
  ok(msgs.length === 0, 'page: no undefined or doubly declared names (eslint no-undef / no-redeclare)', msgs.slice(0, 5).map(m => `${m.line}: ${m.message}`).join('; '));
}
ok(!/\bblue-\d/.test(html) && !/#(2563eb|3b82f6|60a5fa|1d4ed8)\b/i.test(html), 'page: no dynasty blue');
const visible = js.split('\n').filter(l => !/^\s*\/\//.test(l)).join('\n');
for (const t of ['dynasty buy / sell', 'Dynasty values went', 'Dynasty value vs opportunity', 'KTC + FantasyCalc blend', '+ Calc</button>', 'Dynasty value on the active source', "trade values beat similar players", 'How it works has'])
  ok(!visible.includes(t), `page: no "${t}"`);
ok(/from dynasty-trade-calc index\.html lines 11136-12986/.test(html) && /\(redraft-trade-calc\) shim/.test(html), 'page: says where each copied block came from, and marks the shim');
ok(/e\.origin !== location\.origin \|\| e\.source !== window\.parent/.test(html), "page: takes the league only from this site's Stats tab");
ok(!/'[^'\n]*redraft-trade-calc[^'\n]*'/.test(visible.replace(/\/\/[^\n]*/g, '')), 'page: no "redraft-trade-calc" note inside a string a user sees (Gemini, Dec 19: the Value tooltip)');
// build-data.yml: a failed projections build doesn't stop the betting lines (Gemini, Dec 19), nor the schedule with its stadiums (Dec 23)
{ const wf = fs.readFileSync(path.join(ROOT, '.github/workflows/build-data.yml'), 'utf8');
  const step = wf.slice(wf.indexOf('build_proj.py /tmp/nflverse_raw') - 200, wf.indexOf('build_venues.py /tmp/nflverse_raw') + 120);
  ok(/build_proj\.py[^\n]*\|\| err=1/.test(step) && /build_lines\.py[^\n]*\|\| err=1/.test(step) && /build_venues\.py[^\n]*\|\| err=1/.test(step) && /exit \$err/.test(step), 'workflow: projections, lines and the schedule each run whatever the others did; the step still fails on any');
  // (Dec 24, Gemini's review of the Weather page) the build reads the last proj.json from where it writes the new one: teams that have played keep their numbers and the forecast they kicked off with
  ok(/cp data\/proj\.json data\/lines\.json \/tmp\/projout\/[\s\S]*python3 scripts\/proj\/build_proj\.py \/tmp\/nflverse_raw \/tmp\/projout\/proj\.json/.test(wf), 'workflow: the projections build starts from the last proj.json'); }

console.log(`\n${pass} passed, ${fails.length} failed`);
for (const f of fails) console.log('FAIL:', f);
process.exit(fails.length ? 1 : 0);
