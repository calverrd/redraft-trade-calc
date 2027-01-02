// Phase 1 checks on made-up data (tests/state/fixtures.mjs), run offline:
//   node tests/state/check_phase1.mjs
// Covers the gate's three parts for both adapters (schema-valid, every player id resolves, no credential stored),
// plus the adapter rules in CLAUDE.md section 2, the Worker, the data builder, and negative controls that must fail.
// The schema is checked twice: by leagueState.js's own validator and by Ajv; any disagreement fails the run.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readEspnSeason, withEarlierSeason } from '../../assets/js/state/earlierSeason.js';
import { execFileSync } from 'node:child_process';
import Ajv from 'ajv';
import { validate, unresolvedIds, save, load, clear, assertNoCredentials, STORAGE_KEY, SCHEMA_VERSION } from '../../assets/js/state/leagueState.js';
import { makeIndex, espnDstToSleeper } from '../../assets/js/adapters/players.js';
import { syncSleeper, pollSleeperDraft, sleeperDraftNow, playoffByes } from '../../assets/js/adapters/sleeper.js';
import { espnToState, syncEspn, pollEspnDraft, hashMemberId } from '../../assets/js/adapters/espn.js';
import { mapEspnScoring } from '../../assets/js/adapters/scoringMap.js';
import worker from '../../worker/espn-proxy.js';
import * as F from './fixtures.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const schema = JSON.parse(fs.readFileSync(`${ROOT}/assets/js/state/schema.json`, 'utf8'));
const ajvCheck = new Ajv({ allErrors: true, strict: false }).compile(schema);
let pass = 0; const fails = [];
const ok = (cond, name, extra = '') => { if (cond) pass++; else fails.push(`${name}${extra ? ` (${extra})` : ''}`); };
const clone = o => JSON.parse(JSON.stringify(o));

/** Both validators; fails the run if they disagree. */
function bothValid(state, name) {
  const mine = validate(state, schema), ajv = ajvCheck(state);
  ok((mine.length === 0) === ajv, `${name}: built-in validator and Ajv agree`, `built-in ${mine.length} errors, Ajv ${ajv ? 'valid' : JSON.stringify(ajvCheck.errors?.slice(0, 2))}`);
  return mine.length === 0 && ajv;
}

const index = makeIndex(F.playersJson());
const NOW = new Date('2026-12-18T12:00:00Z');

