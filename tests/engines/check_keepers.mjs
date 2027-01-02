// Keepers tab engine (ported from legacy/keeper.html), offline: node tests/engines/check_keepers.mjs
import { DEFAULT_RULES, planSeason, planningOwnDraft, legalRound, cleanRules, baseClock, costSeq, dollarSeq, overallOf, pickCurve, selectKeepers, solve, buildKeeperCtx, boardLists, keeperChange, pickWorth, pickBuys, fullDraft, openRoom, goesFor, dollarBuys, priceFaults, VALUE_BLEND } from '../../assets/js/engines/keeper.js';
import { marketFormat, keeperBadge, keeperCost, keeperSurplus, itemValue, nextYearValues, valuePerDollar, futureDiscount, buildValueTable, draftedElsewhere, FUTURE_DISCOUNT, KEEPER_RULE_DEFAULT } from '../../assets/js/engines/trade.js';
import { nextSeasonValues, nextBasis } from '../../assets/js/engines/nextSeason.js';
import { syncSleeper } from '../../assets/js/adapters/sleeper.js';
import { makeIndex } from '../../assets/js/adapters/players.js';
import * as F from '../state/fixtures.mjs';
import { valuesJson } from './fixtures2.mjs';
import fs from 'node:fs'; import { execFileSync } from 'node:child_process';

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
ok(dollarSeq({ amount: 3, source: 'reset' }, 0, R, 1, 'QB').join() === '15,20', 'auction: dropped and re-added = waiver price');
{ // the owner, Dec 31: he "would cost $59 I think": in an auction league a dropped man keeps his price unless the league says otherwise
  const h = { players: { x: { round: 1, amount: 54, kept: 0, reset: true } } }, cost = (rules, pos = 'RB') => dollarSeq(baseClock('x', h, rules), 0, rules, 1, pos)[0];
  ok(cost(cleanRules({}, true)) === 59 && cost(cleanRules({ dropReset: true }, true)) === 20 && cost(cleanRules({ dropReset: false }, true)) === 59, 'auction: $54, dropped, picked up = $59; the league can say the least again ($20)', cost(cleanRules({}, true)));
  ok(cleanRules({}).dropReset === true && cleanRules({}, false).dropReset === true && cleanRules({ dropReset: false }).dropReset === false && cleanRules(null, true).dropReset === false, 'round leagues: a waiver add again, as before'); }
