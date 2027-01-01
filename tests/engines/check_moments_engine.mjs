// The rules behind the season-moments fixes (Dec 22, 2026), on small made-up cases: which games have kicked off, lineups around players who have
// started, weeks that are over, the league's real week and playoff field, odds that are settled, and data that is old. No network, no data files.
//   node tests/engines/check_moments_engine.mjs
import { gameClock, fileClock, playedSince, weekInProgress, easternDay } from '../../assets/js/engines/gameClock.js';
import { weekLineup, teamWeek, optimalLineup, rosLineupPoints, lineupMoves, lateFlex } from '../../assets/js/engines/lineup.js';
import { buildProjections, fantasyWeeks, playoffRounds, injuryStatus, DEFAULT_SETTINGS } from '../../assets/js/engines/vorp.js';
import { playoffOdds, powerRankings, certain, recorded, weekGames, winChance, chanceWithout, WIN_V, LIVE_SHARE, titleOdds, winnersFirst } from '../../assets/js/engines/leagueMath.js';
import { waiverBoards } from '../../assets/js/engines/waivers.js';
import { dataStatus, noteLines, OLD_FILE_MS } from '../../assets/js/engines/freshness.js';
import { leagueWeek, playoffWeeks, playoffField, syncSleeper, SEASON_OVER } from '../../assets/js/adapters/sleeper.js';
import { espnToState } from '../../assets/js/adapters/espn.js';
import { isOld, readLeague } from '../../assets/js/sync.js';
import { lineupImpact } from '../../assets/js/engines/trade.js';
import { leaguePack } from '../../assets/js/views/stats.js';
import { save, load } from '../../assets/js/state/leagueState.js';
import fs from 'node:fs';
import * as F from '../state/fixtures.mjs';
import { makeIndex } from '../../assets/js/adapters/players.js';

let pass = 0; const fails = []; const ok = (c, n, x = '') => { if (c) pass++; else fails.push(`${n}${x !== '' ? ` (${x})` : ''}`); };
const near = (a, b) => Math.abs(a - b) < 1e-9, J = JSON.stringify;

// ---------- the clock ----------
const g = (week, status, date, home, away) => ({ week, status, date, home, away }), sat = new Date('2026-12-26T18:00Z');
const rows = [g(15, 'complete', '2026-12-20', 'KC', 'LAR'), g(15, 'complete', '2026-12-21', 'BUF', 'DEN'), g(16, 'complete', '2026-12-24', 'PHI', 'HOU'), g(16, 'pre_game', '2026-12-25', 'CHI', 'GB'), g(16, 'in_game', '2026-12-26', 'IND', 'CIN'), g(16, 'pre_game', '2026-12-26', 'MIN', 'WAS'), g(16, 'pre_game', '2026-12-28', 'DET', 'NYG')];
const C = gameClock(rows, sat);
ok(C.state(16, 'HOU') === 'done' && C.state(16, 'IND') === 'live' && C.state(16, 'MIN') === 'pre', 'a game is done, on, or still to come');
ok(C.state(16, 'GB') === 'done', "yesterday's game counts as played even if Sleeper's status is behind");
ok(C.state(15, 'LA') === 'done' && C.state(15, 'LAR') === 'done', 'the Rams under either code');
ok(C.state(16, 'KC') === 'bye' && C.state(16, '') === null && C.state(16, 'XYZ') === null, 'no game that week is a bye; no team is nothing');
ok(C.weekOver(15) && !C.weekOver(16) && !C.weekOver(17) && C.anyStarted(16) && !C.anyStarted(17), 'week over, under way, not begun');
ok(gameClock([]) === null && gameClock(null) === null && gameClock({}) === null, 'no schedule: no clock');
ok(gameClock([g(16, 'in_game', '2026-12-27', 'A', 'B')], new Date('2026-12-28T05:30Z')).state(16, 'A') === 'live', 'a Sunday game still on after midnight Eastern is still on');
ok(gameClock([g(16, 'in_game', '2026-12-27', 'A', 'B')], new Date('2026-12-29T15:00Z')).weekOver(16), "a status stuck on in_game doesn't hold the week open for days");
ok(easternDay(new Date('2026-12-28T03:00Z')) === '2026-12-27' && easternDay(new Date('2026-09-14T03:59Z')) === '2026-09-13', "10 pm Sunday is still Sunday, in winter and in daylight time");
const ros1 = { players: { a: { team: 'HOU', games: [17, 18] }, b: { team: 'LA', games: [16, 17, 18] }, c: { team: 'KC', games: [17, 18] } }, byes: { HOU: [], LA: [], KC: [16] }, lastGame: { HOU: '2026-12-24' } }, FC = fileClock(ros1);
ok(!FC.live && FC.state(16, 'HOU') === 'done' && FC.state(16, 'LAR') === 'pre' && FC.state(16, 'KC') === 'bye' && FC.date(16, 'HOU') === '2026-12-24', "without the schedule, the morning's file tells who has played");
ok(playedSince(C, 16, '2026-12-24T20:00Z') && playedSince(C, 16, '2026-12-26T17:00Z') && !playedSince(gameClock(rows.slice(0, 3), sat), 16, '2026-12-25T12:00Z') && !playedSince(null, 16, '2026-12-24T20:00Z'), 'a kickoff since the last sync');

// ---------- lineups around players who've started ----------
const slots = [{ slot: 'QB', count: 1, eligible: ['QB'] }, { slot: 'RB', count: 2, eligible: ['RB'] }, { slot: 'WR', count: 1, eligible: ['WR'] }, { slot: 'FLEX', count: 1, eligible: ['RB', 'WR', 'TE'] }];
const P = { q1: ['QB', 20], q2: ['QB', 18], r1: ['RB', 15], r2: ['RB', 12], r3: ['RB', 10], w1: ['WR', 14], w2: ['WR', 9], w3: ['WR', 11] }, pts = id => (P[id] ? { pos: P[id][0], value: P[id][1] } : null), ids = Object.keys(P);
const spot = (slot, playerId, points) => ({ slot, playerId, points }), spots = [spot('QB', 'q2', 7.5), spot('RB', 'r3', 0), spot('RB', 'r2', 0), spot('WR', 'w1', 0), spot('FLEX', 'w2', 22.1)], on = new Set(['q2', 'q1', 'w2', 'w3']);
const L = weekLineup(ids, pts, slots, spots, id => on.has(id)), by = Object.fromEntries(L.lineup.map(x => [x.id, x]));
ok(by.q2?.held && by.q2.pts === 7.5 && by.w2?.held && by.w2.slot === 'FLEX' && by.w2.pts === 22.1, 'starters who have started keep their spot and their points');
ok(!by.q1 && !by.w3 && J(L.late.sort()) === '["q1","w3"]', "bench players who've started can't be put in");
ok(by.r1 && by.r2 && !by.r3 && by.w1 && near(L.scored, 29.6) && near(L.total, 29.6 + 15 + 12 + 14), 'open spots go to the best players left; the total is points so far plus theirs', J(L));
ok(J(L.lineup.map(x => x.slot)) === '["QB","RB","RB","WR","FLEX"]', 'in the league\'s slot order');
ok(weekLineup(ids, pts, slots, [spot('QB', 'q2', null)], id => id === 'q2').unread === 1, 'points not read yet are counted as such');
ok(weekLineup(['r1'], pts, slots, [spot('QB', 'gone', 12)], id => id === 'gone').lineup[0].id === 'gone', 'a starter who has played and was dropped since still counts');
ok(J(teamWeek(ids, pts, slots, null)) === J(optimalLineup(ids, pts, slots)), 'no game yet: the usual best lineup');
// (Dec 24) the lineup set in the app against the best one
{
  const best = optimalLineup(ids, pts, slots), same = lineupMoves(best, [spot('QB', 'q1'), spot('RB', 'r2'), spot('RB', 'r1'), spot('WR', 'w3'), spot('FLEX', 'w1')], pts), mv = lineupMoves(best, [spot('QB', 'q2'), spot('RB', 'r1'), spot('RB', 'r3'), spot('WR', 'w1'), spot('FLEX', null)], pts);
  ok(near(same.gain, 0) && !same.start.length && !same.sit.length && same.empty === 0, 'the same players in other spots: nothing to change', J(same));
  ok(J(mv.start) === '["q1","r2","w3"]' && J(mv.sit) === '["q2","r3"]' && mv.empty === 1 && near(mv.gain, best.total - (18 + 15 + 10 + 14)), 'who comes in, who sits, an empty spot, and the points between them', J(mv));
  const M2 = lineupMoves(L, spots, pts); ok(J(M2.start) === '["r1"]' && J(M2.sit) === '["r3"]' && near(M2.gain, 5), "once games are on only players still to play are named", J(M2));
  // the latest game in the FLEX: r1 Monday, r2 Thursday, w1 Thursday, w3 Sunday
  const posOf = id => P[id][0], dayIs = d => id => d[id] || '', d1 = dayIs({ q1: '2026-12-27', r1: '2026-12-28', r2: '2026-12-24', w1: '2026-12-24', w3: '2026-12-27' }), at = l => Object.fromEntries(l.map(x => [x.id, x.slot]));
  const lf = lateFlex(best.lineup, slots, posOf, d1), S1 = at(best.lineup), S2 = at(lf.lineup); ok(S1.w3 === 'FLEX' && J(S1) === J(S2) && !lf.moved.length, "a Sunday receiver in the FLEX with a Thursday one at WR stays there", J(S2));
  const l2 = lateFlex(best.lineup, slots, posOf, dayIs({ w1: '2026-12-28', w3: '2026-12-24', r1: '2026-12-29' })); ok(at(l2.lineup).w1 === 'FLEX' && at(l2.lineup).w3 === 'WR' && at(l2.lineup).r1 === 'RB' && near(l2.lineup.reduce((a, x) => a + x.pts, 0), best.total) && J(l2.moved) === '[["w3","WR","w1","FLEX"]]', 'Thursday to WR, Monday to the FLEX; a back stays, since no receiver can take his spot; same points', J(l2));
  ok(!lateFlex(best.lineup, slots, posOf, dayIs({ w1: '2026-12-28' })).moved.length && !lateFlex(best.lineup.map(x => (x.id === 'w3' ? { ...x, held: true } : x)), slots, posOf, dayIs({ w1: '2026-12-28', w3: '2026-12-24' })).moved.length, "a day that isn't known, or a player who has kicked off: left where he is");
  ok(lineupMoves(best, null, pts) === null && lineupMoves(best, [], pts) === null && lineupMoves(best, [spot('QB', null)], pts) === null, 'no lineup read, or nobody in it (best ball): nothing said');
  ok(near(lineupMoves(best, [spot('QB', 'gone'), spot('RB', 'r1'), spot('RB', 'r2'), spot('WR', 'w1'), spot('FLEX', 'w3')], pts).gain, 20), 'a starter without a projection counts 0');
}
const state0 = { syncedAt: '2026-12-24T18:00Z', lineups: { week: 16, teams: { 1: [spot('QB', 'h', 0), spot('RB', 'i', 0)] } } }, teamOf = id => ({ h: 'HOU', i: 'IND', m: 'MIN' }[id] || ''), old = weekInProgress({ state: state0, clock: C, week: 16, teamOf, fresh: false }), now = weekInProgress({ state: state0, clock: C, week: 16, teamOf });
ok(old.of('1').spots.every(x => x.points === null) && now.of('1').spots.every(x => x.points === 0) && old.known && old.stateOf('m') === 'pre', "a league that couldn't be read since a kickoff: no 0 passes for a score");
ok(weekInProgress({ state: state0, clock: C, week: 17, teamOf }) === null && weekInProgress({ state: { ...state0, lineups: undefined }, clock: C, week: 16, teamOf }).known === false, 'nothing to hold before a week begins; unknown lineups are said to be unknown');