// ---------- Sleeper ----------
{
  const { state, warnings } = await syncSleeper(F.SLEEPER_LEAGUE, { fetchJson: F.stubFetchJson(F.sleeperBodies()), index, now: NOW });
  ok(bothValid(state, 'sleeper'), 'GATE sleeper: state validates against schema.json', validate(state, schema).slice(0, 3).join('; '));
  ok(unresolvedIds(state).length === 0, 'GATE sleeper: every player id resolves in players', JSON.stringify(unresolvedIds(state).slice(0, 3)));
  ok(state.players.KC === undefined || state.players.ARI.pos === 'DST', 'sleeper: team defense kept as DST');
  ok(state.players.ARI && state.players.ARI.pos === 'DST' && state.teams[0].roster.includes('ARI'), 'sleeper: DST id is the team abbreviation');
  ok(state.mode === 'keeper' && state.draftType === 'snake', 'sleeper: keeper league, snake draft');
  ok(state.settings.scoring.bonus_rec_te === 0.5 && state.settings.scoring.rec === 1, 'sleeper: 1.5 TEP read as rec 1 + bonus_rec_te 0.5');
  const sf = state.settings.starterSlots.find(s => s.slot === 'SF'), fx = state.settings.starterSlots.find(s => s.slot === 'FLEX');
  ok(sf && sf.eligible.join() === 'QB,RB,WR,TE' && fx && fx.eligible.join() === 'RB,WR,TE', 'sleeper: FLEX and SF eligibility');
  ok(state.settings.benchSlots === 6 && state.settings.irSlots === 1, 'sleeper: bench 6, IR 1');
  ok(state.settings.trades?.lastWeek === 13 && state.settings.trades.off === false, 'sleeper: trades through Week 13', JSON.stringify(state.settings.trades));
  ok(warnings.some(w => /unsupported starter slot DL/.test(w)), 'sleeper: IDP slot reported, not silently dropped');
  ok(warnings.some(w => /left out/.test(w) && /7777/.test(w)) && !state.teams[0].roster.includes('7777'), 'sleeper: non-fantasy player left out with a warning');
  ok(state.teams[0].ir.length === 1 && !state.teams[0].roster.includes(state.teams[0].ir[0]), 'sleeper: IR player in ir, not roster');
  ok(state.teams[1].ownerIds.join() === 'u2,u99', 'sleeper: co-owner kept');
  ok(state.teams[0].name === 'Team 1' && state.teams[2].name === 'Manager3', 'sleeper: team name, then display name');
  ok(Math.abs(state.teams[0].pf - 1200.55) < 1e-9 && Math.abs(state.teams[0].pa - 1150.05) < 1e-9, 'sleeper: points with decimals');
  ok(state.teams[2].faabRemaining === 94 && state.teams[2].faabBudget === 100, 'sleeper: FAAB budget and remaining');
  ok(state.settings.waivers.type === 'faab', 'sleeper: waiver type 2 = FAAB');
  ok(state.settings.divisions.length === 2 && state.settings.divisions[0].name === 'North' && state.teams[0].division === '1', 'sleeper: divisions');
  ok(state.settings.playoffs.teams === 6 && state.settings.playoffs.byes === 2 && state.settings.playoffs.startWeek === 15, 'sleeper: playoffs 6 teams, 2 byes');
  const m1 = state.matchups.find(m => m.week === 1 && m.teamId === '1');
  ok(m1 && m1.starters.length === 9 && m1.starterPoints.length === 9 && m1.starterPoints[8] === 7 && !m1.starters.includes('0'), "sleeper: empty '0' starter slot dropped, points stay aligned");
  ok(!state.matchups.some(m => m.week === 15 && m.teamId === '7'), 'sleeper: null matchup_id (no game) skipped');
  ok(state.matchups.every(m => m.week <= 14), 'sleeper: matchups only through the current week');
  ok(state.tradedPicks.length === 1 && state.tradedPicks[0].originalTeamId === '3' && state.tradedPicks[0].ownerTeamId === '5' && state.tradedPicks[0].season === 2027, 'sleeper: traded pick');
  const k = state.teams[0].keepers;
  ok(k.length === 1 && k[0].costType === 'round' && k[0].cost === 1 && k[0].forSeason === 2026, 'sleeper: keeper cost from its draft pick');
  ok(state.players['8888'] && state.players['8888'].name === 'Late Addition' && warnings.some(w => /filled from Sleeper/.test(w)), "sleeper: a pick's own metadata fills a player missing from players.json");
  ok(state.draft.lastPickSeen === 11 && state.draft.status === 'complete' && state.draft.slotToTeam['1'] === '1', 'sleeper: draft status, order, last pick');

  ok(warnings && Array.isArray((await syncSleeper(F.SLEEPER_LEAGUE, { fetchJson: F.stubFetchJson(F.sleeperBodies()), index, now: NOW })).leftOut), 'sleeper: left-out ids returned for the live gate');
  {
    // a team keeps an IDP: he's left out of the draft picks AND the keeper list, so the state still resolves
    const b = F.sleeperBodies(), pk = b[`/draft/${F.SLEEPER_DRAFT}/picks`];
    pk[0] = { ...pk[0], player_id: '7777', metadata: { first_name: 'Line', last_name: 'Backer', position: 'LB', team: 'KC', amount: '' } };
    const r = await syncSleeper(F.SLEEPER_LEAGUE, { fetchJson: F.stubFetchJson(b), index, now: NOW });
    ok(bothValid(r.state, 'sleeper-idp-keeper') && unresolvedIds(r.state).length === 0, 'sleeper: a kept IDP still gives a valid state with every id resolving', JSON.stringify(unresolvedIds(r.state).slice(0, 3)));
    ok(r.state.teams[0].keepers.length === 0 && !r.state.draft.picks.some(p => p.playerId === '7777'), 'sleeper: a kept IDP is left out of keepers and draft picks');
    ok(r.leftOut.some(x => x.id === '7777' && x.reason === 'non_fantasy'), "sleeper: a pick naming LB marks the left-out id non_fantasy");
  }
  {
    const r = await syncSleeper(F.SLEEPER_LEAGUE, { fetchJson: F.stubFetchJson(F.sleeperBodies()), index, now: NOW });
    ok(r.leftOut.some(x => x.id === '7777' && x.reason === 'unknown'), 'sleeper: a rostered id with no position info is marked unknown (the live gate looks it up)');
  }

  {
    const b = F.sleeperBodies(); b[`/league/${F.SLEEPER_LEAGUE}/matchups/3`][0].custom_points = 123.45;
    const r = await syncSleeper(F.SLEEPER_LEAGUE, { fetchJson: F.stubFetchJson(b), index, now: NOW });
    ok(r.state.matchups.find(m => m.week === 3 && m.teamId === '1').points === 123.45, "sleeper: a commissioner's score override (custom_points) is used");
  }
  {
    // keeper history: a prior season's draft (kept there too), a free-agent add after this draft (reset), one before it (no reset)
    const b = F.sleeperBodies(), L = F.SLEEPER_LEAGUE, D = F.SLEEPER_DRAFT;
    const pk = b[`/draft/${D}/picks`];
    const keeperPid = pk[0].player_id, resetPid = pk[1].player_id, earlyPid = pk[2].player_id;
    b[`/league/${L}`] = { ...b[`/league/${L}`], previous_league_id: '700000000000000001' };
    b[`/draft/${D}`] = { ...b[`/draft/${D}`], start_time: 1000 };
    b['/league/700000000000000001'] = { league_id: '700000000000000001', season: '2025', draft_id: '700000000000000002', previous_league_id: null };
    b['/draft/700000000000000002'] = { draft_id: '700000000000000002', status: 'complete' };
    b['/draft/700000000000000002/picks'] = [{ player_id: keeperPid, round: 2, roster_id: 1, is_keeper: true }];
    for (let w = 1; w <= 18; w++) b[`/league/${L}/transactions/${w}`] ||= [];
    b[`/league/${L}/transactions/3`] = [{ status: 'complete', type: 'free_agent', adds: { [resetPid]: 2 }, status_updated: 2000 }, { status: 'complete', type: 'waiver', adds: { [earlyPid]: 3 }, status_updated: 500 }];
    const r = await syncSleeper(L, { fetchJson: F.stubFetchJson(b), index, now: NOW });
    const kh = r.state.keeperHistory;
    ok(bothValid(r.state, 'sleeper-keeper-history'), 'keeper history: the state still validates (both validators)', validate(r.state, schema).slice(0, 3).join('; '));
    ok(kh && kh.draftSeason === 2026 && kh.players[keeperPid].kept === 2 && kh.players[keeperPid].round === 1, 'keeper history: kept in this draft and the one before = kept twice');
    ok(kh.players[resetPid].reset === true && kh.players[resetPid].kept === 0 && kh.players[earlyPid].reset === false, 'keeper history: a free-agent add after the draft resets; one before it does not');
    const rostered = new Set(r.state.teams.flatMap(t => [...t.roster, ...t.ir]));
    // (Dec 31, an early reader) one drafted and on nobody's roster now is in it too, as dropped: the Trade Calc can be asked what he'd cost whoever picks him up
    const free = Object.entries(kh.players).filter(([id]) => !rostered.has(id)); ok(free.length > 0 && free.every(([, x]) => x.reset) && Object.entries(kh.players).some(([id, x]) => rostered.has(id) && !x.reset), 'keeper history: a drafted player nobody has now counts as dropped', free.length);
    ok(kh.before === true && kh.moves === true, 'keeper history: all of it read, and it says so');
    // a read that fails is said: last season's draft, some weeks' pickups
    const broke = async (...gone) => { const x = JSON.parse(JSON.stringify(b)); for (const k of gone) delete x[k]; return (await syncSleeper(L, { fetchJson: F.stubFetchJson(x), index, now: NOW })).state; };
    for (const [k, what] of [['/league/700000000000000001', 'league'], ['/draft/700000000000000002', 'draft'], ['/draft/700000000000000002/picks', 'picks']]) { const x = (await broke(k)).keeperHistory; ok(x.before === false && x.players[keeperPid].kept === 1 && x.draftSeason === 2026, `keeper history: last season's ${what} can't be read: kept counts from this season, and it says so`); }
    const part = await broke(`/league/${L}/transactions/3`); ok(part.keeperHistory.moves === false && part.keeperHistory.players[resetPid].reset === false && bothValid(part, 'sleeper moves'), "keeper history: a week's pickups can't be read: it says so");
    const plain = await syncSleeper(L, { fetchJson: F.stubFetchJson(F.sleeperBodies()), index, now: NOW });
    ok(plain.state.keeperHistory.players[keeperPid].kept === 1 && plain.state.keeperHistory.before === false, 'keeper history: kept this season only = kept once; keepers in the first season Sleeper has came from somewhere else, so it says that the one before is missing');
    // renewed for next season: this league's draft hasn't happened; the completed one (and its transactions) is last season's
    const nb = F.sleeperBodies();
    const prevL = '700000000000000005', prevD = '700000000000000006';
    nb[`/league/${L}`] = { ...nb[`/league/${L}`], season: '2027', previous_league_id: prevL };
    nb[`/draft/${D}`] = { ...nb[`/draft/${D}`], status: 'pre_draft' };
    nb[`/league/${prevL}`] = { league_id: prevL, season: '2026', draft_id: prevD, previous_league_id: null };
    nb[`/draft/${prevD}`] = { draft_id: prevD, status: 'complete', start_time: 1000 };
    nb[`/draft/${prevD}/picks`] = nb[`/draft/${D}/picks`];
    nb[`/league/${prevL}/transactions/12`] = [{ status: 'complete', type: 'waiver', adds: { [resetPid]: 2 }, status_updated: 5000 }];
    const rn = await syncSleeper(L, { fetchJson: F.stubFetchJson(nb), index, now: NOW });
    ok(rn.state.keeperHistory.draftSeason === 2026 && rn.state.keeperHistory.players[resetPid]?.reset === true, 'keeper history after renewal: last season\'s draft and its transactions (a reset there counts)');
    for (const gone of [`/league/${prevL}`, `/draft/${prevD}`, `/draft/${prevD}/picks`]) { const x = JSON.parse(JSON.stringify(nb)); delete x[gone]; const y = (await syncSleeper(L, { fetchJson: F.stubFetchJson(x), index, now: NOW })).state; ok(y.keeperHistory.draftSeason === null && !Object.keys(y.keeperHistory.players).length && bothValid(y, 'renewed, unread'), `keeper history after renewal: ${gone.split('/').slice(1, 2)}${gone.endsWith('picks') ? ' picks' : ''} of last season can't be read: no draft's prices, not a made-up empty one`); }
    const red = await syncSleeper(L, { fetchJson: F.stubFetchJson(Object.assign(F.sleeperBodies(), { [`/league/${L}`]: { ...F.sleeperBodies()[`/league/${L}`], settings: { ...F.sleeperBodies()[`/league/${L}`].settings, type: 0 } } })), index, now: NOW });   // max_keepers stays 1, as Sleeper sends for real redraft leagues (Dec 23)
    ok(red.state.mode === 'redraft' && !('keeperHistory' in red.state), 'redraft league: no keeper history');
  }
  // live polling: only the picks that aren't on the board yet
  const s2 = clone(state); s2.draft.picks = s2.draft.picks.slice(0, 5); s2.draft.lastPickSeen = 5;
  const fresh = await pollSleeperDraft(s2, { fetchJson: F.stubFetchJson(F.sleeperBodies()), index });
  ok(fresh.length === 6 && s2.draft.picks.length === 11 && s2.draft.lastPickSeen === 11, 'poll: adds only the 6 picks after pick 5');
  ok((await pollSleeperDraft(s2, { fetchJson: F.stubFetchJson(F.sleeperBodies()), index })).length === 0, 'poll: a second poll adds nothing');
  // (Dec 23, audit) keepers are placed at the round they cost before the draft starts: picks before the last of them still have to arrive
  {
    const s3 = clone(state); s3.draft.picks = s3.draft.picks.filter(p => p.pickNo === 9); s3.draft.picks[0].isKeeper = true; s3.draft.lastPickSeen = 9; s3.draft.status = 'drafting';
    const kb = F.sleeperBodies(), kp = kb[`/draft/${F.SLEEPER_DRAFT}/picks`]; kp.forEach((x, i) => { if (x.pick_no === 9) kp[i] = { ...x, is_keeper: true }; });
    const got = await pollSleeperDraft(s3, { fetchJson: F.stubFetchJson(kb), index });
    ok(got.map(p => p.pickNo).sort((a, b) => a - b).join() === '1,2,3,4,5,6,7,8,10,11' && s3.draft.picks.length === 11, 'poll: with a keeper already at pick 9, picks 1-8 are read too', got.map(p => p.pickNo).join());
    // a commissioner undoes a pick and it's made again with somebody else: the board follows
    const b = JSON.parse(JSON.stringify(kb)), pk = b[`/draft/${F.SLEEPER_DRAFT}/picks`]; pk[3] = { ...pk[3], player_id: '1300' };
    const fix = await pollSleeperDraft(s3, { fetchJson: F.stubFetchJson(b), index });
    ok(fix.length === 1 && s3.draft.picks.length === 11 && s3.draft.picks.find(p => p.pickNo === 4).playerId === '1300', 'poll: a pick made over is corrected, not added twice');
    const nowB = F.sleeperBodies(); nowB[`/draft/${F.SLEEPER_DRAFT}`] = { ...nowB[`/draft/${F.SLEEPER_DRAFT}`], status: 'paused', slot_to_roster_id: { 1: 4, 2: 7, 3: null } };
    const n = await sleeperDraftNow(F.SLEEPER_DRAFT, { fetchJson: F.stubFetchJson(nowB) });
    ok(n.status === 'drafting' && JSON.stringify(n.slotToTeam) === '{"1":"4","2":"7"}', 'poll: the draft\'s status and the order it has now', JSON.stringify(n));
    // before the league sets its order Sleeper sends slot 1 = roster 1 and so on, with draft_order null: that isn't an order
    const orderOf = async more => { const o = F.sleeperBodies(); o[`/draft/${F.SLEEPER_DRAFT}`] = { ...o[`/draft/${F.SLEEPER_DRAFT}`], ...more }; o[`/draft/${F.SLEEPER_DRAFT}/picks`] = []; const x = (await syncSleeper(F.SLEEPER_LEAGUE, { fetchJson: F.stubFetchJson(o), index, now: NOW })).state; return Object.keys(x.draft.slotToTeam).length; };
    ok(await orderOf({ status: 'pre_draft', draft_order: null }) === 0 && await orderOf({ status: 'pre_draft', draft_order: { u1: 1 } }) === 10 && await orderOf({ status: 'drafting', draft_order: null }) === 10, 'sleeper: no draft order until the league sets one or the draft starts');
  }

  // other league shapes
  let msg = '';
  try { await syncSleeper(F.SLEEPER_LEAGUE, { fetchJson: F.stubFetchJson(F.sleeperBodies({ type: 2 })), index }); } catch (e) { msg = e.message; }
  ok(/dynasty/.test(msg), 'sleeper: dynasty league refused with a message');
  const pre = await syncSleeper(F.SLEEPER_LEAGUE, { fetchJson: F.stubFetchJson(F.sleeperBodies({ week: 0 })), index, now: NOW });
  ok(bothValid(pre.state, 'sleeper preseason') && pre.state.matchups.length === 0, 'sleeper: preseason (week 0) league validates, no matchups');
  const red = await syncSleeper(F.SLEEPER_LEAGUE, { fetchJson: F.stubFetchJson(Object.assign(F.sleeperBodies(), { [`/league/${F.SLEEPER_LEAGUE}`]: { ...F.sleeperBodies()[`/league/${F.SLEEPER_LEAGUE}`], settings: { type: 0, playoff_teams: 4, waiver_type: 0 } } })), index, now: NOW });
  ok(bothValid(red.state, 'sleeper redraft') && red.state.mode === 'redraft' && red.state.settings.waivers.type === 'rolling' && red.state.settings.playoffs.byes === 0, 'sleeper: redraft league, rolling waivers, 4-team playoff 0 byes');
  // (Dec 23, audit) every redraft league Sleeper sends has max_keepers 1 or more; the type alone says whether it keeps anybody
  for (const [t, k, want] of [[0, 1, 'redraft'], [0, 3, 'redraft'], [1, 0, 'keeper'], [1, 2, 'keeper'], [3, 1, 'redraft']]) {
    const b = F.sleeperBodies(), key = `/league/${F.SLEEPER_LEAGUE}`; b[key] = { ...b[key], settings: { ...b[key].settings, type: t, max_keepers: k } };
    const r = await syncSleeper(F.SLEEPER_LEAGUE, { fetchJson: F.stubFetchJson(b), index, now: NOW });
    ok(r.state.mode === want, `sleeper: type ${t} with max_keepers ${k} is a ${want} league`, r.state.mode);
    ok(r.warnings.some(x => /guillotine/.test(x)) === (t === 3), `sleeper: type ${t}: ${t === 3 ? 'a guillotine league says so' : 'no word of a guillotine'}`, r.warnings.join(' | '));
  }
  // (Dec 23, audit) playoffs turned off: the regular season runs through Week 18, and the rest of its schedule is read; the trade deadline
  {
    const b = F.sleeperBodies(), key = `/league/${F.SLEEPER_LEAGUE}`; b[key] = { ...b[key], settings: { ...b[key].settings, playoff_week_start: 0, trade_deadline: 11 } };
    for (let w = 15; w <= 18; w++) b[`${key}/matchups/${w}`] = b[`${key}/matchups/14`].map(m => ({ ...m, points: 0, starters_points: [] }));
    const r = await syncSleeper(F.SLEEPER_LEAGUE, { fetchJson: F.stubFetchJson(b), index, now: NOW }), P = r.state.settings.playoffs;
    ok(bothValid(r.state, 'sleeper no playoffs') && P.teams === 0 && P.startWeek === 0 && P.weeks === 0 && P.byes === 0, 'sleeper: no playoffs is kept as none', JSON.stringify(P));
    ok(new Set(r.state.matchups.map(m => m.week)).size === 18, 'sleeper: no playoffs: every week through 18 is read');
    ok(r.state.settings.trades.lastWeek === 11 && !('tradeDeadline' in r.state.settings), 'sleeper: the trade deadline is read, into one field');
    b[key].settings.trade_deadline = 99; ok((await syncSleeper(F.SLEEPER_LEAGUE, { fetchJson: F.stubFetchJson(b), index, now: NOW })).state.settings.trades.lastWeek === null, 'sleeper: 99 = no deadline'); delete b[key].settings.trade_deadline;
    ok((await syncSleeper(F.SLEEPER_LEAGUE, { fetchJson: F.stubFetchJson(b), index, now: NOW })).state.settings.trades === null, 'sleeper: no word of a deadline is not the same as none');
    b[key].settings.disable_trades = 1; const offT = (await syncSleeper(F.SLEEPER_LEAGUE, { fetchJson: F.stubFetchJson(b), index, now: NOW })).state.settings.trades; ok(offT?.off === true && offT.lastWeek === null, 'sleeper: trades turned off, with no deadline sent', JSON.stringify(offT)); delete b[key].settings.disable_trades;
    ok(bothValid({ ...clone(state), warnings: ['a rule that isn\'t mapped'] }, 'state with warnings'), 'a state that keeps its sync warnings validates');
  }
  ok(playoffByes(6) === 2 && playoffByes(4) === 0 && playoffByes(8) === 0 && playoffByes(12) === 4 && playoffByes(0) === 0, 'playoff byes rule');
  try { await syncSleeper('abc', { fetchJson: F.stubFetchJson({}), index }); msg = ''; } catch (e) { msg = e.message; }
  ok(/digits/.test(msg), 'sleeper: non-numeric league ID refused before any request');
}

