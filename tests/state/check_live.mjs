// The Phase 1 gate on real leagues (needs the network, so it runs in GitHub Actions: phase1-gate.yml).
//   SLEEPER_LEAGUE_ID=... ESPN_LEAGUE_ID=... ESPN_SEASON=2026 PLAYERS_JSON=data/players.json node tests/state/check_live.mjs
// Either league may be left out. For each league: the synced state validates against schema.json (built-in validator
// and Ajv), every player id resolves in state.players, no fantasy-position player was left out, and team defenses
// map to the right teams. Phase 2: the engines run on each real league with the repo's projections and market values
// (every value, lineup, standings and odds number finite; the odds add up to the playoff spots). League names, team
// names and ids are not printed (the run log is kept by GitHub).
import fs from 'node:fs';
import Ajv from 'ajv';
import { validate, unresolvedIds } from '../../assets/js/state/leagueState.js';
import { makeIndex } from '../../assets/js/adapters/players.js';
import { syncSleeper } from '../../assets/js/adapters/sleeper.js';
import { syncEspn } from '../../assets/js/adapters/espn.js';
import { buildValueTable } from '../../assets/js/engines/trade.js';
import { standings, allPlay, playoffOdds, remainingSos, powerRankings } from '../../assets/js/engines/leagueMath.js';
import { optimalLineup } from '../../assets/js/engines/lineup.js';
import { mispricing } from '../../assets/js/engines/mispricing.js';
import { freeAgents, waiverBoards } from '../../assets/js/engines/waivers.js';
import { buildKeeperCtx, solve as solveKeepers, boardLists } from '../../assets/js/engines/keeper.js';
import { marketFormat } from '../../assets/js/engines/trade.js';
const readJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const ROS = readJson(process.env.ROS_JSON || 'data/projections_ros.json');
const VALUES = readJson(process.env.VALUES_JSON || 'data/values_redraft.json');
const USAGE = readJson(process.env.USAGE_JSON || 'data/usage.json');
const KDST = readJson(process.env.KDST_JSON || 'data/kdst.json');

const schema = JSON.parse(fs.readFileSync(new URL('../../assets/js/state/schema.json', import.meta.url), 'utf8'));
const ajv = new Ajv({ allErrors: true, strict: false }).compile(schema);
const index = makeIndex(JSON.parse(fs.readFileSync(process.env.PLAYERS_JSON || 'data/players.json', 'utf8')));
let failed = 0, ran = 0;

// Sleeper rosters carry no positions: look each unknown left-out id up in Sleeper's player list. A left-out id passes
// only if Sleeper lists it with no fantasy position (an IDP or punter); a missing or fantasy-position player fails.
const FANTASY = new Set(['QB', 'RB', 'WR', 'TE', 'K', 'DEF']);
async function confirmSleeperLeftOut(leftOut) {
  if (!leftOut.some(x => x.reason === 'unknown')) return leftOut;
  const all = await (await fetch('https://api.sleeper.app/v1/players/nfl')).json();
  return leftOut.map(x => {
    if (x.reason !== 'unknown') return x;
    const p = all[x.id];
    const fp = p ? [...(p.fantasy_positions || []), p.position] : [];
    return { ...x, reason: p && !fp.some(v => FANTASY.has(v)) ? 'non_fantasy' : 'unknown', pos: p ? fp.join('/') : 'not in Sleeper' };
  });
}

