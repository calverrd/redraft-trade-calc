// Phase 4 gate (CLAUDE.md §5), offline: node tests/engines/check_phase4.mjs
// Budget conservation (sum of BaseValues over the top N = the league's budget within $1; no more than N players with
// positive VORP), keeper inflation on made-up keeper rosters with uneven budgets (top-heavy and flat), live inflation
// and per-team cash, and the board logic (snake order, keepers on the board, needs, best available, drain list).
import fs from 'node:fs';
import { ALPHA, TILT, PRICE, oneQb, marketDollars, poolSize, draftValues, draftVorp, baseDollars, keeperInflation, liveInflation, flatShares } from '../../assets/js/engines/auction.js';
import { snakeTeam, applyNewPicks, boardGrid, pickNoAt, rosterNeeds, bestAvailable, drainNominations } from '../../assets/js/engines/draft.js';
import { buildValueTable } from '../../assets/js/engines/trade.js';
import { DEFAULT_SETTINGS, totalRosterSpots } from '../../assets/js/engines/vorp.js';
import { syncSleeper } from '../../assets/js/adapters/sleeper.js';
import { makeIndex } from '../../assets/js/adapters/players.js';
import * as F from '../state/fixtures.mjs';
import { rosJson, valuesJson } from './fixtures2.mjs';

let pass = 0; const fails = [];
const ok = (c, name, extra = '') => { if (c) pass++; else fails.push(`${name}${extra ? ` (${extra})` : ''}`); };
const sum = a => a.reduce((x, y) => x + y, 0);

ok(ALPHA.default === 1.2 && ALPHA.min === 1 && ALPHA.max === 1.35, 'alpha: default 1.20, slider 1.0-1.35 (the spec)');

// ---------- the made-up league (Sleeper fixture, SF) and the real cached values (default 12-team settings) ----------
const index = makeIndex(F.playersJson());
const { state } = await syncSleeper(F.SLEEPER_LEAGUE, { fetchJson: F.stubFetchJson(F.sleeperBodies()), index, now: new Date('2026-12-18T12:00:00Z') });
const table = buildValueTable({ ros: rosJson(), values: valuesJson(), names: id => index.player(id), settings: state.settings, state });
const realValues = JSON.parse(fs.readFileSync(new URL('../../data/values_redraft.json', import.meta.url), 'utf8'));
const realIndex = makeIndex(JSON.parse(fs.readFileSync(new URL('../../data/players.json', import.meta.url), 'utf8')));
const realTable = buildValueTable({ ros: null, values: realValues, names: id => realIndex.player(id), settings: DEFAULT_SETTINGS });

