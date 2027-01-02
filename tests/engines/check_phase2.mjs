// Phase 2 gate, offline, on made-up data: node tests/engines/check_phase2.mjs
// Keeper pick-shift math, VORP replacement baselines (FLEX / SF eligibility splits, 1.5 TE premium), the value
// table (no NaN, K/DST from league starts), lineups, and the League page math.
import { injuryTag, staleTag, siteWeeks, sleeperLines, LINES_MIN, scoreLine, replacementBaselines, buildProjections, computeVorp, fantasyWeeks, kdstRates, unprojectedKeys, totalRosterSpots, DEFAULT_SETTINGS, KDST_SHRINK_STARTS, laterRate, LATER_W, NO_TEAM } from '../../assets/js/engines/vorp.js';
import { extras, extraPoints, RATES, ODDS, EXTRA_KEYS } from '../../assets/js/engines/extras.js';
import { optimalLineup, weekLineup, exactStarts, nestedSlots, rosLineupPoints } from '../../assets/js/engines/lineup.js';
import { DEFAULT_RULES as KEEPER_LEAGUE_RULES, buildKeeperCtx, solve, keeperChange } from '../../assets/js/engines/keeper.js';
import { gapRecord, GAP_RECORD, seasonLeft, nothingCounts } from '../../assets/js/engines/trade.js';
import { FINDER, offers, bestSwap, findTrades, mustDrop, openDollars, openPicks, pickDeals, bestDeals, reallyKept, inPlaceOf } from '../../assets/js/engines/finder.js';
import { FAIR_BANDS } from '../../assets/js/engines/trade.js';
import { tradeWindow, deadlinePassed } from '../../assets/js/engines/leagueMath.js';
import { dataStatus, noteLines } from '../../assets/js/engines/freshness.js';
import { cheatSheet, CHEAT_POS, CHEAT_DEPTH } from '../../assets/js/engines/cheatsheet.js';
import { valueAdjustment, ADJ, marketFormat, buildValueTable, pointsWeight, tiers, pickRank, pickValue, nextYearPicks, keeperCost, keeperSurplus, keeperBadge, nextYearValues, valuePerDollar, dollarValue, evaluateTrade, itemValue, lineupImpact, FUTURE_DISCOUNT, KEEPER_RULE_DEFAULT } from '../../assets/js/engines/trade.js';
import { tradeOdds, TRADE_POINT, pctTxt, teamScoring, SPREAD_STAND_IN, MEAN_PULL_GAMES, standings, allPlay, playoffOdds, projectedStrength, STRENGTH, remainingSchedule, remainingSos, powerRankings, playedRows } from '../../assets/js/engines/leagueMath.js';
import { syncSleeper } from '../../assets/js/adapters/sleeper.js';
import { makeIndex } from '../../assets/js/adapters/players.js';
import * as F from '../state/fixtures.mjs';
import { rosJson, valuesJson, kdstJson, usageJson, BYE_TEAM } from './fixtures2.mjs';

let pass = 0; const fails = [];
const ok = (c, name, extra = '') => { if (c) pass++; else fails.push(`${name}${extra ? ` (${extra})` : ''}`); };
const near = (a, b, e = 1e-9) => Math.abs(a - b) <= e;
const P = (id, pos, pts) => ({ id, pos, pts });
const S = (slot, count, eligible) => ({ slot, count, eligible });

// ---------- scoring ----------
{
  const tep = { rec: 1, bonus_rec_te: 0.5, rec_yd: 0.1, rec_td: 6 };
  ok(near(scoreLine({ rec: 5, rec_yd: 50 }, 'TE', tep), 12.5), '1.5 TEP: a TE gets rec 1 + bonus_rec_te 0.5 per catch');
  ok(near(scoreLine({ rec: 5, rec_yd: 50 }, 'WR', tep), 10), '1.5 TEP: a WR gets only rec');
  ok(near(scoreLine({ two_pt: 1 }, 'QB', { pass_2pt: 2, rush_2pt: 3, rec_2pt: 4 }), 2) && near(scoreLine({ two_pt: 1 }, 'RB', { pass_2pt: 2, rush_2pt: 3, rec_2pt: 4 }), 3) && near(scoreLine({ two_pt: 1 }, 'TE', { pass_2pt: 2, rush_2pt: 3, rec_2pt: 4 }), 4), 'two-point conversions scored as passing / rushing / receiving by position');
  ok(near(scoreLine({ carries: 10, pass_att: 30 }, 'QB', { rush_att: 0.1, pass_att: 0.05 }), 2.5), 'carries score as rush_att; pass_att scores');
  ok(near(scoreLine({ targets: 9 }, 'WR', { rec: 1 }), 0), 'targets alone score nothing');
  const u = unprojectedKeys({ rec: 1, pass_fd: 0.5, bonus_rec_yd_100: 3, rush_something_new: 1, fum_rec: 2, def_td: 6, fgm: 3, pass_yd: 0.04 }, rosJson().stats);
  ok(u.join() === 'rush_something_new', 'scoring rules nothing here covers are listed (offense only)', u.join());
  {
    // first downs, long plays and yardage bonuses (extras.js, Dec 24)
    const wr1 = { rec: 6, rec_yd: 80, rec_td: 0.5 }, x = extras(wr1, 'WR'), bands = ['rec_0_4', 'rec_5_9', 'rec_10_19', 'rec_20_29', 'rec_30_39', 'rec_40p'].reduce((a, k) => a + x[k], 0);
    ok(near(x.rec_fd, 80 * RATES.rec_fd[1].WR[0] + 6 * RATES.rec_fd[1].WR[1]) && x.rec_fd > 2.5 && x.rec_fd < 4 && x.bonus_fd_wr === x.rec_fd, "80 yards on 6 catches is about 3 first downs, and a receiver's first-down bonus counts the same ones", x.rec_fd);
    ok(Math.abs(bands / 6 - 1) < 0.06, "catches by length add up to his catches", bands);
    ok(x.bonus_rec_yd_100 > 0.2 && x.bonus_rec_yd_100 < 0.35 && x.bonus_rec_yd_200 < 0.02 && extras({ ...wr1, rec_yd: 10 }, 'WR').bonus_rec_yd_100 === 0, 'the chance of 100 yards from 80 projected is about a quarter', x.bonus_rec_yd_100);
    ok(Object.values(ODDS).every(([k, least, by]) => Object.keys(by).every(pos => { const f = v => extras({ [k === 'rush_rec_yd' ? 'rush_yd' : k]: v }, pos); return [least, least * 2, least * 3].map(v => f(v)).every((o, i, a) => Object.values(o).every(n => Number.isFinite(n) && n >= 0) && (!i || Object.keys(ODDS).every(b => o[b] >= a[i - 1][b]))); })), 'more yards never means a smaller chance of a bonus');
    const qb1 = extras({ pass_yd: 250, pass_att: 34, pass_td: 1.6, pass_int: 0.8, rush_att: 4, rush_yd: 20 }, 'QB'); ok(near(qb1.bonus_fd_qb, qb1.pass_fd + qb1.rush_fd) && qb1.pass_fd > 9 && qb1.pass_fd < 11, "a quarterback's first-down bonus counts his passing ones", qb1.pass_fd);
    ok(extraPoints(wr1, 'WR', { rec: 1, rec_yd: 0.1 }) === 0 && Object.keys(extras(wr1, 'K')).length === 0 && near(scoreLine(wr1, 'WR', { rec: 1, rec_yd: 0.1 }), 14), 'a league without them scores as before');
    ok(near(scoreLine({ pass_att: 30, fum_lost: 0.5 }, 'QB', { pass_inc: -1, pass_sack: -1, fum: -1 }), -(30 * 0.352 + 30 * 0.072 + 0.5 * 2.46)) && near(scoreLine({ rush_td: 0.5 }, 'QB', { rush_td: 6, bonus_rush_td_qb: 2 }), 4) && near(scoreLine({ rush_td: 0.5 }, 'RB', { rush_td: 6, bonus_rush_td_qb: 2 }), 3), 'incompletions, sacks and fumbles from a rest-of-season line; the QB rushing TD bonus is only his');
  }
}

// ---------- trade finder (Dec 24) ----------
// the calc's record under its verdict
ok(gapRecord(0.05) === null && gapRecord(-0.03) === null && gapRecord(0.06).to === 0.3 && gapRecord(-0.3).to === 0.3 && gapRecord(0.31).to === 0.5 && gapRecord(-0.9).to === Infinity && GAP_RECORD.reduce((a, r) => a + r.trades, 0) === 1822, "the calc's record for a gap this size, either way round; none for a fair trade");
{
  // A has three backs and no receiver to speak of, B the other way round; C has nothing to offer
  const V = { a1: ['RB', 90, 20], a2: ['RB', 60, 16], a3: ['RB', 58, 15], a4: ['WR', 5, 3], b1: ['WR', 88, 19], b2: ['WR', 61, 16], b3: ['WR', 57, 15], b4: ['RB', 5, 3], c1: ['RB', 1, 1], c2: ['WR', 1, 1], kk: ['K', 50, 9] };
  const rows = Object.entries(V).map(([id, [pos, value]]) => ({ id, pos, value: value * 100, name: id })), table = { rows: rows.sort((x, y) => y.value - x.value), byId: new Map(rows.map(r => [r.id, r])), proj: { inSeason: true, weeks: [10, 11], players: Object.fromEntries(Object.entries(V).map(([id, [pos, , p]]) => [id, { pos, weekly: { 10: p, 11: p } }])) } };
  const settings = { starterSlots: [{ slot: 'RB', count: 2, eligible: ['RB'] }, { slot: 'WR', count: 2, eligible: ['WR'] }] }, t = (id, r) => ({ teamId: id, roster: r, ir: [] }), A = t('A', ['a1', 'a2', 'a3', 'a4', 'kk']), B = t('B', ['b1', 'b2', 'b3', 'b4']), C = t('C', ['c1', 'c2']), ctx = { table, settings };
  const x = bestSwap(A, B, ctx), sum2 = (r, pos) => r.filter(i => V[i][0] === pos).map(i => V[i][2]).sort((p, q) => q - p).slice(0, 2).reduce((p, q) => p + q, 0), tot = r => sum2(r, 'RB') + sum2(r, 'WR'), after = (r, out, into) => [...r.filter(i => !out.includes(i)), ...into];
  ok(offers(A, table).join() === 'a1,a2,a3,a4', 'trade finder: skill players only, best first', offers(A, table).join());
  ok(x && Math.abs(x.gap) <= FINDER.gap && near(x.mine, tot(after(A.roster, x.give, x.get)) - tot(A.roster)) && near(x.theirs, tot(after(B.roster, x.get, x.give)) - tot(B.roster)) && x.mine > 0 && x.theirs >= FINDER.theirs, 'a fair swap that lifts both lineups, with the gains it says', JSON.stringify(x));
  ok(x.give.length === 1 && x.get.length === 1 && x.give[0][0] === 'a' && x.get[0][0] === 'b', 'a back for a receiver', JSON.stringify(x));
  ok(bestSwap(A, C, ctx) === null && findTrades(A, [A, B, C], ctx).length === 1, 'nothing fair with a team that has nothing: left off the list');
  const on = spots => () => ({ week: 10, started: () => false, spots }); ok(bestSwap(A, B, ctx, on(null)) === null && bestSwap(A, B, { ...ctx, table: { ...table, proj: { ...table.proj, weeks: [] } } }) === null, "a week on with lineups that haven't been read, or no weeks left: no swap");
  // the trade deadline: open through the deadline week, shut after; ESPN's is a time; not said = null, so the page can say it doesn't know
  const st = (trades, currentWeek = 13) => ({ currentWeek, settings: { trades } }), noon = Date.UTC(2026, 11, 2, 17);
  ok(tradeWindow(st({ off: false, lastWeek: 13 })).open && !tradeWindow(st({ off: false, lastWeek: 13 }, 14)).open && tradeWindow(st({ off: false, lastWeek: null }, 17)).open && !tradeWindow(st({ off: true, lastWeek: null }, 3)).open, 'trades close after the deadline week, never without a deadline, always when turned off');
  ok(tradeWindow(st({ off: false, until: noon }), noon - 1).open && !tradeWindow(st({ off: false, until: noon }), noon + 1).open && tradeWindow(st(null)) === null && tradeWindow({ settings: {} }) === null && tradeWindow(null) === null, "ESPN's deadline is a time; a league that doesn't say gives null");
  const full = { ...settings, benchSlots: 1 }; ok(mustDrop({ roster: A.roster }, full, 1, 2) && !mustDrop({ roster: A.roster }, full, 1, 1) && !mustDrop({ roster: A.roster }, { ...full, benchSlots: 2 }, 1, 2) && !mustDrop({ roster: A.roster }, full, 2, 1), 'two for one: a full roster has to drop somebody, one with room does not');
}

// ---------- replacement baselines ----------
{
  // 2 teams, QB RB RB WR WR TE FLEX(RB/WR/TE)
  const slots = [S('QB', 1, ['QB']), S('RB', 2, ['RB']), S('WR', 2, ['WR']), S('TE', 1, ['TE']), S('FLEX', 1, ['RB', 'WR', 'TE'])];
  const pl = [P('q1', 'QB', 30), P('q2', 'QB', 25), P('q3', 'QB', 20),
    ...[20, 18, 16, 14, 12, 10].map((x, i) => P(`r${i}`, 'RB', x)), ...[19, 17, 15, 13, 11, 9].map((x, i) => P(`w${i}`, 'WR', x)),
    P('t1', 'TE', 15), P('t2', 'TE', 9), P('t3', 'TE', 8)];
  const b = replacementBaselines(pl, slots, 2);
  ok(b.baseline.QB === 20 && b.baseline.RB === 10 && b.baseline.WR === 9 && b.baseline.TE === 8, 'baselines: best player left after every start (QB 20, RB 10, WR 9, TE 8)', JSON.stringify(b.baseline));
  ok(b.split.FLEX.RB === 1 && b.split.FLEX.WR === 1 && !b.split.FLEX.TE, 'FLEX starts split to where they go: one RB (12), one WR (11), no TE (8)', JSON.stringify(b.split.FLEX));
  ok(b.demand.RB === 5 && b.demand.WR === 5 && b.demand.TE === 2 && b.demand.QB === 2, 'starter demand per position includes the FLEX share');
  ok(b.starters.size === 14 && b.starters.has('r4') && b.starters.has('w4') && !b.starters.has('t3'), 'every start filled once (2 teams x 7 slots)');

  // superflex: QB, RB, SF(QB/RB/WR/TE)
  const sf = replacementBaselines([P('q1', 'QB', 30), P('q2', 'QB', 25), P('q3', 'QB', 20), P('q4', 'QB', 15), P('r1', 'RB', 22), P('r2', 'RB', 21), P('r3', 'RB', 19)],
    [S('QB', 1, ['QB']), S('RB', 1, ['RB']), S('SF', 1, ['QB', 'RB', 'WR', 'TE'])], 2);
  ok(sf.split.SF.QB === 1 && sf.split.SF.RB === 1 && sf.baseline.QB === 15 && sf.baseline.RB === 0, 'SF starts split between QB (20) and RB (19); QB baseline 15, RB pool used up', JSON.stringify([sf.split.SF, sf.baseline]));
  const sf2 = replacementBaselines([P('q1', 'QB', 30), P('q2', 'QB', 29), P('q3', 'QB', 28), P('q4', 'QB', 27), P('q5', 'QB', 10), P('r1', 'RB', 22), P('r2', 'RB', 21), P('r3', 'RB', 5)],
    [S('QB', 1, ['QB']), S('RB', 1, ['RB']), S('SF', 1, ['QB', 'RB', 'WR', 'TE'])], 2);
  ok(sf2.split.SF.QB === 2 && sf2.baseline.QB === 10, 'deep QBs: both SF starts go to QBs, so the QB baseline drops to the 5th QB');

  // eligibility comes from the array, never the slot name
  const odd = replacementBaselines([P('w1', 'WR', 10), P('w2', 'WR', 8), P('t1', 'TE', 9), P('t2', 'TE', 3), P('r1', 'RB', 50)], [S('WR', 1, ['WR']), S('TE', 1, ['TE']), S('ANYTHING', 1, ['WR', 'TE'])], 1);
  ok(odd.split.ANYTHING.WR === 1 && odd.baseline.WR === 0 && odd.baseline.TE === 3 && odd.baseline.RB === 50, 'a slot with an unusual name works from its eligible list; a position no slot starts has no one above replacement');
  const wt = replacementBaselines([P('w1', 'WR', 10), P('w2', 'WR', 4), P('t1', 'TE', 9), P('t2', 'TE', 6), P('r1', 'RB', 20), P('r2', 'RB', 19)], [S('RB', 1, ['RB']), S('WR', 1, ['WR']), S('TE', 1, ['TE']), S('WR_TE_FLEX', 1, ['WR', 'TE'])], 1);
  ok(wt.split.WR_TE_FLEX.TE === 1 && wt.baseline.RB === 19, 'WR_TE_FLEX never takes a RB, even a better one');
}

