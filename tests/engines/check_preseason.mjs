// Pre-Season board engine and data files, offline: node tests/engines/check_preseason.mjs
import fs from 'node:fs';
import { expectedPpw, adjustedAdp, isSuperflex, rankBoard, tiers, draftLists, recordTotals, closestShape, weeklyChanges, fitFor, dartsByAdp, canList, kickoff, priceAge, orderVerdict, heldBackVerdict, SLEEPER_FROM, TIER_SIZE, TARGET_ROUNDS, DART_FROM_ROUND, DARTS, LIST_SHARE, QB_TE } from '../../assets/js/engines/preseason.js';
import { DEFAULT_SETTINGS } from '../../assets/js/engines/vorp.js';
globalThis.RTC_LATE_LIST = true;   // the late dart throws: off the site, still tested here (engines/preseason.js lateList)

let pass = 0; const fails = [];
const ok = (c, name, extra = '') => { if (c) pass++; else fails.push(`${name}${extra ? ` (${extra})` : ''}`); };
const read = p => JSON.parse(fs.readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8'));
const M = read('data/preseason_model.json'), B26 = read('data/preseason/2026.json'), IDX = read('data/preseason/index.json');

// ---------- data files ----------
ok(M.fit_seasons['2026'].join() === '2012,2025' && M.fit_seasons['2027'].join() === '2012,2026', 'each board\'s model is fit only on earlier seasons');
for (const s of ['2026', '2027']) for (const pos of QB_TE) {
  const w = M.models[s].w[pos], t = M.models[s].trend[pos];
  ok(Object.keys(w).length >= 6 && Object.keys(w).join() === Object.keys(t).join() && Object.values(w).every(v => v.length === 3 && v.every(Number.isFinite)) && Object.values(t).every(v => v.length === 3 && v[2] > 0), `model ${s} ${pos}: a weight for each draft range and a spread for every signal`);
  const c = M.curves[s][pos];
  ok(c.length === 300 && c.every((v, i) => i === 0 || v < c[i - 1] + 1e-9) && c[0] > c[99], `curve ${s} ${pos}: 300 points, falling`);
}
ok(M.signals.length === 11 && !M.models['2027'].w.QB.targets, 'eleven signals; no target share for quarterbacks');
const p26 = B26.players.filter(p => p.adp <= M.max_adp);
ok(B26.kind === 'lookback' && B26.players.length > 400 && B26.players.every(p => [p.call, p.adp, p.vs_price, p.ppg, p.gp].every(Number.isFinite)), '2026 board: every player has a number for ADP, call, result');
ok(p26.every(p => [p.beat, p.beat2, p.flop, p.start].every(x => x >= 0 && x <= 1) && p.beat2 <= p.beat && p.beat2 + p.flop <= 1) && B26.players.filter(p => p.adp > M.max_adp).every(p => p.call === 0 && p.reasons.length === 0 && p.beat === undefined), 'odds for the top 200 only (the model\'s range), no call past it');
ok(p26.every(p => p.reasons.every(r => /[▲▼]$/.test(r))), 'every reason says which way it pushes');
ok(IDX.boards.some(b => b.season === 2026 && b.kind === 'lookback') && IDX.boards.every(b => ['ready', 'waiting'].includes(b.status)), 'index lists the boards');
ok((B26.kdst || []).some(p => p.pos === 'K') && B26.kdst.some(p => p.pos === 'DST'), '2026 board has kickers and defenses by ADP');

// ---------- what the page says about the calls is what the file says ----------
const CK = M.check, shapes = Object.keys(M.plans);
ok(CK.left_out.ppr.right >= 13 && CK.left_out.half.right >= 13 && CK.earlier.ppr.right === CK.earlier.ppr.seasons, 'the calls come out right season after season, in PPR and half PPR', JSON.stringify([CK.left_out.ppr.right, CK.left_out.half.right, CK.earlier.ppr.right]));
ok(Math.abs(CK.left_out.ppr.mean - 0.177) < 0.02 && Math.abs(CK.earlier.ppr.mean - 0.178) < 0.02, 'refitting reproduces the backtest (about +0.18)', `${CK.left_out.ppr.mean} ${CK.earlier.ppr.mean}`);
ok(CK.luck.runs === 200 && Math.abs(CK.luck.average) < 0.02 && CK.luck.as_good <= 2, 'nothing leaks: with the results shuffled the calls grade at zero, and almost no shuffle does as well', JSON.stringify(CK.luck));
ok(shapes.every(s => { const m = CK.random_moves[s]; return m.runs === 20 && m.average < 0 && m.as_good <= 1; }), 'the order\'s edge comes from the calls: the same moves given to other players lose to ADP', JSON.stringify(CK.random_moves));
ok(CK.slope > 0.85 && CK.slope < 1.2, 'the calls are the right size: a point called is about a point', String(CK.slope));
ok(Object.values(M.odds_check).every(v => v.every(([said, got]) => Math.abs(said - got) <= 8) && v[0][1] < v[4][1]), 'the odds hold up: what they said is within 8 points of what happened', JSON.stringify(M.odds_check));
ok(M.record.length === 11 && M.record[0].season === 2016 && M.record.at(-1).season === 2026, 'track record: 2016-2026');
ok(shapes.every(s => { const o = recordTotals(M.record, s).old; return o.lost >= 10 && o.seasons === 11 && o.diff < -3; }), 'the old value order lost to plain ADP nearly every season, in both league shapes', JSON.stringify(shapes.map(s => recordTotals(M.record, s).old)));
ok(shapes.every(s => M.plans[s].slice(1).every(p => p.se > 0 && p.diff < 2 * p.se) && M.plans[s].filter(p => p.diff <= -1 && p.diff <= -1.5 * p.se).length >= 3), '"no plan did clearly better, several did worse" is true in both league shapes', JSON.stringify(shapes.map(s => M.plans[s].map(p => [p.key, p.diff, p.se]))));
for (const s of shapes) {
  const T = recordTotals(M.record, s);
  ok(T.order.diff > 1 && T.order.better >= 7 && T.order.first > T.order.firstAdp, `${s}: the order beats ADP on average`, JSON.stringify(T.order));
  ok(T.target_early.avg > 0 && T.target_mid.avg > 0 && T.avoid_early.avg < 0 && T.avoid_mid.avg < 0, 'Targets beat their price and Avoids fall short, early and middle');
  ok(Math.abs(T.dart.starters / T.dart.n - T.dart.byAdp / T.dart.n) < 0.05, '"no edge" on dart throws is true');
}
{ const T = recordTotals([{ season: 2020, typical: [20, 50, 10, 15], target_early: [1, 3, 5, 2, 1], target_mid: [0, 0, 0, 0, 0], avoid_early: [-1, 1, 5, 0, 3], avoid_mid: [2, 4, 5, 3, 0], dart: [2, 16, 3, 0], drafts: { a: { adp: [1, 50, 8], board: [3, 55, 16], old: [-1, 45, 2] } } }, { season: 2021, typical: [30, 50, 14, 10], target_early: [-3, 1, 5, 0, 4], target_mid: [1, 3, 4, 3, 1], avoid_early: [1, 3, 5, 2, 1], avoid_mid: [-1, 1, 5, 1, 1], dart: [4, 16, 3, 0], drafts: { a: { adp: [1, 50, 8], board: [0, 49, 4], old: [2, 52, 9] } } }], 'a');
  ok(T.target_early.avg === -1 && T.target_early.right === 1 && T.target_early.beat === 4 && T.target_early.n === 10 && T.target_mid.seasons === 1, 'totals: average, seasons right, an empty list left out');
  ok(T.avoid_early.right === 1 && T.avoid_mid.right === 1 && T.dart.starters === 6 && T.dart.byAdp === 6, 'totals: an Avoid is right when he falls short');
  ok(T.order.diff === 0.5 && T.order.better === 1 && T.order.first === 10 && T.from === 2020 && T.to === 2021, 'totals: the order against ADP');
  ok(T.old.lost === 1 && T.old.seasons === 2 && T.old.diff === -0.5, 'totals: the order it replaced');
  ok(Math.abs(T.rate.target - 5 / 14) < 1e-9 && Math.abs(T.rate.avoid - 5 / 20) < 1e-9 && Math.abs(T.rate.dart - 6 / 32) < 1e-9 && Math.abs(T.other.target - 6 / 14) < 1e-9 && Math.abs(T.other.avoid - 6 / 20) < 1e-9 && T.target_mid.by2 === 3 && T.target_early.bust === 5 && JSON.stringify(T.typical) === '{"beat":50,"n":100,"by2":24,"bust":25}', 'totals: how many beat their ADP by two points, and how many busted', JSON.stringify([T.rate, T.other, T.typical]));
  ok(Math.abs(T.order.se - 1.5) < 1e-9 && recordTotals(M.record, shapes[0]).typical.n > 1000, 'totals: the standard error across seasons, and everyone in the same rounds'); }
{ const v = (d, se, d2, se2) => orderVerdict({ diff: d, se }, { diff: d2, se: se2 });
  ok(v(2.2, 1.0, 2.1, 1.0) === 'better than ADP' && v(2.2, 1.0, 0.9, 0.9) === 'probably a little better than ADP' && v(1.9, 1.4, 0.1, 1.5) === 'about even with ADP, maybe a little better' && v(-0.2, 1, 3, 1) === 'no better than ADP', 'the order is only called better when its margin of error says so, in all seasons and in the ones with Sleeper prices'); }
ok(heldBackVerdict(-0.01, 0.17) === 'missed' && heldBackVerdict(0.08, 0.17) === 'pointed the right way, but less than half as strongly as usual' && heldBackVerdict(0.12, 0.17) === 'pointed the right way, but less strongly than usual' && heldBackVerdict(0.17, 0.17) === 'were about as good as usual' && heldBackVerdict(0.25, 0.17) === 'were better than usual', 'the held-back season in words: missed, under half, weaker, the same, better');
{ const T = recordTotals(M.record, shapes[0]), q = T.typical, up = q.by2 / q.n, dn = q.bust / q.n; ok(T.rate.target > up + 0.05 && T.other.target < dn - 0.05 && T.rate.avoid > dn + 0.05 && T.other.avoid < up - 0.05, 'Targets beat their ADP by two points more often than everyone and bust less often, Avoids the other way round', JSON.stringify([up, dn, T.rate, T.other]));
  ok(M.record.every(r => ['target_early', 'target_mid', 'avoid_early', 'avoid_mid'].every(k => r[k].length === 5 && r[k][3] <= r[k][1] && r[k][3] + r[k][4] <= r[k][2]) && r.typical.length === 4 && r.typical[2] <= r.typical[0]), 'the record: nobody beats it by two points who did not beat it at all'); }
for (const s of shapes) { const T = recordTotals(M.record, s).order; ok(T.diff > 0 && T.diff < 2 * T.se, `${s}: "about as well as plain ADP, maybe a little better" (draft board) is true`, JSON.stringify(T)); }
ok(M.record.every(r => r.typical[1] >= 90 && r.typical[0] / r.typical[1] > 0.35 && r.typical[0] / r.typical[1] < 0.6) && SLEEPER_FROM === 2020, 'every season: how many of everyone in rounds 1-10 beat their price');
ok(CK.slope_half > 0.5 && CK.slope_half < CK.slope, '"in half PPR the calls point the same way, worth less" is true', `${CK.slope_half} ${CK.slope}`);

// ---------- curve and call ----------
const C = M.curves['2026'];
ok(Math.abs(expectedPpw(C.WR, 10) - C.WR[9]) < 1e-9 && expectedPpw(C.WR, 10.5) <= C.WR[9] && expectedPpw(C.WR, 10.5) >= C.WR[10], 'expected points: on the curve, interpolated between picks');
const up = adjustedAdp(C.RB, 40, +0.5, 12), down = adjustedAdp(C.RB, 40, -0.5, 12);
ok(up < 40 && down > 40 && up >= 28 && down <= 52, 'a positive call moves him earlier, a negative one later, at most the cap', `${up} / ${down}`);
ok(adjustedAdp(C.RB, 40, +50, 12) === 28 && adjustedAdp(C.RB, 40, -50, 12) === 52, 'a huge call stops at the cap (one round)');
ok(adjustedAdp(C.RB, 40, 0, 12) === 40 && adjustedAdp(C.RB, 3, +5, 12) >= 1, 'no call, no move; never earlier than pick 1');
ok(adjustedAdp(C.QB, 320, -1, 12) === 320, 'a price past the curve never moves up on a negative call');

// ---------- ranking: ADP, moved by the calls ----------
const S = DEFAULT_SETTINGS, R = rankBoard(B26.players, C, S);
ok(R.length === B26.players.length && R.every((r, i) => r.rank === i + 1) && R.every(r => Number.isFinite(r.adjAdp) && Number.isFinite(r.ppw)), 'every QB-TE ranked, ranks 1..n, no NaN');
ok(R.every((r, i) => i === 0 || r.adjAdp >= R[i - 1].adjAdp), 'ranked by ADP moved by the call');
ok(R.every(r => Math.abs(r.spots) <= S.numTeams) && R.some(r => r.spots >= 6) && R.some(r => r.spots <= -6), 'no call moves a player more than a round');
const flat = rankBoard(B26.players.map(p => ({ ...p, call: 0 })), C, S);
ok(flat.every((r, i) => i === 0 || r.adp >= flat[i - 1].adp), 'without calls it is plain ADP');
const count = (rs, n, pos) => rs.slice(0, n).filter(r => r.pos === pos).length;
ok(Math.abs(count(R, 48, 'QB') - count(flat, 48, 'QB')) <= 2 && Math.abs(count(R, 72, 'TE') - count(flat, 72, 'TE')) <= 2, 'quarterbacks and tight ends stay about where drafts take them', `${count(R, 48, 'QB')} vs ${count(flat, 48, 'QB')}`);
ok(QB_TE.every(p => R.filter(r => r.pos === p).every((r, i) => r.posRank === i + 1)), 'position ranks in order');
const TEN = { ...S, numTeams: 10 };
ok(rankBoard(B26.players, C, TEN).every(r => Math.abs(r.spots) <= 10), 'the cap is the league\'s round (10 picks in a 10-team league)');
const SF = { ...S, starterSlots: [...S.starterSlots, { slot: 'SF', count: 1, eligible: ['QB', 'RB', 'WR', 'TE'] }] };
ok(isSuperflex(SF) && !isSuperflex(S) && isSuperflex({ starterSlots: [{ slot: 'QB', count: 2, eligible: ['QB'] }] }), 'superflex: a QB-eligible flex, or two QB spots');
ok(count(rankBoard(B26.players, C, SF), 24, 'QB') >= count(R, 24, 'QB') + 2, 'superflex goes by superflex ADP: more QBs early', `${count(R, 24, 'QB')} -> ${count(rankBoard(B26.players, C, SF), 24, 'QB')}`);
ok(rankBoard([{ id: 'a', pos: 'QB', adp: 50 }], C, SF)[0].price === 50, 'no superflex price: his ADP');

// ---------- tiers (by position) ----------
for (const [pos, depth] of [['QB', 30], ['RB', 40], ['WR', 50], ['TE', 25]]) {
  const L = R.filter(r => r.pos === pos && r.price <= 250), T = tiers(L, depth), v = L.map(r => T.get(r.id)), n = Math.min(depth, L.length);
  const sizes = {}; v.slice(0, n).forEach(t => { sizes[t] = (sizes[t] || 0) + 1; }); const big = Math.max(...Object.values(sizes));
  ok(v[0] === 1 && v.every((t, i) => i === 0 || t === v[i - 1] || t === v[i - 1] + 1) && Math.max(...v) === Math.round(n / TIER_SIZE), `${pos}: a tier for about every ${TIER_SIZE} players, stepping up by one down the list`, v.join(' '));
  ok(big <= n / 2 && new Set(v.slice(n)).size <= 1, `${pos}: no tier swallows the list; past the depth everyone shares the last`, JSON.stringify(sizes));
}
{ const mk = xs => xs.map((ppw, i) => ({ id: i, ppw })), T = xs => [...tiers(mk(xs)).values()].join('');
  ok(T([20, 19.8, 19.7, 15, 14.9, 14.8, 14.7, 9, 8.9, 8.8, 8.7, 8.6, 8.5, 8.4, 8.3, 8.2, 8.1, 8]) === '111222233333333333', 'tiers split at the real gaps', T([20, 19.8, 19.7, 15, 14.9, 14.8, 14.7, 9, 8.9, 8.8, 8.7, 8.6, 8.5, 8.4, 8.3, 8.2, 8.1, 8]));
  ok(tiers([]).size === 0 && T([5]) === '1' && T([5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5]).startsWith('1'), 'empty, single and all-equal lists'); }

// ---------- target / avoid / dart lists ----------
for (const N of [10, 12]) {
  const RN = rankBoard(B26.players, C, { ...S, numTeams: N }), L = draftLists(RN, N), by = k => RN.filter(r => L.get(r.id) === k), rd = r => Math.ceil(r.price / N);
  const pool = (lo, hi) => RN.filter(r => rd(r) >= lo && rd(r) <= hi && !r.out && typeof r.beat === 'number').length;
  ok(by('target').every(r => r.call > 0 && rd(r) <= TARGET_ROUNDS) && by('avoid').every(r => r.call < 0 && rd(r) <= TARGET_ROUNDS), `${N} teams: targets have the high calls and avoids the low ones, rounds 1-${TARGET_ROUNDS}`);
  for (const [lo, hi] of [[1, 5], [6, TARGET_ROUNDS]]) for (const k of ['target', 'avoid']) ok(by(k).filter(r => rd(r) >= lo && rd(r) <= hi).length === Math.round(pool(lo, hi) * LIST_SHARE), `${N} teams: ${k}s are a fifth of rounds ${lo}-${hi}`);
  ok(Math.min(...by('target').map(r => r.call)) > Math.max(...by('avoid').map(r => r.call)), `${N} teams: no overlap between the lists`);
  ok(QB_TE.every(p => by('dart').filter(r => r.pos === p).length === Math.round(DARTS[p] * N / 12)) && by('dart').every(r => rd(r) >= DART_FROM_ROUND), `${N} teams: dart throws by position, round ${DART_FROM_ROUND} on`);
  ok(!RN.some(r => r.out && L.has(r.id)), `${N} teams: players known to miss Week 1 are on no list`);
}
ok(draftLists([], 12).size === 0, 'empty board: no lists');
{ const mk = (id, price, call, x = {}) => ({ id, price, adp: price, call, beat: .5, start: .3, pos: 'WR', ...x });
  const L = draftLists([mk('a', 1, 2, { inj: 'IR' }), mk('b', 2, 1), mk('c', 3, 0), mk('d', 4, -.1), mk('e', 5, -1), mk('f', 6, 0)], 12);
  ok(!L.has('a') && L.get('b') === 'target' && L.get('e') === 'avoid' && L.size === 2, 'a player on IR is skipped, the next one takes his place');
  ok(draftLists([mk('a', 1, -1), mk('b', 2, -2), mk('c', 3, -3), mk('d', 4, -4), mk('e', 5, -5)], 12).get('a') === undefined, 'nobody with a negative call is a target'); }

{ // the look-back's lists in the 12-team shape are the ones the record graded: same players, same results
  const L = draftLists(R, 12), rec = M.record.find(r => r.season === 2026), on = (k, lo, hi) => R.filter(r => L.get(r.id) === k && r.price > lo * 12 && r.price <= hi * 12), avg = a => a.reduce((x, r) => x + r.vs_price, 0) / a.length;
  const same = (k, lo, hi, [mean, beat, n]) => { const a = on(k, lo, hi); return a.length === n && a.filter(r => r.vs_price > 0).length === beat && Math.abs(avg(a) - mean) < 0.03; };
  ok(same('target', 0, 5, rec.target_early) && same('target', 5, 10, rec.target_mid) && same('avoid', 0, 5, rec.avoid_early) && same('avoid', 5, 10, rec.avoid_mid), 'the 2026 look-back flags the players the record graded', JSON.stringify([rec.target_early, rec.target_mid, rec.avoid_early, rec.avoid_mid]));
  const d = R.filter(r => L.get(r.id) === 'dart'), a = dartsByAdp(R, 12);
  ok(d.length === rec.dart[1] && d.filter(r => r.starter).length === rec.dart[0] && a.length === rec.dart[1] && a.filter(r => r.starter).length === rec.dart[2], 'dart throws and the next players by ADP: the same hits as the record', JSON.stringify([rec.dart, d.filter(r => r.starter).length, a.filter(r => r.starter).length]));
  const st = p => B26.players.filter(r => r.pos === p && r.starter).length;
  ok(st('QB') <= 12 && st('RB') <= 24 && st('WR') <= 30 && st('TE') <= 12 && st('RB') >= 20 && B26.players.filter(r => r.starter).every(r => r.gp >= 1), 'weekly starters: at most a league\'s worth, and nobody who never played', QB_TE.map(st).join());
  const ina = n => B26.players.find(p => p.name === n); ok(['Brock Bowers', 'TreVeyon Henderson'].every(n => !ina(n).out && ina(n).call !== 0 && ina(n).beat > 0) && B26.players.some(p => p.out), 'players ruled out only on game day are picks like any other: nobody knew in August');
  ok([...L.keys()].every(id => canList(R.find(r => r.id === id))) && !B26.players.some(p => p.out && L.has(p.id)), 'nobody known to be out in Week 1 is flagged'); }

// ---------- how old the prices are ----------
ok(Object.entries({ 2020: '09-10', 2021: '09-09', 2022: '09-08', 2023: '09-07', 2024: '09-05', 2025: '09-04', 2026: '09-10', 2027: '09-09' }).every(([y, d]) => kickoff(Number(y)).toISOString().slice(0, 10) === `${y}-${d}`), 'kickoff: the Thursday after Labor Day (2026 opened a day early)');
{ const at = d => priceAge('2027-08-20T10:00:00Z', 2027, new Date(d));
  ok(at('2027-08-22T12:00:00Z').date === 'Aug 20' && !at('2027-08-22T12:00:00Z').stale && at('2027-08-24T12:00:00Z').stale, 'prices over three days old before the season: the daily update is failing');
  ok(!priceAge('2027-09-09T10:00:00Z', 2027, new Date('2027-11-01T12:00:00Z')).stale && priceAge(undefined, 2027, new Date('2027-08-01')).stale, 'after kickoff the board stays as it was: no warning; no date at all: a warning'); }

// ---------- league shape for the simulations ----------
ok(closestShape(shapes, S).includes('1 flex') && closestShape(shapes, { starterSlots: [{ slot: 'FLEX', count: 3, eligible: ['RB', 'WR', 'TE'] }] }).includes('3 flex'), 'the closer simulated league by flex spots');

// ---------- weekly changes ----------
const PL = (id, adp, team = 'KC', name = `P${id}`, pos = 'WR', x = {}) => ({ id, adp, team, name, pos, ...x });
const snap = (date, ps) => ({ date, p: Object.fromEntries(ps.map(x => [x.id, [x.adp, x.team, x.name, x.pos, ...(x.call != null ? [x.call, x.start, x.adp_sf ?? null, x.inj ? 1 : null] : [])]])) });
const H = [snap('2027-03-01', [PL('a', 10), PL('b', 50), PL('c', 80), PL('d', 120)]), snap('2027-03-08', [PL('a', 12), PL('b', 40), PL('c', 80), PL('d', 120)])];
const now = [PL('a', 20), PL('b', 30), PL('c', 80, 'BUF'), PL('e', 60)];
const W = weeklyChanges(now, H, '2027-03-15');
ok(W && W.since === '2027-03-08', 'compares with the newest snapshot a week or more old');
ok(W.added.map(x => x.id).join() === 'e' && W.removed.map(x => x.id).join() === 'd' && W.removed[0].name === 'Pd', 'added and removed players, removed ones keep their name');
ok(W.risers[0]?.id === 'b' && W.risers[0].picks === 10 && W.fallers[0]?.id === 'a' && W.fallers[0].picks === -8, 'risers and fallers in picks');
ok(W.teams.length === 1 && W.teams[0].id === 'c' && W.teams[0].fromTeam === 'KC', 'team changes');
ok(weeklyChanges(now, H, '2027-03-10').since === '2027-03-01', 'midweek: last week\'s snapshot');
ok(weeklyChanges(now, [H[0]], '2027-03-01') === null && weeklyChanges(now, [], '2027-03-15') === null, 'nothing to compare yet: null');
ok(weeklyChanges(now, [H[1]], '2027-03-10').since === '2027-03-08', 'under a week of history: the oldest earlier snapshot');
ok(weeklyChanges([PL('z', 250)], [snap('2027-03-01', [PL('z', 280)])], '2027-03-09').risers.length === 0, 'moves past the top 200 are ignored');
const tiny = weeklyChanges([PL('t', 12.2), PL('u', 30)], [snap('2027-03-01', [PL('t', 12.4), PL('u', 30.6)])], '2027-03-09');
ok(tiny.risers.map(x => x.id).join() === 'u' && tiny.fallers.length === 0, 'moves under half a pick are left out (never "0 picks")');
{ // who joined and left each list: ten receivers in rounds 1-5, two targets and two avoids
  const mk = calls => calls.map((c, i) => PL(`w${i}`, 5 + 5 * i, 'KC', `W${i}`, 'WR', { call: c, start: .5, beat: .5 }));
  const was = mk([2, 1.5, .1, .1, 0, 0, -.1, -.1, -1.5, -2]), is = mk([2, .1, 1.5, .1, 0, 0, -.1, -1.8, -.1, -2]);
  const X = weeklyChanges(is, [snap('2027-08-01', was)], '2027-08-08', { curves: C, settings: S });
  ok(X.joined.map(p => `${p.id}:${p.list}`).join() === 'w2:target,w7:avoid' && X.left.map(p => `${p.id}:${p.list}`).join() === 'w1:target,w8:avoid', 'list changes: who joined and who left', JSON.stringify([X.joined, X.left].map(a => a.map(p => p.id + p.list))));
  const gone = weeklyChanges(is.slice(1), [snap('2027-08-01', was)], '2027-08-08', { curves: C, settings: S });
  ok(gone.left.some(p => p.id === 'w0' && p.gone && p.name === 'W0'), 'a target who left the board shows as gone, with his name');
  ok(weeklyChanges(now, H, '2027-03-15', { curves: C, settings: S }).joined === null, 'a snapshot from before calls were kept: no list changes claimed');
  ok(X.joined[0].from === X.joined[0].price && X.joined[0].callWas !== X.joined[0].call && X.joined.every(p => p.was === null && p.now === p.list) && X.left.every(p => p.was === p.list && p.now === null), 'and why: his price and call, then and now');
  // a Target whose price slides past round 10 turns into a dart throw: said once on each side
  const slid = weeklyChanges(is.map(p => (p.id === 'w2' ? { ...p, adp: 130, start: 0.5 } : p)), [snap('2027-08-01', is)], '2027-08-08', { curves: C, settings: S });
  const a = slid.joined.find(p => p.id === 'w2'), b = slid.left.find(p => p.id === 'w2');
  ok(a?.list === 'dart' && a.was === 'target' && b?.list === 'target' && b.now === 'dart' && a.price === 130 && a.from < 60, 'a move from one list to another says so', JSON.stringify([a, b]));
  const sfWas = is.map(p => ({ ...p, adp_sf: p.adp + 7 })), sfNow = sfWas.map(p => (p.id === 'w2' ? { ...p, call: -9 } : p));
  const sfX = weeklyChanges(sfNow, [snap('2027-08-01', sfWas)], '2027-08-08', { curves: C, settings: SF });
  ok(sfX.left.find(p => p.id === 'w2')?.from === is.find(p => p.id === 'w2').adp + 7, 'a superflex league sees superflex prices in the changes'); }
{ // the same players on both sides: whatever the curves, league size or format, no list change may be claimed
  const same = [], bent = Object.fromEntries(Object.entries(C).map(([p, c]) => [p, c.map((v, i) => v * (1 + 0.4 * Math.sin(i / 9)) - i * 0.01)]));
  for (const [name, ps] of [['2026', B26.players.map(p => ({ ...p, out: undefined }))], ...IDX.boards.filter(b => b.kind === 'upcoming' && b.status === 'ready').map(b => [String(b.season), read(`data/preseason/${b.season}.json`).players])])
    for (const curves of [C, M.curves['2027'], bent]) for (const set of [S, TEN, { ...S, numTeams: 14 }, SF]) {
      const x = weeklyChanges(ps, [snap('2027-08-01', ps)], '2027-08-08', { curves, settings: set }); same.push(x.joined.length + x.left.length); if (x.joined.length + x.left.length) console.log(name, set.numTeams, x.joined.slice(0, 3));
    }
  ok(same.length >= 12 && same.every(n => n === 0), 'new curves, league size or format alone never look like a list change', same.join());
  const basis = { model: 'aaaa1111', experts: false, routes: false }, old = [{ ...snap('2027-08-01', B26.players), basis }], go = b => weeklyChanges(B26.players, old, '2027-08-08', { curves: C, settings: S, basis: b }).shifted.join();
  ok(go({ ...basis }) === '' && go({ ...basis, model: 'bbbb2222' }) === 'model' && go({ model: 'cccc3333', experts: true, routes: false }) === 'model,experts', 'a refit or a signal joining is named as the reason calls shifted');
  ok(weeklyChanges(B26.players, [snap('2027-08-01', B26.players)], '2027-08-08', { curves: C, settings: S, basis }).shifted.length === 0, 'an older snapshot that kept no basis: nothing claimed'); }
{ const f = { 2026: 'a', 2027: 'b' };
  ok(fitFor(f, 2026) === 'a' && fitFor(f, 2027) === 'b' && fitFor(f, 2029) === 'b' && fitFor({ 2027: 'b', 2030: 'c' }, 2028) === 'b', 'a board uses its own fit, else the newest before it, never a later one');
}

console.log(`\n${pass} passed, ${fails.length} failed`);
for (const f of fails) console.log('FAIL:', f);
process.exit(fails.length ? 1 : 0);