// ---------- weeks ----------
const st = o => ({ teams: 6, startWeek: 15, ...o }), fw = o => fantasyWeeks({ playoffs: st(o) });
ok(fw({}).end === 17 && fw({ weeks: 6 }).end === 18 && fw({ teams: 4, startWeek: 14, weeks: 4 }).end === 17 && fw({ teams: 4, startWeek: 15 }).end === 16 && fw({ teams: 0 }).end === 14, 'one-week rounds, two-week rounds (capped at Week 18), no playoffs');
ok(playoffRounds(6) === 3 && playoffRounds(4) === 2 && playoffRounds(0) === 0 && playoffWeeks({ playoff_teams: 4, playoff_round_type: 2 }) === 4 && playoffWeeks({ playoff_teams: 6, playoff_round_type: 1 }) === 4 && playoffWeeks({ playoff_teams: 6 }) === 3, "Sleeper's round types");
const lw = (season, status, nfl) => leagueWeek({ season, status }, nfl), nf = (season, season_type, week) => ({ season, season_type, week });
ok(lw('2026', 'in_season', nf('2026', 'regular', 9)) === 9 && lw('2026', 'complete', nf('2026', 'regular', 18)) === 18 && lw('2026', 'in_season', { season: '2026', week: 9 }) === 9, "in season: Sleeper's week");
ok(lw('2026', 'complete', nf('2026', 'post', 2)) === SEASON_OVER && lw('2026', 'post_season', nf('2026', 'post', 1)) === SEASON_OVER && lw('2026', 'complete', nf('2026', 'off', 0)) === SEASON_OVER && lw('2025', 'complete', nf('2026', 'regular', 3)) === SEASON_OVER && lw('2025', 'in_season', nf('2026', 'regular', 3)) === SEASON_OVER, "January's NFL playoff weeks and the off-season aren't the league's Week 1");
ok(lw('2027', 'in_season', nf('2027', 'pre', 2)) === 0 && lw('2027', 'pre_draft', nf('2027', 'off', 0)) === 0 && lw('2027', 'pre_draft', nf('2026', 'post', 3)) === 0, "August's preseason weeks aren't league weeks");

// ---------- the playoff field ----------
const T = (teamId, wins, division = null, pf = 100) => ({ teamId, division, record: { wins, losses: 14 - wins, ties: 0 }, pf }), m = (r, n, t1, t2, x = {}) => ({ r, m: n, t1, t2, ...x });
const six = 'ABCDEFGHIJ'.split('').map((x, i) => T(x, 13 - i)), B6 = [m(1, 1, 'D', 'E'), m(1, 2, 'F', 'C'), m(2, 3, 'A', null, { t2_from: { w: 1 } }), m(2, 4, 'B', null, { t2_from: { w: 2 } }), m(2, 5, null, null, { p: 5, t1_from: { l: 1 }, t2_from: { l: 2 } })];
ok(J(playoffField(B6, six, 6)) === J({ teams: [...'ABCDEF'], byes: ['A', 'B'], seeded: true }), 'six teams, two byes');
ok(playoffField([B6[0], B6[1], m(2, 3, null, null), m(2, 4, null, null)], six, 6).seeded, "a re-seeded league's second round is blank: the byes still come out");
const div = [T('A', 11, '1'), T('B', 10, '1'), T('C', 9, '1'), T('D', 8, '1'), T('X', 6, '2'), T('Y', 5, '2')];
ok(J(playoffField([m(1, 1, 'A', 'C'), m(1, 2, 'B', 'X')], div, 4).teams) === '["A","X","B","C"]', 'division winners first, when the bracket says so');
ok(J(playoffField([m(1, 1, 'A', 'D'), m(1, 2, 'B', 'C')], div, 4).teams) === '["A","B","C","D"]', 'by record, when the bracket says so');
ok(playoffField([m(1, 1, 'A', 'B'), m(1, 2, 'C', 'Y')], div, 4).seeded === false && playoffField([], div, 4) === null && playoffField(null, div, 4) === null, 'set by hand: who is in, without numbers; no bracket: nothing');
// a real bracket (2024, a league without divisions): the commissioner gave the last spot to a team with more points and a worse record
const swap = playoffField([m(1, 1, 'D', 'E'), m(1, 2, 'G', 'C', { t1_original: 'F' }), m(2, 3, 'A', 'D'), m(2, 4, 'B', 'C'), m(2, 5, 'E', 'G', { p: 5 }), m(3, 6, 'D', 'C', { p: 1, t1_from: { w: 3 }, t2_from: { w: 4 } }), m(3, 7, 'A', 'B', { p: 3, t1_from: { l: 3 }, t2_from: { l: 4 } })], six, 6);
ok(J([...swap.teams].sort()) === '["A","B","C","D","E","G"]' && J([...swap.byes].sort()) === '["A","B"]' && !swap.seeded, "a commissioner's swap: the bracket's teams and byes, no seed numbers", J(swap));