// ---------- the fixture league, end to end ----------
const index = makeIndex(F.playersJson());
const names = id => index.player(id);
const { state } = await syncSleeper(F.SLEEPER_LEAGUE, { fetchJson: F.stubFetchJson(F.sleeperBodies()), index, now: new Date('2026-12-18T12:00:00Z') });
const ros = rosJson(), values = valuesJson();
const settings = state.settings;
{
  ok(state.settings.scoring.bonus_rec_te === 0.5, 'fixture league has 1.5 TEP');
  const proj = buildProjections({ ros, settings, state });
  ok(proj.weeks.join() === '15,16,17', 'fantasy weeks left: 15-17 (6-team playoffs from week 15)', proj.weeks.join());
  const te = Object.values(proj.players).find(p => p.pos === 'TE'), teLine = Object.fromEntries(ros.stats.map((s, i) => [s, ros.players[te.id].pg[i]]));
  ok(near(te.perGame, scoreLine(teLine, 'TE', settings.scoring)) && near(te.perGame - scoreLine(teLine, 'TE', { ...settings.scoring, bonus_rec_te: 0 }), 0.5 * teLine.rec, 1e-9), "a TE's projection includes 0.5 per catch from bonus_rec_te");
  const bye = Object.values(proj.players).find(p => p.nflTeam === BYE_TEAM && p.source === 'ros');
  ok(bye.weekly[16] === 0 && bye.weekly[15] > 0 && near(bye.ros, bye.weekly[15] + bye.weekly[17]), 'a bye week projects 0; ROS is the sum of the weeks');
  ok(Object.values(proj.players).every(p => Number.isFinite(p.ros) && Number.isFinite(p.ppg)), 'every projection is a finite number');

  const v = computeVorp(proj, settings);
  const positive = Object.values(v.vorp).filter(x => x > 0).length;
  ok(positive <= settings.numTeams * totalRosterSpots(settings), `positive VORP count (${positive}) <= numTeams x roster spots (${settings.numTeams * totalRosterSpots(settings)})`);
  ok(positive <= v.starters.size, 'only players who win a start are above replacement');
  ok((v.split.SF?.QB || 0) + (v.split.SF?.RB || 0) + (v.split.SF?.WR || 0) + (v.split.SF?.TE || 0) === settings.numTeams, 'every SF start (10) is given to an eligible position', JSON.stringify(v.split.SF));
  ok(Object.values(v.vorp).every(Number.isFinite), 'no NaN VORP');

  // K/DST from league starts
  const kd = kdstRates(state);
  const anyK = Object.entries(kd).find(([id]) => state.players[id]?.pos === 'K');
  ok(Object.keys(kd).length > 0 && Object.values(kd).every(r => Number.isFinite(r.perGame)), 'K/DST rates from the league\'s played weeks');
  ok(!anyK || anyK[1].starts > 0, 'K rate counts its starts');
  ok(KDST_SHRINK_STARTS === 3, 'K/DST shrink constant documented in vorp.js');
  ok(v.baseline.K >= proj.kdstReplacement.K - 1e-9 && proj.kdstReplacement.K > 0, 'K replacement level is at least the league\'s average start over the weeks left (streamed position)');
  const kv = Object.entries(v.vorp).filter(([id]) => state.players[id]?.pos === 'K').map(([, x]) => x);
  ok(kv.every(x => x < 5), 'kickers who score like an average start have about zero VORP (made-up league: every start scores 10)', kv.slice(0, 3).join());

  // (Dec 23, audit) a league with no playoffs plays through Week 18: no playoff weeks, no odds, and every week projected
  {
    const none = { ...settings, playoffs: { teams: 0, startWeek: 0, byes: 0, weeks: 0 } }, f = fantasyWeeks(none), st0 = { ...state, settings: none };
    ok(f.regEnd === 18 && f.end === 18 && f.playoffStart > 18, 'no playoffs: the regular season is weeks 1-18', JSON.stringify(f));
    ok(buildProjections({ ros, settings: none, state: st0 }).weeks.join() === '15,16,17,18', 'no playoffs: Week 18 is projected');
    const o = playoffOdds(st0, { sims: 50 }); ok(o.status === 'no_playoffs' && !o.final && Object.values(o.odds).every(x => x.playoff === null && x.bye === null), 'no playoffs: no odds and no byes', o.status);
    ok(powerRankings(st0, buildProjections({ ros, settings: none, state: st0 })).playoffWeeks.length === 0, 'no playoffs: no playoff-weeks matrix');
  }
  // fantasy weeks
  ok(fantasyWeeks({ playoffs: { teams: 6, startWeek: 15 } }).end === 17 && fantasyWeeks({ playoffs: { teams: 4, startWeek: 15 } }).end === 16 && fantasyWeeks({ playoffs: { teams: 0, startWeek: 15 } }).end === 14 && fantasyWeeks({ playoffs: { teams: 12, startWeek: 15 } }).end === 18, 'fantasy season end from bracket size (6->17, 4->16, none->14, 12->18 capped)');
}

// ---------- lineups ----------
{
  const pts = m => id => (m[id] ? { pos: m[id][0], value: m[id][1] } : null);
  const m = { r: ['RB', 20], w: ['WR', 10] };
  const L = optimalLineup(['r', 'w'], pts(m), [S('FLEX', 1, ['RB', 'WR']), S('RB', 1, ['RB'])]);
  ok(L.total === 30 && L.lineup[0].slot === 'FLEX' && L.lineup[0].id === 'w', 'narrow slots fill first: RB slot takes the RB, FLEX the WR (30, not 20)');
  const E = optimalLineup(['r'], pts(m), [S('RB', 1, ['RB']), S('WR', 1, ['WR'])]);
  ok(E.total === 20 && E.lineup.find(x => x.slot === 'WR').id === null, 'an empty slot scores 0');
  // (Dec 23, audit) two flexes that only overlap (RB/WR beside WR/TE): narrowest first gave 20 here, the WR in one and the TE in the other
  const wr = S('RB_WR_FLEX', 1, ['RB', 'WR']), wt = S('WR_TE_FLEX', 1, ['WR', 'TE']), m2 = { w: ['WR', 15], r: ['RB', 14], t: ['TE', 5] };
  const O = optimalLineup(['w', 'r', 't'], pts(m2), [wr, wt]);
  ok(O.total === 29 && O.lineup.find(x => x.slot === 'RB_WR_FLEX').id === 'r' && O.lineup.find(x => x.slot === 'WR_TE_FLEX').id === 'w' && O.bench.join() === 't', 'overlapping flexes: the best pair starts (RB 14 + WR 15), the TE sits', JSON.stringify(O));
  ok(!nestedSlots([wr, wt]) && nestedSlots([S('QB', 1, ['QB']), S('RB', 2, ['RB']), S('FLEX', 1, ['RB', 'WR', 'TE']), S('SF', 1, ['QB', 'RB', 'WR', 'TE'])]), 'which sets of slots nest');
  ok(weekLineup(['w', 'r', 't'], pts(m2), [wr, wt], [{ slot: 'RB_WR_FLEX', playerId: null, points: null }, { slot: 'WR_TE_FLEX', playerId: null, points: null }], () => false).total === 29, 'and in a week under way');
  { // every assignment tried by hand on 400 made-up rosters, with nested and overlapping slots
    let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }, POSN = ['QB', 'RB', 'WR', 'TE'], sets = [[S('RB', 1, ['RB']), S('WR', 1, ['WR']), wr, wt], [wr, wt, S('FLEX', 1, ['RB', 'WR', 'TE'])], [S('QB', 1, ['QB']), wr, wt, S('SF', 1, POSN)], [S('RB', 1, ['RB']), S('WR', 1, ['WR']), S('FLEX', 2, ['RB', 'WR', 'TE'])]];
    let off = 0, dup = 0, wrong = 0;
    for (let k = 0; k < 400; k++) {
      const slots = sets[k % 4], one = slots.flatMap(s => Array(s.count).fill(s)), ros1 = Array.from({ length: 7 }, (_, i) => [`p${i}`, [POSN[Math.floor(rnd() * 4)], Math.round(rnd() * 250) / 10]]), mm = Object.fromEntries(ros1);
      const best = (i, used) => (i === one.length ? 0 : Math.max(best(i + 1, used), ...ros1.filter(([id, [p]]) => !used.includes(id) && one[i].eligible.includes(p)).map(([id, [, v]]) => v + best(i + 1, [...used, id]))));
      const L2 = optimalLineup(ros1.map(x => x[0]), pts(mm), slots), on = L2.lineup.filter(x => x.id);
      if (!near(L2.total, best(0, []), 1e-6)) off++; if (new Set(on.map(x => x.id)).size !== on.length || L2.bench.length + on.length !== 7) dup++;
      if (on.some(x => !slots.find(s => s.slot === x.slot).eligible.includes(mm[x.id][0]))) wrong++;
    }
    ok(!off && !dup && !wrong, 'best lineup = every assignment tried by hand, 400 rosters, nested and overlapping slots', `${off} short, ${dup} counted twice, ${wrong} in a spot he can't play`);
  }
  { // the same rule for the league's starts (replacement level)
    const pl = [P('w1', 'WR', 15), P('w2', 'WR', 3), P('r1', 'RB', 14), P('r2', 'RB', 2), P('t1', 'TE', 5), P('t2', 'TE', 1)], b2 = replacementBaselines(pl, [wr, wt], 1);
    ok([...b2.starters].sort().join() === 'r1,w1' && b2.baseline.TE === 5 && b2.baseline.WR === 3 && b2.baseline.RB === 2 && b2.split.RB_WR_FLEX.RB === 1 && b2.split.WR_TE_FLEX.WR === 1, 'overlapping flexes: replacement level counts the best starters too', JSON.stringify([b2.baseline, b2.split]));
    ok(exactStarts(pl, [{ ...wr, count: 9 }, { ...wt, count: 9 }]).filter(x => x.p).length === 6, 'more spots than players: everybody starts once');
  }
  const proj = buildProjections({ ros, settings, state });
  const t = rosLineupPoints(state.teams[0].roster, proj, settings.starterSlots);
  ok(Object.keys(t.byWeek).join() === '15,16,17' && Number.isFinite(t.total) && t.total > 0, 'ROS lineup points per remaining week');
}

// ---------- value table ----------
const table = buildValueTable({ ros, values, names, settings, state });
{
  ok(marketFormat(settings) === 'sf-ppr1', 'fixture league (SF, PPR) uses the sf-ppr1 market values');
  ok(marketFormat(DEFAULT_SETTINGS) === '1qb-ppr1' && marketFormat({ ...DEFAULT_SETTINGS, scoring: { rec: 0.5 } }) === '1qb-ppr05' && marketFormat({ ...DEFAULT_SETTINGS, scoring: {} }) === '1qb-ppr0', 'format: 1QB, PPR 1 / 0.5 / 0');
  ok(marketFormat({ ...DEFAULT_SETTINGS, starterSlots: [S('QB', 2, ['QB'])] }) === 'sf-ppr1', 'two QB slots count as superflex');
  ok(table.rows.length > 0 && table.rows.every(r => Number.isFinite(r.value) && r.value >= 0), 'every value is a finite number, never below 0');
  const kd = table.rows.filter(r => r.pos === 'K' || r.pos === 'DST');
  ok(kd.length > 0 && kd.every(r => r.market === null && r.source === 'starts' && Number.isFinite(r.value)), 'K/DST: no market value, valued from VORP alone (league starts)');
  // (owner, Dec 19) their market part counts as 0: value = points weight x scaled points, so they fade like everyone
  { const tk = buildValueTable({ ros, values, names, settings, state, kdst: kdstJson() }), kk = tk.rows.filter(r => r.pos === 'K' || r.pos === 'DST');
    ok(kk.some(r => r.scaledVorp > 0) && kk.every(r => near(r.value, Math.round(tk.pointsWeight * r.scaledVorp * 10) / 10, 0.051)), 'K/DST: value = points weight x scaled points (market counted as 0)', kk.map(r => Math.round(r.scaledVorp)).slice(0, 6).join()); }
  const both = table.rows.find(r => r.market != null && r.scaledVorp != null);
  const wP = table.pointsWeight, left = table.proj.weeks.length, last = fantasyWeeks(settings).end;
  ok(near(wP, 0.5 * left / last, 1e-9) && both && near(both.value, Math.round(((1 - wP) * both.market + wP * both.scaledVorp) * 10) / 10, 0.051), `blend: points weight 0.5 x weeks left / last week (${left}/${last}), the rest market`);
  // (owner, Dec 19) the points part fades as the season ends: full 0.5 with the whole season left, 0 with none
  ok(pointsWeight(17, 17) === 0.5 && near(pointsWeight(2, 17), 1 / 17, 1e-12) && pointsWeight(0, 17) === 0 && pointsWeight(5, 0) === 0.5, 'points weight: 0.5 at the start, 0.5 x 2/17 at Week 15, 0 at the end');
  // next season's value (keeper surplus, next year's picks): the Keepers tab's blend of redraft and dynasty
  { const fmt = table.format, dyn = new Map((values.dynasty?.[fmt] || []).map(r => [String(r[0]), r[1]])), [id, m] = [...table.market].find(([i]) => dyn.has(i)) || [];
    ok(id && near(table.nextYear.get(id), 0.6 * m.value + 0.4 * dyn.get(id), 1e-9), 'next-year value = 0.6 redraft + 0.4 dynasty (the Keepers tab\'s)');
    ok(nextYearValues(table)[0] === Math.max(...table.nextYear.values()), "next year's picks priced from next-year values");
    const st0 = { ...state, keeperHistory: undefined }, nyv = nextYearValues(table);
    const sur = i => keeperSurplus({ id: i, table, state: st0, settings, vals: nyv, vpd: 1, rule: KEEPER_RULE_DEFAULT, discount: 0 });
    const kid = [...table.market.keys()].find(i => dyn.has(i) && Math.abs(dyn.get(i) - table.market.get(i).value) > 100 && sur(i).keepable && table.nextYear.get(i) - sur(i).costValue > 50);
    ok(kid && near(sur(kid).value, table.nextYear.get(kid) - sur(kid).costValue, 1e-6), 'keeper surplus = next-year value (the blend) minus his keeper cost', kid); }
  // Gemini, Dec 19: dynasty-only players, a values file with no dynasty block, a QB-TE with no redraft value
  { const fmt = table.format, mk = values.formats[fmt], dynRows = values.dynasty?.[fmt] || [];
    const proj = table.proj.players, skillIds = mk.map(r => String(r[0])).filter(i => proj[i] && ['QB', 'RB', 'WR', 'TE'].includes(proj[i].pos));
    const outId = '1005', dropId = skillIds[3];   // made-up: one player off both lists now (out), one off the redraft list only
    const v2 = { ...values, formats: { ...values.formats, [fmt]: mk.filter(r => ![outId, dropId].includes(String(r[0]))) },
      dynasty: { ...values.dynasty, [fmt]: [...dynRows.filter(r => ![outId, dropId].includes(String(r[0]))), [outId, 7000], [dropId, 6000]] } };
    const rosNo = { ...ros, players: Object.fromEntries(Object.entries(ros.players).filter(([i]) => i !== outId)) };
    const t2 = buildValueTable({ ros: rosNo, values: v2, names, settings, state });
    ok(t2.nextYear.get(outId) === 7000 && t2.byId.has(outId) && t2.byId.get(outId).value === 0, 'dynasty-only, no projection (out now): in the table (tradeable), 0 this season, his dynasty value next season');
    const dr = t2.byId.get(dropId);
    ok(dr && dr.market === null && near(dr.value, Math.round(((1 - t2.pointsWeight) * 6000 + t2.pointsWeight * dr.scaledVorp) * 10) / 10, 0.051), 'a QB-TE off the redraft list: his dynasty value stands in for the market, points part faded');
    const t3 = buildValueTable({ ros, values: { ...values, dynasty: undefined }, names, settings, state });
    const [mid, mm] = [...t3.market][0];
    ok(t3.nextYear.get(mid) === mm.value, 'no dynasty values at all: next season = the redraft value'); }
  ok(table.rows.every((r, i) => i === 0 || table.rows[i - 1].value >= r.value) && table.rows[0].rank === 1, 'sorted best first with ranks');
  const qb = table.rows.filter(r => r.pos === 'QB');
  ok(qb[0].posRank === 1 && qb[1].posRank === 2, 'position ranks');
  ok(table.rows.some(r => r.owner) && table.rows.some(r => !r.owner), 'owners from the synced rosters; free agents have none');
  const t = tiers(table.rows);
  ok(t[0] === 1 && t.slice(0, 200).every((x, i) => i === 0 || x >= t[i - 1]) && t[200] === null, 'tiers only go up, top 200 only');
  const noLeague = buildValueTable({ ros, values, names, settings: DEFAULT_SETTINGS });
  ok(noLeague.rows.length > 0 && noLeague.rows.every(r => Number.isFinite(r.value)) && !noLeague.rows.some(r => r.pos === 'K'), 'no league synced: default settings, no K/DST');
  const noMarket = buildValueTable({ ros, values: null, names, settings, state });
  ok(noMarket.rows.length > 0 && noMarket.rows.every(r => Number.isFinite(r.value)) && Math.round(noMarket.rows[0].value) === 10000, 'no market data: VORP alone, best player at 10,000');
  const offseason = buildValueTable({ ros: rosJson({ season: 2025 }), values, names, settings, state });
  ok(offseason.rows.every(r => Number.isFinite(r.value)) && offseason.rows.filter(r => r.source === 'ros').length === 0, 'projections from another season are not used');
}