// (owner, Dec 31) "Minimum $15 for wr, qb, and te. $20 for rb.": a cheap draftee pays it too, then + $5; one over it pays his own price + $5
ok(['QB', 'WR', 'TE'].every(p => dollarSeq({ amount: 3, source: 'drafted' }, 0, R, 1, p).join() === '15,20') && dollarSeq({ amount: 3, source: 'drafted' }, 0, R, 1, 'RB').join() === '20,25', 'auction: a $3 draftee costs the minimum, $15 (an RB $20), then + $5');
ok(dollarSeq({ amount: 11, source: 'drafted' }, 0, R, 1, 'WR').join() === '16,21' && dollarSeq({ amount: 11, source: 'drafted' }, 0, R, 1, 'RB').join() === '20,25' && dollarSeq({ amount: 15, source: 'kept1' }, 1, R, 1, 'WR').join() === '20', 'auction: $11 costs a receiver $16 and a back $20; kept at $15 once, $20 the second year');
ok(dollarSeq({ amount: 3, source: 'drafted' }, 0, { ...R, waiverDollars: undefined, waiverDollarsRB: undefined }, 1, 'WR').join() === '8,13', 'auction: no minimum named: his price + $5');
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
  { const K = s => { const x = buildKeeperCtx({ state: { ...state, ...s }, values, format, names: id => index.player(id) }); return [x.selling, boardLists(x, solve(x)).rentals.length]; }, zero = state.teams.map(t => ({ ...t, record: { ...t.record, wins: 0, losses: 0, ties: 0 } }));
    const mid = K({ currentWeek: 8 }), over = K({ currentWeek: 19 }), sept = K({ currentWeek: 1, teams: zero }), P = (week, startWeek) => K({ currentWeek: week, settings: { ...state.settings, playoffs: { ...state.settings.playoffs, teams: 4, startWeek, weeks: 2 } } })[0]; ok(P(16, 15) && !P(17, 15) && P(17, 16) && !P(18, 16), 'rental sellers: not once the league\'s own last week is over', JSON.stringify([P(16, 15), P(17, 15), P(17, 16), P(18, 16)])); ok(mid[0] && mid[1] > 0 && !over[0] && !over[1] && !sept[0] && !sept[1], 'rental sellers: only while a season is on and has a result', JSON.stringify([mid, over, sept])); }
  { // the Trade Calc's own step: what a player costs there and in its plan of everybody's keepers is one number
    const k0 = buildKeeperCtx({ state, values, format, names: id => index.player(id), rules: { roundOffset: 0 } }), k3 = buildKeeperCtx({ state, values, format, names: id => index.player(id), rules: { roundOffset: -3 } }), ids = state.teams.flatMap(t => t.roster), c = (id, o) => keeperCost({ id, state, rule: { ...KEEPER_RULE_DEFAULT, roundOffset: o } });
    const off = [[k0, 0], [k3, -3], [ctx, -1]].flatMap(([k, o]) => ids.filter(id => { const s = k.seqOf(id), x = c(id, o); return s.length ? s[0] !== x.cost : x.keepable; }).map(id => [o, id, k.seqOf(id), c(id, o)])), moved = ids.filter(id => (k3.seqOf(id)[0] || 0) !== (ctx.seqOf(id)[0] || 0)).length; ok(!off.length && moved > 20 && ids.some(id => (k0.seqOf(id)[0] || 0) !== (ctx.seqOf(id)[0] || 0)), 'its round step reaches the plan too', JSON.stringify([moved, off[0]])); }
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
    ok(near(itemValue({ kind: 'dollars', amount: 10 }, cx(auc, actx, vpd)), 10 * actx.vpd * (1 - FUTURE_DISCOUNT.default)) && actx.vpd < vpd, 'auction dollars: the Keepers tab\'s price on both tabs, less the future discount; below the pool\'s whole value over all the money, since a $1 player has value too', `${actx.vpd} vs ${vpd}`);
    // (J120) a keeper is worth what he'd go for less what he costs, on both tabs
    const man = [...ares.kept][0] ?? first, kk = { ...actx, vpd: ares.vpd, factor: ares.factor }, k1 = keeperSurplus({ id: man, table, state: auc, settings: auc.settings, vals, vpd, rule: KEEPER_RULE_DEFAULT, discount: 0, plan: { ctx: kk, curve: null } });
    ok(near(k1.value, Math.max(0, goesFor(man, kk) - actx.seqOf(man)[0]) * ares.vpd) && near(k1.value, ares.values.get(man).S1) && near(k1.goes, goesFor(man, kk)), 'auction keeper: what he\'d go for less his cost, the same number on both tabs', JSON.stringify([k1.goes, k1.cost, k1.value]));
    const own = { ...auc, season: 2027, currentWeek: 0, draft: { ...auc.draft, status: 'pre_draft', picks: [] } }, k = buildKeeperCtx({ state: own, values, format, names: id => index.player(id) }), ks = keeperSurplus({ id: first, table, state: own, settings: own.settings, vals, vpd, rule: KEEPER_RULE_DEFAULT, discount: futureDiscount(own), plan: { ctx: k, curve: null } });
    ok(k.own && k.vpd !== actx.vpd && near(itemValue({ kind: 'dollars', amount: 10 }, cx(own, k, vpd)), 10 * k.vpd) && near(ks.costValue, 45 * k.vpd), 'renewed auction league: this season\'s values and no discount, as on the Keepers tab', JSON.stringify([k.vpd, vpd, ks.costValue]));
    ok(futureDiscount(own) === 0 && futureDiscount(auc) === FUTURE_DISCOUNT.default && futureDiscount(null) === FUTURE_DISCOUNT.default && futureDiscount({ ...own, currentWeek: 5 }) === FUTURE_DISCOUNT.default, 'the future discount is for a draft a year away, not for a renewed league\'s own');
  }
  { // (Dec 31, an early reader) free agents: a back drafted for $54 and dropped costs what the owner says he would, on both pages; one the league's own list doesn't have is still a back
    const own = new Set(auc.teams.flatMap(t => [...t.roster, ...t.ir])), [d1, d2] = Object.entries(F.playersJson().p).filter(([id, p]) => p[1] === 'RB' && !own.has(id)).map(([id]) => id);
    const lg = { ...auc, players: Object.fromEntries(Object.entries(auc.players).filter(([id]) => id !== d1 && id !== d2)), keeperHistory: { draftSeason: 2026, before: true, players: { ...auc.keeperHistory.players, [d1]: { round: 1, amount: 54, kept: 0, reset: true } } } };
    const V2 = { ...values, formats: { ...values.formats, [format]: [...values.formats[format], [d1, 3000, 0], [d2, 2500, 0]] } }, names = id => index.player(id), table = buildValueTable({ ros: null, values: V2, names, settings: lg.settings, state: lg }), cost = (id, raw) => { const rules = cleanRules(raw, true), k = buildKeeperCtx({ state: lg, values: V2, format, names, rules: raw }); return [keeperSurplus({ id, table, state: lg, settings: lg.settings, vals: [1], vpd: 1, rule: { ...KEEPER_RULE_DEFAULT, dollarIncrease: rules.dollarIncrease }, rules, plan: { ctx: k, curve: null } }).cost, k.seqOf(id)[0]].join(); };
    ok(cost(d1, {}) === '59,59' && cost(d1, { dropReset: true }) === '20,20' && cost(d2, {}) === '20,20', 'a free agent drafted for $54: $59 on both pages, $20 with the box ticked; an undrafted back off the league\'s list: $20', [cost(d1, {}), cost(d1, { dropReset: true }), cost(d2, {})].join(' '));
  }
  { // what couldn't be read is said, in the same words on both pages; and no history at all: both pages go by this season's own draft
    const kh = (x, more = {}) => ({ ...auc, ...more, keeperHistory: x }), R2 = cleanRules({}, true), all = { draftSeason: 2026, before: true, moves: true, players: { x: {} } };
    ok(priceFaults(kh(all), R2) === '' && /isn't available.*on ESPN before/.test(priceFaults(kh({ draftSeason: null, players: {} }), R2)) && !/ESPN/.test(priceFaults({ ...kh({ ...all, before: false }), platform: 'espn' }, R2)) && /kept two years/.test(priceFaults(kh({ ...all, before: false }), R2)), 'all read: nothing to say; no draft, or not the one before: said');
    ok(priceFaults(kh({ ...all, moves: false }), R2) === '' && /pickups/.test(priceFaults(kh({ ...all, moves: false }), cleanRules({}))), 'pickups not read: said where a drop changes the price');
    ok(/2027 draft isn't here.*2026 draft/.test(priceFaults(draftedElsewhere(kh(all, { season: 2027, currentWeek: 0, draft: { ...auc.draft, status: 'pre_draft', picks: [] } })), R2)), 'a draft held somewhere else: the prices are the one before\'s, and it says so');
    for (const st of [{ ...state, keeperHistory: undefined }, { ...auc, keeperHistory: undefined }]) { const k = buildKeeperCtx({ state: st, values, format, names: id => index.player(id) }), A = st.draftType === 'auction', who = st.teams.flatMap(t => t.roster), rules = cleanRules({}, A);
      const bad = who.filter(id => { const s = k.seqOf(id), c = keeperCost({ id, state: st, auction: A, rules }); return s.length ? s[0] !== c.cost || !c.keepable : c.keepable; }); ok(k.hasHistory && !bad.length && who.some(id => k.seqOf(id)[0] !== k.seqOf(who.at(-1))[0]), `no keeper history, ${A ? 'auction' : 'rounds'}: both pages read this season's draft, player by player`, bad.length); }
  }
  { // (Dec 31, an early reader's planted fault) a dollar is worth the value above the last player drafted, over the money above the minimum bids: by hand
    const men = [100, 60, 30, 10, 5], tiny = { byId: new Map(men.map((v, i) => [`m${i}`, { pid: `m${i}`, vy1: v }])), vpd: 7, seqOf: () => [12], room: { y1: { order: men.map((_, i) => `m${i}`), N: 4, minBid: 1, totalBudget: 40, base: new Map([['m0', 20], ['m1', 12], ['m2', 7], ['m3', 1]]) } } };
    const a0 = openRoom(tiny, new Set()), a1 = openRoom(tiny, new Set(['m1'])); ok(Math.abs(a0.factor - 1) < 1e-9 && Math.abs(a0.vpd - (90 + 50 + 20) / 36) < 1e-9 && Math.abs(a1.vpd - (90 + 20) / (40 - 12 - 3)) < 1e-9, 'a dollar\'s worth, by hand: 160 of value over $36; one man kept for $12: 110 over $25', JSON.stringify([a0, a1]));
  }
  { // (Dec 31, the owner: "how draft picks would change with a bunch of people having keepers") an auction's dollar, priced again once the keepers are gone
    // (J120) and the prices themselves are the Draft tab's, from real auctions
    const cost = id => actx.seqOf(id)[0], B = actx.room.y1, base = id => goesFor(id, actx), keptC = [...ares.kept].reduce((a, id) => a + cost(id), 0), od = openRoom(actx, ares.kept), none = openRoom(actx, new Set()), at = { ...actx, ...od };
    ok(Math.abs(none.factor - 1) < 1e-9 && Math.abs(none.vpd - actx.vpd) < 1e-9, 'auction, nobody kept: prices as they stand');
    const left = B.order.filter(id => !ares.kept.has(id)).slice(0, B.N - ares.kept.size); ok(Math.abs(left.reduce((a, id) => a + goesFor(id, at), 0) - (B.totalBudget - keptC)) < 1e-6 * B.totalBudget, 'auction: the players left go for exactly the money left');
    ok(ares.kept.size > 0 && [...ares.kept].every(id => goesFor(id, at) > cost(id)) && od.factor > 1 && od.vpd < actx.vpd && Math.abs(ares.vpd - od.vpd) < 1e-9 && ares.factor === od.factor, 'auction: every keeper is cheaper than he would go for, so prices run higher and a dollar buys less', `${od.factor} ${ares.vpd} vs ${actx.vpd}, ${ares.kept.size} kept`);
    const top = f => { const l = B.order.map(f).sort((a, b) => b - a).slice(0, B.N); return l.slice(0, actx.N).reduce((a, x) => a + x, 0) / l.reduce((a, x) => a + x, 0); }, dear = top(base), flat = top(id => actx.byId.get(id)?.vy1 || 0);
    ok(dear > flat + .05 && dear < .4, 'auction: a round\'s worth of the dearest players takes clearly more of the money than their share of the value, as in real rooms', `${dear.toFixed(3)} vs ${flat.toFixed(3)}`);
    const poor = openRoom({ ...actx, room: { ...actx.room, y1: { ...B, totalBudget: 1 } } }, ares.kept); ok(poor.factor === 1 && poor.vpd === actx.vpd, 'auction: keepers that cost more than all the money leave the prices as they were, no divide by zero');
    const buys = dollarBuys(actx, ares.kept, [60, 30, 15, 5]), up = (l, k) => l.every((x, i) => !i || x[k] >= l[i - 1][k]); ok(up(buys, 'full') && up(buys, 'now') && buys[2].full === B.order.filter(id => base(id) >= 15).length && buys[2].now > 0, 'auction: less money reaches further down the list; $15 as far as players go for $15', JSON.stringify(buys));
  }
  ok(ctx.vpd === 0 && res.vpd === 0, 'a snake league has no dollars');
  { // a pick's own spot, and what each round buys with the keepers gone
    ok(overallOf(2, 3, 10, { order: 'linear' }) === 13 && overallOf(3, 3, 10, { order: 'snake', reversalRound: 3 }) === 28 && overallOf(3, 3, 10) === 23, 'a linear draft and a third-round reversal run their own way');
    const b0 = pickBuys(ctx, pickCurve(ctx, new Set(), new Map(), new Map())), b1 = pickBuys(ctx, res.curve), fd = fullDraft(ctx);
    ok(b0.length === ctx.T && b0.filter(x => x.now).every(x => Math.abs(x.now - x.full) < 1e-9 || x.open < ctx.N), 'nobody kept: each round takes the players it would in a full draft', JSON.stringify(b0.slice(0, 2)));
    ok(b1.filter(x => x.now).every(x => x.now >= x.full - ctx.N) && b1[0].now > b1[0].full && b1.every((x, i) => !i || x.worth <= b1[i - 1].worth + 1e-9), 'keepers gone: a 1st takes players further down, and no round is worth more than the one before', JSON.stringify(b1.slice(0, 3)));
    ok(fd.size > 100 && [...fd.values()][0] === 1 && ctx.byId.get([...fd.keys()][0]).vy1 === Math.max(...ctx.universe.map(p => p.vy1)), 'his place in a full draft: the best next year is first');
    ok(pickWorth(ctx, res.curve, 1, '3') === res.curve.roundAvg[1], 'in season a pick is worth its round\'s average: its spot isn\'t known');
    { const b = (now, x = {}) => keeperBadge({ keepable: true, value: 1200, cost: 9, costType: 'round', ...x }, n => `a ${n}th`, null, now); ok(b(8) === 'keeper +1,200 · costs a 9th (a 8th where he is now)' && b(9) === b(undefined) && !/now/.test(b(undefined)) && !/now/.test(b(8, { costType: 'dollars', cost: 12 })), "a keeper bumped to an earlier round where he is now: the badge says so (Fable, Dec 31: the Keepers tab and the calc gave two costs)", b(8)); }
    ok(keeperBadge({ keepable: true, value: 1200, cost: 9, costType: 'round' }, n => `a ${n}th`, 2) === 'keeper +1,200 · costs a 9th, goes in the 2th of a full draft' && !/full draft/.test(keeperBadge({ keepable: true, value: 1, cost: 20, costType: 'dollars' }, undefined, 2)) && /undrafted/.test(keeperBadge({ keepable: true, value: 0, cost: 9, costType: 'round' }, undefined, 0)), 'the badge says what he costs and where he\'d go');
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
    { // (Dec 31, January list item 1) before that draft only keepers are a team's own: a player counts for what keeping him saves, not for his season too
      const table = buildValueTable({ ros: null, values, names: id => index.player(id), settings: own.settings, state: own }), vals = nextYearValues(table), done = solve(c), cx = unkept => ({ table, settings: own.settings, state: own, discount: 0, keeper: true, unkept, vals, vpd: 0, rule: KEEPER_RULE_DEFAULT, plan: { ctx: c, curve: done.curve } });
      const all = own.teams.flatMap(t => t.roster).filter(id => table.byId.get(id)?.value > 0), v = (id, u) => itemValue({ kind: 'player', id }, cx(u)), sur = id => keeperSurplus({ id, table, state: own, settings: own.settings, vals, vpd: 0, rule: KEEPER_RULE_DEFAULT, discount: 0, plan: cx(true).plan });
      const cant = all.filter(id => sur(id).keepable === false), good = all.filter(id => sur(id).value > 0);
      ok(cant.length > 0 && cant.every(id => v(id, true) === 0 && v(id, false) === table.byId.get(id).value), 'renewed league: a player nobody can keep counts 0 before the draft (he had his whole season)', `${cant.length} of ${all.length}`);
      ok(good.length > 0 && good.every(id => Math.abs(v(id, true) - sur(id).value) < 1e-9 && Math.abs(v(id, false) - v(id, true) - table.byId.get(id).value) < 1e-6), 'and one worth keeping counts for what keeping him saves', `${good.length}`);
      ok(itemValue({ kind: 'pick', round: 2 }, cx(true)) === itemValue({ kind: 'pick', round: 2 }, cx(false)), 'a pick is worth what it was');
      ok(!planningOwnDraft(draftedElsewhere(own)) && planSeason(draftedElsewhere(own)) === 2028 && planningOwnDraft(own), 'the draft held somewhere else: the plan is for the next season, and the league itself isn\'t changed');
      // what a trade does to each team's keepers
      const none = keeperChange(c, done.curve, []), worth = id => c.byId.get(id).vy1 - done.curve.roundAvg[done.effRound.get(id)];
      ok([...none.values()].every(x => x.before === x.after) && c.teams.every(t => Math.abs(none.get(t.teamId).before - [...done.keeperTeam].filter(([, k]) => k === t.teamId).reduce((a, [id]) => a + worth(id), 0)) < 1e-6), 'no trade: nothing changes, and it adds up to the board\'s own keepers');
      const best = c.teams.map(t => [t, none.get(t.teamId).kept[0]]).filter(x => x[1]).sort((x, y) => worth(y[1]) - worth(x[1])), [from, star] = best[0], to = c.teams.find(t => t !== from), kc = keeperChange(c, done.curve, [{ kind: 'player', id: star, to: to.teamId }]);
      ok(kc.get(from.teamId).after < kc.get(from.teamId).before && !kc.get(from.teamId).kept.includes(star), 'the team that gives its best keeper loses by it');
      ok(kc.get(to.teamId).after >= kc.get(to.teamId).before && [...kc.values()].every(x => x.kept.length <= c.K) && c.teams.filter(t => t !== from && t !== to).every(t => kc.get(t.teamId).after === kc.get(t.teamId).before), 'the team that gets him doesn\'t, nobody keeps more than K, and the others are as they were', `K ${c.K}`);
      ok(from.players.includes(star) && !to.players.includes(star) && c.owned['5'][2].length === 2, 'the league it was asked about isn\'t changed');
      const r9 = done.effRound.get(star), gone = keeperChange(c, done.curve, Array.from({ length: r9 }, (_, i) => i + 1).flatMap(r => (c.owned[from.teamId][r] || []).map(o => ({ kind: 'pick', round: r, originalTeamId: o, to: to.teamId }))));
      ok(!gone.get(from.teamId).kept.includes(star) && gone.get(from.teamId).after < gone.get(from.teamId).before, 'with every pick up to his round traded away, he can\'t be kept', `Rd ${r9}`);
      // (Jan 2, Neon) unticked on the Keepers tab is about the team he's on now
      const lk = { ...c, locks: { [star]: 'out' } }, d2 = solve(lk), k2 = keeperChange(lk, d2.curve, [{ kind: 'player', id: star, to: to.teamId }]), k0 = keeperChange({ ...c, locks: {} }, d2.curve, [{ kind: 'player', id: star, to: to.teamId }]);
      ok(!d2.kept.has(star) && !keeperChange(lk, d2.curve, []).get(from.teamId).kept.includes(star) && k2.get(to.teamId).kept.join() === k0.get(to.teamId).kept.join() && c.teams.some(t => t !== from && keeperChange(lk, d2.curve, [{ kind: 'player', id: star, to: t.teamId }]).get(t.teamId).kept.includes(star)), 'a player locked out on his own team can still be kept by the team that gets him');
    }
    { const done = solve(c), first = own.teams.map(t => pickWorth(c, done.curve, 1, t.teamId)), slots = own.teams.map(t => c.teamSlot[t.teamId]);
      ok(first.every((v, i) => v === done.curve.val[slots[i]]) && Math.max(...first) > Math.min(...first) && Math.abs(first.reduce((a, x) => a + x, 0) / 10 - done.curve.roundAvg[1]) < 1e-6 && pickWorth({ ...c, orderSet: false }, done.curve, 1, '3') === done.curve.roundAvg[1], 'renewed league with its order set: a 1.01 is worth more than a 1.10, and together they average the round'); }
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

// ---------- next season's order in one-QB leagues (J121, engines/nextSeason.js) ----------
{
  const next = { updated: '2026-09-04', places: { summers: [2022, 2026], QB: [19, 27, 34], RB: [1, 3, 6], WR: [2, 4, 8], TE: [17, 25, 40] }, own: { season: 2026, date: '2026-03-04', ids: ['w3'] } };
  const m = (id, pos, vr, vd) => ({ id, pos, vr, vd }), men = [m('r1', 'RB', 9000, 4000), m('r2', 'RB', 4000, 8000), m('r3', 'RB', 0, 7900), m('w1', 'WR', 8000, 9000), m('w2', 'WR', 7000, 6000), m('w3', 'WR', 6500, 0), m('q1', 'QB', 9500, 9500), m('k', 'K', 0, 0)];
  const about = { format: '1qb-ppr1', season: 2027 }, v = nextSeasonValues(men, next, about), order = [...v].sort((a, b) => b[1] - a[1]).map(x => x[0]).join();
  ok(order === 'r3,w1,r2,w3,r1,w2,q1', 'each position by 0.2 redraft / 0.8 dynasty (one missing: the other stands in), then its nth man at the nth usual place', order);
  ok(v.get('r3') === 9500 && v.get('w1') === 9000 && v.get('w2') === 4000 && v.get('q1') === 4000 * 6 / 7, 'the nth man of it is worth the nth best redraft value, and past the last one less and less', JSON.stringify([...v]));
  ok(!v.has('k') && nextSeasonValues(men, next, { ...about, format: 'sf-ppr1' }) === null && nextSeasonValues(men, null, about) === null && nextSeasonValues(men, next, { ...about, dynasty: false }) === null, 'superflex, no file or no dynasty values: the blend stays');
  const list = { ...next, own: { season: 2027, date: '2027-02-05', ids: ['q1', 'w3', 'r1'] } }, L = [...nextSeasonValues(men, list, about)].sort((a, b) => b[1] - a[1]).map(x => x[0]).join();
  ok(L === 'q1,w3,r1,r3,w1,r2,w2', "our own saved order for that season leads, and whoever isn't in it comes after in the usual order", L);
  ok(nextBasis(list, about).by === 'list' && nextBasis(list, { ...about, season: 2028 }).by === 'places' && nextBasis(next, about).by === 'places' && nextBasis(next, { ...about, season: null }).by === 'places', "last year's order isn't taken for the coming season's");
  const deep = nextSeasonValues([...men, ...Array.from({ length: 9 }, (_, i) => m(`d${i}`, 'TE', 0, 900 - i))], next, about), te = [...deep].filter(x => x[0][0] === 'd').map(x => x[1]);
  ok(te.length === 9 && te.every((x, i) => x > 0 && (!i || x < te[i - 1])), 'deeper than the table: still in order, still above 0');

  // the real file, and both pages on the made-up league
  const file = JSON.parse(fs.readFileSync(new URL('../../data/preseason/next_season.json', import.meta.url))), up = a => a.every((x, i) => !i || x > a[i - 1]);
  ok(['QB', 'RB', 'WR', 'TE'].every(p => file.places[p].length >= 30 && up(file.places[p])) && !('experts' in file) && (!file.own || (file.own.ids.length >= 200 && new Set(file.own.ids).size === file.own.ids.length)), "the file: places that climb, no list of the experts', and our own order, once it's there, without doubles");
  // the daily build's copy of the rule (scripts/preseason/next_season.py ours) gives the page's own order, on today's values
  { const V = JSON.parse(fs.readFileSync(new URL('../../data/values_redraft.json', import.meta.url))), P = JSON.parse(fs.readFileSync(new URL('../../data/players.json', import.meta.url))), k = P.fields.indexOf('pos'), vr = new Map(V.formats['1qb-ppr1'].map(r => [String(r[0]), r[1]])), vd = new Map(V.dynasty['1qb-ppr1'].map(r => [String(r[0]), r[1]])), all = [...new Set([...vr.keys(), ...vd.keys()])].map(id => ({ id, pos: P.p[id]?.[k], vr: vr.get(id) || 0, vd: vd.get(id) || 0 }));
    const js = [...nextSeasonValues(all, { places: file.places }, about)].sort((a, b) => b[1] - a[1]).map(x => x[0]), py = JSON.parse(execFileSync('python3', ['-c', "import json,sys; sys.path.insert(0,'scripts/preseason'); import next_season as n; P=json.load(open('data/players.json')); k=P['fields'].index('pos'); print(json.dumps(n.ours(json.load(open('data/preseason/next_season.json'))['places'], json.load(open('data/values_redraft.json')), {i:f[k] for i,f in P['p'].items() if isinstance(f,list)})))"], { cwd: new URL('../../', import.meta.url), encoding: 'utf8' }));
    const at = new Map(js.map((id, i) => [id, i])), far = Math.max(...py.map((id, i) => Math.abs(at.get(id) - i))); ok(js.length > 250 && js.length === py.length && far <= 1, "the daily build orders today's players as the page does (two men on one place may swap)", `${js.length} ${py.length} ${far}`); }
  const { state: sf } = await syncSleeper(F.SLEEPER_LEAGUE, { fetchJson: F.stubFetchJson(F.sleeperBodies()), index: makeIndex(F.playersJson()), now: new Date('2026-12-18T12:00:00Z') });
  const state = { ...sf, settings: { ...sf.settings, starterSlots: sf.settings.starterSlots.filter(x => !(x.eligible.includes('QB') && x.eligible.length > 1)) } };   // the made-up league starts a superflex
  const names = id => state.players[id] || null, vals = { ...valuesJson(), next }, fmt = marketFormat(state.settings), c0 = buildKeeperCtx({ state, values: valuesJson(), format: fmt, names }), c1 = buildKeeperCtx({ state, values: vals, format: fmt, names });
  if (/^1qb/.test(fmt)) {
    const moved = c1.universe.filter(p => Math.abs(p.vy1 - c0.byId.get(p.pid).vy1) > 1).length; ok(moved > 10 && c1.basis?.by === 'places' && !c0.basis, 'the Keepers tab uses it', `${moved} moved`);
    ok(c1.universe.every(p => p.vy2 === c0.byId.get(p.pid).vy2), "the year after next keeps its blend (nothing tested did better)");
    const t = buildValueTable({ ros: null, values: vals, names, settings: state.settings, state }), off = c1.universe.filter(p => p.vy1 > 0 && ['QB', 'RB', 'WR', 'TE'].includes(p.pos) && Math.abs((t.nextYear.get(p.pid) ?? 0) - p.vy1) > 1e-6);
    ok(!off.length, "the Trade Calc's next season is the Keepers tab's, player by player", `${off.length} differ`);
    // (Dec 31, an early reader's planted fault) with our own saved order in, too: the table asks for the season being planned, not this one
    const got = c1.universe.filter(p => p.vy1 > 0 && ['QB', 'RB', 'WR', 'TE'].includes(p.pos)).map(p => p.pid).reverse(), lv = { ...vals, next: { ...next, own: { season: state.season + 1, date: '2027-02-05', ids: got } } }, c2 = buildKeeperCtx({ state, values: lv, format: fmt, names }), t2 = buildValueTable({ ros: null, values: lv, names, settings: state.settings, state });
    ok(c2.basis?.by === 'list' && c2.universe.filter(p => Math.abs(p.vy1 - c1.byId.get(p.pid).vy1) > 1).length > 10 && c2.universe.every(p => !(p.vy1 > 0) || !got.includes(p.pid) || Math.abs((t2.nextYear.get(p.pid) ?? 0) - p.vy1) < 1e-6), "our own order for that season in the file: both pages follow it, player by player");
    const own = { ...state, season: state.season + 1, currentWeek: 0, draft: { ...state.draft, status: 'pre_draft', picks: [] } }, o1 = buildKeeperCtx({ state: own, values: vals, format: fmt, names }), o0 = buildKeeperCtx({ state: own, values: valuesJson(), format: fmt, names });
    ok(o1.own && o1.universe.every(p => p.vy1 === o0.byId.get(p.pid).vy1), "a renewed league's own draft is priced on the redraft values, as before");
    const w0 = buildKeeperCtx({ state: sf, values: valuesJson(), format: marketFormat(sf.settings), names }), w1 = buildKeeperCtx({ state: sf, values: vals, format: marketFormat(sf.settings), names });
    ok(w1.universe.every(p => p.vy1 === w0.byId.get(p.pid).vy1) && !w1.basis, 'the superflex league: nothing moves');
  } else ok(false, 'the made-up league has one quarterback', fmt);
}

console.log(fails.length ? `FAILED:\n${fails.map(f => `  ${f}`).join('\n')}` : '');
console.log(`${pass} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