// ---------- a week's games and the chance to win (Dec 24) ----------
{
  const near = (a, b, e = 1e-6) => Math.abs(a - b) < e, c = (t1, l1, t2, l2) => winChance({ total: t1, left: l1 }, { total: t2, left: l2 });
  // (Dec 24, review) the chance with the lineup as set, when all that's left is what the change would add (Monday night, the last starter is out), and with nobody left on either side
  { const me = { total: 110, left: 12, chance: 0.6 }, opp = { total: 105, left: 9 }; ok(near(chanceWithout(me, opp, 12), c(98, 0, 105, 9)) && chanceWithout(me, opp, 12) < 0.5 && near(chanceWithout(me, opp, 5), c(105, 7, 105, 9)), 'the chance without a change that is all that is left to play', String(chanceWithout(me, opp, 12)));
    ok(chanceWithout(me, { total: 105, left: 0 }, 12) === 0 && chanceWithout(me, { total: 98, left: 0 }, 12) === 0.5 && chanceWithout({ ...me, chance: null }, opp, 5) === null && chanceWithout(me, opp, 13) === null && chanceWithout(undefined, opp, 5) === null, 'nobody left: it is over; not known: nothing said'); }
  ok(near(c(100, 100, 100, 100), 0.5) && near(c(110, 100, 100, 100) + c(100, 100, 110, 100), 1) && near(c(100 + Math.sqrt(WIN_V * 200), 100, 100, 100), 0.841345, 1e-5), 'win chance: even is 50%, both sides add to 100%, one spread ahead is 84%');
  ok(c(101, 0, 100, 0) === 1 && c(100, 0, 101, 0) === 0 && c(100, 0, 100, 0) === 0.5 && c(110, 10, 100, 10) > c(110, 100, 100, 100), 'nothing left to come: won or lost; the same lead is worth more late');
  const sl = [{ slot: 'RB', count: 2, eligible: ['RB'] }], S = { teams: [{ teamId: 'A', roster: ['a1', 'a2'], ir: [] }, { teamId: 'B', roster: ['b1', 'b2'], ir: [] }], players: {}, settings: { ...DEFAULT_SETTINGS, starterSlots: sl, playoffs: { teams: 4, startWeek: 15, byes: 0 } }, matchups: [{ week: 14, matchupId: 1, teamId: 'A', points: 0 }, { week: 14, matchupId: 1, teamId: 'B', points: 0 }, { week: 14, matchupId: null, teamId: 'C', points: 0 }] };
  const proj = { players: Object.fromEntries([['a1', 20], ['a2', 10], ['b1', 14], ['b2', 12]].map(([i, v]) => [i, { pos: 'RB', weekly: { 14: v, 15: v } }])) }, g0 = weekGames(S, proj, 14);
  ok(g0.length === 1 && g0[0].a.total === 30 && g0[0].b.total === 26 && near(g0[0].a.chance, c(30, 30, 26, 26)) && near(g0[0].a.chance + g0[0].b.chance, 1), "a week's games: best lineups, chances that add up, no game for a team without one", J(g0));
  const spots = { A: [{ slot: 'RB', playerId: 'a1', points: 31 }, { slot: 'RB', playerId: 'a2', points: null }], B: [{ slot: 'RB', playerId: 'b1', points: 3 }, { slot: 'RB', playerId: 'b2', points: null }] }, now = (st, sp = spots) => ({ week: 14, started: i => i in st, stateOf: i => st[i] || 'pre', of: t => ({ week: 14, started: i => i in st, spots: sp[t] }) });
  const g1 = weekGames(S, proj, 14, now({ a1: 'done', b1: 'live' }))[0]; ok(g1.a.total === 41 && g1.a.left === 10 && g1.b.total === 3 + 12 + LIVE_SHARE * 14 && g1.b.left === 12 + LIVE_SHARE * 14, 'games on: points so far, who is left, and half the projection of a player in a game now', J(g1));
  const done = weekGames(S, proj, 14, now({ a1: 'done', a2: 'done', b1: 'done', b2: 'live' }, { A: spots.A.map(x => ({ ...x, points: x.points ?? 5 })), B: spots.B.map(x => ({ ...x, points: x.points ?? 5 })) }))[0]; ok(done.a.chance < 1 && done.a.chance > 0.99, "a player still in a game: not won yet", done.a.chance);
  ok(weekGames(S, proj, 14, now({ a1: 'done' }, { A: null, B: null }))[0].a.chance === null && weekGames(S, proj, 14, now({ a1: 'done', a2: 'done' }))[0].a.chance === null, "a lineup or points that haven't been read: no chance shown");
  const po = { ...S, matchups: S.matchups.map(m => ({ ...m, week: 15 })) }; ok(weekGames(po, proj, 15)[0].a.chance > 0.5 && weekGames({ ...po, settings: { ...po.settings, playoffs: { ...po.settings.playoffs, weeks: 4 } } }, proj, 15)[0].a.chance === null, 'a two-week playoff round: one week does not decide it, so no chance');
}

// ---------- title odds (Dec 24) ----------
{
  const pl = {}, teams = Array.from({ length: 8 }, (_, i) => { pl[`p${i + 1}`] = { pos: 'RB', weekly: { 15: 120 - 4 * i, 16: 120 - 4 * i, 17: 120 - 4 * i } }; return { teamId: String(i + 1), name: String(i + 1), roster: [`p${i + 1}`], ir: [], pf: 1500 - i, record: { wins: 12 - i, losses: 2 + i, ties: 0 } }; });
  const proj = { players: pl, weeks: [15, 16, 17], inSeason: true }, g = (w, k, a, b, x = 0, y = 0) => [{ week: w, matchupId: k, teamId: a, points: x }, { week: w, matchupId: k, teamId: b, points: y }];
  const st = (cw, n, ms, more = {}) => ({ season: 2026, currentWeek: cw, teams, players: {}, settings: { ...DEFAULT_SETTINGS, starterSlots: [{ slot: 'RB', count: 1, eligible: ['RB'] }], playoffs: { teams: n, startWeek: 15, byes: n === 6 ? 2 : 0, ...more } }, bracket: { teams: teams.slice(0, n).map(t => t.teamId), byes: n === 6 ? ['1', '2'] : [], seeded: true }, matchups: ms });
  const sum = o => Object.values(o).reduce((a, x) => a + x, 0), one = o => o && Math.abs(sum(o) - 1) < 1e-9, r1 = [...g(15, 1, '3', '6', 90, 100), ...g(15, 2, '4', '5', 99, 80)], W = (a, b) => winChance({ total: 124 - 4 * a, left: 124 - 4 * a }, { total: 124 - 4 * b, left: 124 - 4 * b });
  const A = titleOdds(st(15, 6, [...g(15, 1, '3', '6'), ...g(15, 2, '4', '5'), ...g(15, 3, '7', '8')]), proj), B = titleOdds(st(16, 6, [...r1, ...g(16, 1, '1', '4'), ...g(16, 2, '2', '6'), ...g(16, 3, '3', '5')]), proj), C = titleOdds(st(17, 6, [...r1, ...g(16, 1, '1', '4', 100, 90), ...g(16, 2, '2', '6', 90, 100), ...g(17, 1, '1', '6'), ...g(17, 2, '4', '2')]), proj);
  ok(one(A) && A[1] > A[2] && A[2] > A[3] && A[3] > A[6] && A[7] === 0 && A[8] === 0, 'title odds: add up to 100%, byes and better lineups lead, a team outside the playoffs has none', J(A));
  ok(one(B) && B[3] === 0 && B[5] === 0 && Math.abs(B[1] - W(1, 4) * (W(2, 6) * W(1, 2) + (1 - W(2, 6)) * W(1, 6))) < 1e-9, 'semifinals: his game, then whoever comes out of the other one; losers are out', J(B));
  ok(one(C) && Math.abs(C[1] - W(1, 6)) < 1e-9 && C[2] === 0 && C[4] === 0, 'the final: the chance to win that game', J(C));
  const over = titleOdds(st(18, 6, [...r1, ...g(16, 1, '1', '4', 100, 90), ...g(16, 2, '2', '6', 90, 100), ...g(17, 1, '1', '6', 80, 120)]), proj); ok(over && over[6] === 1 && sum(over) === 1, 'over: the winner has it', J(over));
  const re = titleOdds(st(16, 6, [...r1, ...g(16, 1, '1', '6'), ...g(16, 2, '2', '4')]), proj); ok(one(re) && Math.abs(re[1] - W(1, 6) * (W(2, 4) * W(1, 2) + (1 - W(2, 4)) * W(1, 4))) < 1e-9, 'a league that re-seeded: the games it really has', J(re));
  ok(one(titleOdds(st(15, 8, [...g(15, 1, '1', '8'), ...g(15, 2, '2', '7'), ...g(15, 3, '3', '6'), ...g(15, 4, '4', '5')]), proj)) && one(titleOdds(st(15, 4, [...g(15, 1, '1', '4'), ...g(15, 2, '2', '3')]), proj)), '8 and 4 team brackets');
  ok([st(16, 6, [...g(15, 1, '3', '6', 90, 90), ...g(15, 2, '4', '5', 99, 80)]), st(15, 6, []), { ...st(15, 6, g(15, 1, '3', '6')), bracket: null }, st(15, 6, [...g(15, 1, '3', '6'), ...g(15, 2, '4', '5')], { weeks: 6 }), st(15, 6, g(15, 1, '3', '6'))].every(x => titleOdds(x, proj) === null), 'a tie, no games read, no bracket, two-week rounds or a missing game: no odds rather than wrong ones');
}