// ---------- prices from real auctions (Dec 24): one-QB leagues ----------
{
  const S = DEFAULT_SETTINGS, rows = draftVorp(draftValues(realTable, null), S, null), N = poolSize(S), teams = Array.from({ length: S.numTeams }, () => ({ auctionBudget: 200 }));
  const kd = Array.from({ length: 24 }, (_, i) => ({ id: `kd${i}`, pos: i % 2 ? 'K' : 'DST', value: 0, vorp: 0, name: `kd${i}` })), B = marketDollars([...rows, ...kd], { settings: S, teams }), at = id => B.base.get(id), v = [...B.base.values()];
  ok(oneQb(S) && !oneQb({ ...S, starterSlots: [...S.starterSlots, { slot: 'SF', count: 1, eligible: ['QB', 'RB', 'WR', 'TE'] }] }) && !oneQb({ ...S, starterSlots: S.starterSlots.map(x => (x.slot === 'QB' ? { ...x, count: 2 } : x)) }), 'the real-auction prices are for one-QB leagues; superflex and two-QB leagues keep the older rule');
  ok(Math.abs(sum(v) - 200 * S.numTeams) < 1e-6 && v.filter(x => x > 0).length === N && kd.every(k => at(k.id) === 1) && v.every(x => Number.isFinite(x) && (x === 0 || x >= 1)), "real-auction prices: add up to the league's money, N players priced, kickers and defenses at $1", `${sum(v)}, ${v.filter(x => x > 0).length} of ${N}`);
  const top12 = sum(v.sort((a, b) => b - a).slice(0, 12)) / (200 * S.numTeams), old = baseDollars(rows, { settings: S, teams }), o12 = sum([...old.base.values()].sort((a, b) => b - a).slice(0, 12)) / (200 * S.numTeams);
  ok(top12 > 0.26 && top12 < 0.32 && o12 > 0.34, 'the 12 dearest get 26-32% of the money, as in real rooms (28-29%); the old rule gave them over a third', `${top12.toFixed(3)} vs ${o12.toFixed(3)}`);
  const skill = rows.filter(r => r.pos !== 'K' && r.pos !== 'DST'), last = skill.at(-1).id, adp = new Map(skill.map((r, i) => [r.id, i + 1])); adp.set(last, 0.5);
  ok(marketDollars(rows, { settings: S, teams, adp }).base.get(last) > 45, 'draft position decides, where there is one: the first player off the board costs like it');
  const b2 = marketDollars(rows, { settings: S, teams: teams.map(t => ({ auctionBudget: 500 })) }), b1 = marketDollars(rows, { settings: S, teams }), top = skill.sort((x, y) => b1.base.get(y.id) - b1.base.get(x.id))[0].id;
  ok(Math.abs(b2.base.get(top) / b1.base.get(top) - 2.5) < 0.1, 'a $500 budget scales the prices', b2.base.get(top) / b1.base.get(top));
  ok(marketDollars(rows, { settings: S, teams, tilt: TILT.max }).base.get(top) > b1.base.get(top) && marketDollars(rows, { settings: S, teams, tilt: TILT.min }).base.get(top) < b1.base.get(top) && TILT.default === 1, 'the slider moves money to and from the top');
  const K = keeperInflation(B, [{ id: top, cost: 20 }]); ok(K.factor > 1 && Math.abs(sum([...K.inflated.values()]) + 20 - 200 * S.numTeams) < 1e-6, 'keeper inflation works on them as before: a cheap keeper raises everyone else, and the money still adds up', K.factor);
  // (Dec 24, review) a league whose money can't cover the minimum bids: nobody under the minimum. And only the kickers and defenses a league starts reach the prices, however many there are
  for (const f of [marketDollars, baseDollars]) { const P = f(rows, { settings: S, teams: teams.map(() => ({ auctionBudget: 10 })) }); ok([...P.pool].every(id => P.base.get(id) === 1), `${f.name}: $10 for 15 spots: every price is the minimum bid`); }
  { const many = { currentWeek: 0, matchups: [], teams: [], players: Object.fromEntries(Array.from({ length: 64 }, (_, i) => [`x${i}`, { name: `x${i}`, pos: i % 2 ? 'K' : 'DST', nflTeam: 'DAL' }])) }, only = set => draftVorp(draftValues(realTable, null), set, many).filter(r => !['QB', 'RB', 'WR', 'TE'].includes(r.pos)).length, none = { ...S, starterSlots: S.starterSlots.filter(x => !['K', 'DST'].includes(x.slot)) };
    ok(only(S) === 24 && only(none) === 0, '64 kickers and defenses in the league: 24 are priced where 12 teams start one of each, none where nobody starts them', `${only(S)}, ${only(none)}`); }
  // (Dec 24, asked for in review) the money adds up in any league: 300 made-up ones, 8 to 14 teams, budgets of 50 to 1,000 that differ by team, minimum bids of 0 to 2, keepers cheap and dear (some from outside the
  // pool), then a draft half done on top of them
  {
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646, int = (a, b) => a + Math.floor(rnd() * (b - a + 1)), off = { base: 0, keepers: 0, live: 0, low: 0, tried: 0, cut: 0 };
    const vals = Array.from({ length: 420 }, (_, i) => ({ id: `s${i}`, pos: ['QB', 'RB', 'WR', 'TE'][int(0, 3)], value: 9000 - 20 * i, vorp: Math.max(0, 5000 - 30 * i), name: `s${i}` }));
    for (let n = 0; n < 300; n++) {
      const T = int(8, 14), minBid = int(0, 2), set = { ...S, numTeams: T }, spots = totalRosterSpots(set), tm = Array.from({ length: T }, (_, i) => ({ teamId: String(i), auctionBudget: spots * 3 + int(50, 1000) })), cash = tm.reduce((a, t) => a + t.auctionBudget, 0);
      const M = marketDollars([...vals, ...kd], { settings: set, teams: tm, minBid, tilt: 0.85 + 0.3 * rnd() }); if (Math.abs(sum([...M.base.values()]) - cash) > 1e-6 || M.pool.size !== M.N) off.base++;
      const keep = [], used = new Set(); for (const t of tm) for (let k = int(0, 3); k > 0; k--) { const id = `s${int(0, 260)}`; if (!used.has(id)) { used.add(id); keep.push({ id, teamId: t.teamId, cost: int(1, Math.max(1, Math.floor(t.auctionBudget / 8))) }); } }
      for (const mode of ['top', 'flat']) { const X = keeperInflation(M, keep, mode); if (Math.abs(sum([...X.inflated.values()]) + sum(keep.map(k => k.cost)) - cash) > 1e-6) off.keepers++; }
      const picks = keep.map(k => ({ playerId: k.id, teamId: k.teamId, amount: k.cost })), room = Object.fromEntries(tm.map(t => [t.teamId, spots - keep.filter(k => k.teamId === t.teamId).length]));
      for (const id of [...M.pool].filter(id => !used.has(id)).slice(0, Math.floor(M.N / 2))) { const t = tm[int(0, T - 1)]; if (room[t.teamId]-- > 0) picks.push({ playerId: id, teamId: t.teamId, amount: Math.max(minBid, Math.round(M.base.get(id) * (0.6 + 0.8 * rnd()))) }); }
      const Lv = liveInflation(M, { picks, teams: tm, settings: set }), left = [...Lv.live.values()].filter(v => v > 0); off.tried++;
      if (!(Lv.factor > 0)) off.cut++; else if (Math.abs(sum([...Lv.live.values()]) - Lv.cash) > 1e-6) off.live++;
      if (left.some(v => v < minBid - 1e-9)) off.low++;
    }
    ok(off.tried === 300 && !off.base && !off.keepers && !off.live && !off.low, "300 made-up leagues: prices add up to the league's money, with keepers to what's left after them, and mid-draft to the cash still in the room", JSON.stringify(off));
  }
  ok(Object.keys(PRICE.rate).length === 4 && PRICE.shape > 1, 'the curve has a rate and a weight for each position');
}

