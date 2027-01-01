// Phase 3 gate, offline, on made-up data: node tests/engines/check_phase3.mjs
// Free agents exclude every rostered and IR player; Buy / Sell scores are finite and sort cleanly; the Role Forecast
// port, league scoring of box totals, expected points and the FAAB rule.
import { ROLE_MOVE, MOSTLY_OUT, roleForecast, forecastInputs, boxPoints, expectedPpg, mispricing, usageFor, ROLE_W, ROLE_W2, RF3_W, MIN_GAMES, BOARD_CUT, TD_FLAG } from '../../assets/js/engines/mispricing.js';
import { freeAgents, waiverBoards, leaguesPaid } from '../../assets/js/engines/waivers.js';
import { BID_PRICES } from '../../assets/js/engines/bidPrices.js';
import { buildValueTable } from '../../assets/js/engines/trade.js';
import { DEFAULT_SETTINGS, buildProjections, computeVorp } from '../../assets/js/engines/vorp.js';
import { syncSleeper } from '../../assets/js/adapters/sleeper.js';
import { espnToState } from '../../assets/js/adapters/espn.js';
import { makeIndex } from '../../assets/js/adapters/players.js';
import * as F from '../state/fixtures.mjs';
import { rosJson, valuesJson, usageJson, kdstJson, BYE_TEAM, USAGE_BOX } from './fixtures2.mjs';

let pass = 0; const fails = [];
const ok = (c, name, extra = '') => { if (c) pass++; else fails.push(`${name}${extra ? ` (${extra})` : ''}`); };
const near = (a, b, e = 1e-9) => Math.abs(a - b) <= e;

// ---------- Role Forecast (port of dynasty-trade-calc UTIL_W / UTIL_W2) ----------
{
  const s = [70, 0.5, 0.1, 0.05, 15], l = [80, 0.6, 0.12, 0.04, 18];
  const v1 = m => ROLE_W.RB.b0 + ROLE_W.RB.w.reduce((t, w, i) => t + w * m[i], 0);
  const want = ROLE_W2.RB.c + ROLE_W2.RB.a * v1(l) + ROLE_W2.RB.b * v1(s);
  const rf = roleForecast('RB', { s: { g: 10, m: s }, l4: { g: 4, m: l } });
  ok(near(rf.pred, want) && near(rf.score, 100 * want / ROLE_W2.RB.top) && near(rf.move, 100 * (v1(l) - v1(s)) / ROLE_W.RB.top), 'Role Forecast = c + a v1(last 4) + b v1(season), 0-100 on the 99th-percentile top');
  ok(ROLE_W.WR.w[2] === 21.65826 && ROLE_W2.TE.b === 0.7084 && ROLE_W.RB.top === 20.89, 'weights are the dynasty site\'s N59 / N60 values');
  ok(roleForecast('QB', { s: { g: 10, m: s }, l4: { g: 4, m: l } }) === null && roleForecast('RB', { s: { g: MIN_GAMES - 1, m: s }, l4: { g: 3, m: l } }) === null && roleForecast('WR', null) === null, 'no forecast for QBs, under 4 games, or no usage');
  ok(roleForecast('TE', { s: { g: 5, m: [0, 0, 0, 0, 0] }, l4: { g: 4, m: [0, 0, 0, 0, 0] } }).pred >= 0, 'forecast never below 0');
  // (Dec 22) the third version, when the usage row has last season / NFL season / draft pick and his last 2 games and last game (tests/site/check_models.mjs checks it against the fitted model)
  const u3 = { s: { g: 10, m: s }, l4: { g: 4, m: l }, l2: [85, 0.62, 0.13], l1: [60, 0.4, 0.1], rf: [14.2, 2, 40] }, r3 = roleForecast('RB', u3), dot = (w, x) => x.reduce((a, v, i) => a + w[i + 1] * v, w[0]), x = forecastInputs(u3);
  ok(r3.v === 3 && x.f.length === 37 && x.u.length === 27 && near(r3.pred, dot(RF3_W.RB.f, x.f)) && near(r3.score, 100 * dot(RF3_W.RB.u, x.u) / 20.75) && near(r3.move, rf.move) && near(r3.old, want), 'third version: 37 inputs for the forecast, 27 for the score; role rising / shrinking as before');
  ok(near(x.f[1], 70) && near(x.f[0], 80) && near(x.f[10], 4 / 14) && near(x.f.at(-6), 85 - 70) && near(x.f.at(-5), 0.13 - 0.1) && near(x.f.at(-3), 60 - 70), 'and they are in the order the weights were fit in');
  const no = f => roleForecast('RB', { ...u3, rf: f });
  ok(near(no([null, 1, 5]).score, r3.score) && Math.abs(no([null, 1, 5]).pred - r3.pred) > 0.2, "last season, year and pick move the forecast, never the 0-100 score");
  ok(roleForecast('RB', { ...u3, l1: undefined }).v === 2, 'an older usage file: the second version');
  // (Dec 23, audit) version 3 was built and graded from a player's first game; the 4-game floor was version 2's
  ok(roleForecast('RB', { ...u3, s: { ...u3.s, g: 1 } })?.v === 3 && roleForecast('RB', { ...u3, s: { ...u3.s, g: 0 } }) === null && roleForecast('RB', { ...u3, s: { ...u3.s, g: 3 }, rf: undefined }) === null, 'third version: from his first game on; the second still waits for 4');
}