// ---------- keeper pick shift, picks, dollars ----------
{
  ok(pickRank(1, 1, 12, 0) === 1 && pickRank(2, 12, 12, 0) === 24, 'pick rank with no keepers: 1.01 -> 1, 2.12 -> 24');
  ok(pickRank(1, 1, 12, 2) === 25 && pickRank(3, 4, 10, 1) === 34, 'keepers shift every pick down by numTeams x keepersPerTeam (12 x 2: 1.01 -> 25; 10 x 1: 3.04 -> 34)');
  const vals = Array.from({ length: 300 }, (_, i) => 1000 - i);   // rank r is worth 1001 - r
  ok(near(pickValue({ round: 1, slot: 1, numTeams: 12, keepersPerTeam: 2, vals, discount: 0 }), 976), '1.01 with 24 keepers is worth the 25th player');
  ok(near(pickValue({ round: 1, slot: 1, numTeams: 12, keepersPerTeam: 2, vals, discount: 0.2 }), 976 * 0.8), 'future discount 20% applied');
  ok(near(pickValue({ round: 2, slot: 6.5, numTeams: 12, keepersPerTeam: 0, vals, discount: 0 }), (1001 - 18 + 1001 - 19) / 2), 'a mid-round slot (6.5) interpolates between picks');
  ok(pickValue({ round: 40, slot: 1, numTeams: 12, keepersPerTeam: 0, vals, discount: 0 }) === 0, 'a pick past the market list is worth 0, not NaN');
  ok(FUTURE_DISCOUNT.min === 0.15 && FUTURE_DISCOUNT.max === 0.25 && FUTURE_DISCOUNT.default === 0.2, 'discount range 15-25%, default 20%');
  const own = nextYearPicks(state, 15);
  const traded = own.find(p => p.round === 2 && p.originalTeamId === '3');
  ok(own.length === 150 && traded.ownerTeamId === '5' && own.filter(p => p.ownerTeamId === '5').length === 16 && own.filter(p => p.ownerTeamId === '3').length === 14, "next year's picks: the traded 2027 2nd belongs to team 5");
  const first = state.draft.picks.find(p => p.round === 1);
  // the league rules from the Keepers tab (owner's leagues, Dec 19): a 1st-round draftee can't be kept (one round earlier
  // would be round 0); kept in the same round he can
  ok(keeperCost({ id: first.playerId, state }).keepable === false && keeperCost({ id: first.playerId, state, rule: { roundOffset: 0 } }).cost === 1 && keeperCost({ id: first.playerId, state, rule: { roundOffset: 0 } }).keepable, 'a 1st-round draftee can\'t be kept (round 0); same-round rule: a 1st');
  const r2 = state.draft.picks.find(p => p.round === 2);
  const noHist = { ...state, keeperHistory: undefined };   // the round math alone (the fixture league's history can reset or retire a player)
  ok(keeperCost({ id: r2.playerId, state: noHist }).cost === 1 && keeperCost({ id: r2.playerId, state: noHist, rule: { roundOffset: 0 } }).cost === 2, 'keeper cost: drafted round + offset (default -1, the spec\'s example)');
  ok(keeperCost({ id: 'nobody', state }).cost === 9 && keeperCost({ id: 'nobody', state }).drafted === false, 'an undrafted (waiver) player costs a 9th');
  const late = state.draft.picks.find(p => p.round >= 12);
  ok(!late || keeperCost({ id: late.playerId, state }).cost === 9, 'a late-round draftee costs no later than a 9th');
  ok(keeperSurplus({ id: first.playerId, table, state, settings, vals: nextYearValues(table), vpd: 1, rule: KEEPER_RULE_DEFAULT }).value === 0, 'no keeper surplus for a player who can\'t be kept');
  const auc = { season: 2026, draft: { status: 'complete', picks: [{ playerId: 'x', round: 1, amount: 30 }] }, settings: { auction: { minBid: 1 } } };
  auc.players = { y: { pos: 'WR' }, z: { pos: 'RB' } };
  ok(keeperCost({ id: 'x', state: auc, auction: true }).cost === 35 && keeperCost({ id: 'y', state: auc, auction: true }).cost === 15 && keeperCost({ id: 'z', state: auc, auction: true }).cost === 20, 'auction keeper cost: price + $5; a waiver add $15, an RB $20 (owner\'s league)');
  // (owner, Dec 31) the league's minimum holds for a cheap draftee too, and the calc and the Keepers tab say the same price for everybody
  const cheap = { season: 2026, draft: { status: 'complete', picks: ['a', 'b', 'c', 'd'].map((id, i) => ({ playerId: id, round: 9, amount: [3, 3, 11, 11][i] })) }, settings: auc.settings, players: { a: { pos: 'WR' }, b: { pos: 'RB' }, c: { pos: 'TE' }, d: { pos: 'RB' } } };
  const costs = ['a', 'b', 'c', 'd'].map(id => keeperCost({ id, state: cheap, auction: true }).cost);
  ok(costs.join() === '15,20,16,20', 'auction: a $3 receiver costs $15 and a $3 back $20; at $11 a tight end $16, a back $20', costs.join());
  const hist = { ...auc, keeperHistory: { players: { x: { round: 1, amount: 30, kept: 2, reset: false } } } };
  ok(keeperCost({ id: 'x', state: hist, auction: true }).keepable === false, 'a player already kept twice can\'t be kept again');
  // Gemini, Dec 19: a dropped and re-added player is priced and reported as a waiver add; the Keepers tab's saved rules
  // reach the Trade Calc; the badge says when a player can't be kept
  const reset = { ...auc, keeperHistory: { players: { x: { round: 3, amount: 30, kept: 0, reset: true } } } };
  ok(keeperCost({ id: 'x', state: reset, auction: true }).drafted === false && keeperCost({ id: 'x', state: reset, auction: true }).cost === 15, 'dropped and re-added: a waiver add ($15), drafted false');
  ok(keeperCost({ id: 'y', state: auc, auction: true, rules: { ...KEEPER_LEAGUE_RULES, waiverDollars: 10 } }).cost === 10, "the league's own waiver price is used when given");
  ok(keeperSurplus({ id: 'y', table, state: { ...auc, draftType: 'auction' }, settings, vals: [1], vpd: 1, rule: KEEPER_RULE_DEFAULT, rules: { ...KEEPER_LEAGUE_RULES, waiverDollars: 10 } }).cost === 10, 'keeperSurplus passes the league rules on');
  ok(keeperBadge({ keepable: false, value: 0, costType: 'round', cost: 1 }) === "keeper: can't be kept" && /costs Rd 9/.test(keeperBadge({ keepable: true, value: 5, costType: 'round', cost: 9 })), 'badge: "can\'t be kept" for an unkeepable player');
  ok(KEEPER_RULE_DEFAULT.roundOffset === -1 && KEEPER_RULE_DEFAULT.dollarIncrease === 5, 'keeper rule defaults documented');
  // (Dec 23, audit) with the Keepers tab's plan: picks and keeper costs at that tab's prices, one answer for both pages
  {
    const c = buildKeeperCtx({ state, values, format: table.format, names }), plan = { ctx: c, curve: solve(c).curve }, nvs = nextYearValues(table);
    const cx = { table, settings, state, discount: 0.2, keeper: true, vals: nvs, vpd: 1, rule: KEEPER_RULE_DEFAULT, plan };
    ok([1, 2, 5, 9].every(r => near(itemValue({ kind: 'pick', round: r, originalTeamId: '1' }, cx), 0.8 * plan.curve.roundAvg[r], 1e-9)), 'a next-year pick = the Keepers tab\'s average for that round, discounted');
    const id = state.draft.picks.find(p => p.round === 2).playerId, noH = { ...state, keeperHistory: undefined }, a = keeperSurplus({ id, table, state: noH, settings, vals: nvs, vpd: 1, rule: KEEPER_RULE_DEFAULT, discount: 0, plan });
    ok(a.cost === 1 && near(a.costValue, plan.curve.roundAvg[1], 1e-9), 'what a keeper costs = his round\'s price on the Keepers tab', JSON.stringify(a));
    // the shift is only right when the best players are the ones kept: with 3 keepers a team who are all late-round bargains the 1st still buys a star
    ok(plan.curve.roundAvg[1] > pickValue({ round: 1, slot: 5.5, numTeams: 10, keepersPerTeam: 1, vals: nvs, discount: 0 }), 'a 1st is worth more than the flat shift says when the top players go back in the pool', `${plan.curve.roundAvg[1].toFixed(0)}`);
    ok(near(itemValue({ kind: 'pick', round: 1 }, { ...cx, plan: null }), pickValue({ round: 1, slot: 5.5, numTeams: 10, keepersPerTeam: 1, vals: nvs, discount: 0.2 }), 1e-9), 'no plan (no league synced): the flat shift, as before');
  }
  // (Dec 23, audit) a league renewed for next season plans its own draft, not the one after
  {
    const own = { ...state, season: 2027, currentWeek: 0, draft: { ...state.draft, status: 'pre_draft', picks: [] } }, pk = nextYearPicks(own, 3);
    ok(pk[0].season === 2027 && pk.find(p => p.round === 2 && p.originalTeamId === '3').ownerTeamId === '5', 'renewed league: this season\'s picks, with the ones traded for it', JSON.stringify(pk[0]));
    ok(nextYearPicks(state, 3)[0].season === 2027 && nextYearPicks({ ...own, currentWeek: 6 }, 3)[0].season === 2028, 'draft done, or never held on the platform by mid-season: next season\'s');
  }
  const nv = nextYearValues(table), vpd = valuePerDollar({ vals: nv, settings, state });
  ok(Number.isFinite(vpd) && vpd > 0 && near(dollarValue({ dollars: 10, vpd, discount: 0.2 }), 10 * vpd * 0.8), 'auction dollars: value per dollar x amount, discounted');
  const surplus = table.rows.slice(0, 40).map(r => keeperSurplus({ id: r.id, table, state, settings, vals: nv, vpd, rule: KEEPER_RULE_DEFAULT }));
  ok(surplus.every(s => Number.isFinite(s.value) && s.value >= 0) && surplus.some(s => s.value > 0), 'keeper surplus: finite, never below 0, some positive');
}