for (const [label, tbl, settings, st] of [['made-up league', table, state.settings, state], ['real values, 12-team default', realTable, DEFAULT_SETTINGS, null]]) {
  const rows = draftVorp(draftValues(tbl, st), settings, st, id => index.player(id));
  ok(rows.length > poolSize(settings) / 2, `${label}: draft values built`, String(rows.length));
  const N = poolSize(settings);
  ok(N === settings.numTeams * totalRosterSpots(settings), `${label}: N = numTeams x (starters + bench)`);
  ok(rows.filter(r => r.vorp > 0).length <= N, `${label}: no more than N players with positive VORP`, `${rows.filter(r => r.vorp > 0).length} vs ${N}`);
  ok(rows.every(r => Number.isFinite(r.vorp)), `${label}: every VORP a number`);
  const teams = Array.from({ length: settings.numTeams }, (_, i) => ({ teamId: String(i + 1), name: `T${i + 1}`, auctionBudget: 200 }));
  for (const alpha of [1.0, 1.2, 1.35]) {
    const B = baseDollars(rows, { settings, teams, minBid: 1, alpha });
    const top = [...B.pool].map(id => B.base.get(id));
    ok(top.length === Math.min(N, rows.length) && Math.abs(sum(top) - 200 * settings.numTeams) <= 1, `${label}, alpha ${alpha}: sum of BaseValues over the top N = the league's budget within $1`, `${sum(top).toFixed(2)} vs ${200 * settings.numTeams}`);
    ok(top.every(v => v >= 1) && [...B.base.values()].every(v => Number.isFinite(v)), `${label}, alpha ${alpha}: every pool player at least the minimum bid; no NaN`);
    ok(rows.slice(N).every(r => B.base.get(r.id) === 0), `${label}, alpha ${alpha}: outside the top N: $0`);
  }
  const b10 = baseDollars(rows, { settings, teams, alpha: 1.0 }), b135 = baseDollars(rows, { settings, teams, alpha: 1.35 });
  ok(b135.base.get(rows[0].id) > b10.base.get(rows[0].id), `${label}: a higher alpha puts more money on the top player`);
  if (st) ok(rows.some(r => r.pos === 'K' && r.vorp === 0) && rows.some(r => r.pos === 'DST' && r.vorp === 0), `${label}: the league's K and DST starts are in the pool at VORP 0 (the minimum bid)`);
}