function report(label, state, warnings, leftOutRaw = []) {
  ran++;
  const errs = validate(state, schema), aj = ajv(state), miss = unresolvedIds(state);
  const leftOut = leftOutRaw.filter(x => x.reason !== 'non_fantasy');   // non-fantasy positions are allowed; anything else fails
  const checks = [
    ['validates against schema.json (built-in)', errs.length === 0, errs.slice(0, 5).join('; ')],
    ['validates against schema.json (Ajv)', aj, JSON.stringify(ajv.errors?.slice(0, 3))],
    ['every player id resolves in players', miss.length === 0, JSON.stringify(miss.slice(0, 5))],
    ['no fantasy-position or unknown player left out', leftOut.length === 0, leftOut.map(x => `${x.id}${x.pos ? ` (${x.pos})` : ''}`).join(', ')],
    ['team defenses map to their teams', !warnings.some(w => /DST_MISMATCH/.test(w)), ''],
    ['teams and rosters present', state.teams.length >= 2 && state.teams.some(t => t.roster.length > 0), '']
  ];
  const dst = Object.values(state.players).filter(p => p.pos === 'DST').length;
  const viaKey = Object.keys(state.players).filter(k => k.startsWith('espn:')).length;
  console.log(`\n== ${label}: ${state.mode}, ${state.draftType}, ${state.settings.numTeams} teams, season ${state.season} week ${state.currentWeek}`);
  console.log(`   ${Object.keys(state.players).length} players (${dst} DST, ${viaKey} kept under espn:<id>), ${state.matchups.length} matchup rows, ${state.draft.picks.length} draft picks, ${state.tradedPicks.length} traded picks`);
  const keepers = state.teams.reduce((n, t) => n + t.keepers.length, 0), keeperPicks = state.draft.picks.filter(p => p.isKeeper).length;
  console.log(`   keepers: ${keepers} on teams, ${keeperPicks} keeper draft picks, ${state.settings.keeper.keepersPerTeam} allowed per team (${state.settings.keeper.costType}); FAAB budget ${state.settings.waivers.budget}`);
  console.log(`   waivers: ${state.settings.waivers.type}${label === 'Sleeper' ? ` (raw waiver_type ${globalThis.__rawWaiver})` : ''}, slots: ${state.settings.starterSlots.map(s => `${s.slot}x${s.count}`).join(' ')}`);
  for (const w of warnings) console.log(`   warning: ${w}`);
  // Phase 2 engines on this league
  try {
    const t = buildValueTable({ ros: ROS, values: VALUES, names: id => index.player(id), settings: state.settings, state, kdst: KDST });
    const fin = x => Number.isFinite(x);
    const kd = t.rows.filter(r => r.pos === 'K' || r.pos === 'DST');
    const od = playoffOdds(state, { sims: 2000 }), ap = allPlay(state), sos = remainingSos(state), pr = powerRankings(state, t.proj);
    const sumP = Object.values(od.odds).reduce((a, o) => a + o.playoff, 0);
    const w = t.proj.nextWeek;
    const lineups = w ? state.teams.map(tm => optimalLineup(tm.roster, id => { const p = t.proj.players[id]; return p ? { pos: p.pos, value: p.weekly[w] || 0 } : null; }, state.settings.starterSlots)) : [];
    console.log(`   phase 2: ${t.rows.length} valued players (format ${t.format}, ${kd.length} K/DST ${t.proj.kdst ? "from Schedule Edge" : "from league starts"}, ${t.rows.filter(r => r.owner).length} rostered), weeks left ${t.proj.weeks.join(',') || 'none'}; odds ${od.final ? 'final' : `${od.weeksLeft} week(s) simulated`}; empty lineup slots next week: ${lineups.reduce((a, L) => a + L.lineup.filter(x => !x.id).length, 0)}`);
    if (t.proj.unprojected.length) console.log(`   phase 2: scoring rules not in the projections: ${t.proj.unprojected.join(', ')}`);
    checks.push(
      ['phase 2: every player value is a finite number >= 0', t.rows.length > 0 && t.rows.every(r => fin(r.value) && r.value >= 0), ''],
      ['phase 2: standings, all-play and SOS are numbers', standings(state).length === state.teams.length && Object.values(ap).every(a => fin(a.luck) && fin(a.pct)) && Object.values(sos).every(x => x.oppAvg == null || fin(x.oppAvg)), ''],
      ['phase 2: playoff odds add up to the playoff spots (none before Week 1 or without a schedule)', od.status === 'preseason' || od.status === 'no_schedule' ? Object.values(od.odds).every(o => o.playoff === null) : Math.abs(sumP - Math.min(state.settings.playoffs.teams, state.teams.length)) < 1e-6, `${od.status} ${sumP}`],
      ['phase 2: kickers and defenses are valued in a league that starts them (needs past weeks\' lineups)', state.currentWeek <= 1 || !state.settings.starterSlots.some(x => x.count > 0 && (x.eligible.includes('K') || x.eligible.includes('DST'))) || kd.length > 0, `${kd.length} valued`],
      ['phase 2: power rankings and lineups are numbers', pr.rows.every(r => fin(r.perWeek) && r.matrix.every(c => c.pts == null || fin(c.pts))) && lineups.every(L => fin(L.total)), '']);
    // Phase 3 gate on the real league: free agents exclude every rostered and IR player; Buy / Sell sort with no NaN
    const taken = new Set(state.teams.flatMap(tm => [...tm.roster, ...tm.ir]));
    const fa = freeAgents(state, t);
    const wb = state.teams.map(tm => waiverBoards({ state, table: t, usage: USAGE, teamId: tm.teamId }));
    const listed = wb.flatMap(b => [...b.stashes.map(x => x.r.id), ...Object.values(b.streamers).flat().map(x => x.r.id), ...b.bids.map(x => x.r.id)]);
    const ms = mispricing({ table: t, usage: USAGE, scoring: state.settings.scoring });
    const nums = ms.scored.flatMap(x => [x.score, x.valueGap, x.rf.pred, x.ex.xppg]);
    console.log(`   phase 3: K / DST from ${t.proj.kdst ? 'Schedule Edge (kdst.json)' : 'league starts'}; streamers K ${wb[0]?.streamers.K.length ?? 0}, DST ${wb[0]?.streamers.DST.length ?? 0}`);
    console.log(`   phase 3: ${fa.length} free agents, ${listed.length} waiver listings across all teams; Buy & Sell scored ${ms.scored.length} (${ms.buy.length} buy, ${ms.sell.length} sell), left off ${ms.excluded.count}; usage through week ${USAGE?.throughWeek ?? 'none'}`);
    checks.push(
      ['phase 3: no rostered or IR player is a free agent or listed on Waivers', fa.every(r => !taken.has(r.id)) && listed.every(id => !taken.has(id)), ''],
      ['phase 3: Buy / Sell scores are numbers and the boards sort cleanly', !!USAGE && ms.scored.length > 0 && nums.every(Number.isFinite)
        && ms.buy.every((x, i) => i === 0 || ms.buy[i - 1].valueGap >= x.valueGap) && ms.sell.every((x, i) => i === 0 || ms.sell[i - 1].valueGap <= x.valueGap), USAGE ? '' : 'no usage.json'],
      ['phase 3: K / DST streamers are listed in a league that starts them (Schedule Edge projections)', !t.proj.kdst || !t.proj.nextWeek || !state.settings.starterSlots.some(x => x.count > 0 && (x.eligible.includes('K') || x.eligible.includes('DST')))
        || wb.some(b => b.streamers.K.length + b.streamers.DST.length > 0), t.proj.kdst ? '' : 'no kdst.json for this season'],
      ['phase 3: what other leagues paid only beside a FAAB league, money left never under 0', wb.every(b => b.remaining >= 0 && (b.faab ? !b.paid || b.paid.rows.length > 0 : b.paid === null)), '']);
    // Keepers tab on a keeper league
    if (state.mode === 'keeper') {
      const kc = buildKeeperCtx({ state, values: VALUES, format: marketFormat(state.settings), names: id => index.player(id) });
      const kr = solveKeepers(kc), bl = boardLists(kc, kr);
      const perTeam = kc.teams.map(tm => tm.players.filter(id => kr.kept.has(id)).length);
      const grid = Array.from({ length: kc.T }, (_, i) => kc.teams.reduce((a, tm) => a + (kc.owned[tm.teamId][i + 1] || []).length, 0));
      console.log(`   keepers: ${kc.auction ? 'auction' : 'snake'}, ${kc.K} per team, history for ${Object.keys(state.keeperHistory?.players || {}).length} players (draft ${state.keeperHistory?.draftSeason ?? 'none'}), dynasty values ${VALUES?.dynasty ? 'yes' : 'no'}; kept per team ${perTeam.join(',')}; crunch ${bl.crunch.length}, rental sellers ${bl.rentals.length}`);
      checks.push(
        ['keepers: every keeper score is a number', [...kr.values.values()].every(v => Number.isFinite(v.score) && v.score >= 0), ''],
        ['keepers: no team keeps more than its limit', perTeam.every(n => n <= kc.K), perTeam.join(',')],
        ['keepers: next season\'s picks add up (one per team in every round)', grid.every(n => n === kc.teams.length), grid.join(',')]);
    }
  } catch (e) { checks.push(['phase 2/3: engines ran', false, e.message]); }
  for (const [name, pass, why] of checks) { console.log(`   ${pass ? 'PASS' : 'FAIL'} ${name}${pass || !why ? '' : `: ${why}`}`); if (!pass) failed++; }
}