// ---------- odds ----------
const team = (id, w, l, pf) => ({ teamId: id, name: id, record: { wins: w, losses: l, ties: 0 }, pf, pa: 0, roster: [], ir: [], division: null });
const season = (extra = {}) => ({ syncedAt: '2026-12-15T15:00Z', currentWeek: 14, season: 2026, settings: { ...DEFAULT_SETTINGS, numTeams: 4, playoffs: { teams: 2, startWeek: 15, byes: 0 } }, players: {},
  teams: [team('A', 10, 3, 1500), team('B', 7, 6, 1400), team('C', 7, 6, 1390), team('D', 2, 11, 1100)],
  matchups: [...Array.from({ length: 13 }, (_, i) => [['A', 110 + i], ['D', 85], ['B', 100 + i], ['C', 99 + i]].map(([t, p], j) => ({ week: i + 1, matchupId: j < 2 ? 1 : 2, teamId: t, points: p, starters: [], starterPoints: [] }))).flat(),
    ...[['A', 80, 1], ['C', 120, 1], ['B', 130, 2], ['D', 90, 2]].map(([t, p, k]) => ({ week: 14, matchupId: k, teamId: t, points: p, starters: [], starterPoints: [] }))], ...extra });
const w14 = s => gameClock([g(14, s, '2026-12-13', 'KC', 'BUF'), g(14, s === 'complete' ? s : 'pre_game', '2026-12-14', 'PHI', 'DAL')], new Date('2026-12-15T15:00Z'));
const O = playoffOdds(season(), { sims: 400 }), pc = id => O.odds[id];
ok(pc('A').settled === 'in' && pc('D').settled === 'out' && pc('B').settled === null && pc('C').settled === null, 'settled only when nothing left can change it', J(O.odds));
const over = playoffOdds(season(), { sims: 400, clock: w14('complete') });
ok(over.weeksLeft === 0 && J(Object.entries(over.odds).map(([k, o]) => [k, o.playoff, o.settled])) === '[["A",1,"in"],["B",1,"in"],["C",0,"out"],["D",0,"out"]]', "the last week is over: its real scores decide, before the league's records move on", J(over.odds));
ok(playoffOdds({ ...season(), syncedAt: '2026-12-14T23:00Z' }, { sims: 50, clock: w14('complete') }).weeksLeft === 1, "scores read before the week ended don't decide it");
const tie = season(); tie.matchups.filter(x => x.week === 14 && x.matchupId === 2).forEach(x => { x.points = 100; }); tie.matchups.find(x => x.week === 14 && x.teamId === 'C').points = 70;
ok(playoffOdds(tie, { sims: 50, clock: w14('complete') }).odds.B.playoff === 1, 'a real tie is half a win each: B 7.5, C 7');
const moved = season(); moved.teams = [team('A', 10, 4, 1580), team('B', 8, 6, 1530), team('C', 8, 6, 1510), team('D', 2, 12, 1190)];
ok(recorded(moved).weeks === 14 && playoffOdds(moved).status === 'final', "records that already count Week 14 aren't played again");
ok(recorded({ ...season(), teams: season().teams.map((t, i) => (i ? t : team('A', 11, 3, 1500))) }).weeks === 13, "a win a commissioner added to one team doesn't end the season");
const med = season(); med.settings = { ...med.settings, median: true }; med.teams = [team('A', 20, 6, 1500), team('B', 14, 12, 1400), team('C', 13, 13, 1390), team('D', 5, 21, 1100)];
ok(recorded(med).weeks === 13 && playoffOdds(med, { sims: 400 }).odds.B.settled === null && certain(['x', 'y', 'z'], { x: 10, y: 9, z: 5 }, 1, 1).x === null && certain(['x', 'y', 'z'], { x: 10, y: 8, z: 5 }, 1, 1).x === 'in', 'two results a week with a median game; a tie can still go either way');
const mo = playoffOdds(med, { sims: 50, clock: w14('complete') }); ok(mo.odds.B.playoff === 1 && mo.odds.A.playoff === 1, 'the finished week counts its median results too (B: 14 + 2, C: 13 + 2)', J(mo.odds));
ok(playoffOdds({ ...moved, currentWeek: 15, bracket: { teams: ['A', 'C'], byes: [], seeded: true } }).odds.C.avgSeed === 2, "once the playoffs are on, the bracket's field, not the table's");
// divisions (Gemini, Dec 22): the platform's division rule or the league's own decides who's in, so nothing is certain before the bracket
const split = (s, d = ['1', '2']) => ({ ...s, settings: { ...s.settings, divisions: d.map(id => ({ id, name: id })) } }), dv = playoffOdds(split(season()), { sims: 400 }), dOver = playoffOdds(split(season()), { sims: 400, clock: w14('complete') }), dEnd = playoffOdds(split(moved)), blank = o => Object.values(o.odds).every(x => x.playoff === null && x.bye === null && !x.settled && !x.settledBye);
ok(dv.weeksLeft === 1 && Object.entries(dv.odds).every(([id, o]) => !o.settled && o.playoff === O.odds[id].playoff), 'divisions, a week to play: the same odds, nobody settled', J(dv.odds));
// (Jan 1, 2027) each division's winner is in and seeded first. C leads a weak division: by the table it is third or fourth, two places, one bye
const weak = season(); weak.settings.playoffs.byes = 1; weak.teams = weak.teams.map(t => ({ ...t, division: 'AB'.includes(t.teamId) ? '1' : '2' })); const won = playoffOdds(split(weak), { sims: 400 }), flat = playoffOdds(weak, { sims: 400 });
ok(won.odds.C.playoff === 1 && won.odds.B.playoff === 0 && won.odds.A.playoff === 1 && won.odds.A.bye === 1 && flat.odds.C.playoff < .9 && flat.odds.B.playoff > .1, 'divisions: the best of each is in, whatever the table says', J([won.odds, flat.odds]));
ok(J(Object.values(won.odds).map(o => o.at)) === J(Object.values(flat.odds).map(o => o.at)), 'and the places in the table are the table\'s');
ok(J(winnersFirst(['A', 'B', 'C', 'D', 'E'], { A: 1, B: 1, C: 2, D: 1, E: 3 })) === '["A","C","E","B","D"]' && J(winnersFirst(['A', 'B', 'C'], { A: 1, B: 1, C: null })) === '["A","B","C"]', 'seeds: winners in the order of the table, then the rest; a team without a division: the table');
// more divisions than places (the checker, Jan 1 2027): the best of the winners, not the top of the table. Three divisions, two places: B is second in the table and behind A in its own division
const many = season(); many.settings.playoffs.teams = 2; many.teams = many.teams.map(t => ({ ...t, division: t.teamId === 'B' ? 'A' : t.teamId })); const mw = playoffOdds(split(many, ['A', 'C', 'D']), { sims: 400 }); ok(mw.odds.B.playoff === 0 && mw.odds.A.playoff === 1 && Math.abs(mw.odds.C.playoff + mw.odds.D.playoff - 1) < 1e-9 && flat.odds.B.playoff > .1, 'more divisions than places: the best of their winners', J(mw.odds));
// draft: a way from the final table to the draft order, and each team's share of every pick
const inTwo = (table, cur) => { const f = winnersFirst(table, { A: 1, B: 1, C: 2, D: 2 }).slice(0, 2); if (!Number.isFinite(cur.A.pf) || !Number.isFinite(cur.A.w)) throw new Error('no points'); return [...table.filter(id => !f.includes(id)), ...table.filter(id => f.includes(id))].reverse().sort((a, b) => f.includes(a) - f.includes(b)); };
const dr = playoffOdds(weak, { sims: 400, draft: inTwo }), rev = playoffOdds(weak, { sims: 400, draft: t => [...t].reverse() }), I = Object.keys(dr.odds), one = a => Math.abs(a.reduce((x, y) => x + y, 0) - 1) < 1e-9;
ok(I.every(id => one(dr.odds[id].slot) && J(dr.odds[id].at) === J(flat.odds[id].at) && dr.odds[id].playoff === flat.odds[id].playoff && !('slot' in flat.odds[id])) && [0, 1, 2, 3].every(i => one(I.map(id => dr.odds[id].slot[i]))) && I.every(id => J(rev.odds[id].slot) === J([...flat.odds[id].at].reverse())), 'the draft picks: every chance adds up to one, and nothing else moves; the table turned over is its places turned over', J(dr.odds));
ok(dr.odds.C.slot[0] + dr.odds.C.slot[1] < 1e-9 && dr.odds.B.slot[0] + dr.odds.B.slot[1] === 1 && flat.odds.C.at[2] + flat.odds.C.at[3] > .5, 'a weak division\'s winner picks with the playoff teams, whatever the table says', J([dr.odds.C, dr.odds.B, flat.odds.C.at]));
const de = playoffOdds({ ...moved, currentWeek: 15, bracket: { teams: ['A', 'B'], byes: [], seeded: true } }, { draft: t => [...t].reverse() }); ok(Object.values(de.odds).every(o => J(o.slot) === J([...o.at].reverse())), 'the season over: one pick each', J(de.odds));
ok(dOver.waiting && !dOver.final && blank(dOver) && dEnd.waiting && dEnd.final && blank(dEnd), 'divisions, the games over, no bracket yet: nobody is called in or out', J([dOver, dEnd]));
const dB = playoffOdds({ ...split(moved), currentWeek: 15, bracket: { teams: ['A', 'C'], byes: [], seeded: true } }); ok(!dB.waiting && dB.odds.C.settled === 'in' && dB.odds.B.settled === 'out', 'divisions, with the bracket: its field');
ok(playoffOdds(split(season(), ['0']), { sims: 400 }).odds.A.settled === 'in', "one division is no division (ESPN lists one for a league that isn't split)");