// ---------- keeper leagues in season: what's left of the season, and players for next season's picks (Dec 31, 2026) ----------
{
  const nv = nextYearValues(table), c = buildKeeperCtx({ state, values, format: table.format, names }), r = solve(c), plan = { ctx: { ...c, vpd: r.vpd, factor: r.factor }, curve: r.curve, effRound: r.effRound, keeperTeam: r.keeperTeam }, share = seasonLeft(table, settings), end = fantasyWeeks(settings).end;
  const all = Array.from({ length: end }, (_, i) => i + 1), at = weeks => seasonLeft({ proj: { weeks } }, settings); ok(near(share, table.proj.weeks.length / end) && share > 0 && share < 1 && at(all) === 1 && at([]) === 0 && at([...all, 18, 19]) === 1, 'the share of the season left: whole before it, nothing after it', share);
  const cx = { table, settings, state, season: 0.5, discount: 0.2, keeper: true, vals: nv, vpd: 1, rule: KEEPER_RULE_DEFAULT, rules: KEEPER_LEAGUE_RULES, strength: 0.15, plan }, saves = id => keeperSurplus({ ...cx, id }).value, kept = [...r.kept].find(id => saves(id) > 0 && table.byId.get(id).value > 0), P = { kind: 'player', id: kept }, one = { kind: 'pick', round: 3, originalTeamId: '1' };
  ok(near(itemValue(P, cx), 0.5 * table.byId.get(kept).value + saves(kept)) && near(itemValue(P, { ...cx, season: 0 }), saves(kept)) && near(itemValue(P, { ...cx, season: undefined }), table.byId.get(kept).value + saves(kept)), "half the season left: half his season, all of what keeping him saves; none left: only that");
  ok(itemValue(one, cx) === itemValue(one, { ...cx, season: 1 }) && evaluateTrade([P], [one], cx).gap < evaluateTrade([P], [one], { ...cx, season: 1 }).gap, "next season's pick keeps its price, so it buys more as the weeks go by");
  // only picks no likely keeper of the paying team uses
  const picks = nextYearPicks(state, 12), used = t => [...r.effRound].filter(([id]) => r.keeperTeam.get(id) === t).map(([, k]) => k), own = t => picks.filter(p => p.ownerTeamId === t);
  ok(r.effRound.size > 0 && state.teams.every(({ teamId: t }) => { const o = openPicks(t, picks, plan); return o.length === own(t).length - used(t).filter(k => own(t).some(p => p.round === k)).length && used(t).every(k => o.filter(p => p.round === k).length === Math.max(0, own(t).filter(p => p.round === k).length - used(t).filter(x => x === k).length)); }), "a pick one of its likely keepers uses isn't a team's to pay with");
  // every deal between every two teams is what it says
  const pts = (t, out, into) => rosLineupPoints([...[...t.roster, ...t.ir].filter(x => !out.includes(x)), ...into], table.proj, settings.starterSlots, null).total / table.proj.weeks.length, men = l => l.map(id => ({ kind: 'player', id })), bad = [], n = { buy: 0, sell: 0, two: 0 };
  // what each team's keepers save before and after, by the Keepers tab's own count, and whether the deal is still fair to each team once only that is counted
  const kc = (a, b, get, give, cc) => { const to = (l, t) => l.filter(x => x.kind !== 'dollars').map(x => ({ ...x, to: t.teamId })), m = keeperChange(cc.plan.ctx, cc.plan.curve, [...to(get, a), ...to(give, b)]), d = t => 0.8 * (m.get(t.teamId).after - m.get(t.teamId).before), e = evaluateTrade(get, give, cc);
    const sv = l => l.filter(x => x.kind === 'player').reduce((x, y) => x + keeperSurplus({ ...cc, id: y.id }).value, 0), c = sv(get) - sv(give), ok = (x, y) => x >= y || (y - x) / y <= FAIR_BANDS.even; return { a: d(a), b: d(b), fair: ok(e.totalA - c + d(a), e.totalB) && ok(e.totalB + c + d(b), e.totalA) }; };
  const gain = (kb, pay, cc) => pay.reduce((x, p) => x + itemValue(p, cc), 0) + kb;
  const honest = (a, b, d, side, cc, open) => { n[side]++; if (d.pay.length === 2) { n.two++; if (open.some(o => { const g = [...men(d.give), o], k = kc(a, b, men(d.get), g, cc); return Math.abs(evaluateTrade(men(d.get), g, cc).gap) <= FAIR_BANDS.even && k.fair && gain(k.b, [o], cc) > 0; })) bad.push('two picks where one would do'); } const k = kc(a, b, men(d.get), [...men(d.give), ...d.pay], cc); if (!k.fair) { bad.push('keeper value a team would not get'); } const e = evaluateTrade(men(d.get), [...men(d.give), ...d.pay], cc);
    if (!(e.band === 'even' && near(e.gap, d.gap) && d.now >= FINDER.theirs && near(d.now, pts(a, d.give, d.get) - pts(a, [], []), 1e-6) && near(d.later, pts(b, d.get, d.give) - pts(b, [], []), 1e-6) && d.next > 0 && near(d.next, gain(k.b, d.pay, cc), 1e-6) && d.pay.length >= 1 && d.pay.length <= 2 && d.get.every(id => b.roster.includes(id)) && d.give.every(id => a.roster.includes(id))
      && d.pay.every(p => (p.kind === 'pick' ? open.some(o => o.round === p.round && o.originalTeamId === p.originalTeamId) : p.amount >= 1 && p.amount <= 100)) && (side === 'buy' || !d.give.length))) bad.push([a.teamId, b.teamId, side, JSON.stringify(d)]); };
  for (const a of state.teams) for (const b of state.teams) if (a !== b) { const open = openPicks(a.teamId, picks, plan), buy = pickDeals(a, b, cx, { open }, 'buy'), sell = pickDeals(a, b, cx, { open }, 'sell'); if (buy.length > 1 || new Set(sell.map(d => d.get[0])).size !== sell.length) bad.push('more than one a team, or a player twice'); for (const d of buy) honest(a, b, d, 'buy', cx, open); for (const d of sell) honest(a, b, d, 'sell', cx, open); }
  ok(!bad.length && n.buy > 20 && n.sell > 20 && n.two > 5, 'players for picks: fair by the calc, picks the team has to spare, both lineups moved by what it says, and the seller better off next season', JSON.stringify([n, bad[0]]));
  { // a league keeping ten, where nobody better is waiting behind the man sold: after the season he goes only for more than keeping him saves
    const s10 = { ...settings, keeper: { ...settings.keeper, keepersPerTeam: 10 } }, st = { ...state, settings: s10 }, k = buildKeeperCtx({ state: st, values, format: table.format, names }), q = solve(k), pl = { ctx: { ...k, vpd: q.vpd, factor: q.factor }, curve: q.curve, effRound: q.effRound, keeperTeam: q.keeperTeam }, over = { ...cx, settings: s10, state: st, season: 0, plan: pl };
    const l = state.teams.flatMap(a => state.teams.flatMap(b => (a === b ? [] : pickDeals(a, b, over, { open: openPicks(a.teamId, picks, pl) }, 'sell')))); ok(k.K === 10 && l.length > 5 && l.every(d => d.next > 0), 'a player is never sold for less than keeping him saves', JSON.stringify([l.length, l.map(d => Math.round(d.next)).sort((x, y) => x - y).slice(0, 5)])); }
  const A = state.teams[0], B = state.teams.find(t => pickDeals(A, t, cx, { open: openPicks(A.teamId, picks, plan) }, 'buy').length), O = { open: openPicks(A.teamId, picks, plan) }; ok(!pickDeals(A, B, cx, { open: [] }, 'buy').length && !pickDeals(A, B, cx, O, 'buy', () => ({ week: table.proj.weeks[0], started: () => false, spots: null })).length, "no picks to spare, or a week on whose lineups haven't been read: no deal");
  // a price holds what keeping him saves; the finder counts it only for a team that would keep him (an early reader, Dec 31)
  { const plain = { ...cx, plan: { ...plan, ctx: { ...plan.ctx } } }; let paper = 0;
    for (const a of state.teams) for (const b of state.teams) if (a !== b) { for (const y of offers(b, table)) for (const o of openPicks(a.teamId, picks, plan)) { const g = evaluateTrade(men([y]), [o], plain); if (g.band === 'even' && !reallyKept(a.teamId, b.teamId, men([y]), [o], plain, FAIR_BANDS.even).fair) paper++; } }
    ok(paper > 5, 'deals fair on paper only, for a keeper the team would not keep, exist here (none is shown: above)', paper);
    // the swaps: every second team long at running back, the others at receiver, so that there is something to swap
    const pool = { RB: [], WR: [] }, st = structuredClone(state); for (const x of state.teams) for (const id of x.roster) { const q = pool[table.byId.get(id)?.pos]; if (q) q.push(id); } for (const q of Object.values(pool)) q.sort((x, y) => table.byId.get(y).value - table.byId.get(x).value);
    const lots = { RB: st.teams.map(() => []), WR: st.teams.map(() => []) }; for (const [pos, odd] of [['RB', 0], ['WR', 1]]) { const long = st.teams.map((_, i) => i).filter(i => i % 2 === odd), short = st.teams.map((_, i) => i).filter(i => i % 2 !== odd), n4 = 5 * long.length; pool[pos].forEach((id, i) => { const l = i < n4 ? long : short; lots[pos][l[i % l.length]].push(id); }); }
    st.teams.forEach((x, i) => { x.roster = [...x.roster.filter(id => !['RB', 'WR'].includes(table.byId.get(id)?.pos)), ...lots.RB[i], ...lots.WR[i]]; });
    const c2 = buildKeeperCtx({ state: st, values, format: table.format, names }), r2 = solve(c2), x2 = { ...cx, state: st, plan: { ctx: { ...c2, vpd: r2.vpd, factor: r2.factor }, curve: r2.curve, effRound: r2.effRound, keeperTeam: r2.keeperTeam } }, got = [], loose = [];
    for (const a of st.teams) for (const b of st.teams) if (a !== b) { const x = bestSwap(a, b, x2), y = bestSwap(a, b, { ...x2, plan: null }); if (x) got.push(reallyKept(a.teamId, b.teamId, men(x.get), men(x.give), x2, FINDER.gap).fair); if (y) loose.push(reallyKept(a.teamId, b.teamId, men(y.get), men(y.give), x2, FINDER.gap).fair); }
    ok(got.length > 10 && got.every(Boolean) && loose.some(x => !x), 'nor a swap: without the check some of these are', JSON.stringify([got.length, loose.length, loose.filter(x => !x).length]));
    const t = state.teams[1], mine = [...r.kept].filter(id => r.keeperTeam.get(id) !== t.teamId).sort((x, y) => saves(y) - saves(x))[0], from = r.keeperTeam.get(mine), rd = r.effRound.get(mine), all = own(t.teamId).filter(p => p.round <= rd).map(p => ({ kind: 'pick', round: p.round, originalTeamId: p.originalTeamId })), full = reallyKept(t.teamId, from, men([mine]), [], cx, 0.05), gone = reallyKept(t.teamId, from, men([mine]), all, cx, 0.05);
    ok(full.a > 0 && gone.a < full.a - 1 && full.b < 0 && reallyKept(t.teamId, from, men([mine]), [], { ...cx, keeper: false }, 0.05) === null, 'with his pick traded away a team gets less of what keeping him saves; no keeper league, no keepers', JSON.stringify([full, gone])); }
  // a player the team would keep, in place of one it has (Fable, Dec 31): said when he's worth clearly less to it than the price counts
  { const side = (t, l) => ({ teamId: t.teamId, items: men(l) }), move = (l, t) => men(l).map(x => ({ ...x, to: t.teamId })), off = []; let said = 0, quiet = 0, less = 0, freed = 0, lost = 0, eg = null;
    for (const a of state.teams) for (const b of state.teams) if (a !== b) for (const y of offers(b, table)) {
      const x = keeperChange(plan.ctx, plan.curve, move([y], a)).get(a.teamId), L = inPlaceOf([side(a, [y]), side(b, [])], cx), none = keeperChange(plan.ctx, plan.curve, []).get(a.teamId), real = Math.max(0, 0.8 * (x.after - x.before)), due = x.kept.includes(y) && saves(y) - real > 0.05 * evaluateTrade(men([y]), [], cx).totalA;
      if (L.length !== +due || (due && !(L[0].team === a.teamId && L[0].in.join() === y && near(L[0].counted, saves(y), 1e-6) && near(L[0].real, real, 1e-6) && L[0].out.slice().sort().join() === none.kept.filter(id => !x.kept.includes(id)).sort().join()))) off.push([a.teamId, y, L, real]);
      if (due) eg = [side(a, [y]), side(b, [])]; said += due; quiet += x.kept.includes(y) && !due; less += due && real < saves(y) / 2;
      // ... and when one of its keepers goes the other way there's room for him again: without him the team is that much worse off
      const z = none.kept.find(id => saves(id) > 0); if (due && z) { const M = inPlaceOf([side(a, [y]), side(b, [z])], cx), all = [...move([y], a), ...move([z], b)], w = keeperChange(plan.ctx, plan.curve, all).get(a.teamId), v = keeperChange(plan.ctx, plan.curve, move([z], b)).get(a.teamId), r2 = Math.max(0, 0.8 * (w.after - v.after)), d2 = w.kept.includes(y) && saves(y) - r2 > 0.05 * Math.max(...Object.values((({ totalA, totalB }) => ({ totalA, totalB }))(evaluateTrade(men([y]), men([z]), cx))));
        const m = M.find(q => q.team === a.teamId); if (!!m !== d2 || (m && !near(m.real, r2, 1e-6))) off.push(['freed', a.teamId, y, z, m, r2]); if (d2) lost++; else freed++; } }
    ok(!off.length && said > 10 && quiet > 3 && less > 3 && freed > 3, 'a keeper in place of another is worth the difference, and the calc says so', JSON.stringify([said, quiet, less, freed, lost, off[0]]));
    ok(inPlaceOf(eg, cx).length === 1 && !inPlaceOf(eg, { ...cx, keeper: false }).length && !inPlaceOf(eg, { ...cx, plan: null }).length, 'no keeper league, nothing to say'); }
  // no market value: his points part fades by itself, so the weeks aren't counted twice
  { const f = table.rows.find(x => x.faded && x.value > 0), g = table.rows.find(x => !x.faded && x.market); ok(f && f.market === null && itemValue({ kind: 'player', id: f.id }, { ...cx, keeper: false }) === f.value && near(itemValue({ kind: 'player', id: g.id }, { ...cx, keeper: false }), g.value / 2) && table.rows.filter(x => ['K', 'DEF', 'DST'].includes(x.pos)).every(x => x.faded === (x.market === null)), "a kicker or defense: the weeks left count once", JSON.stringify([f?.name, f?.value])); }
  // the lists: a buyer's by points now, one a team; a seller's by next season, each player once, with the team he helps most of those not on the list yet
  const D = (id, now, next, teamId) => ({ get: [id], now, next, teamId }), l = [D('x', 1, 50, 'a'), D('x', 3, 40, 'b'), D('y', 2, 90, 'a'), D('z', 5, 10, 'c')]; ok(bestDeals(l, 'buy').map(d => d.now).join() === '5,3,2,1' && bestDeals(l, 'sell').map(d => d.get[0] + d.teamId).join() === 'ya,xb,zc' && bestDeals([D('x', 3, 50, 'a'), D('y', 2, 90, 'a'), D('x', 0.7, 50, 'b'), D('z', 5, 10, 'b'), D('z', 6, 10, 'a')], 'sell').map(d => d.get[0] + d.teamId).join() === 'ya,xb,za' && bestDeals([{ ...D('p', 9, 90, 'a') }, D('q', 5, 80, 'a'), D('q', 4, 10, 'b'), D('r', 3, 50, 'c')], 'sell').map(d => d.next).join() === '90,50,10' && bestDeals([...l, ...l.map(d => ({ ...d, get: [d.get[0] + '2'] }))], 'sell').length === FINDER.show, 'the lists shown: best first, five at most');
  // an auction league pays in dollars
  const auc = { ...state, draftType: 'auction', keeperHistory: { draftSeason: 2026, players: {} } }, k = buildKeeperCtx({ state: auc, values, format: table.format, names }), q = solve(k), ca = { ...cx, state: auc, plan: { ctx: { ...k, vpd: q.vpd, factor: q.factor }, curve: q.curve } }, m = n.sell; let dollars = 0;
  for (const a of state.teams) for (const b of state.teams) if (a !== b) for (const d of pickDeals(a, b, ca, { open: [], most: 100 }, 'sell')) { dollars += d.pay[0].kind === 'dollars'; honest(a, b, d, 'sell', ca, []); }
  { const budget = t => t.auctionBudget || auc.settings.auction?.budget || 200, left = auc.teams.map(t => { const mine = [...q.kept].filter(id => q.keeperTeam.get(id) === t.teamId); return [openDollars(t.teamId, auc, { ctx: k, ...q }), budget(t) - mine.reduce((a, id) => a + k.seqOf(id)[0], 0), mine.length]; });
    const poor = { ...auc, teams: auc.teams.map(t => ({ ...t, auctionBudget: 40 })) }, kp = buildKeeperCtx({ state: poor, values, format: table.format, names }), qp = solve(kp);
    ok(left.every(([a, b]) => a >= 0 && a < b) && left.some(x => x[0] !== left[0][0]) && poor.teams.every(t => openDollars(t.teamId, poor, { ctx: kp, ...qp }) < 40) && openDollars('x', auc, null) === 0, 'an auction league: a team pays only with money its keepers and its other spots leave', JSON.stringify(left.slice(0, 4))); }
  ok(!bad.length && dollars === n.sell - m && dollars > 20, 'an auction league: dollars, at the same terms', JSON.stringify([dollars, bad[0]]));
}