// ---------- Layer 1: keeper inflation, made-up keeper rosters, uneven budgets ----------
{
  const settings = { ...DEFAULT_SETTINGS, numTeams: 4, starterSlots: [{ slot: 'QB', count: 1, eligible: ['QB'] }, { slot: 'RB', count: 2, eligible: ['RB'] }, { slot: 'WR', count: 2, eligible: ['WR'] }], benchSlots: 1 };
  const pos = ['QB', 'RB', 'RB', 'WR', 'WR'];
  const rowsIn = Array.from({ length: 40 }, (_, i) => ({ id: `p${i}`, pos: pos[i % 5], value: 1000 - i * 20, name: `P${i}` }));
  const rows = draftVorp(rowsIn, settings);
  const teams = [{ teamId: 'a', auctionBudget: 230 }, { teamId: 'b', auctionBudget: 170 }, { teamId: 'c', auctionBudget: 200 }, { teamId: 'd', auctionBudget: 215 }];   // traded dollars
  const B = baseDollars(rows, { settings, teams, minBid: 1, alpha: 1.2 });
  const total = 230 + 170 + 200 + 215;
  ok(B.totalBudget === total && Math.abs(sum([...B.pool].map(id => B.base.get(id))) - total) <= 1, 'uneven budgets: the pool adds up to the sum of every team\'s own budget');
  const keepers = [{ id: rows[0].id, cost: 25 }, { id: rows[3].id, cost: 5 }, { id: rows[10].id, cost: 12 }];
  const K = keeperInflation(B, keepers, 'top');
  const N = B.N, reserves = (N - 3) * 1;
  const discAll = [...B.pool].reduce((a, id) => a + B.base.get(id) - 1, 0), discKeep = keepers.reduce((a, k) => a + B.base.get(k.id) - 1, 0);
  ok(Math.abs(K.factor - (total - 42 - reserves) / (discAll - discKeep)) < 1e-9, 'keeper inflation = (budget - keeper cost - reserves) / (discretionary base - keepers\' discretionary base)', K.factor.toFixed(4));
  const leftIds = [...B.pool].filter(id => !keepers.some(k => k.id === id));
  ok(Math.abs(sum(leftIds.map(id => K.inflated.get(id))) - (total - 42)) <= 1e-6, 'top-heavy: the players left are priced at the budget minus what keepers cost');
  ok(leftIds.every(id => Math.abs(K.inflated.get(id) - (1 + (B.base.get(id) - 1) * K.factor)) < 1e-9), 'top-heavy: minBid + (Base - minBid) x KeeperInflation (only dollars above the minimum inflate)');
  ok(keepers.every(k => K.inflated.get(k.id) === 0), 'keepers: no price in the auction (already bought)');
  const Fl = keeperInflation(B, keepers, 'flat');
  ok(Math.abs(sum(leftIds.map(id => Fl.inflated.get(id))) - (total - 42)) <= 1e-6, 'flat: the same total as top-heavy');
  const above = leftIds.filter(id => B.base.get(id) > 1), ex = above.map(id => Fl.inflated.get(id) - B.base.get(id));
  ok(ex.every(x => Math.abs(x - ex[0]) < 1e-9) && ex[0] > 0, 'flat: every player above the minimum gets the same extra dollars');
  // cheap keepers: inflation above 1; pricey ones: below 1
  ok(K.factor > 1 && keeperInflation(B, [{ id: rows[30].id, cost: 90 }], 'top').factor < 1, 'cheap keepers inflate prices; an overpriced keeper deflates them');
  // a keeper from outside the pool: the players left are still N - keepers, so the money still adds up
  const Ko = keeperInflation(B, [{ id: rows[39].id, cost: 3 }], 'top'), leftO = [...Ko.inflated].filter(([, v]) => v > 0).map(([, v]) => v);
  ok(leftO.length === N - 1 && Math.abs(sum(leftO) - (total - 3)) <= 1e-6, 'a keeper from outside the top N: N - 1 players left, and they add up');

  // deflation (overpriced keepers): flat mode never goes under the minimum bid, and the full amount still comes off
  const pricey = [{ id: rows[2].id, cost: 120 }, { id: rows[4].id, cost: 90 }];   // both inside the pool, far over their price
  const Df = keeperInflation(B, pricey, 'flat'), Dt = keeperInflation(B, pricey, 'top');
  const leftD = [...B.pool].filter(id => !pricey.some(k => k.id === id));
  ok(Df.factor < 1 && leftD.every(id => Df.inflated.get(id) >= 1 - 1e-9) && leftD.every(id => Dt.inflated.get(id) >= 1 - 1e-9), 'deflation: no price under the minimum bid (flat and top-heavy)', Df.factor.toFixed(3));
  ok(Math.abs(sum(leftD.map(id => Df.inflated.get(id))) - (total - 210)) <= 1e-6, 'deflation, flat: the players left still add up to the budget minus what keepers cost');
  const fs = flatShares([['a', 1], ['b', 10], ['c', 10]], -12);
  ok(fs.get('a') === -1 && fs.get('b') === -5.5 && fs.get('c') === -5.5, 'flat deflation: a cheap player gives only what he has; the rest is spread');
  ok(flatShares([['a', 2], ['b', 2]], 6).get('a') === 3, 'flat inflation: the same extra for each');
  // keepers costing more than all the money left: every price floors at the minimum bid
  const absurd = keeperInflation(B, [{ id: rows[0].id, cost: 5000 }], 'top');
  ok(absurd.factor === 0 && [...B.pool].filter(id => id !== rows[0].id).every(id => absurd.inflated.get(id) === 1), 'keepers over the whole budget: prices floor at the minimum bid');
  ok([...keeperInflation(B, [{ id: rows[0].id, cost: 5000 }], 'flat').inflated].filter(([id]) => id !== rows[0].id && B.pool.has(id)).every(([, v]) => v >= 1 - 1e-9), 'same in flat mode');

  // ---------- Layer 2: live inflation and each team's cash ----------
  const picks = [{ pickNo: 1, teamId: 'a', playerId: rows[1].id, amount: 60 }, { pickNo: 2, teamId: 'b', playerId: rows[2].id, amount: 40 }, { pickNo: 3, teamId: 'a', playerId: rows[25].id, amount: 2 }];
  const L = liveInflation(B, { picks, teams, settings });
  const spots = totalRosterSpots(settings);
  const ta = L.teams.find(t => t.teamId === 'a'), tb = L.teams.find(t => t.teamId === 'b');
  ok(ta.remainingCash === 168 && ta.openSpots === spots - 2 && ta.maxBid === 168 - (spots - 3), "team a: $230 - $62 = $168 left, max legal bid = cash - (open spots - 1) x minBid");
  ok(tb.remainingCash === 130 && L.cash === total - 102, 'every team\'s cash from its own budget; the league\'s cash left');
  const liveLeft = [...L.live].filter(([, v]) => v > 0);
  ok(liveLeft.length === N - 3 && Math.abs(sum(liveLeft.map(([, v]) => v)) - (total - 102)) <= 1e-6, 'live: the players still to buy are priced at exactly the cash left');
  const lf = (total - 102 - (N - 3)) / liveLeft.reduce((a, [id]) => a + Math.max(B.base.get(id), 1) - 1, 0);
  ok(Math.abs(L.factor - lf) < 1e-9, 'live inflation = (cash left - reserves) / undrafted discretionary base');
  ok(picks.every(p => L.live.get(p.playerId) === 0), 'drafted players have no live price');
  // picks over budget (a commissioner's fix, say): live prices floor at the minimum bid
  const over = liveInflation(B, { picks: [{ pickNo: 1, teamId: 'a', playerId: rows[1].id, amount: 900 }], teams, settings });
  ok(over.factor === 0 && [...over.live].filter(([, v]) => v > 0).every(([, v]) => v >= 1 - 1e-9), 'over-budget picks: live prices floor at the minimum bid');
}

