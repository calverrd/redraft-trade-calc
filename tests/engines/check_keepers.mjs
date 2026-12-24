// Keepers tab engine (ported from legacy/keeper.html), offline: node tests/engines/check_keepers.mjs
import { DEFAULT_RULES, planSeason, planningOwnDraft, legalRound, baseClock, costSeq, dollarSeq, overallOf, pickCurve, selectKeepers, solve, buildKeeperCtx, boardLists, VALUE_BLEND } from '../../assets/js/engines/keeper.js';
import { marketFormat, keeperSurplus, itemValue, nextYearValues, valuePerDollar, futureDiscount, buildValueTable, FUTURE_DISCOUNT, KEEPER_RULE_DEFAULT } from '../../assets/js/engines/trade.js';
import { syncSleeper } from '../../assets/js/adapters/sleeper.js';
import { makeIndex } from '../../assets/js/adapters/players.js';
import * as F from '../state/fixtures.mjs';
import { valuesJson } from './fixtures2.mjs';
import fs from 'node:fs';

let pass = 0; const fails = [];
const ok = (c, name, extra = '') => { if (c) pass++; else fails.push(`${name}${extra ? ` (${extra})` : ''}`); };
const R = { ...DEFAULT_RULES };

// ---------- the clock ----------
ok(costSeq(5, 0, R).join() === '4,3', 'drafted Rd 5: costs Rd 4 next year, Rd 3 the year after');
ok(costSeq(12, 0, R).join() === '9,8', 'drafted Rd 12: capped at Rd 9 (minRoundCost)');
ok(costSeq(R.waiverRound, 0, R).join() === '9,8', 'waiver add (counts as Rd 10): costs Rd 9');
ok(costSeq(1, 0, R).length === 0, 'rule B: a Round 1 draftee can\'t be kept (cost would be Rd 0)');
ok(costSeq(2, 0, R).join() === '1' && costSeq(2, 0, { ...R, firstRoundRule: 'A' }).length === 0, 'Rd 2 draftee: one year at a 1st under rule B; none under rule A (no 1st-round costs)');
ok(costSeq(6, 1, R).join() === '5' && costSeq(6, 2, R).length === 0, 'kept once: one year left; kept twice: a rental');
ok(costSeq(6, 0, { ...R, maxKeepYears: 1 }).join() === '5', 'max 1 year: one cost');
ok(legalRound(1, R) && !legalRound(1, { ...R, firstRoundRule: 'A' }) && !legalRound(0, R), 'legal rounds');
const hist = { players: { a: { round: 4, amount: 0, kept: 1, reset: false }, b: { round: 3, amount: 0, kept: 0, reset: true } } };
ok(baseClock('a', hist, R).R === 4 && baseClock('a', hist, R).kept === 1 && baseClock('a', hist, R).source === 'kept1', 'clock: drafted Rd 4, kept once');
ok(baseClock('b', hist, R).R === R.waiverRound && baseClock('b', hist, R).source === 'reset' && baseClock('b', hist, { ...R, dropReset: false }).R === 3, 'clock: dropped and re-added = waiver cost (unless the league turns that off)');
ok(baseClock('z', hist, R).source === 'waiver' && baseClock('z', null, R).R === 10, 'clock: not in the draft = waiver add');
ok(dollarSeq({ amount: 30, source: 'drafted' }, 0, R, 1).join() === '35,40' && dollarSeq({ amount: 30, source: 'kept1' }, 1, R, 1).join() === '35', 'auction: price + $5 a year');
// owner's auction league (Dec 19): a waiver add costs $15 to keep ($20 for an RB), then + $5
ok(dollarSeq({ amount: null, source: 'waiver' }, 0, R, 1, 'WR').join() === '15,20' && dollarSeq({ amount: null, source: 'waiver' }, 0, R, 1, 'RB').join() === '20,25', 'auction: a waiver add costs $15 to keep, an RB $20, then + $5');
ok(dollarSeq({ amount: 3, source: 'reset' }, 0, R, 1, 'QB').join() === '15,20' && dollarSeq({ amount: 3, source: 'drafted' }, 0, R, 1, 'RB').join() === '8,13', 'auction: dropped and re-added = waiver price; a $3 draftee costs $8 (no waiver price)');
ok(dollarSeq({ amount: null, source: 'waiver' }, 0, { ...R, waiverDollars: undefined, waiverDollarsRB: undefined }, 1, 'WR').join() === '6,11', 'auction: no waiver price set: the minimum bid + $5, as before');
ok(costSeq(R.waiverRound, 0, R)[0] === 9, "snake: a waiver add costs a 9th (owner's snake league, Dec 19)");
ok(overallOf(1, 3, 10) === 3 && overallOf(2, 3, 10) === 18, 'snake order: round 2 runs backwards');

