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
  ok(m.startSlots.length === slots.length && (!slots.includes('DST') || m.startSlots.includes('DEF')) && !m.startSlots.includes('DST'), 'pack: starting slots, D/ST named DEF (Sleeper\'s name, which the page reads)', m.startSlots.join());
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
    fetch: () => new Promise(() => {}), console, setTimeout, clearTimeout, Map, Set, Date, Math, JSON, Number, String, Object, Array, Promise, RegExp, isFinite, parseInt, parseFloat, Symbol, Proxy, Error, Intl };
  sb.window = Object.assign(sb, { innerWidth: 1280, parent: null, addEventListener() {}, postMessage() {} }); sb.window.parent = sb.window;
  let err = '';
  try { vm.runInNewContext(js, sb, { timeout: 5000 }); } catch (e) { err = String(e && e.message || e); }
  ok(!/is not defined/.test(err), 'page: start-up finds every name it uses (the shim covers the hub)', err);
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

console.log(`\n${pass} passed, ${fails.length} failed`);
for (const f of fails) console.log('FAIL:', f);
process.exit(fails.length ? 1 : 0);
