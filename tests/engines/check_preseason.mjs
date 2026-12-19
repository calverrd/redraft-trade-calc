// Pre-Season board engine and data files, offline: node tests/engines/check_preseason.mjs
import fs from 'node:fs';
import { expectedPpw, adjustedAdp, rankBoard, tiers, positionByRound, nudgeReport, draftLists, weeklyChanges, TIER_SD, MAX_TIERS, TARGET_ROUNDS, AVOID_FROM_ROUND, DART_FROM_ROUND } from '../../assets/js/engines/preseason.js';
import { DEFAULT_SETTINGS } from '../../assets/js/engines/vorp.js';

let pass = 0; const fails = [];
const ok = (c, name, extra = '') => { if (c) pass++; else fails.push(`${name}${extra ? ` (${extra})` : ''}`); };
const read = p => JSON.parse(fs.readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8'));
const M = read('data/preseason_model.json'), B26 = read('data/preseason/2026.json'), IDX = read('data/preseason/index.json');

// ---------- data files ----------
ok(M.fit_seasons['2026'][1] === 2025 && M.fit_seasons['2027'][1] === 2026, 'each board\'s model is fit only on earlier seasons (2026 on 2020-2025, 2027 on 2020-2026)');
for (const s of ['2026', '2027']) for (const pos of ['QB', 'RB', 'WR', 'TE']) {
  const m = M.models[s][pos];
  ok(m && m.keys.length === m.mu.length && m.keys.length === m.sd.length && m.keys.length === m.w.length && m.sd.every(x => x > 0), `model ${s} ${pos}: complete, no zero spread`);
  const c = M.curves[s][pos];
  ok(c.length === 300 && c.every((v, i) => i === 0 || v <= c[i - 1] + 1e-9) && c[0] > c[99], `curve ${s} ${pos}: 300 points, never rising, falling`);
}
ok(Math.abs(M.loso_2020_2025 - 0.118) < 0.02, 'the leave-one-season-out check reproduces the backtest (about +0.12)', String(M.loso_2020_2025));
ok(B26.kind === 'lookback' && B26.players.length > 400 && B26.players.every(p => Number.isFinite(p.nudge) && Number.isFinite(p.adp) && Number.isFinite(p.resid) && Number.isFinite(p.ppw)), '2026 board: every player has a number for ADP, nudge, result');
ok(B26.players.filter(p => p.adp > M.max_adp).every(p => p.nudge === 0 && p.reasons.length === 0), 'no nudge outside the top 200 (the model\'s range)');
const t26 = B26.players.filter(p => p.adp <= M.max_adp);
const corr = (a, b) => { const ma = a.reduce((x, y) => x + y) / a.length, mb = b.reduce((x, y) => x + y) / b.length; let sab = 0, sa = 0, sb = 0; a.forEach((x, i) => { sab += (x - ma) * (b[i] - mb); sa += (x - ma) ** 2; sb += (b[i] - mb) ** 2; }); return sab / Math.sqrt(sa * sb); };
ok(Math.abs(corr(t26.map(p => p.nudge), t26.map(p => p.resid)) - 0.039) < 0.02, '2026 look-back reproduces the held-out result (about +0.04)', corr(t26.map(p => p.nudge), t26.map(p => p.resid)).toFixed(3));
ok(t26.every(p => p.reasons.every(r => /[▲▼]$/.test(r))), 'every reason says which way it pushes');
ok(IDX.boards.some(b => b.season === 2026 && b.kind === 'lookback') && IDX.boards.every(b => ['ready', 'waiting'].includes(b.status)), 'index lists the boards');
ok((B26.kdst || []).some(p => p.pos === 'K') && B26.kdst.some(p => p.pos === 'DST'), '2026 board has kickers and defenses by ADP');

// ---------- curve and nudge ----------
const C = M.curves['2026'];
ok(Math.abs(expectedPpw(C.WR, 10) - C.WR[9]) < 1e-9 && expectedPpw(C.WR, 10.5) <= C.WR[9] && expectedPpw(C.WR, 10.5) >= C.WR[10], 'expected points: on the curve, interpolated between picks');
const up = adjustedAdp(C.RB, 40, +1.0, 12), down = adjustedAdp(C.RB, 40, -1.0, 12);
ok(up < 40 && down > 40 && up >= 28 && down <= 52, 'a positive nudge moves him earlier, a negative one later, at most the cap', `${up} / ${down}`);
ok(adjustedAdp(C.RB, 40, +50, 12) === 28 && adjustedAdp(C.RB, 40, -50, 12) === 52, 'a huge nudge stops at the cap (one round)');
ok(adjustedAdp(C.RB, 40, 0, 12) === 40, 'no nudge, no move');
ok(adjustedAdp(C.RB, 3, +5, 12) >= 1, 'never earlier than pick 1');

// ---------- ranking ----------
const S = DEFAULT_SETTINGS;
const R = rankBoard(B26.players, C, S);
ok(R.length === B26.players.length && R.every((r, i) => r.rank === i + 1) && R.every(r => Number.isFinite(r.vorp)), 'every QB-TE ranked, ranks 1..n, no NaN');
ok(R.every((r, i) => i === 0 || r.vorp <= R[i - 1].vorp + 1e-9), 'ranked by value over replacement');
ok(R.every(r => Math.abs(r.spots) <= S.numTeams), 'no nudge moves a player more than a round');
const SF = { ...S, starterSlots: [...S.starterSlots, { slot: 'SF', count: 1, eligible: ['QB', 'RB', 'WR', 'TE'] }] };
const qbTop = rs => rs.slice(0, 24).filter(r => r.pos === 'QB').length;
ok(qbTop(rankBoard(B26.players, C, SF)) > qbTop(R) + 2, 'superflex lifts QBs up the board', `${qbTop(R)} -> ${qbTop(rankBoard(B26.players, C, SF))} QBs in the top 24`);
const TEN = { ...S, numTeams: 10 };
ok(rankBoard(B26.players, C, TEN).every(r => Math.abs(r.spots) <= 10), 'the cap is the league\'s round (10 picks in a 10-team league)');
ok(['QB', 'RB', 'WR', 'TE'].every(p => R.filter(r => r.pos === p).every((r, i) => r.posRank === i + 1)), 'position ranks in order');

// ---------- tiers ----------
const T = tiers(R.slice(0, 250), 'vorp', 150);
const tv = R.slice(0, 250).map(r => T.get(r.id));
ok(tv[0] === 1 && tv.every((t, i) => i === 0 || t === tv[i - 1] || t === tv[i - 1] + 1), 'tiers start at 1 and only step up by one down the list');
ok(Math.max(...tv) <= MAX_TIERS && Math.max(...tv) >= 3, 'a sensible number of tiers', String(Math.max(...tv)));
ok(new Set(R.slice(150, 250).map(r => T.get(r.id))).size === 1, 'past the tier depth everyone shares the last tier');
ok(TIER_SD === 1.5, 'tier threshold as documented');

// ---------- position by round ----------
const P = positionByRound(M.history, S, { seasons: [2020, 2021, 2022, 2023, 2024, 2025] });
ok(P.table.length === 15 && P.seasons.join() === '2020,2021,2022,2023,2024,2025', '15 rounds, the fit seasons only');
ok(P.table.every(r => ['QB', 'RB', 'WR', 'TE'].every(p => !r[p] || (r[p].beat <= r[p].of && r[p].of <= 6 && Number.isFinite(r[p].mean)))), 'beat counts within the seasons counted');
ok(P.table[0].RB.mean > P.table[9].RB.mean && P.table[0].WR.mean > P.table[9].WR.mean, 'early rounds worth more than late ones');
const P10 = positionByRound(M.history, TEN, { seasons: [2020, 2021, 2022, 2023, 2024, 2025] });
ok(P10.table[0].RB.n < P.table[0].RB.n, 'rounds are the league\'s size (10 picks in a 10-team league)');
const PSF = positionByRound(M.history, SF, { seasons: [2020, 2021, 2022, 2023, 2024, 2025] });
ok(PSF.table[3].QB.mean > P.table[3].QB.mean, 'superflex: QBs worth more over replacement');

// two players with the same season, position and ADP both count: the table is the same as when their ADPs differ by a
// hair. (replacementBaselines walks positions by index, so shared ids never skipped anyone; ids are by row anyway.)
const filler = Array.from({ length: 80 }, (_, i) => [2020, ['QB', 'RB', 'WR', 'TE'][i % 4], 20 + i, 14 - i / 8]);
const same = positionByRound([[2020, 'WR', 5, 20], [2020, 'WR', 5, 18], ...filler], S, { seasons: [2020] });
const apart = positionByRound([[2020, 'WR', 5, 20], [2020, 'WR', 5.0001, 18], ...filler], S, { seasons: [2020] });
ok(same.table[0].WR.n === 2 && JSON.stringify(same.table) === JSON.stringify(apart.table), 'same-ADP players both counted, baseline unchanged');

// ---------- nudge report ----------
const rep = nudgeReport(R.filter(r => r.adp <= 200), 6);
ok(rep.up.n > 10 && rep.down.n > 10 && Number.isFinite(rep.up.mean) && Number.isFinite(rep.down.mean), 'look-back report: both groups filled');

// ---------- target / avoid / dart lists ----------
for (const N of [10, 12]) {
  const SN = { ...S, numTeams: N }, RN = rankBoard(B26.players, C, SN), L = draftLists(RN, N);
  const by = k => RN.filter(r => L.get(r.id) === k), rd = r => Math.ceil(r.adp / N);
  ok(by('target').length > 0 && by('target').every(r => r.nudge > 0 && rd(r) <= TARGET_ROUNDS), `${N} teams: targets are pushed up, rounds 1-${TARGET_ROUNDS}`);
  ok(by('avoid').length > 0 && by('avoid').every(r => r.avoid < 0 && rd(r) <= TARGET_ROUNDS) && by('avoid').some(r => rd(r) <= 5), `${N} teams: with expert signals, avoids have a low Avoids score, rounds 1-${TARGET_ROUNDS} (early ones too)`);
  ok(![...L.keys()].some(id => by('target').some(r => r.id === id) && by('avoid').some(r => r.id === id)), `${N} teams: no player on two lists`);
  // without the Avoids score (before June): the main nudge, rounds 6-10 only
  const L0 = draftLists(RN.map(r => { const { avoid, ...x } = r; return x; }), N), a0 = RN.filter(r => L0.get(r.id) === 'avoid');
  ok(a0.length > 0 && a0.every(r => r.nudge < 0 && rd(r) >= AVOID_FROM_ROUND && rd(r) <= TARGET_ROUNDS), `${N} teams: without expert signals, avoids are pushed down, rounds ${AVOID_FROM_ROUND}-${TARGET_ROUNDS} only`);
  ok(by('dart').length === Math.round(N * 1.25) && by('dart').every(r => rd(r) >= DART_FROM_ROUND), `${N} teams: ${Math.round(N * 1.25)} dart throws, round ${DART_FROM_ROUND} on`);
  const lateBest = RN.filter(r => rd(r) >= DART_FROM_ROUND).slice(0, Math.round(N * 1.25)).map(r => r.id);
  ok(lateBest.every(id => L.get(id) === 'dart'), `${N} teams: darts are the board's best late players`);
  const midT = by('target').filter(r => rd(r) >= 6), mean = a => a.reduce((x, r) => x + r.resid, 0) / a.length;
  if (N === 12) console.log(`  2026, 12 teams: early avoids ${by('avoid').filter(r => rd(r) <= 5).length} ${mean(by('avoid').filter(r => rd(r) <= 5)).toFixed(2)}, middle avoids ${mean(by('avoid').filter(r => rd(r) > 5)).toFixed(2)}, middle targets ${midT.length} ${mean(midT).toFixed(2)}, early targets ${mean(by('target').filter(r => rd(r) < 6)).toFixed(2)}, avoids ${by('avoid').length} ${mean(by('avoid')).toFixed(2)}, darts ${mean(by('dart')).toFixed(2)}`);
}
ok(draftLists([], 12).size === 0, 'empty board: no lists');
{ // one player tops both: he goes on neither list
  const mk = (id, adp, nudge, avoid) => ({ id, adp, nudge, avoid, pos: 'WR' });
  const B = [mk('x', 1, 2, -3), ...Array.from({ length: 9 }, (_, i) => mk('p' + i, 2 + i, 0.1, 0.5))];
  const L = draftLists(B, 2);
  ok(!L.has('x'), 'top target and top avoid at once: on neither list');
}

// ---------- weekly changes ----------
const PL = (id, adp, team = 'KC', name = `P${id}`, pos = 'WR') => ({ id, adp, team, name, pos });
const snap = (date, ps) => ({ date, p: Object.fromEntries(ps.map(x => [x.id, [x.adp, x.team, x.name, x.pos]])) });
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
const far = weeklyChanges([PL('z', 250)], [snap('2027-03-01', [PL('z', 280)])], '2027-03-09');
ok(far.risers.length === 0, 'moves past the top 200 are ignored');
const tiny = weeklyChanges([PL('t', 12.2), PL('u', 30)], [snap('2027-03-01', [PL('t', 12.4), PL('u', 30.6)])], '2027-03-09');
ok(tiny.risers.map(x => x.id).join() === 'u' && tiny.fallers.length === 0, 'moves under half a pick are left out (never "0 picks")');

console.log(`\n${pass} passed, ${fails.length} failed`);
for (const f of fails) console.log('FAIL:', f);
process.exit(fails.length ? 1 : 0);