// ---------- a small hand-built league ----------
{
  // 2 teams, 2 rounds, 1 keeper each; four players by value
  const mk = (pid, v) => ({ pid, name: pid, pos: 'WR', vr: v, vd: v, vy1: v, vy2: v });
  const P = [mk('p1', 100), mk('p2', 80), mk('p3', 60), mk('p4', 40), mk('p5', 20)];
  const byId = new Map(P.map(p => [p.pid, p]));
  const seqs = { p1: [2], p2: [2], p3: [1], p4: [], p5: [2] };
  const ctx = { N: 2, T: 2, K: 1, rules: R, auction: false, byId, universe: P, locks: {},
    teams: [{ teamId: 'A', players: ['p1', 'p2', 'p4'] }, { teamId: 'B', players: ['p3', 'p5'] }],
    teamSlot: { A: 2, B: 1 }, standRank: { A: 1, B: 2 }, owned: { A: { 1: ['A'], 2: ['A'] }, B: { 1: ['B'], 2: [] } }, seqOf: pid => seqs[pid] || [] };
  const c0 = pickCurve(ctx, new Set(), new Map(), new Map());
  ok(Math.abs(c0.val[1] - (100 + 80 + 60) / 3) < 1e-9, 'pick curve: slot 1 = average of ranks 1-3 (the window starts at rank 1)');
  ok(Math.abs(c0.val[4] - (80 + 60 + 40 + 20 + 0) / 5) < 1e-9, 'pick curve: slot 4 = average of ranks 2-6, past the pool counts 0 (the prototype\'s window)');
  const c1 = pickCurve(ctx, new Set(['p1']), new Map([['p1', 2]]), new Map([['p1', 'A']]));
  ok(c1.pool[0].pid === 'p2' && c1.occ.has(overallOf(2, 2, 2)), 'pick curve: a keeper leaves the pool and takes his team\'s pick');
  const res = solve(ctx);
  ok(res.kept.has('p1') && !res.kept.has('p2') && res.overflow.get('A').includes('p2'), 'team A keeps its best (p1); p2 is the crunch overflow', JSON.stringify([...res.kept]));
  ok(!res.kept.has('p4'), 'a rental (no years left) is never kept');
  // B owns no round-2 pick: p5 (costs Rd 2) collides up to Rd 1 and isn't worth a 1st
  ok(!res.kept.has('p5') || res.effRound.get('p5') === 1, 'collision: no Rd 2 pick, bumped to Rd 1 or not kept');
  const locked = solve({ ...ctx, locks: { p2: 'in' } });
  ok(locked.kept.has('p2') && !locked.kept.has('p1'), 'locking p2 in keeps him over p1 (K = 1)');
  const out = solve({ ...ctx, locks: { p1: 'out' } });
  ok(!out.kept.has('p1') && out.kept.has('p2'), 'locking p1 out keeps the next best');
  ok([...res.values.values()].every(v => Number.isFinite(v.score) && v.S1 >= 0 && v.S2 >= 0), 'scores are numbers, surplus never below 0');
  const bl = boardLists(ctx, res);
  ok(bl.crunch.length === 1 && bl.crunch[0].team.teamId === 'A' && bl.crunch[0].players[0] === 'p2', 'Keeper crunch: team A with its overflow');
}