// ---------- live polling: only the picks that aren't on the board yet ----------
{
  const d = { picks: [{ pickNo: 1, playerId: 'a' }, { pickNo: 2, playerId: 'b' }], lastPickSeen: 2, status: 'drafting' };
  const r1 = applyNewPicks(d, [{ pickNo: 1, playerId: 'a' }, { pickNo: 2, playerId: 'b' }, { pickNo: 3, playerId: 'c' }, { pickNo: 4, playerId: 'd' }]);
  ok(r1.added.length === 2 && r1.draft.picks.length === 4 && r1.draft.lastPickSeen === 4 && d.picks.length === 2, 'new picks: only the ones not on the board; lastPickSeen moves on; the old draft untouched');
  // (Dec 23, audit) a keeper placed at pick 9 used to hide every pick before it
  const k = applyNewPicks({ picks: [{ pickNo: 9, playerId: 'k', isKeeper: true }], lastPickSeen: 9, status: 'drafting' }, [{ pickNo: 1, playerId: 'a' }, { pickNo: 2, playerId: 'b' }, { pickNo: 9, playerId: 'k', isKeeper: true }]);
  ok(k.added.map(p => p.pickNo).join() === '1,2' && k.draft.picks.length === 3 && k.draft.lastPickSeen === 9, 'picks before a placed keeper are added', JSON.stringify(k.added));
  const redo = applyNewPicks(k.draft, [{ pickNo: 2, playerId: 'z' }]); ok(redo.draft.picks.length === 3 && redo.draft.picks.find(p => p.pickNo === 2).playerId === 'z', 'a pick made over replaces the old one');
  ok(applyNewPicks(r1.draft, [{ pickNo: 4, playerId: 'd' }]).added.length === 0, 'a second read adds nothing');
}