// ---------- trade evaluation ----------
{
  const nv = nextYearValues(table);
  const ctx = { table, settings, state, discount: 0.2, keeper: false, vals: nv, vpd: valuePerDollar({ vals: nv, settings, state }), rule: KEEPER_RULE_DEFAULT };
  const [a, b] = [table.rows[0], table.rows[1]];
  const e = evaluateTrade([{ kind: 'player', id: a.id }], [{ kind: 'player', id: b.id }], ctx);
  ok(Number.isFinite(e.gap) && e.rawA === a.value && e.rawB === b.value && near(e.totalA, e.rawA + e.adjA) && near(e.totalB, e.rawB + e.adjB), 'trade totals: the players\' values plus the value adjustment');
  const lop = evaluateTrade([{ kind: 'player', id: a.id }], [{ kind: 'player', id: table.rows[150].id }], ctx);
  ok(lop.band === 'lopsided' && lop.favors === 'A', 'a top player for a deep bench player is lopsided');
  const even = evaluateTrade([{ kind: 'player', id: a.id }], [{ kind: 'player', id: a.id }], ctx);
  ok(even.band === 'even' && even.favors === null, 'the same player both ways is even');
  const kd = table.rows.find(r => r.pos === 'K');
  ok(Number.isFinite(itemValue({ kind: 'player', id: kd.id }, ctx)) && itemValue({ kind: 'player', id: 'nobody' }, ctx) === 0, 'a kicker and an unknown id both value as numbers');
  ok(Number.isFinite(evaluateTrade([], [], ctx).gap), 'an empty trade is a number');
  const pk = itemValue({ kind: 'pick', round: 1, originalTeamId: '1' }, ctx), dl = itemValue({ kind: 'dollars', amount: 20 }, ctx);
  ok(pk > 0 && dl > 0 && Number.isFinite(pk + dl), 'next-year pick and auction dollars value as numbers');
  const keep = itemValue({ kind: 'player', id: a.id }, { ...ctx, keeper: true });
  ok(keep >= a.value, 'keeper mode adds keeper surplus on top of the player\'s value');
  // value adjustment: the dynasty site's KTC reference trades at strength 1 (its comment: Gibbs 9999 vs Bowers 8804
  // -> add 4501; Gibbs vs Tate 5624 + Coleman 5101 -> adjustment +6863), so the port matches the source
  const r1 = valueAdjustment([9999], [8804], 1, 9999);
  ok(Math.abs(r1.rawA + r1.adjA - (8804 + 4501)) < 2 && r1.adjB === 0, 'value adjustment port: Gibbs vs Bowers needs 4501 added, as on the dynasty site', JSON.stringify(r1));
  const r2 = valueAdjustment([9999], [5624, 5101], 1, 9999);
  ok(Math.abs(r2.adjA - 6863) < 2, 'value adjustment port: one stud vs two (+6863), as on the dynasty site', JSON.stringify(r2));
  const r3 = valueAdjustment([9999], [5624, 5101], 0, 9999);
  ok(r3.adjA === 0 && r3.adjB === 0, 'strength 0 turns it off');
  ok(ADJ.defaultStrength === 0.15, "default strength x0.15 (the dynasty site's FantasyCalc setting)");
  const two = evaluateTrade([{ kind: 'player', id: table.rows[0].id }], [{ kind: 'player', id: table.rows[3].id }, { kind: 'player', id: table.rows[4].id }], { ...ctx, strength: 0.15 });
  ok(two.adjA > 0 && two.adjB === 0 && near(two.totalA, two.rawA + two.adjA), 'the side giving the best player gets the credit');
  const team = state.teams[0];
  const imp = lineupImpact({ team, give: [team.roster[0]], get: [], table, settings });
  ok(imp.change <= 0 && Number.isFinite(imp.before), 'giving away a starter can\'t raise the lineup projection');
  const fa = table.rows.find(r => !r.owner && r.pos === 'QB');
  const imp2 = lineupImpact({ team, give: [], get: [fa.id], table, settings });
  ok(imp2.change >= 0, 'adding a player can\'t lower the lineup projection');
}