// ---------- a collision that decides it ----------
{
  // team B's p6 (worth 70) would cost Rd 2, but B traded its 2nd: bumped to Rd 1, worth ~89 here, so he isn't kept
  const mk = (pid, v) => ({ pid, name: pid, pos: 'WR', vr: v, vd: v, vy1: v, vy2: v });
  const P = [mk('p1', 100), mk('p2', 90), mk('p3', 85), mk('p6', 70), mk('p7', 10)];
  const seqs = { p6: [2] };
  const base = { N: 2, T: 2, K: 1, rules: R, auction: false, byId: new Map(P.map(p => [p.pid, p])), universe: P, locks: {},
    teams: [{ teamId: 'A', players: ['p1', 'p2', 'p3', 'p7'] }, { teamId: 'B', players: ['p6'] }],
    teamSlot: { A: 2, B: 1 }, standRank: { A: 1, B: 2 }, seqOf: pid => seqs[pid] || [] };
  const noSecond = solve({ ...base, owned: { A: { 1: ['A'], 2: ['A', 'B'] }, B: { 1: ['B'], 2: [] } } });
  ok(!noSecond.kept.has('p6') && /Collision/.test(noSecond.notes.get('p6') || ''), 'collision: no 2nd left, a 1st costs more than he is worth: not kept, with a note', noSecond.notes.get('p6'));
  const withSecond = solve({ ...base, owned: { A: { 1: ['A'], 2: ['A'] }, B: { 1: ['B'], 2: ['B'] } } });
  ok(withSecond.kept.has('p6') && withSecond.effRound.get('p6') === 2, 'with his 2nd: kept at Rd 2');
  const forced = solve({ ...base, owned: { A: { 1: ['A'], 2: ['A', 'B'] }, B: { 1: ['B'], 2: [] } }, locks: { p6: 'in' } });
  ok(forced.kept.has('p6') && forced.effRound.get('p6') === 1, 'locked in anyway: kept at the bumped Rd 1');
}