// ---------- power rankings in a week that's under way ----------
const pr0 = { ...season({ currentWeek: 16 }), lineups: { week: 16, teams: { A: [spot('RB', 'ra', 21), spot('RB', 'rb', 0)], B: [], C: [], D: [] } } };
pr0.settings = { ...pr0.settings, starterSlots: [{ slot: 'RB', count: 2, eligible: ['RB'] }], playoffs: { teams: 2, startWeek: 16, byes: 0, weeks: 2 } }; pr0.teams[0].roster = ['ra', 'rb', 'rc'];
pr0.matchups.push({ week: 16, matchupId: 1, teamId: 'A', points: 21, starters: ['ra', 'rb'], starterPoints: [21, 0] });
const tmOf = id => ({ ra: 'HOU', rb: 'MIN', rc: 'DET' }[id] || ''), pl = (a, b, o = 0) => ({ pos: 'RB', weekly: { 16: a, 17: b }, over: o }), prog = w => weekInProgress({ state: pr0, clock: C, week: w, teamOf: tmOf });
const PR = powerRankings(pr0, { weeks: [16, 17], overWeek: null, players: { ra: pl(0, 15), rb: pl(9, 9), rc: pl(6, 6) } }, { clock: C, progress: prog }).rows.find(r => r.team.teamId === 'A');
ok(near(PR.matrix[0].pts, 30) && PR.matrix[0].partial && near(PR.perWeek, (30 + 24) / 2), "points so far plus who's left, not 0 for a starter who has played", J(PR.matrix));
const mon = powerRankings(pr0, { weeks: [17], overWeek: 16, players: { ra: pl(undefined, 15), rb: pl(undefined, 9, 8), rc: pl(undefined, 6, 5) } }, { clock: C, progress: prog }).rows.find(r => r.team.teamId === 'A');
ok(near(mon.matrix[0].pts, 29) && mon.matrix[0].partial && !mon.matrix[0].actual, "Monday: the week isn't final while a starter has a game to play", J(mon.matrix));
// a lineup, or a starter's points, not read: no number for that team's week, and nobody's average counts the week
const prAt = teams => { const s = { ...pr0, lineups: teams && { week: 16, teams: { ...pr0.lineups.teams, ...teams } } }, R = powerRankings(s, { weeks: [16, 17], overWeek: null, players: { ra: pl(0, 15), rb: pl(9, 9), rc: pl(6, 6) } }, { clock: C, progress: w => weekInProgress({ state: s, clock: C, week: w, teamOf: tmOf }) }); return { ...R, at: id => R.rows.find(r => r.team.teamId === id) }; };
const pB = prAt({ B: undefined }), pP = prAt({ A: [spot('RB', 'ra', null), spot('RB', 'rb', null)] }), pN = prAt(null), pS = prAt({ A: [spot('RB', 'rb', null)] });
ok(pB.unread === 16 && J(pB.weeks) === '[17]' && pB.at('B').matrix[0].pts === null && near(pB.at('A').matrix[0].pts, 30) && near(pB.at('A').perWeek, 24), "another team's lineup isn't read: its number is left out, and the averages start next week", J(pB.at('A')));
ok(pP.at('A').matrix[0].pts === null && near(pP.at('A').perWeek, 24) && pN.rows.every(r => r.matrix[0].pts === null) && J(pN.weeks) === '[17]' && prAt({}).unread === null && J(prAt({}).weeks) === '[16,17]', "a starter's points aren't read, or no lineups at all: the same");
ok(pS.unread === null && near(pS.at('A').matrix[0].pts, 9 + 6), 'a lineup from the roster, nobody in it has played yet: nothing is missing', J(pS.at('A').matrix));

// ---------- the projections' weeks ----------
const rosF = { season: 2026, asofWeek: 15, stats: ['rush_yd'], byes: { HOU: [], MIN: [] }, lastGame: {}, players: { x: { pos: 'RB', team: 'HOU', avail: 1, pg: [100], games: [16, 17] }, y: { pos: 'RB', team: 'MIN', avail: 1, pg: [50], games: [16, 17] } } };
const wk = (st16, d) => gameClock([g(16, st16, '2026-12-27', 'HOU', 'MIN'), g(17, 'pre_game', '2027-01-03', 'HOU', 'MIN')], new Date(d)), proj = clock => buildProjections({ ros: rosF, settings: DEFAULT_SETTINGS, clock });
ok(J(proj(null).weeks) === '[16,17]' && J(proj(wk('pre_game', '2026-12-27T15:00Z')).weeks) === '[16,17]' && J(proj(wk('complete', '2026-12-29T07:00Z')).weeks) === '[17]' && proj(wk('complete', '2026-12-29T07:00Z')).overWeek === 16, "a week that's over is behind us even if the file still has it");
ok(J(buildProjections({ ros: null, settings: DEFAULT_SETTINGS, state: { season: 2026, currentWeek: 2, matchups: [], teams: [], players: {} } }).weeks.slice(0, 2)) === '[2,3]', 'no projections in Week 2: the season goes on from Week 2, not Week 3');

// ---------- waivers ----------
const wst = { season: 2026, currentWeek: 16, lineups: { week: 16, teams: { 1: [spot('QB', 'mq', 12), spot('RB', 'mr', 0)] } }, players: {}, teams: [{ teamId: '1', roster: ['mq', 'mr'], ir: [], faabRemaining: 50, faabBudget: 100 }], settings: { benchSlots: 5, starterSlots: [{ slot: 'QB', count: 1, eligible: ['QB'] }, { slot: 'RB', count: 1, eligible: ['RB'] }], waivers: { type: 'faab' } } };
const wp = { mq: ['QB', 'HOU', 0, 10], mr: ['RB', 'MIN', 8, 8], fq: ['QB', 'DET', 19, 9], fr: ['RB', 'IND', 20, 14], fk: ['K', 'DET', 9, 9] }, wt = { rows: Object.entries(wp).map(([id, x]) => ({ id, pos: x[0] })), proj: { nextWeek: 16, weeks: [16, 17], players: Object.fromEntries(Object.entries(wp).map(([id, x]) => [id, { pos: x[0], weekly: { 16: x[2], 17: x[3] } }])) } };
const wprog = w => weekInProgress({ state: wst, clock: C, week: w, teamOf: id => wp[id][1] }), wb = waiverBoards({ state: wst, table: wt, usage: null, teamId: '1', progress: wprog });
ok(J(wb.streamers.QB.map(x => x.r.id)) === '["fq"]' && !('K' in wb.streamers) && !('DST' in wb.streamers), 'streamers: only positions the league starts');
ok(J(wb.bids.map(b => [b.r.id, b.gain, b.perWeek])) === '[["fr",6,6]]', "your QB has played, so another QB adds nothing this week; a back who has played counts from next week, over that week alone", J(wb.bids.map(b => [b.r.id, b.gain, b.perWeek])));
ok(near(rosLineupPoints(['mq', 'mr'], wt.proj, wst.settings.starterSlots, wprog(16).of('1')).byWeek[16], 20), 'your week: 12 scored plus 8 to come');