// ---------- League page math ----------
{
  const st = standings(state);
  ok(st.length === 10 && st.every((r, i) => i === 0 || st[i - 1].pct >= r.pct), 'standings sorted by win rate');
  const ap = allPlay(state);
  const total = Object.values(ap).reduce((a, o) => a + o.w + o.l + o.t, 0), weeks = new Set(playedRows(state).map(m => m.week)).size;
  ok(total === weeks * 10 * 9, `all-play: every team vs the other 9 in each of ${weeks} played weeks`);
  ok(Object.values(ap).every(o => Number.isFinite(o.luck) && o.pct >= 0 && o.pct <= 1), 'all-play rate and luck are numbers');
  const wins = Object.values(ap).reduce((a, o) => a + o.w, 0), losses = Object.values(ap).reduce((a, o) => a + o.l, 0);
  ok(wins === losses, 'all-play wins equal losses league-wide');

  // remaining schedule: week 14 is the current week (not yet final); week 15 starts the playoffs
  const sc = teamScoring(state), sds = new Set(Object.values(sc).map(x => x.sd));
  ok(sds.size === 1 && [...sds][0] > 0 && Number.isFinite([...sds][0]), 'one league-wide spread, a positive number');
  ok(teamScoring({ ...state, currentWeek: 2 })[state.teams[0].teamId].sd === SPREAD_STAND_IN, 'too few games: the 22-point stand-in spread');
  const sched = remainingSchedule(state);
  ok(Object.keys(sched).join() === '14' && sched[14].length === 5, 'remaining regular season: week 14, 5 games');
  const sos = remainingSos(state);
  ok(Object.values(sos).every(s => s.games === 1 && Number.isFinite(s.oppAvg)), 'remaining SOS: one opponent each, a number');
  const t0 = sc[state.teams[0].teamId], lgAvg = playedRows(state).reduce((a, r) => a + r.points, 0) / playedRows(state).length;
  ok(near(t0.mean, (t0.avg * t0.games + lgAvg * MEAN_PULL_GAMES) / (t0.games + MEAN_PULL_GAMES), 1e-9) && near(t0.meanSd, t0.sd / Math.sqrt(t0.games + MEAN_PULL_GAMES), 1e-9), 'team averages are pulled toward the league by 4 games, with their uncertainty');
  const zero = teamScoring({ ...state, matchups: state.matchups.filter(m => m.teamId !== state.teams[0].teamId) })[state.teams[0].teamId];
  ok(zero.games === 0 && zero.mean === zero.avg && Number.isFinite(zero.mean) && zero.meanSd > 0, 'a team with no games yet: the league average, not NaN');
  const o = playoffOdds(state, { sims: 2000 });
  const sumP = Object.values(o.odds).reduce((a, x) => a + x.playoff, 0), sumB = Object.values(o.odds).reduce((a, x) => a + x.bye, 0);
  ok(near(sumP, 6, 1e-9) && near(sumB, 2, 1e-9), 'playoff odds add up to 6 spots and 2 byes');
  const o2 = playoffOdds(state, { sims: 2000 });
  ok(JSON.stringify(o.odds) === JSON.stringify(o2.odds), 'the same odds on every run (seeded)');
  ok(o.status === 'simulated', 'mid-season odds are simulated');
  { // (Jan 1 2027) the chance of every place of the final table: what the dynasty page prices this year's firsts with
    const all = Object.values(o.odds), N = state.teams.length, one = all.every(x => x.at.length === N && near(x.at.reduce((a, v) => a + v, 0), 1, 1e-9)), col = Array.from({ length: N }, (_, i) => all.reduce((a, x) => a + x.at[i], 0)), P6 = state.settings.playoffs;
    ok(one && col.every(c => near(c, 1, 1e-9)) && all.some(x => x.at.filter(v => v > 0).length > 1), 'each team ends somewhere, each place has one team, and not every place is settled');
    const flat = Object.values(playoffOdds({ ...state, settings: { ...state.settings, divisions: [] } }, { sims: 2000 }).odds); ok(JSON.stringify(flat.map(x => x.at)) === JSON.stringify(all.map(x => x.at)), 'with divisions or without, the table is the same');
    ok(flat.every(x => near(x.at.reduce((a, v, i) => a + v * (i + 1), 0), x.avgSeed, 1e-9) && near(x.at.slice(0, P6.teams).reduce((a, v) => a + v, 0), x.playoff, 1e-9) && near(x.at.slice(0, P6.byes).reduce((a, v) => a + v, 0), x.bye, 1e-9)), 'without divisions its average is the average place, its first places the playoffs and the byes');
    const end = { ...state, currentWeek: 15, bracket: null, settings: { ...state.settings, divisions: [] } }, f = playoffOdds(end), t = standings(end).map(x => x.team.teamId); ok(f.status === 'final' && t.every((id, i) => f.odds[id].at.every((v, j) => v === +(i === j))), 'the regular season over: its place in the final table, and no other', f.status);
  }
  {
    // (Dec 24) the odds know who can play from here on: each team's projected lineup
    const T0 = standings(state)[6].team.teamId, flat = Object.fromEntries(state.teams.map(t => [t.teamId, 100])), up = { ...flat, [T0]: 140 }, down = { ...flat, [T0]: 60 }, P = s => playoffOdds({ ...state, currentWeek: 10, matchups: state.matchups.map(m => m) }, { sims: 2000, strength: s }).odds;
    const a = P(flat), u = P(up), d = P(down); ok(u[T0].playoff + u[T0].bye > d[T0].playoff + d[T0].bye && u[T0].avgSeed < a[T0].avgSeed && a[T0].avgSeed < d[T0].avgSeed, 'a stronger lineup from here on means better odds, a weaker one worse', `${u[T0].avgSeed} ${a[T0].avgSeed} ${d[T0].avgSeed}`);
    ok(near(Object.values(u).reduce((x, y) => x + y.playoff, 0), 6, 1e-9) && JSON.stringify(P(up)) === JSON.stringify(u), 'they still add up to 6 spots, and are the same on every run');
    ok(JSON.stringify(playoffOdds(state, { sims: 500, strength: { ...flat, [T0]: NaN } }).odds) === JSON.stringify(playoffOdds(state, { sims: 500 }).odds) && JSON.stringify(playoffOdds(state, { sims: 500, strength: null }).odds) === JSON.stringify(playoffOdds(state, { sims: 500 }).odds), 'without a projection for every team: past scores alone, as before');
    ok(STRENGTH.past > 0 && STRENGTH.now > 0 && projectedStrength(state, null) === null && projectedStrength(state, { inSeason: true, weeks: [16, 17], players: {} }) === null && projectedStrength(state, { inSeason: true, weeks: [14, 15], players: {} }) === null, 'no regular-season weeks left, no projections or an empty team: no strength');
    const some = projectedStrength(state, { inSeason: true, weeks: [13, 14, 15], players: Object.fromEntries(state.teams.flatMap(t => t.roster).map(id => [id, { pos: state.players[id]?.pos || 'RB', weekly: { 13: 10, 14: 20, 15: 1000 } }])) }); ok(some && Object.values(some).every(x => x > 0 && x < 500), 'only the regular-season weeks count', JSON.stringify(some));
  }
  { // (Dec 31) what a trade does to the chance of the playoffs: the same seasons, the rosters traded
    const reg = { ...table.proj, weeks: [14, ...table.proj.weeks], players: Object.fromEntries(Object.entries(table.proj.players).map(([id, p]) => [id, { ...p, weekly: { ...p.weekly, 14: p.ppg } }])) };   // a regular-season week still to play
    const base = playoffOdds(state, { strength: projectedStrength(state, reg) }), [from, to] = [...state.teams].sort((a, b) => Math.abs(base.odds[a.teamId].playoff - 0.5) - Math.abs(base.odds[b.teamId].playoff - 0.5)), star = from.roster.map(id => table.byId.get(id)).filter(r => r?.pos === 'RB').sort((a, b) => b.ppg - a.ppg)[0].id, id2 = to.roster.find(id => table.byId.get(id)?.pos === 'RB'), w = (o, t) => o.odds[t.teamId].playoff;
    const x = tradeOdds(state, reg, new Map([[star, to.teamId]])), nobody = tradeOdds(state, reg, new Map()), back = tradeOdds(state, reg, new Map([[star, to.teamId], [id2, from.teamId]]));
    ok(x && JSON.stringify(x.before.odds) === JSON.stringify(base.odds) && JSON.stringify(nobody.after.odds) === JSON.stringify(base.odds) && w(x.after, to) > w(x.before, to) && w(x.after, from) < w(x.before, from) && near(Object.values(x.after.odds).reduce((a, o) => a + o.playoff, 0), 6, 1e-9), 'a trade: the team that gets the back gains playoff chance, the one that gives him loses it, and six still get in', JSON.stringify([w(x.before, to), w(x.after, to), w(x.before, from), w(x.after, from)]));
    ok(w(back.after, from) >= w(x.after, from) && state.teams.find(t => t.teamId === from.teamId).roster.includes(star), 'something back helps the giver, and the league itself is untouched');
    { // the lineup's change counts in full: the same odds as strengths moved by (after - before) / STRENGTH.now, and further than a day later, when the odds weigh the new lineup like any other
      const moved = { ...state, teams: state.teams.map(t => ({ ...t, roster: [...t.roster.filter(id => id !== star), ...(t.teamId === to.teamId ? [star] : [])] })) }, s0 = projectedStrength(state, reg), s1 = projectedStrength(moved, reg), day = playoffOdds(moved, { strength: s1 });
      const full = playoffOdds(moved, { strength: Object.fromEntries(Object.keys(s0).map(id => [id, s0[id] + (s1[id] - s0[id]) / STRENGTH.now])) });
      ok(TRADE_POINT === 1 && JSON.stringify(x.after.odds) === JSON.stringify(full.odds) && w(x.after, to) > w(day, to) && w(x.after, from) < w(day, from), "what a trade adds to the lineup counts point for point", JSON.stringify([w(day, to), w(x.after, to), w(day, from), w(x.after, from)]));
    }
    const hurt = { ...state, teams: state.teams.map(t => (t.teamId === from.teamId ? { ...t, roster: t.roster.filter(id => id !== star), ir: [...t.ir, star] } : t)) }; ok(JSON.stringify(tradeOdds(hurt, reg, new Map([[star, to.teamId]])).after.odds) === JSON.stringify(x.after.odds), 'a player on injured reserve leaves with the trade too');
    ok(tradeOdds({ ...state, currentWeek: 15 }, reg, new Map([[star, to.teamId]])) === null && tradeOdds(state, null, new Map()) === null && tradeOdds({ ...state, matchups: state.matchups.filter(m => m.week < state.currentWeek) }, reg, new Map()) === null && tradeOdds(state, table.proj, new Map()) === null, 'the season over, no projections or no schedule: nothing said');
    ok(pctTxt(0.999) === '>99%' && pctTxt(1, 'in') === '100%' && pctTxt(0.001) === '<1%' && pctTxt(0, 'out') === '0%' && pctTxt(null) === '—' && pctTxt(0.424) === '42%', 'a chance as the pages write it');
  }
  const pre = playoffOdds({ ...state, currentWeek: 0, matchups: [], teams: state.teams.map(t => ({ ...t, record: { wins: 0, losses: 0, ties: 0 }, pf: 0 })) });
  ok(pre.status === 'preseason' && !pre.final && Object.values(pre.odds).every(x => x.playoff === null), 'before Week 1: no odds, not called final');
  const gone = playoffOdds({ ...state, matchups: state.matchups.filter(m => m.week < state.currentWeek) });
  ok(gone.status === 'no_schedule' && !gone.final, 'mid-season with no remaining pairings: no odds, not called final');
  const done = playoffOdds({ ...state, currentWeek: 15, settings: { ...state.settings, divisions: [] } });
  ok(done.status === 'final' && done.final && done.sims === 1 && Object.values(done.odds).every(x => x.playoff === 0 || x.playoff === 1), 'regular season over: the final table, no simulation');
  const proj = buildProjections({ ros, settings, state });
  const pr = powerRankings(state, proj);
  ok(pr.rows.length === 10 && pr.playoffWeeks.join() === '15,16,17' && pr.rows.every(r => r.matrix.length === 3 && r.matrix.every(c => c.pts === null || Number.isFinite(c.pts))), 'power rankings with the weeks 15-17 matrix, numbers only');
  ok(!pr.ranked && pr.rows.every((r, i) => i === 0 || pr.rows[i - 1].perWeek >= r.perWeek), 'no regular-season weeks left in the projections: sorted by the lineup, as before');
  // (Jan 1 2027, lab J150) Week 4 to the end of the regular season: by what each team should score a week, worked out here a second way
  const proj13 = { ...proj, weeks: [13, 14, ...proj.weeks], players: Object.fromEntries(Object.entries(proj.players).map(([id, p]) => [id, { ...p, weekly: { ...p.weekly, 13: p.weekly[proj.weeks[0]], 14: p.weekly[proj.weeks[1]] } }])) }, p13 = powerRankings(state, proj13);
  const own = projectedStrength(state, proj13), ids = state.teams.map(t => t.teamId), avg = a => a.reduce((x, y) => x + y, 0) / a.length, got = Object.fromEntries(ids.map(id => [id, state.matchups.filter(m => m.teamId === id && m.week < state.currentWeek).map(m => m.points)]));
  const all = avg(ids.flatMap(id => got[id])), pulled = Object.fromEntries(ids.map(id => [id, (got[id].reduce((x, y) => x + y, 0) + 4 * all) / (got[id].length + 4)])), lp = avg(Object.values(pulled)), lo = avg(Object.values(own)), want = id => lp + 0.5 * (pulled[id] - lp) + 0.57 * (own[id] - lo);
  ok(p13.ranked && p13.rows.every(r => Math.abs(r.expected - want(r.team.teamId)) < 1e-9), 'power rankings: half the points so far, half the lineup, as the playoff odds have it', p13.rows.slice(0, 2).map(r => `${r.expected} ${want(r.team.teamId)}`).join('; '));
  ok(p13.rows.every((r, i) => r.rank === i + 1 && (i === 0 || p13.rows[i - 1].expected >= r.expected)) && p13.rows.some((r, i) => i && p13.rows[i - 1].perWeek < r.perWeek), 'sorted by it, and not the same as by the lineup alone');
  { // (Jan 1 2027, Fable) the Friday of Week 13: two NFL teams have played and have no game left in it. Nothing has happened to anybody's team, so nobody's number moves by more than the gap between a man's week and his usual number
    const st = { ...state, currentWeek: 13 }, thu = { ...rosJson({ asof: 12 }), season: ros.season, byes: { [BYE_TEAM]: [16] } }, [t1, t2] = [...new Set(state.teams.flatMap(t => t.roster).map(id => thu.players[id]?.team).filter(Boolean))], cut = pred => ({ ...thu, players: Object.fromEntries(Object.entries(thu.players).map(([id, p]) => [id, pred(p.team) ? { ...p, games: p.games.filter(w => w !== 13) } : p])) });
    const at = (r, byes) => { const pj = buildProjections({ ros: { ...r, byes: byes || r.byes }, settings, state: st }); return [pj, projectedStrength(st, pj), projectedStrength(st, pj, { had: false }), powerRankings(st, pj)]; }, [, s0, , r0] = at(thu), fri = cut(t => t === t1 || t === t2), [p1, s1, raw, r1] = at(fri), off = (a, b) => Math.max(...Object.keys(a).map(k => Math.abs(a[k] - b[k])));
    ok(p1.weeks[0] === 13 && off(s0, s1) < 0.01 && off(s0, raw) > 2 && r1.rows.map(r => r.team.teamId).join() === r0.rows.map(r => r.team.teamId).join() && r1.ranked, "Friday: Thursday's players still count in how strong a team is, and the rankings stand", JSON.stringify([off(s0, s1), off(s0, raw)]));
    // on a bye they count nothing that week: to the decimal what a team is worth when those men had no game in it (had 0) and the rest stand as they are (Fable, check 36: a gap over 2 let a bye counted for some of them through)
    const [pbye, sb] = at(fri, { [BYE_TEAM]: [16], [t1]: [13], [t2]: [13] }), zeroed = projectedStrength(st, { ...p1, players: Object.fromEntries(Object.entries(p1.players).map(([id, p]) => [id, [t1, t2].includes(p.nflTeam) ? { ...p, had: 0 } : p])) });
    ok(off(s0, sb) > 2 && off(sb, zeroed) < 1e-9 && Object.values(pbye.players).every(p => ![t1, t2].includes(p.nflTeam) || !p.had), 'on a bye they count nothing that week, as before', JSON.stringify([off(s0, sb), off(sb, zeroed)]));
    const star = st.teams.flatMap(t => t.roster).find(id => fri.players[id]?.team === t1 && p1.players[id].perGame > 8); ok(star && p1.players[star].had > 0 && p1.players[star].weekly[13] === 0, 'his game is not put back into the week itself: lineups and trades still see nothing left to play');
    { // (Fable's check 34) what this test used to let through
      const off14 = r => ({ ...r, byes: { ...r.byes, [t1]: [14] }, players: Object.fromEntries(Object.entries(r.players).map(([id, p]) => [id, p.team === t1 ? { ...p, games: p.games.filter(w => w !== 14) } : p])) }), [, b0] = at(off14(thu)), [pb, b1, braw] = at(off14(fri));
      ok(off(b0, b1) < 0.01 && off(b1, s1) > 1, 'a bye still to come counts nothing for a man who has played this week', JSON.stringify([off(b0, b1), off(b1, s1)]));
      // no regular-season game left: this week's is played, next week is the bye. Whoever gets him gains nothing from now to the playoffs, and nobody else's chances move
      const from = st.teams.find(t => t.roster.includes(star)), to = st.teams.find(t => t !== from), moves = new Map([[star, to.teamId]]), x = tradeOdds(st, pb, moves), J = o => JSON.stringify(o.odds), ready = tradeOdds(st, at(off14(thu))[0], moves);
      ok(x && J(x.after) === J(x.before) && J(ready.after) !== J(ready.before), 'a trade for a man with no game left before the playoffs moves nothing on Friday, and did on Thursday morning');
      ok(J(x.before) === J(playoffOdds(st, { strength: b1 })) && J(x.before) !== J(playoffOdds(st, { strength: braw })), 'the odds before the trade are the League tab\'s own, his played game in them');
      const news = (day, last) => ({ depth: { updatedAt: day, inj: { [star]: ['Out', ''] } }, ...(last && { last }) }), one = (day, last) => buildProjections({ ros: { ...fri, lastGame: last ? { [t1]: last } : {} }, settings, state: st, news: news(day) }).players[star];
      const fresh = one('2026-12-04'), old = one('2026-12-04', '2026-12-03'); ok(fresh.injury === 'Out' && old.injury === null && old.lastWeekTag === 'Out' && fresh.had === 0 && old.had === 0, 'a man who was ruled out did not have that game, also while the tag still stands from before it', JSON.stringify([fresh.had, old.had, old.lastWeekTag]));
      const lifted = (pl, inj = {}) => buildProjections({ ros: { ...fri, players: { ...fri.players, [star]: { ...fri.players[star], ...pl } } }, settings, state: st, news: { depth: { updatedAt: '2026-12-04', inj } } }).players[star], q = { tag: 'q', avail: .5, well: .9 }, free = lifted(q), still = lifted(q, { [star]: ['Questionable', ''] });
      ok(near(free.had, free.perGame * .9, 1e-9) && near(still.had, still.perGame * .5, 1e-9), 'a tag the file had and that was lifted before he played: his chance without one; still on him: the file\'s', JSON.stringify([free.had, still.had, free.perGame]));
      for (const tag of ['IR', 'PUP', 'NFI', 'Sus', 'Doubtful', 'Questionable']) { const x = buildProjections({ ros: fri, settings, state: st, news: { depth: { updatedAt: '2026-12-04', inj: { [star]: [tag, ''] } } } }).players[star]; ok(tag === 'Questionable' ? x.had > 0 : x.had === 0, `${tag} and his team has played: ${tag === 'Questionable' ? 'he counts as having had that game' : 'he did not have it'}`, x.had); }
      const kd = kdstJson({ asof: 12, season: ros.season }), K = r => { const pj = buildProjections({ ros: r, settings, state: st, kdst: kd }); return [pj, projectedStrength(st, pj)]; }, kt = Object.keys(kd.teams).find(t => st.teams.some(x => x.roster.includes(kd.teams[t].kicker))), kid = kd.teams[kt].kicker; kd.teams[kt].kicker = null; kd.teams[t1].kicker = kid;   // the made-up kickers sit on teams nobody else plays for
      const [, k0] = K(thu), [pk, k1] = K(fri), mine = [pk.players[kid], pk.players[t1]];
      ok(off(k0, k1) < 0.01 && mine.every(p => p && p.weekly[13] === 0 && p.weekly[14] > 0 && p.had > 0), "a kicker and a defense that have played: nothing left this week, and still in how strong their team is", JSON.stringify([off(k0, k1), mine.map(p => [p?.weekly[13], p?.had])]));
      // the Rams go by LA in one file and LAR in the other: their kicker's played game is found all the same
      const la = r => ({ ...r, players: Object.fromEntries(Object.entries(r.players).filter(([, p]) => p.team !== 'LAR').map(([id, p]) => [id, p.team === t1 ? { ...p, team: 'LA' } : p])) }), { [t1]: ram, ...others } = kd.teams, kr = buildProjections({ ros: la(fri), settings, state: st, kdst: { ...kd, teams: { ...others, LAR: ram } } }).players[kid];
      ok(kr?.nflTeam === 'LAR' && kr.weekly[13] === 0 && kr.had > 0, "the Rams' kicker, LAR in his file and LA in the other, has had his game", JSON.stringify([kr?.nflTeam, kr?.weekly[13], kr?.had]));
      const [pkb] = K({ ...fri, byes: { [BYE_TEAM]: [16], [t1]: [13] } }), idle = [pkb.players[kid], pkb.players[t1]]; ok(idle.every(p => p && !p.had), 'a kicker and a defense on their bye have had no game', JSON.stringify(idle.map(p => p?.had)));
    }
  }
  const after = powerRankings({ ...state, currentWeek: 15 }, proj), soon = powerRankings(state, { ...proj13, early: true });
  for (const [R, why] of [[after, 'in the playoffs'], [soon, 'in Weeks 1 to 3']]) ok(!R.ranked && R.rows.every((r, i) => r.expected === null && (i === 0 || R.rows[i - 1].perWeek >= r.perWeek)), `${why} it's the lineup's order, as before`);
}

// ---------- the numbers of Weeks 1 to 3 (Dec 31, ros.early; scripts/backtests/early_weeks/) ----------
{
  const st = { ...state, currentWeek: 3 }, r3 = { ...rosJson({ asof: 2 }), season: ros.season }, T = (r, extra = {}) => buildValueTable({ ros: r, values, names, settings, state: st, ...extra });
  const none = T({ ...r3, season: r3.season - 1 }), soon = T({ ...r3, early: true }), full = T(r3), priced = none.rows.filter(r => r.market != null);
  ok(!none.proj.inSeason && soon.proj.inSeason && soon.proj.early && !full.proj.early && soon.proj.weeks[0] === 3, 'early: a season on, marked as early; Week 3 is next');
  ok(soon.pointsWeight === 0 && full.pointsWeight > 0.4 && priced.length > 100 && none.rows.every(r => soon.byId.get(r.id)?.value === r.value) && soon.rows.every(r => none.byId.has(r.id) || r.value === 0), "early: every trade value is the market's alone, as before there were projections");
  ok(priced.filter(r => Math.abs(full.byId.get(r.id).value - r.value) > 1).length > 50 && priced.some(r => soon.byId.get(r.id).ppg > 0), 'the same file without the mark moves them: the test can fail');
  // a man off the redraft list with a dynasty value: worth nothing this season, as before; from Week 4 it stands in for the market
  const fmt = none.format, off = priced.find(r => soon.byId.get(r.id).ppg > 0).id, v2 = { ...values, formats: { ...values.formats, [fmt]: values.formats[fmt].filter(r => String(r[0]) !== off) }, dynasty: { ...values.dynasty, [fmt]: [...(values.dynasty?.[fmt] || []).filter(r => String(r[0]) !== off), [off, 6000]] } };
  ok(T({ ...r3, early: true }, { values: v2 }).byId.get(off).value === 0 && T(r3, { values: v2 }).byId.get(off).value > 1000, 'early: no dynasty value in place of a missing market one');
  // no market file before Week 4: no trade values at all, and the page says so (Fable, Dec 31: they were the early points alone, under a line saying the market's alone)
  const bare = T({ ...r3, early: true }, { values: null }), late0 = T(r3, { values: null }), told = (r, t) => noteLines(dataStatus({ files: { ros: r, values: null }, proj: t.proj, state: st, clock: { live: true }, now: Date.parse(r.updated) || Date.now() }), ['values']).join();
  ok(bare.rows.length > 50 && bare.rows.every(r => r.value === 0) && Math.round(late0.rows[0].value) === 10000, 'early and no market file: no values; from Week 4 the points alone, as before');
  const two = t => t.rows.slice(0, 2).map(r => [{ kind: 'player', id: r.id }]), e0 = evaluateTrade(...two(bare), { table: bare, settings }), e1 = evaluateTrade(...two(late0), { table: late0, settings });
  ok(e0.band === 'even' && /^No verdict/.test(nothingCounts(e0, false)) && /nobody here would be kept/.test(nothingCounts(e0, true)) && nothingCounts(e1, false) === null, 'and no verdict on a trade of nothing for nothing, where it said Fair');
  ok(told({ ...r3, early: true }, bare).includes('no trade values here') && told(r3, late0).includes('projected points alone'), 'and the line above the table says which');
  // later weeks keep the graded rate; next week's own number still counts for next week
  const wr = Object.keys(r3.players).find(i => r3.players[i].pos === 'WR' && [3, 4].every(w => r3.players[i].games.includes(w))), news = { week: { season: r3.season, week: 3, p: { [wr]: [40] } } }, P = r => buildProjections({ ros: r, settings, state: st, news }).players[wr], e = P({ ...r3, early: true }), f = P(r3), rate = e.perGame * e.avail;
  ok(e.weekly[3] === f.weekly[3] && e.weekly[3] > rate + 5 && near(e.weekly[4], rate, 1e-9) && f.weekly[4] > rate + 1, "early: a big number next week doesn't move the weeks after", `${e.weekly[4]} ${f.weekly[4]} ${rate}`);
  // a man no NFL team employs: a share of his rate in every week left, 0 next week once Sleeper's list is in and he isn't on it
  const off3 = id => i => (i === id ? { ...names(i), nflTeam: '' } : names(i)), G = T(r3, { names: off3(wr) }), g0 = full.proj.players[wr], g1 = G.proj.players[wr], other = Object.keys(r3.players).find(i => i !== wr && r3.players[i].pos === 'WR');
  ok(NO_TEAM > 0 && NO_TEAM < 0.6 && near(g1.avail, g0.avail * NO_TEAM, 1e-9) && [3, 4, 5].every(w => near(g1.weekly[w], g0.perGame * g0.avail * NO_TEAM, 1e-9)) && near(g1.ppg, g0.ppg * NO_TEAM, 1e-9) && G.proj.players[other].ros === full.proj.players[other].ros, 'no NFL team: his share of the old number, nobody else moves');
  const cols = ['rec_yd'], lines3 = { season: r3.season, weeks: { 3: { cols, p: { [other]: [90] } } } }, H = T(r3, { names: off3(wr), news: { sleeper: lines3 } }).proj.players[wr];
  ok(H.weekly[3] === 0 && near(H.weekly[4], g0.perGame * g0.avail * NO_TEAM, 1e-9), "not on Sleeper's list for the week: 0 there, and his share after it (not cut twice)");
  ok(T(r3, { names: i => (i === wr ? null : names(i)) }).proj.players[wr].avail === g0.avail, "a man the names file doesn't know isn't taken for one without a team");
  ok(projectedStrength(st, soon.proj) === null && projectedStrength(st, full.proj) !== null, 'early: the playoff odds stay as they are without projections');
  ok(noteLines(dataStatus({ files: { ros: { ...r3, season: r3.season - 1 } }, proj: none.proj, state: { ...st, currentWeek: 1 }, clock: { live: true }, now: Date.parse('2026-09-13T17:00Z') }), ['ros']).join() === 'No projections for this season yet: they start the morning after Week 1 is over.', 'Week 1: says when they start');
  ok(noteLines(dataStatus({ files: { ros: { ...r3, season: r3.season - 1 } }, proj: none.proj, state: st, clock: { live: true }, now: Date.parse('2026-09-24T17:00Z') }), ['ros']).join().includes('or in Week 4'), "Week 3 and still none: it doesn't promise a morning that has gone by");
}