// ---------- the Sleeper poller: the same player rules as a sync ----------
{
  const { pollSleeperDraft } = await import('../../assets/js/adapters/sleeper.js');
  const st = structuredClone(state);
  st.draft = { ...st.draft, draftId: 'd1', status: 'drafting', lastPickSeen: 2, picks: st.draft.picks.filter(p => p.pickNo <= 2) };
  const t = st.teams[0].teamId, known = Object.keys(st.players).find(id => !st.draft.picks.some(p => p.playerId === id));
  const first = st.draft.picks.find(p => p.pickNo === 1), second = st.draft.picks.find(p => p.pickNo === 2);
  const raw = [
    { pick_no: 1, round: first.round, roster_id: first.teamId, player_id: first.playerId, is_keeper: first.isKeeper, metadata: { amount: first.amount, position: 'RB' } },
    { pick_no: 2, round: 1, roster_id: second.teamId, player_id: second.playerId, is_keeper: second.isKeeper, metadata: { amount: second.amount, position: 'WR' } },   // already on the board
    { pick_no: 3, round: 1, roster_id: t, player_id: known, metadata: { amount: '12' } },
    { pick_no: 4, round: 1, roster_id: t, player_id: '99001', metadata: { first_name: 'New', last_name: 'Rookie', position: 'RB', team: 'NYJ' } },
    { pick_no: 5, round: 1, roster_id: t, player_id: '99002', metadata: { first_name: 'Line', last_name: 'Backer', position: 'LB' } },
    { pick_no: 6, round: 1, roster_id: 'not-a-team', player_id: known, metadata: {} }
  ];
  const added = await pollSleeperDraft(st, { index, fetchJson: async () => raw });
  ok(added.map(p => p.pickNo).join() === '3,4' && added[0].amount === 12, 'poll: only picks not on the board yet, from this league\'s teams', added.map(p => p.pickNo).join());
  ok(st.players['99001']?.name === 'New Rookie' && st.players['99001'].pos === 'RB', "poll: a player newer than players.json is filled from the pick's own data, as a sync does");
  ok(!st.players['99002'] && st.draft.lastPickSeen === 5, 'poll: a non-fantasy pick is left out, and lastPickSeen moves past it (not read again)', String(st.draft.lastPickSeen));
  ok((await pollSleeperDraft(st, { index, fetchJson: async () => raw })).length === 0 && st.draft.picks.length === 4, 'poll: reading the same picks again adds nothing');
}