if (process.env.SLEEPER_LEAGUE_ID) {
  try {
    const fetchJson = async p => { const r = await fetch(`https://api.sleeper.app/v1${p}`); if (!r.ok) throw new Error(`Sleeper ${p.replace(/\d{6,}/g, '<id>')}: HTTP ${r.status}`); const j = await r.json(); if (/^\/league\/\d+$/.test(p)) globalThis.__rawWaiver = j?.settings?.waiver_type; return j; };
    const { state, warnings, leftOut } = await syncSleeper(process.env.SLEEPER_LEAGUE_ID, { fetchJson, index });
    report('Sleeper', state, warnings, await confirmSleeperLeftOut(leftOut));
  } catch (e) { ran++; failed++; console.log(`\n== Sleeper: FAIL sync threw: ${e.message}`); }
}
if (process.env.ESPN_LEAGUE_ID) {
  try {
    const { state, warnings, leftOut } = await syncEspn(process.env.ESPN_LEAGUE_ID, parseInt(process.env.ESPN_SEASON || String(new Date().getFullYear()), 10), { index });
    report('ESPN', state, warnings, leftOut);
  } catch (e) { ran++; failed++; console.log(`\n== ESPN: FAIL sync threw: ${e.message}`); }
}
console.log(`\n${ran} league(s) checked, ${failed} failed check(s)`);
process.exit(ran === 0 ? 2 : failed ? 1 : 0);