// ---------- ESPN ----------
{
  const raw = F.espnRaw();
  const { state, warnings } = espnToState(clone(raw), { index, now: NOW });
  ok(bothValid(state, 'espn'), 'GATE espn: state validates against schema.json', validate(state, schema).slice(0, 3).join('; '));
  ok(unresolvedIds(state).length === 0, 'GATE espn: every player id resolves in players', JSON.stringify(unresolvedIds(state).slice(0, 3)));
  ok(state.teams[0].roster.includes('KC') && state.players.KC.pos === 'DST', 'GATE espn: team defense -16012 becomes Sleeper DST "KC"');
  ok(espnDstToSleeper(-16028) === 'WAS' && espnDstToSleeper(-16033) === 'BAL' && espnDstToSleeper(900001) === null, 'ESPN DST id mapping (WSH -> WAS)');
  ok(!warnings.some(w => /DST_MISMATCH/.test(w)), 'espn: no defense team mismatch');
  ok(state.teams[0].roster.includes('1001') && state.players['1001'].ids.espn === '900001', 'espn: ESPN id mapped to the Sleeper id');
  ok(state.players['espn:990001'] && state.players['espn:990001'].ids.sleeper === null && warnings.some(w => /no Sleeper match/.test(w)), 'espn: unmatched player kept as espn:<id>, counted');
  ok(warnings.some(w => /left out/.test(w)) && !state.draft.picks.some(p => p.playerId.includes('990002')), 'espn: unknown unrostered draft pick left out with a warning');
  {
    const r0 = espnToState(clone(raw), { index, now: NOW });
    ok(r0.leftOut.some(x => x.id === '990002' && x.reason === 'unknown'), 'espn: an unrostered pick with no position is marked unknown');
    const raw2 = clone(raw);
    raw2.teams[0].roster.entries.push({ playerId: 990003, lineupSlotId: 20, playerPoolEntry: { appliedStatTotal: 0, player: { id: 990003, fullName: 'ESPN Linebacker', defaultPositionId: 11, proTeamId: 9 } } });
    const r2 = espnToState(raw2, { index, now: NOW });
    ok(r2.leftOut.some(x => x.id === '990003' && x.reason === 'non_fantasy') && !r2.state.teams[0].roster.includes('espn:990003') && unresolvedIds(r2.state).length === 0, 'espn: a rostered IDP is left out as non_fantasy');
  }
  {
    const r0 = espnToState({ ...clone(raw), scoringPeriodId: 0 }, { index, now: NOW });
    ok(r0.state.matchups.length === 0, 'espn: before Week 1 no matchup rows are kept');
  }
  {
    // ESPN's main read only carries the current week's lineups; past weeks come from their own reads
    const bare = clone(raw);
    for (const g of bare.schedule) for (const side of [g.home, g.away]) if (side && g.matchupPeriodId < 14) delete side.rosterForMatchupPeriod;
    const without = espnToState(clone(bare), { index, now: NOW }).state;
    ok(without.matchups.filter(m => m.week < 14).every(m => m.starters.length === 0), 'espn: without the week reads, past weeks have no lineups (the gap)');
    const weeks = {};
    for (const g of raw.schedule) if (g.matchupPeriodId < 14) (weeks[g.matchupPeriodId] ||= { schedule: [] }).schedule.push({ id: g.id, matchupPeriodId: g.matchupPeriodId,
      home: { teamId: g.home.teamId, rosterForCurrentScoringPeriod: g.home.rosterForMatchupPeriod }, away: g.away && { teamId: g.away.teamId, rosterForCurrentScoringPeriod: g.away.rosterForMatchupPeriod } });
    const withW = espnToState(clone(bare), { index, now: NOW, weeks }).state;
    ok(withW.matchups.filter(m => m.week < 14).every(m => m.starters.length === 8 && m.starterPoints.length === 8) && JSON.stringify(withW.matchups) === JSON.stringify(state.matchups), 'espn: past weeks\' lineups filled from their own reads, same as a full read');
    ok(withW.matchups.some(m => m.starters.some(id => withW.players[id]?.pos === 'K' || withW.players[id]?.pos === 'DST')), 'espn: past weeks\' kickers and defenses are now in the lineups');
    const sp = await syncEspn(F.ESPN_LEAGUE, 2026, { index, now: NOW, fetchFn: async url => (url.endsWith('scoringPeriodId=5') ? { ok: false, status: 500 } : { ok: true, status: 200, json: async () => (url.includes('scoringPeriodId') ? weeks[Number(url.split('=').pop())] : bare) }) });
    ok(sp.warnings.some(w => /Week\(s\) 5 couldn't be read/.test(w)) && sp.state.matchups.filter(m => m.week === 5).every(m => m.starters.length === 0) && sp.state.matchups.filter(m => m.week === 6).every(m => m.starters.length === 8), 'espn: a past week that fails is named in the warnings; the others fill in');
  }
  {
    const kh = state.keeperHistory;
    const keeperPick = state.draft.picks.find(p => p.isKeeper);
    ok(kh && kh.draftSeason === 2026 && kh.players[keeperPick.playerId].kept === 1 && kh.players[keeperPick.playerId].amount === keeperPick.amount, 'espn: keeper history from this season\'s draft (keepers kept once, auction prices)');
    const has = new Set(state.teams.flatMap(t => [...t.roster, ...t.ir])); ok(Object.entries(kh.players).every(([id, x]) => x.reset === !has.has(id)) && Object.values(kh.players).some(x => !x.reset) && kh.before === false, 'espn: no pickup marked, none said; last season not read, and the state says so');
    // (Dec 31) last season's draft: a keeper then and now has been kept twice; a keeper only then, or only now, hasn't
    const last = () => F.espnRaw({ season: 2025 }), k2 = clone(raw), l2 = last();   // both have teams 1 and 2's first men as keepers
    l2.draftDetail.picks[1].keeper = false; l2.draftDetail.picks[2].keeper = true;
    const ids = state.draft.picks.map(p => p.playerId), two = espnToState(k2, { index, now: NOW, past: [l2] }).state;
    ok([2, 1, 0].every((n, i) => two.keeperHistory.players[ids[i]].kept === n) && two.keeperHistory.before === true && bothValid(two, 'espn past'), 'espn: kept in both drafts = twice, in this one only = once, in last season\'s only = not', JSON.stringify(ids.slice(0, 3).map(i => two.keeperHistory.players[i])));
    // picked up after the draft: ESPN's own word on how his team got him
    const adds = clone(raw); adds.teams[2].roster.entries[0].acquisitionType = 'ADD'; adds.teams[3].roster.entries[0].acquisitionType = 'TRADE'; adds.teams[4].roster.entries[0].acquisitionType = 'DRAFT';
    const ad = espnToState(adds, { index, now: NOW }).state.keeperHistory.players;
    ok([true, false, false].every((x, i) => ad[ids[i + 2]].reset === x), 'espn: a drafted player somebody picked up later is marked (ADD), a traded or drafted one isn\'t');
    // (Dec 31, an early reader) dropped and on nobody's roster: his price is still known
    const gone = clone(raw), g1 = gone.teams[5].roster.entries.shift(), gp = espnToState(gone, { index, now: NOW }).state, gh = gp.keeperHistory.players[index.sleeperFromEspn(String(g1.playerId))]; ok(gh?.reset === true && gh.amount === gone.draftDetail.picks.find(p => p.playerId === g1.playerId).bidAmount && bothValid(gp, 'espn dropped'), 'espn: a drafted player on nobody\'s roster now: dropped, his price kept', JSON.stringify(gh));
    // renewed for next season, not drafted yet: the prices are last season's
    const next = clone(raw); next.seasonId = 2027; next.scoringPeriodId = 0; next.draftDetail = { drafted: false, inProgress: false, picks: [] };
    ok(espnToState(clone(next), { index, now: NOW }).state.keeperHistory === undefined, 'espn: renewed, nothing read of last season: no prices (as before)');
    const rn = espnToState(clone(next), { index, now: NOW, past: [adds, l2] }).state;
    ok(rn.keeperHistory.draftSeason === 2026 && rn.keeperHistory.players[ids[0]].amount === 40 && rn.keeperHistory.players[ids[0]].kept === 2 && rn.keeperHistory.players[ids[2]].reset === true && bothValid(rn, 'espn renewed'), 'espn: renewed: last season\'s prices, years kept and pickups');
    const early = clone(next); early.draftDetail.picks = [{ overallPickNumber: 1, roundId: 1, teamId: 1, playerId: raw.draftDetail.picks[0].playerId, keeper: true, bidAmount: 45 }];
    ok(espnToState(early, { index, now: NOW, past: [adds, l2] }).state.keeperHistory.draftSeason === 2026, 'espn: keepers entered before the draft don\'t pass for a draft');
    const zero = clone(raw); zero.draftDetail.picks[0].roundId = 0; zero.draftDetail.picks[0].overallPickNumber = 0;
    ok(espnToState(zero, { index, now: NOW }).state.keeperHistory.players[ids[0]]?.amount === 40, 'espn: an auction keeper with no round of his own keeps his price');
    // the sync asks for what it needs and no more
    const ask = async (first, bad = []) => { const seen = []; const r = await syncEspn(F.ESPN_LEAGUE, first.seasonId, { index, now: NOW, fetchFn: async url => { const y = Number(url.match(/seasons\/(\d+)/)[1]); if (!url.includes('scoringPeriodId')) seen.push(`${y}:${url.split('?')[1].replaceAll('view=', '')}`);
      return bad.includes(y) ? { ok: false, status: 404 } : { ok: true, status: 200, json: async () => (y === first.seasonId ? clone(first) : F.espnRaw({ season: y })) }; } }); return { seen: seen.slice(1), kh: r.state.keeperHistory, warnings: r.warnings }; };
    const plain = clone(raw); plain.draftDetail.picks.forEach(p => { p.keeper = false; });
    const redraft = clone(raw); redraft.settings.draftSettings.keeperCount = 0;
    const [a, b, c, d, e] = [await ask(raw), await ask(plain), await ask(redraft), await ask(next), await ask(raw, [2025])];
    ok(a.seen.join() === '2025:mDraftDetail&mRoster' && a.kh.players[ids[0]].kept === 2, 'espn sync: this season\'s keepers: last season\'s draft too', a.seen.join());
    ok(b.seen.length === 0 && b.kh.before === true && c.seen.length === 0 && c.kh === undefined, 'espn sync: no keepers this season, or no keeper league: nothing more asked', b.seen.concat(c.seen).join());
    ok(d.seen.map(x => x.slice(0, 4)).join() === '2026,2025' && d.kh.draftSeason === 2026 && d.kh.players[ids[0]].kept === 2, 'espn sync: renewed: the last two drafts', d.seen.join());
    ok(e.kh.players[ids[0]].kept === 1 && e.kh.before === false, 'espn sync: last season can\'t be read: the sync goes on, kept counts from this season and the state says so');
  }
  { // (Dec 31, the owner: "the auction keeper has been on espn but I believe will be transitioning over to sleeper as well") last season's prices brought along
    const e25 = F.espnRaw({ season: 2025 }), e26 = clone(raw); e25.draftDetail.picks[1].keeper = false; e26.teams[5].roster.entries.shift();
    const web = (miss = []) => { const seen = []; return { seen, fetchFn: async url => { const y = Number(url.match(/seasons\/(\d+)/)[1]); seen.push(y); return miss.includes(y) ? { ok: false, status: 401 } : { ok: true, status: 200, json: async () => clone(y === 2026 ? e26 : e25) }; } }; };
    const w = web(), e = await readEspnSeason('9000001', 2026, { index, fetchFn: w.fetchFn }), direct = espnToState(clone(e26), { index, now: NOW, past: [e25] }).state, h = direct.keeperHistory;
    ok(w.seen.join() === '2026,2025' && e.auction && e.season === 2026 && e.before && Object.keys(e.players).length === Object.keys(h.players).filter(x => !x.startsWith('espn:')).length && Object.entries(e.players).every(([id, p]) => JSON.stringify(p) === JSON.stringify(h.players[id])) && Object.values(e.players).some(p => p.reset), 'espn season for a moved league: the prices, years kept and drops a sync of it has', Object.keys(e.players).length);
    const cold = await readEspnSeason('9000001', 2026, { index, fetchFn: web([2025]).fetchFn }); ok(cold.before === false && Object.values(cold.players).every(p => p.kept < 2), '... the season before it unreadable: said');
    let said = ''; try { await readEspnSeason('9000001', 2026, { index, fetchFn: web([2026]).fetchFn }); } catch (x) { said = x.message; } ok(/private/.test(said), '... a private league: an error that says so', said);
    const none = clone(e26); none.draftDetail = { drafted: false, picks: [] }; said = ''; try { await readEspnSeason('1', 2026, { index, fetchFn: async () => ({ ok: true, status: 200, json: async () => clone(none) }) }); } catch (x) { said = x.message; } ok(/no 2026 draft/.test(said), '... no draft that season: an error, nothing saved', said);
    const now = { ...direct, platform: 'sleeper', season: 2027, draftType: 'auction', keeperHistory: { draftSeason: null, players: {}, before: false, moves: true } }, on = withEarlierSeason(now, e);
    ok(on.keeperHistory.draftSeason === 2026 && on.keeperHistory.players === e.players && bothValid(on, 'moved league') && now.keeperHistory.draftSeason === null, 'moved, not drafted yet: that season\'s prices are the league\'s');
    const once = Object.keys(e.players).find(id => e.players[id].kept === 1), twice = Object.keys(e.players).find(id => e.players[id].kept === 2), nope = Object.keys(e.players).find(id => e.players[id].kept === 0);
    const y27 = { ...now, keeperHistory: { draftSeason: 2027, before: false, moves: true, players: Object.fromEntries([once, twice, nope].map(id => [id, { round: 1, amount: 33, kept: 1, reset: false }])) } }, z = withEarlierSeason(y27, e).keeperHistory;
    ok(once && twice && nope && [2, 2, 1].every((k, i) => z.players[[once, twice, nope][i]].kept === k) && z.players[once].amount === 33 && z.before === true, 'drafted there since: kept in both = twice, by this season\'s price');
    ok([null, { ...e, auction: false }].every(x => withEarlierSeason(now, x) === now) && withEarlierSeason({ ...y27, keeperHistory: { ...y27.keeperHistory, draftSeason: 2028 } }, e).keeperHistory.players[once].kept === 1 && withEarlierSeason({ ...now, mode: 'redraft' }, e).keeperHistory.draftSeason === null && withEarlierSeason({ ...now, season: 2026 }, e).keeperHistory.draftSeason === null, 'nothing read, the other kind of draft, two seasons on, a redraft league, the same season: the league as it is');
  }
  ok(state.settings.scoring.rec === 1 && state.settings.scoring.bonus_rec_te === 0.5 && state.settings.scoring.pass_yd === 0.04, 'espn: scoring mapped, TE premium as bonus_rec_te 0.5');
  ok(warnings.some(w => /stat ids 80/.test(w)), 'espn: unmapped scoring rule reported');
  ok(state.draftType === 'auction' && state.mode === 'keeper' && state.settings.keeper.keepersPerTeam === 2, 'espn: auction keeper league');
  ok(state.teams[1].keepers.length === 1 && state.teams[1].keepers[0].costType === 'dollars' && state.teams[1].keepers[0].cost === 39, 'espn: keeper cost = its auction price');
  ok(state.teams[0].ir.length === 1 && state.settings.irSlots === 1 && state.settings.benchSlots === 5, 'espn: IR and bench');
  ok(state.settings.trades?.until === Date.UTC(2026, 11, 2, 17), 'espn: the trade deadline', JSON.stringify(state.settings.trades));
  ok(state.settings.starterSlots.find(s => s.slot === 'FLEX')?.eligible.join() === 'RB,WR,TE', 'espn: slot 23 is RB/WR/TE flex');
  ok(state.teams[3].name === 'Loc Nick4', 'espn: team name falls back to location + nickname');
  ok(state.teams[2].faabRemaining === 90, 'espn: FAAB remaining');
  ok(state.settings.playoffs.startWeek === 15 && state.settings.playoffs.teams === 4, 'espn: playoffs start after the regular season');
  ok(state.matchups.length === 14 * 8 && state.matchups.every(m => m.week <= 14) && state.matchups[0].starters.length === 8 && !state.matchups[0].starters.includes('1009'), 'espn: matchups through the current week, bench not counted as starters');
  ok(state.draft.slotToTeam['1'] === '1' && state.draft.lastPickSeen === 8 && state.draft.status === 'complete', 'espn: draft order and status');
  const json = JSON.stringify(state);
  ok(!F.GUIDS.some(g => json.includes(g) || json.includes(g.slice(1, -1))), 'espn: member GUIDs (same value as SWID) are never stored');
  ok(state.teams[0].ownerIds[0] === hashMemberId(F.GUIDS[0]) && hashMemberId(F.GUIDS[0]) !== hashMemberId(F.GUIDS[1]), 'espn: owners hashed, distinct');
  ok(mapEspnScoring([{ statId: 53, points: 0.5, pointsOverrides: { 6: 1 } }]).scoring.bonus_rec_te === 0.5, 'scoring map: half-PPR with TE at 1');
  // (Dec 23, audit) "every N yards" rules, first downs, and rules that pay a position differently
  {
    const near = (a, b) => Math.abs(a - b) < 1e-12;
    const m = mapEspnScoring([{ statId: 8, points: 1 }, { statId: 28, points: 1 }, { statId: 48, points: 1 }, { statId: 23, points: 0.1 }, { statId: 68, points: -1 }, { statId: 211, points: 0.5 }, { statId: 212, points: 1 }, { statId: 213, points: 1 }]);
    ok(near(m.scoring.pass_yd, 0.04) && near(m.scoring.rush_yd, 0.1) && near(m.scoring.rec_yd, 0.1) && !m.unmapped.length, 'scoring map: every 25 / 10 / 10 yards = 0.04 / 0.1 / 0.1 a yard', JSON.stringify(m));
    ok(m.scoring.rush_att === 0.1 && m.scoring.fum === -1 && m.scoring.pass_fd === 0.5 && m.scoring.rush_fd === 1 && m.scoring.rec_fd === 1, 'scoring map: rushing attempts, fumbles and first downs');
    const f = mapEspnScoring([{ statId: 4, points: 4 }, { statId: 25, points: 6 }, { statId: 43, points: 6 }, { statId: 211, points: 0.5 }, { statId: 212, points: 1 }]).scoring; ok(f.pass_td === 4.5 && f.rush_td === 7 && f.rec_td === 6 && f.pass_fd === 0.5 && f.rush_fd === 1, "scoring map: ESPN pays a first down on a touchdown too, so its points go on the touchdown (Sleeper's first downs leave touchdowns out)", JSON.stringify(f));
    ok(near(mapEspnScoring([{ statId: 24, points: 0.1 }, { statId: 32, points: 2 }]).scoring.rush_yd, 0.12), 'scoring map: a per-yard rule and an every-100 one add up');
    const o = mapEspnScoring([{ statId: 53, points: 1, pointsOverrides: { 2: 0.5, 4: 1, 6: 1.5, 16: 0 } }, { statId: 25, points: 6, pointsOverrides: { 0: 4, 16: 0 } }, { statId: 43, points: 6, pointsOverrides: { 16: 0 } }]);
    ok(o.scoring.bonus_rec_rb === -0.5 && o.scoring.bonus_rec_te === 0.5 && !('bonus_rec_wr' in o.scoring), 'scoring map: a running back\'s own catch value', JSON.stringify(o.scoring));
    ok((o.byPosition || []).join() === '25', 'scoring map: a rule that pays a position differently on anything else is reported (a D/ST override on it isn\'t)', (o.byPosition || []).join());
    const r = clone(raw); r.settings.scoringSettings.scoringItems.push({ statId: 25, points: 6, pointsOverrides: { 0: 4 } });
    ok(espnToState(r, { index, now: NOW }).warnings.some(w => /pay a position differently.*stat ids 25/.test(w)), 'espn: and the sync says so');
    ok(state.settings.starterSlots.map(s => s.slot).join() === 'QB,RB,WR,TE,FLEX,DST,K', 'espn: spots in the usual order, D/ST and K last', state.settings.starterSlots.map(s => s.slot).join());
  }
  // (Dec 23, audit) live polling with a keeper placed late: the picks before it arrive, and so does an order set since the sync
  {
    const s = clone(state); s.draft.picks = s.draft.picks.filter(p => p.pickNo === 7); s.draft.lastPickSeen = 7; s.draft.slotToTeam = {};
    const got = await pollEspnDraft(s, { index, fetchFn: async () => ({ ok: true, status: 200, json: async () => clone(raw) }) });
    ok(got.map(p => p.pickNo).join() === '1,2,3,4,5,6,8' && s.draft.picks.length === 8 && s.draft.slotToTeam['1'] === '1', 'espn poll: picks before the last placed keeper, and the draft order', got.map(p => p.pickNo).join());
    // (Jan 1 2027) a live draft reads the draft's part of the league; the whole of it only once for a pick it can't name, and a pick still to come isn't one
    const s2 = clone(state), urls = [], r2 = clone(raw); s2.draft.picks = []; r2.draftDetail.picks.push({ ...r2.draftDetail.picks[0], overallPickNumber: 9, playerId: 987654321 }, { ...r2.draftDetail.picks[0], overallPickNumber: 10, playerId: -1 });
    const light = u => { const v = clone(r2); if (!/mRoster/.test(u)) for (const t of v.teams) delete t.roster; return v; }, go = () => pollEspnDraft(s2, { index, fetchFn: async u => { urls.push(u); return { ok: true, status: 200, json: async () => light(u) }; } });
    const n1 = await go(), u1 = urls.length, n2 = await go();
    ok(!/mRoster|mMatchup/.test(urls[0]) && /mDraftDetail/.test(urls[0]) && n1.length === 8 && u1 === 2 && /mRoster/.test(urls[1]), 'espn poll: no rosters in the usual read, one full read for a pick it can\'t name', JSON.stringify([n1.length, u1]));
    ok(!n2.length && urls.length === 3, 'espn poll: and not again for the same pick', String(urls.length));
    // (Jan 2 2027) a pick undone comes off at the second read without it; the one it can't name stays counted, and made over with somebody else unknown it's looked up again
    const two = r2.draftDetail.picks.splice(7, 1)[0]; await go(); await go(); ok(s2.draft.picks.length === 8, 'espn poll: two answers without a pick keep it', String(s2.draft.picks.length)); await go(); ok(s2.draft.picks.length === 7 && !s2.draft.picks.some(p => p.pickNo === two.overallPickNumber), 'espn poll: the third takes it off', String(s2.draft.picks.length));
    r2.draftDetail.picks.splice(7, 0, two); await go(); const u3 = urls.length; r2.draftDetail.picks.find(p => p.playerId === 987654321).playerId = 987654322; await go(); ok(urls.length === u3 + 2, 'espn poll: the same count with another unknown player: the whole league is read once more', String(urls.length - u3));
    // (Neon) one man it can't name doesn't mean the whole league at every pick after him; and a pick made over with him lets go of the man who was there
    const u4 = urls.length; await go(); r2.draftDetail.picks.push({ ...r2.draftDetail.picks[0], overallPickNumber: 11, playerId: 987654323 }); await go(); r2.draftDetail.picks.pop(); for (let i = 0; i < 3; i++) await go(); const u5 = urls.length; await go(); ok(urls.length === u5 + 1 && u5 > u4, 'espn poll: a light read again once the unknown are looked up', String(urls.length - u5));
    const k3 = r2.draftDetail.picks.findIndex(p => p.overallPickNumber === 3), was3 = s2.draft.picks.find(p => p.pickNo === 3).playerId, hold = r2.draftDetail.picks[k3]; ok(s2.players[was3].ids.espn != null, 'espn poll: the fixture knows his ESPN id'); r2.draftDetail.picks[k3] = { ...hold, playerId: 987654329 }; for (let i = 0; i < 3; i++) await go(); ok(!s2.draft.picks.some(p => p.playerId === was3), 'espn poll: made over with a man nobody can name: the old one comes off');
    r2.draftDetail.picks.push({ ...hold, overallPickNumber: 12 }); await go(); ok(s2.draft.picks.filter(p => p.playerId === was3).map(p => p.pickNo).join() === '12', 'espn poll: and when he goes later he is there once', JSON.stringify(s2.draft.picks.map(p => [p.pickNo, p.playerId])));
  }
}

// ---------- credentials: the private ESPN path ----------
{
  const S2 = 'AEBzZXNzaW9uLXRlc3QtdmFsdWUtbm90LXJlYWwlMkZhYmMxMjM0NTY3ODk', SWID = F.GUIDS[0];
  const calls = [];
  const fetchFn = async (url, opts) => { calls.push({ url, opts }); return { ok: true, status: 200, json: async () => F.espnRaw() }; };
  const { state } = await syncEspn(F.ESPN_LEAGUE, 2026, { index, creds: { espn_s2: S2, swid: SWID }, workerUrl: 'https://proxy.example.workers.dev', fetchFn, now: NOW });
  ok(calls.length === 15 && calls.every(c => c.url === 'https://proxy.example.workers.dev' && c.opts.method === 'POST') && JSON.parse(calls[14].opts.body).season === 2025, 'private ESPN: the league, 13 past weeks and last season\'s draft, every request to the Worker');
  ok(calls.slice(1, 14).every((c, i) => JSON.parse(c.opts.body).scoringPeriodId === i + 1 && JSON.parse(c.opts.body).views.join() === 'mMatchupScore,mScoreboard'), 'private ESPN: past weeks asked for one scoring week each');
  const sent = JSON.parse(calls[0].opts.body);
  ok(sent.espn_s2 === S2 && sent.swid === SWID && sent.views.length === 5, 'private ESPN: cookies go only in the Worker request body');
  const store = F.memoryStorage();
  save(state, store);
  const dump = store.dump();
  ok(dump.length > 1000 && !dump.includes(S2) && !dump.includes(SWID) && !dump.includes(SWID.slice(1, -1)) && !/espn_s2|swid/i.test(dump),
    'GATE no credential in localStorage after a private ESPN sync');
  let threw = '';
  try { save({ ...state, espn_s2: 'x' }, F.memoryStorage()); } catch (e) { threw = e.message; }
  ok(/credential/.test(threw), 'save() refuses a state carrying an espn_s2 field');
  try { assertNoCredentials({ teams: [{ meta: { SWID: 'x' } }] }); threw = ''; } catch (e) { threw = e.message; }
  ok(/teams\.0\.meta\.SWID/.test(threw), 'credential check looks at nested keys');
  // public league: direct GET, no cookies anywhere
  const pub = [];
  await syncEspn(F.ESPN_LEAGUE, 2026, { index, fetchFn: async (url, opts) => { pub.push({ url, opts }); return { ok: true, status: 200, json: async () => F.espnRaw() }; } });
  const plain = o => o && Object.keys(o).every(k => k === 'cache' || k === 'signal') && o.signal instanceof AbortSignal;   // a time limit and no cache, no cookies or headers
  ok(pub.length === 15 && pub.slice(1, 14).every((c, i) => c.url.endsWith(`view=mMatchupScore&view=mScoreboard&scoringPeriodId=${i + 1}`) && plain(c.opts)) && pub[0].url.startsWith('https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl/seasons/2026/segments/0/leagues/9000001?view=mSettings') && plain(pub[0].opts), 'public ESPN: direct GET with the five views, then one GET per past week, nothing sent along');
  let e401 = '';
  try { await syncEspn(F.ESPN_LEAGUE, 2026, { index, fetchFn: async () => ({ ok: false, status: 401 }) }); } catch (e) { e401 = e.message; }
  ok(/private/.test(e401), 'public ESPN: a 401 says the league is private');
}

// ---------- persistence ----------
{
  const { state } = await syncSleeper(F.SLEEPER_LEAGUE, { fetchJson: F.stubFetchJson(F.sleeperBodies()), index, now: NOW });
  const st = F.memoryStorage(); save(state, st);
  const fresh = load(st, NOW.getTime() + 60e3), old = load(st, NOW.getTime() + 7 * 3600e3);
  ok(fresh && !fresh.stale && old && old.stale, 'load: fresh state not stale, 7-hour-old state stale');
  st.setItem(STORAGE_KEY, JSON.stringify({ ...state, schemaVersion: SCHEMA_VERSION + 1 }));
  ok(load(st, NOW.getTime()) === null, 'load: another schema version is discarded');
  { // (Dec 23, Gemini) what the Stats and Weekly tabs keep for their full pages goes with the league, and when another takes its place
    const s2 = F.memoryStorage(), copies = ['rtc_stats_page', 'rtc_report_page'], fill = () => copies.forEach(k => s2.setItem(k, '{}')), left = () => copies.filter(k => s2.getItem(k) != null).length;
    save(state, s2); fill(); save({ ...state, syncedAt: '2026-12-18T13:00:00.000Z' }, s2); ok(left() === 2, 'the same league read again: the full pages keep it');
    save({ ...state, leagueId: '42' }, s2); ok(left() === 0, 'another league synced: the full pages drop the old one', left());
    s2.setItem('rtc_draft_hand_v1', '{}'); save({ ...state, leagueId: '43' }, s2); ok(s2.getItem('rtc_draft_hand_v1') != null, 'another league synced: picks marked by hand stay (they carry their draft)');
    fill(); clear(s2); ok(s2.getItem('rtc_draft_hand_v1') === null, '"Forget this league" clears the picks marked by hand'); ok(left() === 0 && s2.getItem(STORAGE_KEY) === null, '"Forget this league" clears the full pages too', left());
  }
  st.setItem(STORAGE_KEY, '{not json'); ok(load(st) === null, 'load: unparseable storage is discarded');
}

// ---------- negative controls: each must be caught (so the gate checks above can fail) ----------
{
  const { state } = await syncSleeper(F.SLEEPER_LEAGUE, { fetchJson: F.stubFetchJson(F.sleeperBodies()), index, now: NOW });
  const muts = [
    ['bad mode', s => { s.mode = 'dynasty'; }],
    ['W-L-T string record', s => { s.teams[0].record = '8-5-0'; }],
    ['extra top-level key', s => { s.leagueName = 'x'; }],
    ['NaN points', s => { s.teams[0].pf = NaN; }],
    ['missing draft', s => { delete s.draft; }],
    ['keeper without costType', s => { delete s.teams[0].keepers[0].costType; }],
    ['bad slot position', s => { s.settings.starterSlots[0].eligible = ['IDP']; }],
    ['string season', s => { s.season = '2026'; }],
    ['negative FAAB budget', s => { s.teams[0].faabBudget = -1; }],
    ['pick number 0', s => { s.draft.picks[0].pickNo = 0; }]
  ];
  for (const [name, f] of muts) {
    const s = clone(state); f(s);
    if (name === 'NaN points') { ok(validate(s, schema).length > 0, `negative control caught: ${name}`); continue; }   // JSON can't carry NaN; built-in check only
    const mine = validate(s, schema).length > 0, ajv = !ajvCheck(s);
    ok(mine && ajv, `negative control caught by both validators: ${name}`, `built-in ${mine}, Ajv ${ajv}`);
  }
  const s = clone(state); s.teams[0].roster.push('424242'); s.draft.picks[0].playerId = '535353';
  const miss = unresolvedIds(s).map(x => x.id).sort();
  ok(miss.join() === '424242,535353', 'negative control: unresolved ids found (roster and draft pick)', miss.join());
  const s3 = clone(state); delete s3.players.ARI;
  ok(unresolvedIds(s3).some(x => x.id === 'ARI'), 'negative control: a missing defense is caught');
}

// ---------- Worker ----------
{
  const seen = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => { seen.push({ url, opts }); return new Response('{"id":1}', { status: 200 }); };
  const env = { ALLOWED_ORIGIN: 'https://calverrd.github.io' };
  const req = (body, origin = env.ALLOWED_ORIGIN, method = 'POST') => new Request('https://w.example/', { method, headers: { 'content-type': 'application/json', origin }, body: method === 'POST' ? JSON.stringify(body) : undefined });
  let r = await worker.fetch(req({ leagueId: '123', season: 2026, views: ['mSettings', 'mRoster', 'evil'], espn_s2: 'S2VAL', swid: '{G-U-I-D}' }), env);
  ok(r.status === 200 && seen.length === 1 && seen[0].url === 'https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl/seasons/2026/segments/0/leagues/123?view=mSettings&view=mRoster', 'worker: forwards to ESPN with allowed views only');
  ok(seen[0].opts.headers.cookie === 'espn_s2=S2VAL; SWID={G-U-I-D}' && r.headers.get('cache-control') === 'no-store', 'worker: cookie header, no-store');
  r = await worker.fetch(req({ leagueId: '123', season: 2026, views: ['mSettings'], espn_s2: 'a;b', swid: 'x' }), env);
  ok(r.status === 400, 'worker: cookie with ; refused (no header injection)');
  r = await worker.fetch(req({ leagueId: '../x', season: 2026, views: ['mSettings'] }), env);
  ok(r.status === 400, 'worker: non-numeric league id refused');
  r = await worker.fetch(req({ leagueId: '123', season: 2026, views: ['mSettings'] }, 'https://evil.example'), env);
  ok(r.status === 403, 'worker: other origins refused');
  r = await worker.fetch(new Request('https://w.example/', { method: 'GET' }), env);
  ok(r.status === 405, 'worker: GET refused');
  r = await worker.fetch(req({ leagueId: '123', season: 2026, views: ['mSettings'] }), {});
  ok(r.status === 403, 'worker: with ALLOWED_ORIGIN unset, everything is refused (fails closed)');
  r = await worker.fetch(req({ leagueId: '123', season: 2026, views: ['mSettings'] }, null), env);
  ok(r.status === 403, 'worker: a request with no Origin header is refused');
  r = await worker.fetch(req({ leagueId: '123', season: 2026, views: ['mMatchupScore', 'mScoreboard'], scoringPeriodId: 7 }), env);
  ok(r.status === 200 && seen.at(-1).url.endsWith('view=mMatchupScore&view=mScoreboard&scoringPeriodId=7'), 'worker: forwards one past week (scoringPeriodId)');
  for (const bad of [0, 26, '7&x=1', -1, 1.5]) { const before = seen.length; r = await worker.fetch(req({ leagueId: '123', season: 2026, views: ['mScoreboard'], scoringPeriodId: bad }), env); ok(r.status === 400 && seen.length === before, `worker: refuses scoringPeriodId ${JSON.stringify(bad)}`); }
  ok(seen.length === 2, 'worker: refused requests never reach ESPN');
  globalThis.fetch = realFetch;
  const src = fs.readFileSync(`${ROOT}/worker/espn-proxy.js`, 'utf8');
  ok(!/console\.|\.put\(|caches\./.test(src), 'worker: no logging, storage or cache calls in the source');
}

// ---------- data builder (offline, made-up inputs) ----------
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtc-build-'));
  const out = path.join(dir, 'out'), fc = path.join(dir, 'fc'); fs.mkdirSync(fc);
  const sleeper = {};
  for (let i = 0; i < 3200; i++) sleeper[String(1001 + i)] = { player_id: String(1001 + i), full_name: `Built Player ${i}`, position: ['QB', 'RB', 'WR', 'TE', 'K', 'LB'][i % 6], team: F.TEAMS[i % 32], espn_id: i % 4 ? 800000 + i : null, gsis_id: null };
  for (let i = 0; i < 1200; i++) sleeper[String(9001 + i)] = { player_id: String(9001 + i), full_name: `Extra ${i}`, position: 'WR', team: null };
  for (const t of F.TEAMS) sleeper[t] = { player_id: t, first_name: t, last_name: 'Defense', position: 'DEF', team: t };
  sleeper['20001'] = { player_id: '20001', full_name: 'Two Way Star', position: 'CB', fantasy_positions: ['WR', 'CB'], team: 'JAX', espn_id: null };   // a CB/WR
  sleeper['20002'] = { player_id: '20002', full_name: 'Rookie Kicker', position: 'K', team: 'GB', espn_id: null };      // no ESPN id anywhere but DP by name
  sleeper['20003'] = { player_id: '20003', full_name: 'Same Name', position: 'WR', team: 'NE', espn_id: null };        // two DP rows share his name: no guess
  sleeper['20004'] = { player_id: '20004', full_name: 'Pure Corner', position: 'CB', fantasy_positions: ['CB'], team: 'NE' };
  sleeper['1002'].depth_chart_order = 1; sleeper['1002'].depth_chart_position = 'RB'; sleeper['1002'].active = true; sleeper['1008'].active = true; sleeper['1008'].years_exp = 0;
  sleeper['1002'].injury_status = 'IR'; sleeper['1002'].injury_body_part = 'Knee'; sleeper['20004'].injury_status = 'Out';   // a CB's injury isn't listed
  sleeper['20005'] = { player_id: '20005', full_name: 'Old Name', position: 'WR', team: null, espn_id: null };         // retired WR...
  sleeper['20006'] = { player_id: '20006', full_name: 'Old Name', position: 'WR', team: 'MIA', espn_id: null };        // ...and a rookie with his name
  sleeper['20007'] = { player_id: '20007', full_name: 'Taken Id', position: 'WR', team: 'MIA', espn_id: null };        // DP's ESPN id belongs to player 1004
  fs.writeFileSync(path.join(dir, 'sleeper.json'), JSON.stringify(sleeper));
  fs.writeFileSync(path.join(dir, 'dp.csv'), 'sleeper_id,espn_id,gsis_id,name,position\n1001,777001,00-0000001,Built Player 0,QB\n1005,NA,00-0000005,x,QB\n');
  fs.appendFileSync(path.join(dir, 'dp.csv'), 'NA,555001,00-0000006,Rookie Kicker,PK\nNA,555002,,Same Name,WR\nNA,555003,,Same Name,WR\nNA,555004,,Old Name,WR\nNA,800003,,Taken Id,WR\n');
  const fcRows = n => Array.from({ length: n }, (_, i) => ({ player: { id: 70000 + i, name: `Built Player ${i}`, sleeperId: String(1001 + i), position: 'WR' }, value: 9000 - i, trend30Day: i % 7 - 3, maybeAdp: i < 100 ? i + 1.26 : null }));
  for (const k of ['1qb-ppr0', '1qb-ppr05', '1qb-ppr1', 'sf-ppr0', 'sf-ppr05', 'sf-ppr1']) fs.writeFileSync(path.join(fc, `fc-${k}.json`), JSON.stringify(fcRows(300)));
  for (const k of ['1qb-ppr1', 'sf-ppr1']) fs.writeFileSync(path.join(fc, `fc-dyn-${k}.json`), JSON.stringify(fcRows(260).map(r => ({ ...r, value: r.value + 500 }))));   // dynasty: two formats only
  const env = { ...process.env, SLEEPER_PLAYERS_FILE: path.join(dir, 'sleeper.json'), DP_IDS_FILE: path.join(dir, 'dp.csv'), FC_FILES_DIR: fc };
  const run = () => { try { execFileSync('python3', ['-I', `${ROOT}/scripts/build_redraft_data.py`, out], { env, stdio: 'pipe' }); return 0; } catch (e) { return e.status; } };
  ok(run() === 0, 'builder: runs on made-up inputs');
  const pj = JSON.parse(fs.readFileSync(path.join(out, 'players.json'), 'utf8'));
  const vj = JSON.parse(fs.readFileSync(path.join(out, 'values_redraft.json'), 'utf8'));
  ok(Object.values(pj.p).filter(r => r[1] === 'DST').length === 32 && pj.p.KC[1] === 'DST', 'builder: 32 team defenses keyed by team');
  ok(!Object.values(pj.p).some(r => !['QB', 'RB', 'WR', 'TE', 'K', 'DST'].includes(r[1])), 'builder: only fantasy positions (no LB)');
  ok(pj.p['1002'][3] === '800001', "builder: Sleeper's own ESPN id kept");
  ok(pj.p['1001'][3] === '777001' && pj.p['1001'][5] === '00-0000001', 'builder: DynastyProcess fills a blank ESPN id and gsis id');
  ok(pj.p['1005'][3] === null && pj.p['1005'][5] === '00-0000005', "builder: DynastyProcess 'NA' treated as blank");
  ok(pj.p['1001'][4] === 70000, 'builder: FantasyCalc id joined by Sleeper id');
  ok(pj.p['20001'] && pj.p['20001'][1] === 'WR', 'builder: a CB/WR two-way player is kept as a WR');
  ok(!pj.p['20004'], 'builder: a pure CB is still left out');
  ok(pj.p['20002'] && pj.p['20002'][3] === '555001' && pj.p['20002'][5] === '00-0000006', 'builder: rookie kicker gets his ESPN id by a unique name + position match');
  ok(pj.p['20003'] && pj.p['20003'][3] === null, 'builder: two same-name candidates: no ESPN id guessed');
  ok(pj.p['20005'][3] === null && pj.p['20006'][3] === null, 'builder: two Sleeper players share the name: neither gets the ESPN id');
  ok(pj.p['20007'][3] === null, 'builder: an ESPN id already on another Sleeper player is not given out again');
  { const e = Object.values(pj.p).map(r => r[3]).filter(Boolean); ok(new Set(e).size === e.length, 'builder: no ESPN id on two players'); }
  ok(Object.keys(vj.formats).length === 6 && vj.formats['1qb-ppr1'][0].join() === '1001,9000,-3,1.3' && vj.formats['1qb-ppr1'][150][3] === null, 'builder: 6 formats, rows [sleeperId, value, trend30, adp]');
  ok(makeIndex(pj).sleeperFromEspn('800002') === '1003', "builder output works as the adapters' index");
  { const dj = JSON.parse(fs.readFileSync(path.join(out, 'depth.json'), 'utf8'));
    ok(dj.inj['1002'].join() === 'IR,Knee,' && !dj.inj['20004'] && dj.out['1002'] === 'IR', 'builder: injury list for the Weekly Report and Stats (QB-TE only; long-term in out)');
    const rbs = Object.values(dj.teams).flat(); ok(rbs.length === 2 && rbs.find(x => x.sid === '1002').o === 1 && rbs.find(x => x.sid === '1008').o === 99 && !!dj.updatedAt, 'builder: depth.json RB depth order (active RBs; no RB slot = 99)', JSON.stringify(rbs)); }
  { const nj = JSON.parse(fs.readFileSync(path.join(out, 'sleeper-names.json'), 'utf8'));
    ok(nj.p['1008'].join() === 'Built Player 7,RB,CLE,0' && nj.p.KC && nj.p.KC[1] === 'DEF' && !nj.p['20004'], 'builder: sleeper-names.json (name, position, team, years in the league; defenses; no CBs)', JSON.stringify([nj.p['1008'], nj.p.KC])); }
  { const dc = JSON.parse(fs.readFileSync(path.join(out, 'depth-chart.json'), 'utf8')); const rows = Object.values(dc.teams).flat(); ok(rows.length === 1 && rows[0][0] === '1002' && rows[0][2] === 'RB' && rows[0][3] === 1 && rows[0][4] === 'IR' && dc.cols.join() === 'sid,n,slot,o,inj,gid', 'builder: depth chart for the column writer and Stats (active players with a depth slot)'); }
  ok(vj.dynasty && Object.keys(vj.dynasty).join() === '1qb-ppr1,sf-ppr1' && vj.dynasty['1qb-ppr1'][0].join() === '1001,9500', 'builder: dynasty values cached as [sleeperId, value] for the formats it got');
  // a broken FantasyCalc format keeps the old rows and fails the run
  fs.writeFileSync(path.join(fc, 'fc-sf-ppr1.json'), JSON.stringify(fcRows(20)));
  ok(run() === 1, 'builder: a too-small FantasyCalc list makes the run fail');
  const vj2 = JSON.parse(fs.readFileSync(path.join(out, 'values_redraft.json'), 'utf8'));
  ok(vj2.formats['sf-ppr1'] && vj2.formats['sf-ppr1'].length === 300, 'builder: ...and keeps that format\'s previous rows');
  // a cut-short Sleeper player list fails the run and leaves players.json, depth.json and depth-chart.json as they were
  // (Gemini, Dec 19: the depth files were written before the checks)
  { const keep = f => fs.readFileSync(path.join(out, f), 'utf8'); const before = ['players.json', 'depth.json', 'depth-chart.json'].map(keep);
    fs.writeFileSync(path.join(dir, 'sleeper.json'), JSON.stringify(Object.fromEntries(Object.entries(sleeper).slice(1500, 2000))));
    ok(run() === 1, 'builder: a cut-short Sleeper list makes the run fail');
    ok(['players.json', 'depth.json', 'depth-chart.json'].map(keep).every((t, i) => t === before[i]), 'builder: ...and leaves players.json and both depth files as they were'); }
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log(`\n${pass} passed, ${fails.length} failed`);
for (const f of fails) console.log('FAIL:', f);
process.exit(fails.length ? 1 : 0);