// ---------- a live draft follows its league: undone, changed and restarted picks ----------
{
  const { pollSleeperDraft, sleeperLeagueNow } = await import('../../assets/js/adapters/sleeper.js');
  const st = structuredClone(state), [t1, t2] = st.teams.map(t => t.teamId), ids = Object.keys(st.players).slice(0, 5), P = (no, id, team = t1, more = {}) => ({ pick_no: no, round: 1, roster_id: team, player_id: id, metadata: { amount: '10' }, ...more });
  st.draft = { ...st.draft, draftId: 'follow1', status: 'drafting', lastPickSeen: 0, picks: [] };
  const read = raw => pollSleeperDraft(st, { index, fetchJson: async () => raw }), now = () => st.draft.picks.slice().sort((a, b) => a.pickNo - b.pickNo).map(p => `${p.pickNo}:${ids.indexOf(p.playerId)}`).join();
  await read([P(1, ids[0]), P(2, ids[1]), P(3, ids[2])]); ok(now() === '1:0,2:1,3:2', 'follow: three picks', now());
  await read([P(1, ids[0]), P(2, ids[1])]); ok(now() === '1:0,2:1,3:2', 'follow: one short answer takes nothing off', now());
  await read([P(1, ids[0]), P(2, ids[1]), P(3, ids[2])]); await read([P(1, ids[0]), P(2, ids[1])]); ok(now() === '1:0,2:1,3:2', 'follow: nor do two with a full one between', now());
  await read([P(1, ids[0]), P(2, ids[1])]); ok(now() === '1:0,2:1,3:2', 'follow: two in a row could still be one old copy', now());
  await read([P(1, ids[0]), P(2, ids[1])]); ok(now() === '1:0,2:1' && st.draft.lastPickSeen === 2, 'follow: a pick undone comes off at the third read without it', `${now()} ${st.draft.lastPickSeen}`);
  await read([P(1, ids[0]), P(2, ids[1]), P(3, ids[2])]); await read([P(1, ids[0]), P(2, ids[1]), P(4, ids[2])]); ok(now() === '1:0,2:1,4:2', 'follow: a player moved to another number is there once', now());
  // (Neon) pick 2 given to somebody else and its man taken later: an old answer that comes in late changes nothing
  await read([P(1, ids[0]), P(2, ids[3]), P(4, ids[2]), P(5, ids[1])]); await read([P(1, ids[0]), P(2, ids[1])]); ok(now() === '1:0,2:3,4:2,5:1', 'follow: an old answer that comes in late changes nothing', now()); await read([P(1, ids[0]), P(2, ids[1]), P(4, ids[2])]); await read([P(1, ids[0]), P(2, ids[1]), P(4, ids[2])]); ok(now() === '1:0,2:1,4:2', 'follow: the third in a row is taken whole', now());
  const ch = await read([P(1, ids[0], t2, { metadata: { amount: '33' } }), P(2, ids[1], t1, { is_keeper: true }), P(4, ids[2])]), p = n => st.draft.picks.find(x => x.pickNo === n); ok(ch.length === 2 && p(1).teamId === t2 && p(1).amount === 33 && p(2).isKeeper && st.draft.picks.length === 3, 'follow: a price, a team or a keeper put right', JSON.stringify(ch));
  const lb = P(4, '99002', t1, { metadata: { first_name: 'Line', last_name: 'Backer', position: 'LB' } }); for (let i = 0; i < 3; i++) await read([P(1, ids[0]), P(2, ids[1]), lb]); ok(now() === '1:0,2:1' && st.draft.lastPickSeen === 4, 'follow: made over with a man this site leaves out', now());
  await read([]); ok(now() === '1:0,2:1', 'follow: one empty answer keeps the board', now()); await read(null); await read([]); await read([]); ok(!st.draft.picks.length && st.draft.lastPickSeen === 0, 'follow: started over, the board is empty', now());
  const body = { [`/league/${st.leagueId}`]: { draft_id: 'new9' }, [`/league/${st.leagueId}/traded_picks`]: [{ season: '2026', round: 2, roster_id: t1, owner_id: t2 }] }, L = await sleeperLeagueNow(st, { fetchJson: async q => body[q] });
  ok(L.moved && L.draftId === 'new9' && JSON.stringify(st.tradedPicks) === JSON.stringify([{ season: 2026, round: 2, originalTeamId: t1, ownerTeamId: t2 }]), 'follow: a pick traded during the draft, and the league\'s new draft', JSON.stringify(st.tradedPicks));
  const L2 = await sleeperLeagueNow(st, { fetchJson: async () => { throw new Error('down'); } }); ok(!L2.moved && L2.draftId === null && st.tradedPicks.length === 1, 'follow: a failed read changes nothing');
  // every live read has an end and skips the cache
  const real = globalThis.fetch, asked = []; globalThis.fetch = async (u, o) => { asked.push([u, o]); return { ok: true, json: async () => [] }; }; await pollSleeperDraft(st, { index }); globalThis.fetch = real;
  ok(asked.length === 1 && asked[0][1].signal instanceof AbortSignal && asked[0][1].cache === 'no-store' && /\?t=\d+$/.test(asked[0][0]), 'follow: a live read has a time limit and skips the cache', JSON.stringify(asked[0]));
}

