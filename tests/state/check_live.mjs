// The Phase 1 gate on real leagues (needs the network, so it runs in GitHub Actions: phase1-gate.yml).
//   SLEEPER_LEAGUE_ID=... ESPN_LEAGUE_ID=... ESPN_SEASON=2026 PLAYERS_JSON=data/players.json node tests/state/check_live.mjs
// Either league may be left out. For each league: the synced state validates against schema.json (built-in validator
// and Ajv), every player id resolves in state.players, no fantasy-position player was left out, and team defenses
// map to the right teams. League names, team names and ids are not printed (the run log is kept by GitHub).
import fs from 'node:fs';
import Ajv from 'ajv';
import { validate, unresolvedIds } from '../../assets/js/state/leagueState.js';
import { makeIndex } from '../../assets/js/adapters/players.js';
import { syncSleeper } from '../../assets/js/adapters/sleeper.js';
import { syncEspn } from '../../assets/js/adapters/espn.js';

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