// ---------- the fixture league (Sleeper, with keeper history) ----------
{
  const index = makeIndex(F.playersJson());
  const b = F.sleeperBodies();
  const { state } = await syncSleeper(F.SLEEPER_LEAGUE, { fetchJson: F.stubFetchJson(b), index, now: new Date('2026-12-18T12:00:00Z') });
  const values = valuesJson(), format = marketFormat(state.settings);
  const ctx = buildKeeperCtx({ state, values, format, names: id => index.player(id) });
  ok(ctx.K === 1 && ctx.T === state.draft.rounds && ctx.N === 10 && ctx.hasHistory, 'context from LeagueState: 1 keeper each, the draft\'s rounds, keeper history present');
  const p = ctx.byId.get('1001');
  ok(Math.abs(p.vy1 - (VALUE_BLEND.y1.r * p.vr + VALUE_BLEND.y1.d * p.vd)) < 1e-9 && Math.abs(p.vy2 - (VALUE_BLEND.y2.r * p.vr + VALUE_BLEND.y2.d * p.vd)) < 1e-9, 'next-year and year-after values: the prototype\'s redraft / dynasty blends');
  ok(ctx.owned['5'][2].length === 2 && ctx.owned['3'][2].length === 0 && ctx.owned['1'][1].join() === '1', 'pick grid: the traded 2027 2nd sits with team 5');
  const res = solve(ctx);
  const perTeam = ctx.teams.map(t => t.players.filter(id => res.kept.has(id)).length);
  ok(perTeam.every(n => n <= ctx.K), 'no team keeps more than K', perTeam.join());
  ok([...res.values.values()].every(v => Number.isFinite(v.score) && Number.isFinite(v.S1) && Number.isFinite(v.S2)), 'every keeper score is a number');
  ok(ctx.curveCheck === undefined && res.curve.roundAvg.slice(1).every(Number.isFinite), 'pick values are numbers');
  { // (Dec 23, Gemini) every pick of a round can be a keeper's (18 of 98 real keeper drafts): that round still has a price, between its neighbours', on both tabs
    const kept = new Set(), eff = new Map(), of = new Map(); for (const t of ctx.teams) { const id = t.players[3]; kept.add(id); eff.set(id, 9); of.set(id, t.teamId); }
    const c = pickCurve(ctx, kept, eff, of), v = c.roundAvg, open = Array.from({ length: ctx.N }, (_, i) => 8 * ctx.N + i + 1).filter(i => !c.occ.has(i)).length;
    ok(open === 0 && v[9] > 0 && v[8] >= v[9] && v[9] >= v[10], 'a round with no open pick still has a price, between the rounds beside it', `${open} open; ${v.slice(8, 11).map(x => x.toFixed(0)).join()}`);
    // a draft shorter than the round he costs (never later than a 9th, in a draft of 8): he takes the team's last pick, so that's his price; it was 0
    const s8 = { ...state, draft: { ...state.draft, rounds: 8 } }, k8 = buildKeeperCtx({ state: s8, values, format, names: id => index.player(id) }), r8 = solve(k8);
    ok(r8.curve.roundAvg[9] === r8.curve.roundAvg[8] && r8.curve.roundAvg[8] > 0 && r8.curve.roundAvg[30] === r8.curve.roundAvg[8], 'a round the draft doesn\'t have costs what its last round does', `${r8.curve.roundAvg[9]} vs ${r8.curve.roundAvg[8]}`);
    const table = buildValueTable({ ros: null, values, names: id => index.player(id), settings: state.settings, state: s8 }), wv = s8.teams.flatMap(t => t.roster).find(id => k8.seqOf(id)[0] === 9), ks = keeperSurplus({ id: wv, table, state: s8, settings: s8.settings, vals: nextYearValues(table), vpd: 1, rule: KEEPER_RULE_DEFAULT, discount: 0, plan: { ctx: k8, curve: r8.curve } });
    ok(wv && ks.cost === 9 && ks.costValue === r8.curve.roundAvg[8], 'and the Trade Calc charges it too', JSON.stringify(ks));
  }
  const first = state.draft.picks.find(x => x.round === 1).playerId;
  ok(ctx.seqOf(first).length === 0, 'a Round 1 pick (kept this season) can\'t be kept again at a Rd 0 cost');
  const bl = boardLists(ctx, res);
  ok(bl.rentals.every(r => ctx.standRank[r.team.teamId] > ctx.N / 2 && r.players.every(id => ctx.seqOf(id).length === 0)), 'rental sellers: bottom-half teams, players with no years left');
  // an auction keeper league
  const auc = { ...state, draftType: 'auction', keeperHistory: { draftSeason: 2026, players: { [first]: { round: 1, amount: 40, kept: 0, reset: false } } } };
  const actx = buildKeeperCtx({ state: auc, values, format, names: id => index.player(id) });
  const ares = solve(actx);
  ok(actx.auction && actx.vpd > 0 && actx.seqOf(first).join() === '45,50', 'auction league: costs in dollars (price + $5), value per dollar from the pool');
  ok([...ares.values.values()].every(v => Number.isFinite(v.score)) && actx.teams.every(t => t.players.filter(id => ares.kept.has(id)).length <= actx.K), 'auction league: scores are numbers, no team over K');
  { // (Dec 23, Gemini) an auction league's Trade Calc has the Keepers tab's prices too: the same as before in season, this season's values once the league is renewed
    const table = buildValueTable({ ros: null, values, names: id => index.player(id), settings: state.settings, state: auc }), vals = nextYearValues(table), vpd = valuePerDollar({ vals, settings: auc.settings, state: auc }), near = (a, b) => Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b));
    const cx = (st, k, v) => ({ table, settings: st.settings, state: st, discount: futureDiscount(st), keeper: true, vals, vpd: v, rule: KEEPER_RULE_DEFAULT, plan: { ctx: k, curve: null } });
    ok(near(actx.vpd, vpd) && near(itemValue({ kind: 'dollars', amount: 10 }, cx(auc, actx, 0)), 10 * vpd * (1 - FUTURE_DISCOUNT.default)), 'auction dollars: one price on both tabs, less the future discount', `${actx.vpd} vs ${vpd}`);
    const own = { ...auc, season: 2027, currentWeek: 0, draft: { ...auc.draft, status: 'pre_draft', picks: [] } }, k = buildKeeperCtx({ state: own, values, format, names: id => index.player(id) }), ks = keeperSurplus({ id: first, table, state: own, settings: own.settings, vals, vpd, rule: KEEPER_RULE_DEFAULT, discount: futureDiscount(own), plan: { ctx: k, curve: null } });
    ok(k.own && k.vpd !== actx.vpd && near(itemValue({ kind: 'dollars', amount: 10 }, cx(own, k, vpd)), 10 * k.vpd) && near(ks.costValue, 45 * k.vpd), 'renewed auction league: this season\'s values and no discount, as on the Keepers tab', JSON.stringify([k.vpd, vpd, ks.costValue]));
    ok(futureDiscount(own) === 0 && futureDiscount(auc) === FUTURE_DISCOUNT.default && futureDiscount(null) === FUTURE_DISCOUNT.default && futureDiscount({ ...own, currentWeek: 5 }) === FUTURE_DISCOUNT.default, 'the future discount is for a draft a year away, not for a renewed league\'s own');
  }
  const odd = buildKeeperCtx({ state, values, format, names: id => index.player(id), rules: { K: 0, dollarIncrease: -50, waiverRound: 99, minRoundCost: 'x', firstRoundRule: 'Z' } });
  ok(odd.K === 1 && odd.rules.dollarIncrease === 0 && odd.rules.waiverRound === 30 && odd.rules.minRoundCost === DEFAULT_RULES.minRoundCost && odd.rules.firstRoundRule === 'B', 'typed rules are clamped (K 0 -> the league\'s 1, $-50 -> $0, Rd 99 -> 30, junk -> default)', JSON.stringify([odd.K, odd.rules]));
  const oddA = buildKeeperCtx({ state: auc, values, format, names: id => index.player(id), rules: { dollarIncrease: -50 } });
  ok(oddA.seqOf(first).every(c => c >= 40), 'auction: a negative increase can\'t make keepers cheaper than their price');
  { // a player with a dynasty value but no redraft value: his dynasty value stands in (vy1 = vd, not 0.4 vd; Gemini, Dec 19)
    const fmt = format, id0 = String(values.dynasty[fmt][0][0]);
    const v2 = { ...values, formats: { ...values.formats, [fmt]: values.formats[fmt].filter(r => String(r[0]) !== id0) } };
    const c2 = buildKeeperCtx({ state: auc, values: v2, format: fmt, names: id => index.player(id) });
    ok(c2.byId.get(id0) && c2.byId.get(id0).vy1 === values.dynasty[fmt][0][1], 'Keepers: no redraft value -> next season = his dynasty value (same as the Trade Calc)');
    ok(c2.byId.get(id0).vr === 0, "Keepers: ...but his redraft value stays 0, so he isn't a rental worth selling now (Gemini, Dec 19)");
  }
  { // on the board: an undrafted RB on a team costs $20 to keep, any other undrafted player $15
    const ctxA = buildKeeperCtx({ state: auc, values, format, names: id => index.player(id) });
    const rostered = auc.teams.flatMap(t => t.roster), wv = rostered.filter(id => { ctxA.seqOf(id); const c = ctxA.clocks.get(id); return c && c.source === 'waiver'; });
    const rb = wv.find(id => auc.players[id]?.pos === 'RB'), wr = wv.find(id => auc.players[id] && auc.players[id].pos !== 'RB');
    ok(rb && wr && ctxA.seqOf(rb)[0] === 20 && ctxA.seqOf(wr)[0] === 15, 'auction board: undrafted RB $20, others $15', `${rb}:${rb && ctxA.seqOf(rb)} ${wr}:${wr && ctxA.seqOf(wr)}`);
  }
  const oddW = buildKeeperCtx({ state: auc, values, format, names: id => index.player(id), rules: { waiverDollars: -5, waiverDollarsRB: 'x' } });
  ok(oddW.rules.waiverDollars === 1 && oddW.rules.waiverDollarsRB === DEFAULT_RULES.waiverDollarsRB, 'auction: typed waiver prices clamped ($1 at least; not a number = the default)');
  // (Dec 23, audit) the league renewed for 2027, its draft still to come: the plan is for 2027 (it used to be 2028), in the order the league has set, with
  // the picks traded for 2027, at what players are worth this season
  {
    const own = { ...state, season: 2027, currentWeek: 0, draft: { ...state.draft, status: 'pre_draft', picks: [], slotToTeam: Object.fromEntries(state.teams.map((t, i) => [String(10 - i), t.teamId])) } };
    const c = buildKeeperCtx({ state: own, values, format, names: id => index.player(id) }), p1 = c.byId.get('1001');
    ok(planningOwnDraft(own) && planSeason(own) === 2027 && c.nextSeason === 2027 && c.own, 'renewed league: plans its own draft');
    ok(c.orderSet && own.teams.every((t, i) => c.teamSlot[t.teamId] === 10 - i), 'renewed league: the draft order it has set', JSON.stringify(c.teamSlot));
    ok(c.owned['5'][2].length === 2 && c.owned['3'][2].length === 0, 'renewed league: the 2nd traded for that season');
    ok(p1.vy1 === p1.vr && Math.abs(p1.vy2 - (VALUE_BLEND.y1.r * p1.vr + VALUE_BLEND.y1.d * p1.vd)) < 1e-9, 'renewed league: Year 1 = the redraft value (what the Draft tab uses), Year 2 = the next-season blend');
    ok(boardLists(c, solve(c)).rentals.length === 0, 'renewed league: nobody to sell as a rental, that season is over');
    const noOrder = buildKeeperCtx({ state: { ...own, draft: { ...own.draft, slotToTeam: {} } }, values, format, names: id => index.player(id) }); ok(!noOrder.orderSet && Object.values(noOrder.teamSlot).sort((x, y) => x - y).join() === '1,2,3,4,5,6,7,8,9,10', 'renewed league, no order yet: slots 1-10 stand in, and it says so');
    ok(planSeason(state) === 2027 && !planningOwnDraft(state) && planSeason({ ...own, currentWeek: 5 }) === 2028 && planSeason({ ...own, draft: { ...own.draft, status: 'complete' } }) === 2028, 'draft done, or never run on the platform by mid-season: the next one');
  }
  const noVals = buildKeeperCtx({ state, values: null, format, names: id => index.player(id) });
  ok([...solve(noVals).values.values()].every(v => v.score === 0), 'no values file: every score 0, no NaN');
}