// ---------- a full roster has to drop somebody for each add (Dec 23) ----------
{
  // one QB, one RB, two bench spots. Weeks 16 and 17. The third back covers nothing; the backup QB covers week 17
  const P = { q1: ['QB', 'HOU', 20, 0], q2: ['QB', 'DET', 10, 12], r1: ['RB', 'MIN', 15, 15], r2: ['RB', 'IND', 5, 5], a: ['RB', 'NYG', 18, 14], z: ['QB', 'DAL', 1, 13], x: ['RB', 'CLE', 0, 0] };
  const val = { q1: 50, q2: 5, r1: 60, r2: 9, a: 40, z: 1, x: 5 }, tab = (nextYear = null) => ({ rows: Object.entries(P).map(([id, x]) => ({ id, pos: x[0], value: val[id] })), nextYear, proj: { nextWeek: 16, weeks: [16, 17], players: Object.fromEntries(Object.entries(P).map(([id, x]) => [id, { pos: x[0], weekly: { 16: x[2], 17: x[3] } }])) } });
  const lg = (roster, bench = 2, mode = 'redraft') => ({ season: 2026, currentWeek: 16, mode, players: {}, teams: [{ teamId: '1', roster, ir: [], faabRemaining: 50, faabBudget: 100 }], settings: { starterSlots: [{ slot: 'QB', count: 1, eligible: ['QB'] }, { slot: 'RB', count: 1, eligible: ['RB'] }], benchSlots: bench, waivers: { type: 'faab' } } });
  const run = (s, t = tab(), progress) => waiverBoards({ state: s, table: t, usage: null, teamId: '1', ...(progress ? { progress } : {}) }), show = b => J(b.bids.map(x => [x.r.id, x.drop, x.gain]));
  const full = run(lg(['q1', 'q2', 'r1', 'r2']));
  ok(show(full) === '[["a","r2",3],["z","q2",1]]' && full.openSpots === 0, 'full roster: the drop is the player your best lineup misses least (r2 for the back; the backup QB, worth 12 in week 17, only when a better one replaces him)', show(full));
  const open = run(lg(['q1', 'q2', 'r1', 'r2'], 3));
  ok(show(open) === '[["a",null,3],["z",null,1]]' && open.openSpots === 1, 'an open spot: nobody has to go', show(open));
  const tight = run(lg(['q1', 'q2', 'r1'], 1));
  ok(show(tight) === '[["a","r1",2],["z","q2",1]]', "no spare player: the gain is what's left after the drop (+3 for the back, less the 1 your old one still added)", show(tight));
  const wk16 = { ...tab(), proj: { ...tab().proj, weeks: [16] } };
  ok(show(run(lg(['q1', 'r1', 'r2', 'x']), wk16)) === '[["a","x",3]]', 'ties go by trade value: in week 16 alone neither spare back is missed, and x is worth less', show(run(lg(['q1', 'r1', 'r2', 'x']), wk16)));
  // (Dec 24) the backup QB isn't missed either and is worth less than the spare back, but a QB is a point dearer to drop; when anyone else costs more than that, he goes
  ok(show(run(lg(['q1', 'q2', 'r1', 'r2']), wk16)) === '[["a","r2",3]]', 'a tie with a quarterback: the other one goes', show(run(lg(['q1', 'q2', 'r1', 'r2']), wk16)));
  const three = lg(['q1', 'q2', 'r1', 'r2'], 0); three.settings.starterSlots[1].count = 3; ok(show(run(three, wk16)) === '[["a","q2",18]]', 'every back starts: the backup QB goes, and the gain shown is the real one', show(run(three, wk16)));
  ok(show(run(lg(['q1', 'q2', 'z', 'r2']), wk16)) === '[["a","z",13],["r1","z",10]]', 'a third QB is as free to go as anyone', show(run(lg(['q1', 'q2', 'z', 'r2']), wk16)));
  const sf = lg(['q1', 'q2', 'z', 'r1', 'r2'], 0); sf.settings.starterSlots.push({ slot: 'SF', count: 1, eligible: ['QB', 'RB', 'WR', 'TE'] }); sf.settings.benchSlots = 2;
  ok(run(sf, wk16).bids[0]?.drop === 'r2', 'superflex: the third QB is the spare, so the spare back goes', show(run(sf, wk16)));
  const one = { ...tab(new Map([['x', 70], ['r2', 9]])), proj: { ...tab().proj, weeks: [16] } };
  ok(show(run(lg(['q1', 'r1', 'r2', 'x'], 2, 'keeper'), one)) === '[["a","r2",3]]' && show(run(lg(['q1', 'r1', 'r2', 'x']), one)) === '[["a","x",3]]', "a keeper league counts next season's value too; a redraft league doesn't", show(run(lg(['q1', 'r1', 'r2', 'x'], 2, 'keeper'), one)));
  const started = () => ({ started: id => ['q1', 'q2', 'r1'].includes(id), of: () => ({ week: 16, started: id => ['q1', 'q2', 'r1'].includes(id), spots: [{ slot: 'QB', playerId: 'q1', points: 20 }, { slot: 'RB', playerId: 'r1', points: 15 }] }) });
  const locked = run(lg(['q1', 'q2', 'r1', 'r2']), tab(), started);
  ok(show(locked) === '[["z","r2",1]]', 'nobody whose game has started is named: the backup QB would go, but he has played, so the spare back does', show(locked));
  // (Gemini, Dec 23) a full roster in a week that's on. q1 20/18, r1 15/15, r2 5/5, r3 4/4 with trade values 50, 60, 9, 1; the free agent 18/19
  {
    const M = { q1: ['QB', 20, 18, 50], r1: ['RB', 15, 15, 60], r2: ['RB', 5, 5, 9], r3: ['RB', 4, 4, 1], a: ['RB', 18, 19, 40] };
    const mt = weeks => ({ rows: Object.entries(M).map(([id, x]) => ({ id, pos: x[0], value: x[3] })), proj: { nextWeek: 16, weeks, players: Object.fromEntries(Object.entries(M).map(([id, x]) => [id, { pos: x[0], weekly: { 16: x[1], 17: x[2] } }])) } });
    const mon = (done, weeks = [16, 17], held = { QB: 'q1', RB: 'r1' }) => { const s = id => done.includes(id); return run(lg(['q1', 'r1', 'r2', 'r3']), mt(weeks), () => ({ started: s, of: () => ({ week: 16, started: s, spots: Object.entries(held).map(([slot, id]) => ({ slot, playerId: id, points: id ? 10 : 0 })) }) })); };
    const is = b => J(b.bids.map(x => [x.r.id, x.drop, x.gain, x.later, x.perWeek]));
    ok(is(mon(['q1', 'r1', 'r2', 'r3'])) === '[["a","r3",4,true,4]]', 'everyone has played: the claim runs after the week, so anyone can go and only week 17 counts (it was a bid with no drop and no cost)', is(mon(['q1', 'r1', 'r2', 'r3'])));
    ok(is(mon(['r1', 'r2', 'r3', 'a'])) === '[["a","r3",4,true,4]]', 'Monday, only your quarterback left: he is not the drop (the bid had vanished)', is(mon(['r1', 'r2', 'r3', 'a'])));
    ok(is(mon([])) === '[["a","r3",7,false,3.5]]', 'nobody has played: now, both weeks', is(mon([])));
    // r3 has played, r2 hasn't: dropping r2 now keeps both weeks (18 for 15, 19 for 15), waiting only the second
    ok(is(mon(['r3'])) === '[["a","r2",7,false,3.5]]', 'a spare who has not played: drop him now, both weeks count', is(mon(['r3'])));
    const empty = mon(['q1', 'r1', 'r2', 'r3'], [16, 17], { QB: 'q1', RB: null });
    ok(is(empty) === '[["a","r3",4,true,4]]' && !empty.locked, "an empty spot he could still fill this week doesn't count when nobody can be dropped for him in time", is(empty));
    const last = mon(['q1', 'r1', 'r2', 'r3'], [16], { QB: 'q1', RB: null });
    ok(!last.bids.length && last.locked && !mon([], [16]).locked, "the league's last week and everyone has played: no bid, and it says why");
  }
  ok(full.lastWeek === null && run(lg(['q1']), { ...tab(), proj: { ...tab().proj, weeks: [17] } }).lastWeek === 17, "the league's last week is known");
}