// ---------- league scoring of box totals, expected points ----------
{
  const box = USAGE_BOX.map(k => ({ rec: 50, cy: 600, ctd: 4, fl: 1, cfd: 30 }[k] || 0));
  ok(near(boxPoints(box, USAGE_BOX, 'TE', { rec: 1, bonus_rec_te: 0.5, rec_yd: 0.1, rec_td: 6, fum_lost: -2 }), 50 + 25 + 60 + 24 - 2), '1.5 TEP: a TE\'s catches score rec + bonus_rec_te');
  ok(near(boxPoints(box, USAGE_BOX, 'WR', { rec: 1, bonus_rec_te: 0.5, rec_yd: 0.1, rec_td: 6, rec_fd: 0.5 }), 50 + 60 + 24 + 13), 'a WR gets no TE bonus; first downs score when the league scores them, touchdowns not among them (as on Sleeper)');
  const usage = { x: ['xfp', 'rec_x', 'ptd_x', 'int_x', 'td_x'], box: USAGE_BOX };
  const u = { s: { g: 10, xg: 10, box, x: [150, 40, 0, 0, 5], td: 4 } };
  const full = expectedPpg(u, usage, 'WR', { rec: 1 }), half = expectedPpg(u, usage, 'WR', { rec: 0.5 });
  ok(near(full.xppg, 15) && near(half.xppg, (150 - 0.5 * 40) / 10), 'expected PPG: full PPR as is; half PPR takes 0.5 off each expected catch');
  ok(full.td === 4 && full.tdx === 5, 'actual vs expected TDs');
  const q = expectedPpg({ s: { g: 10, xg: 10, box, x: [200, 0, 15, 6, 20], td: 20 } }, usage, 'QB', { pass_td: 6, pass_int: -1 });
  ok(near(q.xppg, (200 + 2 * 15 + 1 * 6) / 10), 'expected PPG: a 6-point pass TD and -1 INT league moves a QB\'s xFP');
  ok(expectedPpg({ s: { g: 3, xg: 0, box, x: [0, 0, 0, 0, 0], td: 0 } }, usage, 'WR', { rec: 1 }) === null, 'no expected points: null, not NaN');
}