// ---------- parity with the prototype itself (legacy/keeper.html's ENGINE block, run as is) ----------
{
  const html = fs.readFileSync(new URL('../../legacy/keeper.html', import.meta.url), 'utf8');
  const a = html.indexOf('ENGINE START'), b = html.indexOf('/* ===================== ENGINE END');
  const engine = html.slice(html.lastIndexOf('/*', a), b);
  const L = new Function(`${engine}; return { costSeq, legalRound, pickCurve, selectKeepers, solve, DEFAULT_RULES };`)();
  ok([5, 12, 10, 1, 2].every(r => [0, 1].every(k => L.costSeq(r, k, L.DEFAULT_RULES).join() === costSeq(r, k, DEFAULT_RULES).join())), 'parity: cost clock matches the prototype');
  const index = makeIndex(F.playersJson());
  const b2 = F.sleeperBodies();
  b2[`/draft/${F.SLEEPER_DRAFT}/picks`] = b2[`/draft/${F.SLEEPER_DRAFT}/picks`].map((p, i) => ({ ...p, round: 3 + (i % 5), is_keeper: null }));   // later rounds: keepable
  const { state } = await syncSleeper(F.SLEEPER_LEAGUE, { fetchJson: F.stubFetchJson(b2), index, now: new Date('2026-12-18T12:00:00Z') });
  for (const K of [1, 3]) {
    const ctx = buildKeeperCtx({ state, values: valuesJson(), format: marketFormat(state.settings), names: id => index.player(id), rules: { K } });
    const mine = solve(ctx);
    // the same league in the prototype's shapes (rid = teamId; weights only feed its trade value, not selection)
    const lctx = { ...ctx, teams: ctx.teams.map(t => ({ ...t, rid: t.teamId })), weights: { wNow: 0, d1: 1, d2: 0.5, dp: 1 }, extraPlayers: [] };
    for (const p of lctx.universe) p.vr ||= 0;
    const theirs = L.solve(lctx);
    const same = [...mine.kept].sort().join() === [...theirs.kept].sort().join();
    let worst = 0;
    for (const [pid, v] of mine.values) { const t = theirs.values.get(pid); if (t) worst = Math.max(worst, Math.abs(v.S1 - t.S1), Math.abs(v.S2 - t.S2)); }
    ok(same && mine.kept.size > 0, `parity (K = ${K}): the same keepers as the prototype`, `${mine.kept.size} vs ${theirs.kept.size}`);
    ok(worst < 1e-6, `parity (K = ${K}): the same surplus for every player`, String(worst));
    ok(JSON.stringify([...mine.effRound].sort()) === JSON.stringify([...theirs.effRound].sort()), `parity (K = ${K}): the same keeper rounds, collisions included`);
  }
}

console.log(fails.length ? `FAILED:\n${fails.map(f => `  ${f}`).join('\n')}` : '');
console.log(`${pass} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