// ---------- a trade in a week that's under way ----------
const li = now => lineupImpact({ team: { roster: ['mq', 'mr'], ir: [] }, give: ['mr'], get: ['fr'], table: wt, settings: wst.settings, now }), i0 = li(null), i1 = li(wprog(16).of('1'));
ok(near(i0.before, 0 + 8 + 10 + 8) && near(i1.before, 12 + 8 + 10 + 8), 'your lineup now: the 12 your QB has scored counts', J([i0, i1]));
ok(near(i1.after, 12 + 0 + 10 + 14) && near(i0.after, 0 + 20 + 10 + 14), "after it: a back whose game is over can't score for you this week", J([i0, i1]));

// ---------- this week's lineup hasn't been read (Gemini, Dec 22): bids and trade totals start with the next week ----------
const bst = l => ({ ...wst, lineups: l }), bprog = s => w => weekInProgress({ state: s, clock: C, week: w, teamOf: id => wp[id][1] }), bids = (s, t = wt) => { const b = waiverBoards({ state: s, table: t, usage: null, teamId: '1', progress: bprog(s) }); return [b.weeks, b.bids.map(x => [x.r.id, x.gain, x.perWeek])]; };
const last = { ...wt, proj: { ...wt.proj, weeks: [16] } }, week15 = { week: 15, teams: wst.lineups.teams };
ok(J(bids(bst(undefined))) === '[[17],[["fr",6,6]]]' && J(bids(bst(week15))) === '[[17],[["fr",6,6]]]', 'no lineups, or last week\'s: only the weeks after this one count (another QB looked like +19 here)', J(bids(bst(undefined))));
ok(J(bids(bst(undefined), last)) === '[[],[]]' && bids(wst, last)[0].length === 1, "in the league's last week that leaves nothing to bid on");
const i2 = li(bprog(bst(undefined))(16).of('1')), i3 = li(bprog(bst({ week: 16, teams: { 1: [spot('QB', 'mq', null), spot('RB', 'mr', null)] } }))(16).of('1'));
ok(near(i2.before, 10 + 8) && near(i2.after, 10 + 14) && i2.unread === 0, 'a trade: the same', J(i2));
ok(i3.unread === 1 && near(i3.before, 0 + 8 + 10 + 8) && near(i3.change, i1.change) && i1.unread === 0, "the lineup is known, your QB's points aren't: the change is right, and the totals say one is missing", J(i3));

// ---------- the Stats page's playoff weeks ----------
const pack = p => { globalThis.localStorage = { getItem: () => null }; return leaguePack({ leagueId: '1', teams: [{ teamId: '1', name: 'A', roster: [], ir: [] }], players: {}, settings: { scoring: {}, starterSlots: [], playoffs: p } }, null).playoffType; };
ok(J([{ teams: 6, weeks: 3 }, { teams: 6 }, { teams: 6, weeks: 4 }, { teams: 6, weeks: 6 }, { teams: 4, weeks: 4 }, { teams: 4, weeks: 3 }, { teams: 2, weeks: 2 }].map(pack)) === '[0,0,1,2,2,1,2]', 'one-week rounds, a two-week final, two-week rounds');