// ---------- the board ----------
{
  const s2t = { 1: 'a', 2: 'b', 3: 'c' };
  ok(snakeTeam(1, 3, s2t).teamId === 'a' && snakeTeam(4, 3, s2t).teamId === 'c' && snakeTeam(6, 3, s2t).teamId === 'a' && snakeTeam(7, 3, s2t).teamId === 'a', 'snake order: 1.01 a, 2.01 c, 2.03 a, 3.01 a');
  const { grid, off } = boardGrid({ rounds: 3, numTeams: 3, slotToTeam: s2t, picks: [{ pickNo: 4, playerId: 'x', isKeeper: true }], planned: [{ teamId: 'b', playerId: 'y', round: 2 }, { teamId: 'c', playerId: 'z', round: 2 }] });
  ok(grid[1][2].pick?.playerId === 'x' && grid[1][2].keeper && grid[1][2].pickNo === 4, 'a keeper pick sits in its cell (2.01 is slot 3 in round 2)');
  ok(grid[1][1].planned?.playerId === 'y' && off.length === 1 && off[0].playerId === 'z', "a planned keeper goes in his team's cell of his round; one whose cell is taken is listed off the board");
  // traded picks (Dec 23): a's 2nd now belongs to b, c's 1st to a, b's 3rd to c
  const traded = [{ round: 2, originalTeamId: 'a', ownerTeamId: 'b' }, { round: 1, originalTeamId: 'c', ownerTeamId: 'a' }, { round: 3, originalTeamId: 'b', ownerTeamId: 'c' }];
  const own = g => g.map(r => r.map(c => c.ownerId).join('')).join(' ');
  const t1 = boardGrid({ rounds: 3, numTeams: 3, slotToTeam: s2t, traded, planned: [{ teamId: 'b', playerId: 'k1', round: 2 }, { teamId: 'b', playerId: 'k2', round: 2 }, { teamId: 'a', playerId: 'k3', round: 2 }] });
  ok(own(t1.grid) === 'aba bbc acc' && t1.grid[1][0].teamId === 'a', 'a traded pick keeps its column and shows its new owner', own(t1.grid));
  ok(t1.grid[1][0].planned?.playerId === 'k1' && t1.grid[1][1].planned?.playerId === 'k2' && t1.off.map(k => k.playerId).join() === 'k3', 'keepers use every pick their team owns that round, the later one first (2.03 before 2.02); a team that traded its 2nd has no cell for one');
  ok(own(boardGrid({ rounds: 3, numTeams: 3, slotToTeam: s2t }).grid) === 'abc abc abc', 'no trades: every column owns its picks');
  const t2 = boardGrid({ rounds: 1, numTeams: 3, slotToTeam: s2t, traded, picks: [{ pickNo: 3, playerId: 'x', teamId: 'b' }, { pickNo: 1, playerId: 'y', teamId: 'a' }] });
  ok(own(t2.grid) === 'abb', 'a pick already made belongs to the team that made it, whatever the trade list says', own(t2.grid));
  // pick order (Dec 23): linear rounds all run forwards; a reversal round repeats the one before it
  const nos = o => [1, 2, 3, 4].map(r => [1, 2, 3].map(x => pickNoAt(r, x, 3, o)).join()).join(' ');
  ok(nos() === '1,2,3 6,5,4 7,8,9 12,11,10', 'snake order', nos());
  ok(nos({ order: 'linear' }) === '1,2,3 4,5,6 7,8,9 10,11,12', 'linear order', nos({ order: 'linear' }));
  ok(nos({ reversalRound: 3 }) === '1,2,3 6,5,4 9,8,7 10,11,12', 'third-round reversal: rounds 2 and 3 both run backwards', nos({ reversalRound: 3 }));
  const lin = boardGrid({ rounds: 2, numTeams: 3, slotToTeam: s2t, order: 'linear', picks: [1, 2, 3, 4, 5, 6].map(n => ({ pickNo: n, playerId: `p${n}`, teamId: 'abc'[(n - 1) % 3] })) });
  ok(own(lin.grid) === 'abc abc' && lin.grid.flat().every(c => !c.moved), 'a linear draft with no trades: every pick in its own team\'s column, no arrows', own(lin.grid));
  ok(boardGrid({ rounds: 1, numTeams: 3, slotToTeam: {}, picks: [{ pickNo: 1, playerId: 'x', teamId: 'a' }] }).grid[0][0].moved === false, 'no draft order read: no arrows');
  const slots = [{ slot: 'QB', count: 1, eligible: ['QB'] }, { slot: 'RB', count: 2, eligible: ['RB'] }, { slot: 'FLEX', count: 1, eligible: ['RB', 'WR'] }];
  const need = rosterNeeds([{ id: 1, pos: 'RB', vorp: 5 }, { id: 2, pos: 'RB', vorp: 4 }, { id: 3, pos: 'RB', vorp: 3 }], slots);
  ok(need.QB === 1 && !need.RB && !need.WR, 'needs: three RBs fill RB, RB and FLEX; a QB is still needed');
  const rows = [{ id: 'q1', pos: 'QB', vorp: 50 }, { id: 'r1', pos: 'RB', vorp: 40 }, { id: 'r2', pos: 'RB', vorp: 10 }, { id: 'q2', pos: 'QB', vorp: 45 }];
  const best = bestAvailable(rows, new Set(['q2']), { RB: 1 });
  ok(best.map(r => r.id).join() === 'q1,r1,r2' && best[0].drop === 50 && best[1].drop === 30 && best[1].need && !best[0].need, 'best available: by VORP; drop to the next at his position; need flag');
  const live = new Map([['q1', 30], ['r1', 25], ['r2', 9]]);
  ok(drainNominations(live, rows, new Set(), { RB: 1 }).map(r => r.id).join() === 'q1,q2'.split(',').filter(i => live.get(i) > 1).join(), 'drain: positions you don\'t need, priciest first');
}

console.log(`\n${pass} passed, ${fails.length} failed`);
for (const f of fails) console.log('FAIL:', f);
process.exit(fails.length ? 1 : 0);