// ---------- the fixture league ----------
const index = makeIndex(F.playersJson());
const { state } = await syncSleeper(F.SLEEPER_LEAGUE, { fetchJson: F.stubFetchJson(F.sleeperBodies()), index, now: new Date('2026-12-18T12:00:00Z') });
const table = buildValueTable({ ros: rosJson(), values: valuesJson(), names: id => index.player(id), settings: state.settings, state });
const usage = usageJson();
{
  // GATE: free agents exclude every rostered and IR player
  const fa = freeAgents(state, table), faIds = new Set(fa.map(r => r.id));
  const taken = state.teams.flatMap(t => [...t.roster, ...t.ir]);
  const ir = state.teams.flatMap(t => t.ir);
  ok(ir.length > 0 && taken.length > 0, 'the fixture league has rostered and IR players');
  ok(taken.every(id => !faIds.has(id)), 'GATE: no rostered or IR player is a free agent', taken.filter(id => faIds.has(id)).slice(0, 3).join());
  ok(table.rows.filter(r => !taken.includes(r.id)).length === fa.length, 'every other player in the table is a free agent');
  const weakest = state.teams.at(-1).teamId;   // the made-up league's weakest roster: free agents can help it
  const b = waiverBoards({ state, table, usage, teamId: weakest });
  ok(b.bids.length > 0, 'the weakest team gets bids', String(b.bids.length));
  const listed = [...b.stashes.map(x => x.r.id), ...Object.values(b.streamers).flat().map(x => x.r.id), ...b.bids.map(x => x.r.id)];
  ok(listed.length > 0 && listed.every(id => !taken.includes(id)), 'GATE: stashes, streamers and bids list free agents only');
  ok(b.bids.every((x, i) => i === 0 || b.bids[i - 1].gain >= x.gain) && b.bids.every(x => Number.isFinite(x.gain) && x.gain > 0), 'bids sorted by lineup gain, all positive numbers');
  ok(b.faab && b.bids.every((x, i) => x.priority === i + 1 && !('pct' in x) && !('dollars' in x)), 'FAAB: an order, and no bid beside a player (J126)');
  { // what other leagues paid: by the positions this league starts, the week the next claims run in, and a league that can start two quarterbacks has its own prices
    const w = table.proj.nextWeek, slots = f => ({ ...state, settings: { ...state.settings, starterSlots: f(state.settings.starterSlots.filter(s => !(s.eligible.includes('QB') && s.eligible.length > 1))) } }), one = slots(l => l), two = slots(l => [...l, { slot: 'SUPER_FLEX', count: 1, eligible: ['QB', 'RB', 'WR', 'TE'] }]), at = (p, k) => BID_PRICES[p][Math.min(k, 16) - 1].join(), row = (s, k, p) => { const x = leaguesPaid(s, k).rows.find(r => r.pos === p); return x && [x.mid, x.four, x.ten].join(); };
    ok(b.paid.week === Math.min(w, 16) && b.paid.rows.map(x => x.pos).join() === 'QB,RB,WR,TE' && row(one, 7, 'RB') === at('RB', 7) && row(one, 7, 'QB') === at('QB', 7) && at('QB', 7) !== at('QB2', 7) && row(two, 7, 'QB') === at('QB2', 7), 'what leagues paid: this week, the positions started, one quarterback or two', JSON.stringify(b.paid));
    ok(leaguesPaid(state, 18).week === 16 && leaguesPaid(state, 0).week === 1 && waiverBoards({ state, table, usage, teamId: weakest, progress: () => ({ started: () => false, of: () => null }) }).paid.week === Math.min(w + 1, 16), '... while a week is on it is the next one, and never past the last one counted');
    ok(!leaguesPaid({ ...state, settings: { ...state.settings, starterSlots: state.settings.starterSlots.filter(s => !s.eligible.includes('TE')) } }, 7).rows.some(x => x.pos === 'TE'), '... and no price for a position the league does not start');
    ok(Object.values(BID_PRICES).every(k => k.length === 16 && k.every(([a, m, z]) => a >= 0 && a <= m && m <= z && z <= 100)), '... sixteen weeks of shares of the budget, each row in order');
  }
  ok(Object.values(b.streamers).every(l => l.every((x, i) => i === 0 || l[i - 1].next >= x.next)), 'streamers sorted by next week\'s projection');
  ok(b.stashes.every(x => ['RB', 'WR', 'TE'].includes(x.r.pos) && Number.isFinite(x.rf.pred)), 'stashes are RB / WR / TE with a Role Forecast');
  // (Dec 23, audits) best forecast first: a list of 15 used to fill up with rising roles, whatever their forecast
  const plays = r => (table.proj.players[r.id]?.avail ?? 1) >= MOSTLY_OUT, faRf = fa.filter(r => ['RB', 'WR', 'TE'].includes(r.pos) && plays(r)).map(r => roleForecast(r.pos, usage.players[r.id])?.pred).filter(x => x != null).sort((x, y) => y - x);
  ok(b.stashes.length === 15 && b.stashes.every((x, i) => near(x.rf.pred, faRf[i], 1e-9)), 'stashes: the best forecasts among free agents, in order', b.stashes.slice(0, 3).map(x => x.rf.pred.toFixed(1)).join());
  { // a role on the way up from a low forecast doesn't pass a better one
    const low = fa.filter(r => ['RB', 'WR', 'TE'].includes(r.pos) && usage.players[r.id]).at(-1), u = usage.players[low.id], up = { ...u, s: { ...u.s, m: u.s.m.map(() => 0) }, l4: { ...u.l4, m: [55, 0.3, 0.09, 0.1, 6] } }, rl = roleForecast(low.pos, up);
    const b2 = waiverBoards({ state, table, usage: { ...usage, players: { ...usage.players, [low.id]: up } }, teamId: weakest }).stashes, at = b2.findIndex(x => x.r.id === low.id);
    ok(rl.move >= ROLE_MOVE && rl.pred < b.stashes[0].rf.pred && at !== 0 && b2.every((x, i) => !i || b2[i - 1].rf.pred >= x.rf.pred), 'a rising role with a lower forecast is listed by that forecast', `move ${rl.move.toFixed(1)}, forecast ${rl.pred.toFixed(1)}, place ${at + 1} of ${b2.length}`);
  }
  { // the forecast is for games he plays: the best one, out for most of what's left, is named under the list and not on it
    const top = b.stashes[0].r.id, t2 = { ...table, proj: { ...table.proj, players: { ...table.proj.players, [top]: { ...table.proj.players[top], avail: 0.2 } } } }, b2 = waiverBoards({ state, table: t2, usage, teamId: weakest });
    ok(!b2.stashes.some(x => x.r.id === top) && b2.away[0]?.r.id === top && b2.stashes.length === 15 && b.away.every(x => x.r.id !== top), 'a stash expected to miss most of the weeks left is named under the list, not on it', b2.away.map(x => x.r.id).join());
  }
  { // one good game this season, version 3's inputs: on the list, with how thin his season is
    const r1 = fa.find(r => r.pos === 'RB' && !usage.players[r.id]) || fa.filter(r => r.pos === 'RB').at(-1), one = { pos: 'RB', tm: 'X', lastW: 9, s: { ...usage.players[Object.keys(usage.players)[1]].s, g: 1, m: [80, 0.7, 0.15, 0, 25] }, l4: { ...usage.players[Object.keys(usage.players)[1]].l4, g: 1, m: [80, 0.7, 0.15, 0, 25] }, l2: [80, 0.7, 0.15], l1: [80, 0.7, 0.15], rf: [12, 3, 40] };
    const b1 = waiverBoards({ state, table, usage: { ...usage, players: { ...usage.players, [r1.id]: one } }, teamId: weakest }).stashes.find(x => x.r.id === r1.id);
    ok(b1 && b1.games === 1 && b1.last === 9, 'a player with one game is on the stash list, with his games and the week he last played', JSON.stringify(b1 && [b1.rf.pred, b1.games, b1.last]));
  }
  const rolling = { ...state, settings: { ...state.settings, waivers: { type: 'rolling', budget: 0 } } };
  const br = waiverBoards({ state: rolling, table, usage, teamId: weakest });
  ok(!br.faab && br.bids.length > 0 && br.paid === null && br.bids.every((x, i) => x.priority === i + 1), 'rolling waivers: a claim order, and no prices');
  ok(waiverBoards({ state, table, usage: null, teamId: state.teams[0].teamId }).stashes.length === 0, 'no usage file: no stashes, no error');
  ok(waiverBoards({ state, table, usage: { ...usage, season: 2025 }, teamId: weakest }).stashes.length === 0 && usageFor({ ...usage, season: 2025 }, 2026) === null && usageFor(usage, 2026) === usage, "last season's usage is treated as missing");
  const broke = { ...state, teams: state.teams.map(t => (t.teamId === weakest ? { ...t, faabRemaining: -10 } : t)) };
  const bb = waiverBoards({ state: broke, table, usage, teamId: weakest });
  ok(bb.remaining === 0 && bb.bids.length > 0, 'a team below 0 FAAB has $0 left, never less');
}
{
  // GATE on an ESPN league: espn:<id> players, ESPN defenses (-16xxx -> team) and IR are never free agents
  const raw = F.espnRaw();
  const es = espnToState(raw, { index, now: new Date('2026-12-18T12:00:00Z') }).state;
  const et = buildValueTable({ ros: rosJson(), values: valuesJson(), names: id => index.player(id), settings: es.settings, state: es });
  const efa = freeAgents(es, et), efaIds = new Set(efa.map(r => r.id));
  const etaken = es.teams.flatMap(t => [...t.roster, ...t.ir]);
  ok(etaken.some(id => id.startsWith('espn:')) && etaken.some(id => es.players[id]?.pos === 'DST') && es.teams.some(t => t.ir.length), 'the ESPN fixture has espn:<id> players, defenses and IR');
  ok(etaken.every(id => !efaIds.has(id)) && efa.length > 0, 'GATE (ESPN): no rostered or IR player is a free agent', etaken.filter(id => efaIds.has(id)).slice(0, 3).join());
  const eb = waiverBoards({ state: es, table: et, usage, teamId: es.teams.at(-1).teamId });
  const elisted = [...eb.stashes.map(x => x.r.id), ...Object.values(eb.streamers).flat().map(x => x.r.id), ...eb.bids.map(x => x.r.id)];
  ok(elisted.length > 0 && elisted.every(id => !etaken.includes(id)), 'GATE (ESPN): Waivers lists free agents only');
}
{
  // GATE: Buy / Sell scores sort cleanly with zero NaN
  const res = mispricing({ table, usage, scoring: state.settings.scoring });
  ok(res.scored.length > 50, `scored ${res.scored.length} players`);
  const nums = res.scored.flatMap(x => [x.score, x.pMarket, x.pProd, x.implied, x.valueGap, x.rf.pred, x.ex.xppg]);
  ok(nums.every(Number.isFinite), 'GATE: every score and input is a finite number (no NaN)');
  ok(res.buy.length > 0 && res.sell.length > 0, 'both boards have players');
  ok(res.buy.every((x, i) => x.score >= BOARD_CUT && (i === 0 || res.buy[i - 1].valueGap >= x.valueGap)), 'GATE: Buy Low sorted by value gap, all 10+ points under their production');
  ok(res.sell.every((x, i) => x.score <= -BOARD_CUT && (i === 0 || res.sell[i - 1].valueGap <= x.valueGap)), 'GATE: Sell High sorted by value gap, all 10+ points over their production');
  ok(res.scored.every(x => x.score >= -100 && x.score <= 100 && x.pMarket >= 0 && x.pMarket <= 100), 'scores within -100..100');
  {
    // the production percentile is the average of two reads; expected points is context, not part of the score (Dec 21)
    const g = res.scored.filter(x => x.row.pos === 'WR'), pc = (k, x) => { const v = g.map(y => y[k]).sort((a, b) => a - b); const lo = v.indexOf(x[k]), hi = v.lastIndexOf(x[k]); return 100 * ((lo + hi) / 2) / (v.length - 1); };
    ok(g.length > 2 && g.every(x => near(x.pProd, (pc('ros', x) + pc('role', x)) / 2, 1e-9)), 'production = rest-of-season PPG and Role Forecast, equal weights');
  }
  ok(res.excluded.why['QB (no Role Forecast)'] > 0 && res.excluded.why['no usage this season'] > 0 && res.excluded.why[`fewer than ${MIN_GAMES} games`] > 0, 'players missing an input are left off and counted by reason', JSON.stringify(res.excluded.why));
  ok(!res.scored.some(x => x.row.pos === 'QB' || x.row.pos === 'K'), 'no QB or K on the boards');
  const infl = res.scored.find(x => x.ex.td - x.ex.tdx >= TD_FLAG), unl = res.scored.find(x => x.ex.td - x.ex.tdx <= -TD_FLAG);
  ok(infl && infl.flags.some(f => /more touchdowns than expected/.test(f.text)) && unl && unl.flags.some(f => /fewer touchdowns than expected/.test(f.text)), 'touchdown flags both ways');
  ok(res.scored.some(x => x.flags.some(f => /role up/.test(f.text))) && res.scored.some(x => x.flags.some(f => /role down/.test(f.text))), 'role up and down flags');
  // (Dec 23, audits) context, not calls: two of these reads tested as noise or backwards
  ok(res.scored.every(x => x.flags.every(f => !/buy|sell/i.test(f.kind) && !/unlucky|inflated|under-producing|over-producing/.test(f.text))), 'flags say what happened, not what to do');
  const none = mispricing({ table, usage: null, scoring: state.settings.scoring });
  ok(none.scored.length === 0 && none.buy.length === 0, 'no usage file: empty boards, no error');
  const def = mispricing({ table: buildValueTable({ ros: rosJson(), values: valuesJson(), names: id => index.player(id), settings: DEFAULT_SETTINGS }), usage, scoring: DEFAULT_SETTINGS.scoring });
  ok(def.scored.every(x => Number.isFinite(x.score)), 'no league synced: default scoring, still no NaN');
}