// ---------- old and missing data ----------
const t0 = Date.parse('2026-12-26T18:00Z'), ago = h => new Date(t0 - h * 36e5).toISOString(), files = (h = 8) => ({ ros: { season: 2026, updated: ago(h) }, sleeper: { built: ago(h) }, week: { built: ago(h).slice(0, 16) + 'Z' }, kdst: { updated: ago(h) }, depth: { updatedAt: ago(h) }, values: { updated: ago(h) } }), ALLK = ['ros', 'sleeper', 'week', 'kdst', 'depth', 'values', 'clock'];
const pj = { inSeason: true, weeks: [16, 17], sleeperWeek: true }, s1 = { season: 2026, currentWeek: 16, settings: { starterSlots: slots } }, say = (f, p = pj, s = s1, c = C) => noteLines(dataStatus({ files: f, proj: p, state: s, clock: c, now: t0 }), ALLK);
ok(say(files()).length === 0 && say(files(OLD_FILE_MS / 36e5 - 1)).length === 0, "this morning's files: nothing to say");
ok(say(files(170)).length === 1 && /haven't been updated since Sat, Dec 19/.test(say(files(170))[0]) && !/kicker/.test(say(files(170))[0]), 'a week old: one line with the date (K and D/ST left out where the league starts none)', say(files(170)).join(' | '));
ok(/didn't load/.test(say({ ...files(), ros: null })[0]) && /didn't load/.test(say({ ...files(), sleeper: null })[0]), 'a file that is missing');
ok(/no projections for this season yet/i.test(say({ ...files(), ros: { season: 2025, updated: ago(9000) } }, { inSeason: false, weeks: [2, 3] }, { ...s1, currentWeek: 2 })[0]), "Weeks 1 to 3: last season's file isn't this season's");
ok(say(files(5000), { inSeason: true, weeks: [] }).every(x => /market values/.test(x)), 'after the season, only the market values still have to be fresh', say(files(5000), { inSeason: true, weeks: [] }).join(' | '));
ok(/schedule didn't load/.test(say(files(), pj, s1, FC)[0]), "no schedule: the page says it can't tell who has kicked off");
const sv = (h, x = {}) => ({ stale: h >= 6, state: { platform: 'sleeper', currentWeek: 16, syncedAt: ago(h), lineups: {}, ...x } });
ok(!isOld(sv(0.1), C, t0) && isOld(sv(0.5), C, t0) && !isOld(sv(0.5), gameClock(rows.slice(0, 2), sat), t0) && isOld(sv(7), null, t0) && isOld(sv(0.1, { lineups: undefined }), null, t0), 'read the league again: after 6 hours, 10 minutes into game day, or saved without lineups');

// ---------- a sync with weeks missing ----------
{
  const body = F.sleeperBodies(), index = makeIndex(F.playersJson()), stub = F.stubFetchJson(body), bad = new Set([5, 6]);
  const flaky = async p => { const w = +(p.match(/matchups\/(\d+)$/) || [])[1]; if (bad.has(w)) throw new Error('HTTP 500'); return stub(p); };
  const full = await syncSleeper(F.SLEEPER_LEAGUE, { fetchJson: stub, index }), alone = await syncSleeper(F.SLEEPER_LEAGUE, { fetchJson: flaky, index }), kept = await syncSleeper(F.SLEEPER_LEAGUE, { fetchJson: flaky, index, prev: full.state });
  ok(J(alone.state.missingWeeks) === '[5,6]' && alone.warnings.some(w => /week\(s\) 5, 6/.test(w)), 'weeks Sleeper never sent are listed');
  ok(!kept.state.missingWeeks && kept.state.matchups.length === full.state.matchups.length && kept.warnings.some(w => /last sync/.test(w)), "weeks it sent last time stay");
  let calls = 0; const once = async p => { if (/matchups\/5$/.test(p) && !calls++) throw new Error('HTTP 500'); return stub(p); }; ok(!(await syncSleeper(F.SLEEPER_LEAGUE, { fetchJson: once, index })).state.missingWeeks && calls === 2, 'a week that fails once is asked for again');
  ok(full.state.lineups.week === 14 && full.state.lineups.teams['1'].length === 10 && full.state.lineups.teams['1'].every(x => x.slot && (x.playerId === null || full.state.players[x.playerId])), 'lineups spot by spot, empty spots kept', J(full.state.lineups.teams['1']));
}
// ---------- a tab reading the saved league again while you sync another ----------
{
  const body = F.sleeperBodies(), index = makeIndex(F.playersJson()), stub = F.stubFetchJson(body), store = {}, asked = [], schema = JSON.parse(fs.readFileSync(new URL('../../assets/js/state/schema.json', import.meta.url), 'utf8'));
  globalThis.localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
  globalThis.fetch = async u => { const p = String(u); if (/schema\.json/.test(p)) return { ok: true, status: 200, json: async () => schema }; asked.push(p); try { const b = await stub(p.replace('https://api.sleeper.app/v1', '').replace(/\?t=\d+$/, '')); return { ok: true, status: 200, json: async () => b }; } catch { return { ok: false, status: 404, json: async () => null }; } };
  const first = await readLeague({ platform: 'sleeper', leagueId: F.SLEEPER_LEAGUE, index }), other = { ...first.state, leagueId: '777' };
  ok(first.check.ok && load().state.leagueId === F.SLEEPER_LEAGUE, 'the League tab saves what it reads', first.check.errors.slice(0, 2).join('; '));
  ok(J(asked.filter(u => /\?t=\d+$/.test(u)).map(u => u.replace(/^.*\/league\/\w+\/|\?t=\d+$/g, '')).sort()) === '["matchups/14","rosters"]', "rosters and this week's scores are asked for fresh, the rest from Sleeper's saved copies", asked.filter(u => /\?t=/.test(u)).join(' '));
  save(other); await readLeague({ platform: 'sleeper', leagueId: F.SLEEPER_LEAGUE, index, auto: true }); ok(load().state.leagueId === '777', "a tab's own re-read doesn't replace the league you've just synced");
  save({ ...first.state, syncedAt: '2026-01-01T00:00:00Z' }); await readLeague({ platform: 'sleeper', leagueId: F.SLEEPER_LEAGUE, index, auto: true }); ok(load().state.leagueId === F.SLEEPER_LEAGUE && load().state.syncedAt !== '2026-01-01T00:00:00Z', 'it does refresh the same league');
}
// ---------- ESPN's two-week rounds ----------
{
  const raw = F.espnRaw(), sch = raw.settings.scheduleSettings; raw.scoringPeriodId = 16; sch.matchupPeriods = { ...Object.fromEntries(Array.from({ length: 14 }, (_, i) => [i + 1, [i + 1]])), 15: [15, 16], 16: [17, 18] };
  raw.schedule = raw.schedule.filter(x => x.matchupPeriodId < 15).concat([{ id: 900, matchupPeriodId: 15, home: { teamId: 1, totalPoints: 150, pointsByScoringPeriod: { 15: 100, 16: 50 } }, away: { teamId: 2, totalPoints: 170, pointsByScoringPeriod: { 15: 90, 16: 80 } } }]); raw.teams.forEach((t, i) => { t.playoffSeed = i + 1; });
  const s = espnToState(raw, { index: makeIndex(F.playersJson()) }).state, r = w => s.matchups.filter(x => x.week === w).map(x => x.points);
  ok(J(r(15)) === '[100,90]' && J(r(16)) === '[50,80]' && s.settings.playoffs.weeks === 4 && fantasyWeeks(s.settings).end === 18, "each week of a two-week round has its own points, and the season runs to its real end", J([r(15), r(16), s.settings.playoffs]));
  ok(J(s.bracket) === J({ teams: ['1', '2', '3', '4'], byes: [], seeded: true }) && s.lineups.week === 16, "ESPN's own seeds");
}

// ---------- the injury marks (Dec 23) ----------
{ const st = (tag, when, team = 'TEN', last = { TEN: '2026-12-20', LA: '2026-12-20' }) => { const r = injuryStatus({ depth: { updatedAt: when, inj: tag ? { 1: [tag] } : {} } }, '1', { lastGame: last }, team); return `${r.injury || '-'} ${r.lastWeekTag || '-'}`; };
  ok(st('IR', '2026-12-21') === 'IR -' && st('PUP', '2026-12-23') === 'PUP -', 'IR and PUP are his status any day');
  ok(st('Out', '2026-12-23T09:55Z') === '- Out' && st('Doubtful', '2026-12-21T09:55Z') === '- Doubtful', "Out or Doubtful before Thursday is about last week's game");
  ok(st('Out', '2026-12-24T09:55Z') === 'Out -', "from Thursday it's about this week's");
  ok(st('Out', '2026-12-23T09:55Z', 'LAR') === '- Out', "the Rams under Sleeper's code"); ok(st('Out', '2026-12-23T09:55Z', 'TEN', {}) === 'Out -', 'no game date: the tag as it is');
  const mon = (tag, team, behind) => { const r = injuryStatus({ depth: { updatedAt: '2026-12-28T09:52Z', inj: { 1: [tag] } } }, '1', { lastGame: { DET: '2026-12-20', LA: '2026-12-20', TEN: '2026-12-27' } }, team, behind); return `${r.injury || '-'} ${r.lastWeekTag || '-'}`; };
  ok(mon('Out', 'DET', ['DET', 'NYG']) === '- Out' && mon('Doubtful', 'LAR', ['LA']) === '- Doubtful' && mon('IR', 'DET', ['DET']) === 'IR -' && mon('Out', 'TEN', ['DET']) === '- Out', "on a Monday, with the site on the next week, a tag on tonight's teams is about tonight");
  const no = [injuryStatus({ depth: null }, '1', null, 'TEN'), injuryStatus({ depth: { inj: {} } }, 'espn:9', null, '')]; ok(no.every(r => r.injury === null && r.lastWeekTag === null), 'no file, no tag: no mark', JSON.stringify(no));
  const D = f => JSON.parse(fs.readFileSync(new URL(`../../data/${f}.json`, import.meta.url))), ros = D('projections_ros'), depth = D('depth'), news = { depth, sleeper: D('sleeper_week'), week: D('proj') }, P = buildProjections({ ros, settings: DEFAULT_SETTINGS, news }).players, tagged = Object.keys(ros.players).filter(id => depth.inj[id] || depth.out[id]);
  const off = tagged.filter(id => { const r = injuryStatus(news, id, ros, ros.players[id].team); return r.injury !== P[id].injury || r.lastWeekTag !== P[id].lastWeekTag; }); ok(tagged.length > 0 && !off.length, `the same status as in the projections (${tagged.length} players)`, off.slice(0, 5).join());
  // Monday morning's files: two teams still to play tonight, the site on the week after, a starter of theirs ruled out
  // (Jan 1, 2027) always as if fourteen weeks were played: with today's file the week after next fell outside the fantasy season from Week 17 on, and four checks failed on good code
  const w = 15, then = { ...ros, asofWeek: w - 1, byes: {}, players: Object.fromEntries(Object.entries(ros.players).map(([id, p]) => [id, { ...p, games: [w, w + 1, w + 2, w + 3] }])) }, sl = Object.values(news.sleeper.weeks).at(-1), sleeper = { ...news.sleeper, weeks: { [w]: sl, [w + 1]: sl } }, PT = buildProjections({ ros: then, settings: DEFAULT_SETTINGS, news: { sleeper, depth } }).players, best = Object.keys(ros.players).filter(id => !depth.inj[id] && !depth.out[id] && (PT[id]?.weekly[w] || 0) > 10 && sl.p[id])[0];
  if (best) { const A = ros.players[best].team, B = Object.values(ros.players).find(p => p.team !== A).team, left = new Set([A, B]), day = n => new Date(Date.UTC(2026, 11, 28 + n)).toISOString().slice(0, 10);
    const R = { ...then, lastGame: Object.fromEntries(Object.keys(ros.lastGame).map(t => [t, left.has(t) ? day(-8) : day(-1)])), players: Object.fromEntries(Object.entries(then.players).map(([id, p]) => [id, left.has(p.team) ? p : { ...p, games: p.games.filter(x => x !== w) }])) };
    const at = tag => buildProjections({ ros: R, settings: DEFAULT_SETTINGS, news: { sleeper, depth: { updatedAt: `${day(0)}T09:52Z`, inj: tag ? { [best]: [tag, 'Ankle', ''] } : {}, out: {} } } }), un = at(''), out = at('Out'), p = out.players[best], q = un.players[best];
    ok(un.nextWeek === w + 1 && un.overWeek === w && [...un.behind].sort().join() === [A, B].sort().join(), 'the site is on the next week, and two teams are behind', J([un.nextWeek, un.overWeek, un.behind]));
    ok(q.weekly[w + 1] > 0 && p.weekly[w + 1] === q.weekly[w + 1] && p.injury === null && p.lastWeekTag === 'Out', "ruled out of Monday night's game: his number for the next week stands", J([p.weekly, q.weekly]));
    ok(q.over > 0 && p.over === 0, "and he counts 0 for Monday's", J([p.over, q.over]));
    ok(Math.abs(p.ros - q.ros) < 1e-9, 'his rest of season stands too', J([p.ros, q.ros]));
    const on18 = tag => buildProjections({ ros: R, settings: { ...DEFAULT_SETTINGS, playoffs: { ...DEFAULT_SETTINGS.playoffs, startWeek: 16 } }, news: { sleeper, depth: { updatedAt: `${day(0)}T09:52Z`, inj: tag ? { [best]: [tag, 'Ankle', ''] } : {}, out: {} } } }).players[best], a = on18('Out'), b = on18('');
    ok(a.weekly[18] > 0 && a.weekly[18] === b.weekly[18] && a.weekly[w + 1] === b.weekly[w + 1], "missing tonight's game leaves the weeks after as they are: next week's number already says how he is (Dec 24; they used to go up)", J([a.weekly, b.weekly])); }
  else ok(false, 'a starter to test Monday with'); }

for (const f of fails) console.log('FAIL', f); console.log(`\n${pass} passed, ${fails.length} failed`); process.exitCode = fails.length ? 1 : 0;