// ---------- next week: Sleeper blend, matchup model, injury tags (Dec 19, 21) ----------
{
  const base = buildProjections({ ros, settings, state }), w0 = base.weeks[0];
  const ids = Object.keys(base.players).filter(id => base.players[id].source === 'ros' && base.players[id].weekly[w0] > 0);
  const qb = ids.find(id => base.players[id].pos === 'QB'), wr = ids.find(id => base.players[id].pos === 'WR'), rb = ids.find(id => base.players[id].pos === 'RB'), te = ids.find(id => base.players[id].pos === 'TE');
  const line = id => Object.fromEntries(ros.stats.map((s, i) => [s, ros.players[id].pg[i] || 0]));
  const PPR = { pass_yd: 0.04, pass_td: 4, pass_int: -2, pass_2pt: 2, rush_yd: 0.1, rush_td: 6, rush_2pt: 2, rec: 1, rec_yd: 0.1, rec_td: 6, rec_2pt: 2, fum_lost: -2 };
  const week = { season: ros.season, week: w0, p: { [wr]: [20.0], [qb]: [18.0, 21.0] }, late_out: [te] };
  const depth = { inj: { [rb]: ['Doubtful', 'Ankle', ''] }, out: {} };
  const chart = { teams: { XX: [[qb, 'Q', 'QB', 1, '', 'g']] } };
  const P = buildProjections({ ros, settings, state, news: { week, depth, chart } });
  const wrLeague = 20 * base.players[wr].perGame / scoreLine(line(wr), 'WR', PPR);
  ok(P.weekModel && Math.abs(P.players[wr].weekly[w0] - wrLeague) < 1e-9 && P.players[wr].next === 'week-model', 'next week = the matchup model rescaled to league scoring', `${P.players[wr].weekly[w0]} vs ${wrLeague}`);
  const six = (settings.scoring.pass_td ?? 4) >= 6, qbWant = six ? 21 * base.players[qb].perGame / scoreLine(line(qb), 'QB', { pass_yd: 0.04, pass_td: 6, pass_int: -4, rush_yd: 0.1, rush_td: 6, fum_lost: -2 }) : 18 * base.players[qb].perGame / scoreLine(line(qb), 'QB', PPR);
  ok(Math.abs(P.players[qb].weekly[w0] - qbWant) < 1e-9, `QB: the ${six ? '6' : '4'}-point passing TD projection`);
  ok(P.players[te].weekly[w0] === 0 && P.players[te].next === 'out', 'listed out late: 0 next week');
  ok(P.players[rb].weekly[w0] === 0 && P.players[rb].injury === 'Doubtful', 'Doubtful: 0 next week');
  ok(P.players[qb].avail === base.players[qb].avail, 'a depth-chart starter gets no hand-set chance of playing');
  const O = buildProjections({ ros, settings, state, news: { depth: { inj: { [wr]: ['Out', 'Knee', ''] }, out: {} } } });
  const w1 = base.weeks.slice(1).find(w => base.players[wr].weekly[w] > 0), r0 = base.players[wr].perGame * base.players[wr].avail;
  ok(O.players[wr].weekly[w0] === 0 && injuryTag({ depth: { inj: { [wr]: ['Out'] } } }, wr) === 'Out', 'Out: 0 next week');
  ok(w1 == null || Math.abs(O.players[wr].weekly[w1] - r0 * (1 - LATER_W.WR[1])) < 1e-9, 'Out next week: the weeks after come down part of the way, not up (Dec 24)', w1 == null ? '' : `${O.players[wr].weekly[w1]} vs ${r0}`);
  {
    // later weeks follow next week's number, in the scoring both cover, and take his share of the matchup
    ok(laterRate('RB', 5, 15) === 5 + LATER_W.RB[0] * 10 && Math.abs(laterRate('RB', 15, 5) - (15 - LATER_W.RB[1] * 10)) < 1e-12 && laterRate('K', 7, 20) === 7 && laterRate('WR', 8, NaN) === 8, 'later weeks: up and down weights, no weights = no change');
    const up = { season: ros.season, weeks: { [w0]: { cols: ['rec', 'rec_yd', 'rec_fd'], p: { [wr]: [10, 150, 40] } } } }, fd = { ...settings, scoring: { ...settings.scoring, rec_fd: 1 } };
    const a = buildProjections({ ros, settings, state, news: { sleeper: up } }).players[wr], b = buildProjections({ ros, settings: fd, state, news: { sleeper: up } }).players[wr];
    ok(w1 == null || (a.weekly[w1] > r0 && Math.abs(a.weekly[w1] - laterRate('WR', r0, a.weekly[w0])) < 1e-9), 'a big number next week lifts the weeks after');
    const fdOf = l => extras(l, 'WR').rec_fd, fd0 = fdOf({ rec: 10, rec_yd: 150 }), fdR = fdOf(line(wr)) * base.players[wr].avail;
    ok(w1 == null || (Math.abs(b.weekly[w0] - a.weekly[w0] - fd0) < 1e-9 && Math.abs(b.weekly[w1] - a.weekly[w1] - (fdR + LATER_W.WR[0] * (fd0 - fdR))) < 1e-9), "first downs count in every week, from his yards and catches: Sleeper's own number for them (40 here) isn't used", `${b.weekly[w0] - a.weekly[w0]} vs ${fd0}`);
    const wetTm = ros.players[wr].team, wet = x => buildProjections({ ros, settings, state, news: { sleeper: up, week: { season: ros.season, week: w0, p: {}, wx: { adj: { [wetTm]: { WR: x } } } } } }).players[wr], dry = wet(0), storm = wet(-20);
    ok(w1 == null || (dry.weekly[w0] > 0 && Math.abs(storm.weekly[w0] - dry.weekly[w0] * 0.8) < 1e-9 && storm.wx === -20 && base.weeks.slice(1).every(w => storm.weekly[w] === dry.weekly[w])), "this week's weather moves this week only, not the weeks that follow its number (Dec 24)", `${storm.weekly[w0]} vs ${dry.weekly[w0]}, ${storm.weekly[w1]} vs ${dry.weekly[w1]}`);
    const tm = ros.players[wr].team, mk = v => ({ season: ros.season, e: { WR: { [tm === 'LA' ? 'LAR' : tm]: Object.fromEntries(base.weeks.map(w => [w, v])) } } }), E = v => buildProjections({ ros, settings, state, news: { edges: mk(v) } });
    const mates = Object.keys(ros.players).filter(id => ros.players[id].team === tm && ros.players[id].pos === 'WR'), tot = v => mates.reduce((x, id) => x + (E(v).players[id].weekly[w1] || 0) / (scoreLine(line(id), 'WR', settings.scoring) / scoreLine(line(id), 'WR', PPR) || 1), 0);
    ok(w1 == null || Math.abs(tot(4) - tot(0) - 4) < 1e-6, "a 4-point matchup for his team's receivers adds 4 PPR points across them, by share", w1 == null ? '' : tot(4) - tot(0));
    ok(w1 == null || (E(4).players[wr].weekly[w0] === base.players[wr].weekly[w0] && E(-500).players[wr].weekly[w1] === 0), 'next week is untouched by it, and no week goes below 0');
    ok(w1 == null || buildProjections({ ros, settings, state, news: { edges: { ...mk(4), season: ros.season - 1 } } }).players[wr].weekly[w1] === base.players[wr].weekly[w1], "last season's file isn't used");
  }

  // the Sleeper blend: Sleeper(league) + share x (ours - Sleeper(same scoring as ours))
  const cols = ['rec', 'rec_yd', 'rec_td', 'bonus_rec_te', 'pass_yd', 'pass_td', 'pass_int', 'rec_fd'];
  const slp = { [wr]: [6, 80, 0.5, 0, 0, 0, 0, 4], [qb]: [0, 0, 0, 0, 250, 1.5, 0.5, 0], [te]: [0.1, 1, 0, 0.1, 0, 0, 0, 0.1] };
  const sleeper = { season: ros.season, weeks: { [w0]: { cols, p: slp } } };
  const wkb = { ...week, late_out: [], blend: { QB: 0.6, RB: 0.25, WR: 0.3, TE: 0.45 }, p: { ...week.p, [te]: [9] } };
  const B = buildProjections({ ros, settings, state, news: { week: wkb, sleeper } });
  const pts = (id, sc) => cols.reduce((t, c, i) => t + (sc[c] || 0) * slp[id][i], 0);
  ok(B.sleeperWeek && Math.abs(B.players[wr].weekly[w0] - (pts(wr, settings.scoring) + 0.3 * (20 - pts(wr, PPR)))) < 1e-9 && B.players[wr].next === 'blend', "next week = Sleeper in this league's scoring, moved our share of the way");
  const fd = buildProjections({ ros, settings: { ...settings, scoring: { ...settings.scoring, rec_fd: 1 } }, state, news: { week: wkb, sleeper } });
  const fdw = extras(Object.fromEntries(cols.map((c, i) => [c, slp[wr][i]])), 'WR').rec_fd;
  ok(Math.abs(fd.players[wr].weekly[w0] - B.players[wr].weekly[w0] - fdw) < 1e-9 && fdw > 0, 'first downs count next week, at the rate his yards and catches bring');
  const six6 = { pass_yd: 0.04, pass_td: 6, pass_int: -4 }, q6 = buildProjections({ ros, settings: { ...settings, scoring: { ...PPR, pass_td: 6 } }, state, news: { week: wkb, sleeper } });
  ok(Math.abs(q6.players[qb].weekly[w0] - (pts(qb, { ...PPR, pass_td: 6 }) + 0.6 * (21 - pts(qb, six6)))) < 1e-9, '6-point passing TD leagues use the 6-point QB number, in its own scoring');
  ok(B.players[te].weekly[w0] < 1 && B.players[te].next === 'sleeper-out', 'Sleeper has him under a point: our 9 does not count');
  { // (Fable's check 37) the limits themselves: which tags keep a man out, from how many points a passing touchdown our 6-point number counts, fumbles lost, and Sleeper's one point
    const on = (sc, news) => buildProjections({ ros, settings: { ...settings, scoring: sc }, state, news }).players, tag = (t, sl) => on(PPR, { depth: { inj: { [wr]: [t, '', ''] }, out: {} }, ...(sl && { sleeper: { season: ros.season, weeks: { [w0]: { cols: ['rec_yd'], p: { [wr]: [sl] } } } } }) })[wr];
    for (const t of ['IR', 'PUP', 'NFI', 'Sus', 'Out', 'Doubtful']) ok(tag(t).weekly[w0] === 0 && tag(t).next === 'out', `${t}: 0 next week`); ok(tag('Questionable').weekly[w0] > 0, 'Questionable: not 0');
    for (const t of ['IR', 'PUP', 'NFI', 'Sus']) ok(near(tag(t, 62).weekly[w0], 6.2, 1e-9), `${t}, and Sleeper has him for 6.2 next week: he is back`); ok(['Out', 'Doubtful'].every(t => tag(t, 62).weekly[w0] === 0), 'ruled out for the week: 0 whatever Sleeper has');
    ok(tag('IR', 9).weekly[w0] === 0 && near(tag('IR', 11).weekly[w0], 1.1, 1e-9), 'on IR: back from one point up, not under it');
    const at = y => buildProjections({ ros, settings: { ...settings, scoring: PPR }, state, news: { week: { ...wkb, p: { [wr]: [20] } }, sleeper: { season: ros.season, weeks: { [w0]: { cols: ['rec_yd'], p: { [wr]: [y] } } } } } }).players[wr], low = at(9), up = at(11);
    ok(low.next === 'sleeper-out' && near(low.weekly[w0], 0.9, 1e-9) && up.next === 'blend' && near(up.weekly[w0], 1.1 + 0.3 * (20 - 1.1), 1e-9), 'our number counts once Sleeper has him at a point, not under it', JSON.stringify([low.next, low.weekly[w0], up.next, up.weekly[w0]]));
    for (const [td, mine] of [[4, 18], [4.5, 18], [5, 21], [6, 21]]) { const sc = { ...PPR, pass_td: td }, x = on(sc, { week: wkb, sleeper })[qb].weekly[w0], same = mine === 21 ? six6 : PPR; ok(near(x, pts(qb, sc) + 0.6 * (mine - pts(qb, same)), 1e-9), `${td} points a passing touchdown: our ${mine === 21 ? '6' : '4'}-point number`, x); }
    // a fumble lost: in the rest-of-season rate, in Sleeper's line for the week, and in the two scorings our own numbers are in
    const fl = ros.stats.indexOf('fum_lost'), rf = { ...ros, players: { ...ros.players, [rb]: { ...ros.players[rb], pg: ros.players[rb].pg.map((v, i) => (i === fl ? 0.25 : v)) } } }, rate = f => buildProjections({ ros: rf, settings: { ...settings, scoring: { ...PPR, fum_lost: f } }, state }).players[rb].perGame;
    ok(fl >= 0 && near(rate(-2), rate(0) - 0.5, 1e-9) && near(rate(-3), rate(0) - 0.75, 1e-9), 'fumbles lost come off his points a game, at the league\'s price', JSON.stringify([rate(0), rate(-2), rate(-3)]));
    const fc = ['pass_yd', 'pass_td', 'rec_yd', 'fum_lost'], fp = { [wr]: [0, 0, 90, 0.5], [qb]: [250, 2, 0, 0.5] }, fw = sc => on(sc, { week: wkb, sleeper: { season: ros.season, weeks: { [w0]: { cols: fc, p: fp } } } });
    ok(near(fw(PPR)[wr].weekly[w0], 8 + 0.3 * (20 - 8), 1e-9) && near(fw({ ...PPR, fum_lost: 0 })[wr].weekly[w0], 9 + 0.3 * (20 - 8), 1e-9), 'and off next week\'s, in the league\'s scoring and in the one our number is in');
    ok(near(fw({ ...PPR, pass_td: 6 })[qb].weekly[w0], 21 + 0.6 * (21 - 21), 1e-9) && near(fw(PPR)[qb].weekly[w0], 17 + 0.6 * (18 - 17), 1e-9), 'a quarterback\'s too, in both scorings', JSON.stringify([fw({ ...PPR, pass_td: 6 })[qb].weekly[w0], fw(PPR)[qb].weekly[w0]]));
  }
  // (Dec 22) the learned mix: proj.json "m" = points to add to Sleeper's number (tests/site/check_models.mjs holds it to Proj on the Stats page)
  const mixed = { ...wkb, m: { [wr]: -1.4, [qb]: 2, [te]: 3 }, mix: { form: 'test' } }, X = (sc, wk2 = mixed) => buildProjections({ ros, settings: { ...settings, scoring: sc }, state, news: { week: wk2, sleeper } }).players;
  const M1 = X(settings.scoring), M2 = X({ ...settings.scoring, rec_fd: 1 }), M6 = X({ ...PPR, pass_td: 6 }), qk = Math.max(0.8, Math.min(1.6, pts(qb, six6) / pts(qb, PPR)));
  ok(Math.abs(M1[wr].weekly[w0] - (pts(wr, settings.scoring) - 1.4)) < 1e-9 && M1[wr].next === 'mix', "next week with the mix = Sleeper in this league's scoring + m");
  ok(Math.abs(M2[wr].weekly[w0] - M1[wr].weekly[w0] - fdw) < 1e-9, 'the same points in other scoring, on top of what Sleeper projects there');
  ok(Math.abs(M6[qb].weekly[w0] - (pts(qb, { ...PPR, pass_td: 6 }) + 2 * qk)) < 1e-9 && qk > 1, "6-point passing TDs: a QB's points scaled by Sleeper's 6-point number over its 4-point one", qk);
  ok(M1[te].next === 'sleeper-out' && M1[te].weekly[w0] < 1, 'Sleeper has him under a point: the mix does not count either');
  ok(X(settings.scoring, { ...mixed, p: {} })[wr].next === 'mix', 'a player with a mix and no number of ours still gets it');
  ok(X(settings.scoring, { ...mixed, m: { [qb]: 2 } })[wr].next === 'blend', 'no mix for him: the blend');
  ok(B.players[rb].weekly[w0] === 0 && B.players[rb].next === 'sleeper-out', 'not in Sleeper\'s week at all: 0');
  const SO = buildProjections({ ros, settings, state, news: { sleeper } });
  ok(Math.abs(SO.players[wr].weekly[w0] - pts(wr, settings.scoring)) < 1e-9 && SO.players[wr].next === 'sleeper', 'no matchup model yet: Sleeper alone');
  const old = buildProjections({ ros, settings, state, news: { sleeper: { ...sleeper, season: ros.season - 1 } } });
  ok(!old.sleeperWeek && old.players[wr].weekly[w0] === base.players[wr].weekly[w0], "last season's Sleeper file is not used");

  // (Dec 24) first downs, completions and fumbles: extras.js for the coming week and the ones after it, from his projected yards, catches and carries. It took over from the audit's season rates (which counted a
  // touchdown as a first down, and left the coming week to Sleeper)
  {
    const sc = { ...PPR, rec_fd: 1, rush_fd: 0.5, fum: -1 }, F = scoring => buildProjections({ ros, settings: { ...settings, scoring }, state, news: { week: wkb, sleeper } }), F1 = F(sc), F0 = F(PPR), l = line(wr), x = extras({ ...l, rush_att: l.carries ?? l.rush_att ?? 0 }, 'WR');
    ok(near(F1.players[wr].perGame - F0.players[wr].perGame, x.rec_fd + 0.5 * x.rush_fd - 1.92 * l.fum_lost, 1e-9) && x.rec_fd > 1, 'later weeks: a receiver\'s first downs from his projected yards and catches, and fumbles from the ones he loses', `${F1.players[wr].perGame - F0.players[wr].perGame} vs ${x.rec_fd}`);
    ok([...F1.extras].sort().join() === 'fum,rec_fd,rush_fd' && !F1.unprojected.some(k => /_fd|^fum$/.test(k)) && F0.extras.length === 0, 'and they\'re listed as worked out, not as left out', JSON.stringify([F1.extras, F1.unprojected]));
    ok(buildProjections({ ros: null, settings: { ...settings, scoring: sc }, state }).extras.length === 0, 'no projections: nothing listed');
  }
  // (Dec 23, audit) Sleeper's live answer read the way build_sleeper_week.py reads it
  {
    const row = (i, more = {}) => ({ player_id: String(5000 + i), season: '2026', week: 15, player: { position: 'WR' }, stats: { rec: 4.004, rec_yd: 50, pts_ppr: 9, adp_ppr: 12, gp: 1, rank_ppr: 3, rush_yd: 0 }, ...more });
    const rows = Array.from({ length: LINES_MIN }, (_, i) => row(i)), T = sleeperLines([...rows, row(900, { player: { position: 'K' } }), row(901, { stats: { rec: 1 } }), row(902, { week: 16 })], 2026, 15);
    ok(T && T.cols.join() === 'rec,rec_yd' && Object.keys(T.p).length === LINES_MIN && T.p['5000'].join() === '4,50', 'live lines: stats only, rounded, this week\'s QB-TE with a projection', JSON.stringify(T?.cols));
    ok(sleeperLines(rows.slice(1), 2026, 15) === null && sleeperLines(rows, 2025, 15) === null && sleeperLines({ error: 1 }, 2026, 15) === null, 'live lines: a short answer, another season\'s or an error isn\'t used');
    ok(siteWeeks({ ros, settings, state }).weeks.join() === base.weeks.join() && siteWeeks({ ros: null, settings, state }).inSeason == false, 'the week the site is on, as the projections have it');
  }
  // tags left over from a game already played (found Dec 21: Sunday's inactives were 0 for the next week on Monday)
  const rl = { ...ros, lastGame: { [ros.players[wr].team]: '2026-12-20' } };
  const tagged = (when, tag) => buildProjections({ ros: rl, settings, state, news: { week: wkb, sleeper, depth: { updatedAt: when, inj: { [wr]: [tag, 'Knee', ''] }, out: {} } } }).players[wr];
  const mon = tagged('2026-12-21T10:00:00Z', 'Out'), wed = tagged('2026-12-23T10:00:00Z', 'Out'), thu = tagged('2026-12-24T10:00:00Z', 'Out');
  ok(mon.weekly[w0] === B.players[wr].weekly[w0] && mon.injury === null && mon.lastWeekTag === 'Out', "Monday after a Sunday game: Sunday's Out tag doesn't count for next week");
  ok(wed.injury === null && thu.weekly[w0] === 0 && thu.injury === 'Out', "Wednesday morning (before the practice reports) it still doesn't; Thursday it does");
  const st = (when, last) => staleTag('Out', when, last), wk16 = ['2026-12-18', '2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23'];
  ok(wk16.every(x => st(x, '2026-12-17')) && !st('2026-12-24', '2026-12-17'), 'a Thursday-night Out tag stays stale through the weekend to Wednesday');
  ok(['2026-12-17', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22'].every(g => st('2026-12-23', g) && !st('2026-12-24', g)), 'every team in a week turns over on the same Thursday');
  ok(st('2026-12-24', '2026-12-23') && !st('2026-12-31', '2026-12-23'), 'a Wednesday game waits for the next Thursday');
  ok(!staleTag('IR', '2026-12-18', '2026-12-17') && !staleTag('Out', '2026-12-18', undefined), 'IR is never stale; no game date: the tag counts');
  ok(tagged('2026-12-21T10:00:00Z', 'IR').weekly[w0] === B.players[wr].weekly[w0], 'on IR but Sleeper has him back: the projection stands');
  const irOut = buildProjections({ ros: rl, settings, state, news: { week: wkb, depth: { updatedAt: '2026-12-21T10:00:00Z', inj: { [wr]: ['IR', '', ''] }, out: {} } } }).players[wr];
  ok(irOut.weekly[w0] === 0 && irOut.injury === 'IR', 'on IR with no word from Sleeper: 0, however recent his last game');

  // a week with most games over: the site moves to the next one; the last fantasy week never drops
  const teams = [...new Set(Object.values(ros.players).map(p => p.team))], cut = (n, r) => ({ ...r, byes: r.byes || {}, players: Object.fromEntries(Object.entries(r.players).map(([id, p]) => [id, teams.indexOf(p.team) < n ? { ...p, games: p.games.filter(w => w !== w0) } : p])) });
  const most = buildProjections({ ros: cut(teams.length - 1, ros), settings, state }), few = buildProjections({ ros: cut(1, ros), settings, state });
  ok(base.weeks.length < 2 || (most.nextWeek === base.weeks[1] && most.overWeek === w0 && !most.weeks.includes(w0)), 'most of the week is over: next week is the week after');
  ok(few.nextWeek === w0 && few.overWeek === null, 'after Thursday night: still this week');
  const end = buildProjections({ ros: cut(teams.length - 1, { ...ros, asofWeek: 16, players: Object.fromEntries(Object.entries(ros.players).map(([id, p]) => [id, { ...p, games: teams.indexOf(p.team) === teams.length - 1 ? [17] : [] }])) }), settings, state });
  ok(end.nextWeek === 17, "the season's last fantasy week stays until it's over");
  const zid = Object.keys(ros.players).find(id => base.players[id]?.weekly[w0] > 0 && ros.players[id].pos === 'WR');
  const rz = { ...ros, players: { ...ros.players, [zid]: { ...ros.players[zid], pg: ros.players[zid].pg.map(() => 0) } } };
  const Z = buildProjections({ ros: rz, settings, state, news: { week: { season: ros.season, week: w0, p: { [zid]: [7.5] } } } });
  ok(Z.players[zid].weekly[w0] === 7.5, 'no ROS stat line: the matchup value is used as is');
  const S = buildProjections({ ros, settings, state, news: { week: { ...week, week: w0 + 1 } } });
  ok(!S.weekModel && S.players[wr].weekly[w0] === base.players[wr].weekly[w0], 'a matchup file for another week is not used');
  ok(Object.values(P.players).every(p => Object.values(p.weekly).every(Number.isFinite) && Math.abs(p.ros - Object.values(p.weekly).reduce((a, b) => a + b, 0)) < 1e-9), 'every week finite; ROS = sum of the weeks');
}

// ---------- Cheat Sheet ----------
{
  const tk = buildValueTable({ ros, values, names, settings, state, kdst: kdstJson() });
  const mine = state.teams[0].teamId, other = state.teams[1].teamId;
  const R = cheatSheet(tk, { mode: 'ros', mine }), all = CHEAT_POS.flatMap(p => R.byPos[p]);
  ok(CHEAT_POS.every(p => R.byPos[p].length > 0 && R.byPos[p].length <= CHEAT_DEPTH[p]), 'cheat sheet: every position listed (QB RB WR TE K DST), capped', CHEAT_POS.map(p => R.byPos[p].length).join());
  ok(CHEAT_POS.every(p => R.byPos[p].every((x, i, a) => x.rank === i + 1 && (!i || a[i - 1].pts >= x.pts) && x.pts > 0 && Number.isFinite(x.pts))), 'ranked by projected points, no NaN');
  ok(all.every(x => x.pts === tk.proj.players[x.id].ros), 'ROS = the sum of the fantasy weeks left');
  const own = id => state.teams.find(t => t.roster.includes(id) || t.ir.includes(id))?.teamId ?? null;
  ok(all.every(x => x.status === (own(x.id) == null ? 'free' : own(x.id) === mine ? 'mine' : 'other')), 'status: yours / free agent / another team (IR counts as rostered)');
  ok(all.some(x => x.status === 'mine') && all.some(x => x.status === 'free') && all.some(x => x.status === 'other'), 'all three kinds appear');
  const w = tk.proj.weeks[tk.proj.weeks.length - 1], W = cheatSheet(tk, { mode: 'week', week: w, mine });
  ok(W.week === w && CHEAT_POS.every(p => W.byPos[p].every(x => x.pts === tk.proj.players[x.id].weekly[w] && x.pts > 0)), `weekly: week ${w}'s projection, no one without a game`);
  ok(cheatSheet(tk, { mode: 'week', week: 99, mine }).week === tk.proj.nextWeek, 'weekly: a week outside the season falls back to next week');
  const V = cheatSheet(tk, { mode: 'ros', mine, vs: other }), vall = CHEAT_POS.flatMap(p => V.byPos[p]);
  ok(vall.some(x => x.status === 'vs') && vall.filter(x => x.status === 'vs').every(x => own(x.id) === other), 'compare with a team: its players marked');
  const H = cheatSheet(tk, { mode: 'ros', mine, hideOthers: true }), hall = CHEAT_POS.flatMap(p => H.byPos[p]);
  ok(hall.length > 0 && hall.every(x => x.status === 'mine' || x.status === 'free'), 'hide others: only yours and free agents');
  const HV = cheatSheet(tk, { mode: 'ros', mine, vs: other, hideOthers: true });
  ok(CHEAT_POS.flatMap(p => HV.byPos[p]).every(x => x.status === 'mine' || x.status === 'vs'), 'hide others when comparing: yours and theirs');
  const rFA = R.byPos.WR.find(x => x.status === 'free'), hFA = H.byPos.WR.find(x => x.id === rFA?.id);
  ok(rFA && hFA && hFA.rank === rFA.rank, 'hidden rows keep the full ranking numbers');
  const U = cheatSheet(tk, { mode: 'ros', mine, hideOthers: true, synced: false });
  ok(CHEAT_POS.every(p => U.byPos[p].length === R.byPos[p].length) && CHEAT_POS.flatMap(p => U.byPos[p]).every(x => x.status === 'none'), 'no league synced: nobody marked, nothing hidden');
  // byes: a week his team doesn't play; a week he alone is out (injured) isn't a bye
  {
    const wk = [15, 16, 17], P = (id, team, pts) => ({ id, pos: 'WR', nflTeam: team, perGame: 10, weekly: Object.fromEntries(wk.map((w, i) => [w, pts[i]])), ros: pts.reduce((a, b) => a + b, 0) });
    const players = { a: P('a', 'AAA', [10, 0, 10]), b: P('b', 'AAA', [10, 10, 10]), c: P('c', 'BBB', [10, 0, 10]), d: P('d', 'BBB', [10, 0, 10]) };
    const fake = { proj: { weeks: wk, nextWeek: 15, players }, rows: Object.values(players).map(p => ({ id: p.id, name: p.id, pos: 'WR', nflTeam: p.nflTeam, owner: null })) };
    const by = Object.fromEntries(cheatSheet(fake, { mode: 'ros' }).byPos.WR.map(x => [x.id, x.bye]));
    ok(by.a === null && by.b === null && by.c === 16 && by.d === 16, 'bye = a week his NFL team has no game; an injured week on a playing team is not a bye', JSON.stringify(by));
  }
  const N = cheatSheet(tk, { mode: 'ros' });
  ok(CHEAT_POS.flatMap(p => N.byPos[p]).every(x => x.status !== 'mine'), 'no team picked: nothing marked yours');
}

console.log(fails.length ? `FAILED:\n${fails.map(f => `  ${f}`).join('\n')}` : '');
console.log(`${pass} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