// ---------- K / DST: Schedule Edge projections (data/kdst.json) ----------
{
  const kd = kdstJson();
  const proj = buildProjections({ ros: rosJson(), settings: state.settings, state, kdst: kd });
  const dst = Object.values(proj.players).filter(p => p.pos === 'DST'), ks = Object.values(proj.players).filter(p => p.pos === 'K');
  ok(proj.kdst && dst.length === 32 && dst.every(p => p.source === 'schedule-edge'), 'every team defense projected from kdst.json (not only started ones)');
  const withK = Object.values(kd.teams).filter(t => t.kicker).length;
  ok(withK >= 4 && ks.filter(p => p.source === 'schedule-edge').length === withK, `every team's kicker projected (${withK} made-up teams have one)`);
  const bye = proj.players[BYE_TEAM];
  ok(bye.weekly[16] === 0 && bye.weekly[15] > 0 && Math.abs(bye.ros - bye.weekly[15] - bye.weekly[17]) < 1e-9, 'a bye week projects 0; ROS = the sum of the weeks');
  ok(Object.keys(proj.kdstReplacement).length === 0, 'with every team projected, the usual replacement level applies (no league-average override)');
  const v = computeVorp(proj, state.settings);
  ok(Object.values(v.vorp).every(Number.isFinite) && v.baseline.DST > 0 && v.baseline.K >= 0, 'K / DST baselines, all numbers (the made-up data has only 4 kickers, fewer than the 10 K starts)');
  const dd = v.demand.DST, dpool = Object.values(proj.players).filter(p => p.pos === 'DST');
  const stream = proj.weeks.reduce((a, w) => a + dpool.map(p => p.weekly[w] || 0).sort((x, y) => y - x)[dd], 0);
  ok(v.baseline.DST >= stream - 1e-9 && dd === state.settings.numTeams, 'DST replacement = streaming: each week\'s (starts + 1)-th best defense, summed');
  const stale = buildProjections({ ros: rosJson(), settings: state.settings, state, kdst: { ...kd, season: 2025 } });
  ok(!stale.kdst && Object.values(stale.players).filter(p => p.source === 'schedule-edge').length === 0, "another season's kdst.json is not used");
  const partial = buildProjections({ ros: rosJson(), settings: state.settings, state, kdst: { ...kd, weeks: [15] } });
  ok(Object.values(partial.players).filter(p => p.source === 'schedule-edge').every(p => Number.isFinite(p.weekly[16]) && p.weekly[16] > 0), 'a week the file does not cover uses the team average (no NaN)');
  const t2 = buildValueTable({ ros: rosJson(), values: valuesJson(), names: id => index.player(id), settings: state.settings, state, kdst: kd });
  const b = waiverBoards({ state, table: t2, usage, teamId: state.teams.at(-1).teamId });
  const taken = new Set(state.teams.flatMap(t => [...t.roster, ...t.ir]));
  ok(b.streamers.K.length > 0 && b.streamers.DST.length > 0, 'K and DST streamers are filled');
  ok([...b.streamers.K, ...b.streamers.DST].every(x => !taken.has(x.r.id) && x.next > 0) && b.streamers.DST.every((x, i) => i === 0 || b.streamers.DST[i - 1].next >= x.next), 'K / DST streamers: free agents only, sorted by next week');
  ok(t2.rows.filter(r => r.pos === 'DST').length === 32 && t2.rows.every(r => Number.isFinite(r.value)), 'all 32 defenses in the value table, no NaN');
  // the Rams: written "LA" (nflverse) or "LAR" (this site), it's one defense, LAR, owned by whoever rosters LAR
  const la = buildProjections({ ros: rosJson(), settings: state.settings, state, kdst: kdstJson({ lafix: true }) });
  ok(la.players.LAR?.source === 'schedule-edge' && !la.players.LA, 'Rams defense keyed LAR even if the file says LA');
  // a kicker started earlier and since cut: with the Schedule Edge file he's not projected from his old starts
  const cutK = Object.entries(state.players).find(([id, p]) => p.pos === 'K' && !Object.values(kd.teams).some(t => t.kicker === id));
  const withFile = buildProjections({ ros: rosJson(), settings: state.settings, state, kdst: kd });
  const withoutFile = buildProjections({ ros: rosJson(), settings: state.settings, state });
  ok(cutK && withoutFile.players[cutK[0]]?.source === 'starts' && !withFile.players[cutK[0]], 'with kdst.json, a kicker who is no team\'s current kicker gets no projection from old starts');
  const noLeague = buildValueTable({ ros: rosJson(), values: valuesJson(), names: id => index.player(id), settings: DEFAULT_SETTINGS, kdst: kd });
  ok(noLeague.rows.some(r => r.pos === 'K') && noLeague.rows.some(r => r.pos === 'DST'), 'no league synced: kickers and defenses still in the chart');
}

console.log(fails.length ? `FAILED:\n${fails.map(f => `  ${f}`).join('\n')}` : '');
console.log(`${pass} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
