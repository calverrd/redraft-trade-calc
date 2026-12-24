// engines/availability.js: node tests/engines/check_availability.mjs
// The race against a separate program's numbers (race_cases.json, from the lab's C code), what it must do on any board, and
// boardOdds / waitCost on a small made-up keeper draft. Each check is able to fail: a wrong shape and a wrong count are tried too.
import fs from 'node:fs';
import { race, boardOdds, waitCost, RACE, SURVIVE } from '../../assets/js/engines/availability.js';
import { boardGrid } from '../../assets/js/engines/draft.js';
let pass = 0; const fails = []; const ok = (c, n, x = '') => { if (c) pass++; else fails.push(`${n}${x ? ` (${x})` : ''}`); };
const CASES = JSON.parse(fs.readFileSync(new URL('./race_cases.json', import.meta.url))).cases;
const gap = (t, shape) => { const P = race(Array.from({ length: t.n }, (_, i) => ({ id: `p${i + 1}`, price: i + 1, gone: t.gone.includes(i + 1) })), t.gone.length, { shape, a: t.a, s: t.s, extra: 30 })(t.m);
  return Math.max(...t.odds.map((o, i) => t.gone.includes(i + 1) ? (P.has(`p${i + 1}`) ? 9 : 0) : Math.abs(P.get(`p${i + 1}`) - o))); };
// the C program puts its 30 extra names 1, 2, 3 past the last player's (place + a); this engine 1, 2, 3 past his ADP, then + a: the same thing
const worst = Math.max(...CASES.map(t => gap(t, t.shape))); ok(worst < 2e-4, 'the race matches the C program', String(worst));
ok(Math.min(...CASES.filter(t => t.m > 2).map(t => gap(t, t.shape === 'G' ? 'N' : 'G'))) > 0.004, 'another shape does not match it');
ok(Object.keys(SURVIVE).every(k => SURVIVE[k](-9) > 0.99 && SURVIVE[k](9) < 0.01), 'every shape falls from 1 to 0');

const P = Array.from({ length: 200 }, (_, i) => ({ id: `x${i + 1}`, pos: ['RB', 'WR', 'QB', 'TE'][i % 4], price: i + 1, ppw: 25 - i * 0.1 })), at = race(P, 0), size = m => 200 - [...at(m).values()].reduce((a, b) => a + b, 0);
for (const m of [1, 9, 30, 120]) ok(size(m) > m - 0.6 && size(m) <= m + 1e-6, `${m} picks take ${m} players out of the odds (the names behind the list take the rest)`, size(m).toFixed(3));
ok([...at(0).values()].every(x => x === 1), 'nobody picked yet: everyone is there'); ok([...at(30)].every(([k, x]) => x <= at(9).get(k) + 1e-9), 'odds only fall');
const goneSet = new Set(['x2', 'x3', 'x4', 'x5', 'x6']), slide = race(P.map(p => ({ ...p, gone: goneSet.has(p.id) })), 5)(4), std = race(P.map(p => ({ ...p, gone: p.price <= 5 })), 5)(4);
ok(!slide.has('x3') && slide.get('x8') > std.get('x8') + 0.01, 'a player who slid makes the ones behind him last longer', `${slide.get('x8')} vs ${std.get('x8')}`);

// a 4-team, 3-round snake with two keepers: team 2 keeps x1 in round 2 (pick 7), team 4 keeps x9 in round 3 (pick 12)
const slot = { 1: 'A', 2: 'B', 3: 'C', 4: 'D' }, kept = [{ playerId: 'x1', teamId: 'B', round: 2 }, { playerId: 'x9', teamId: 'D', round: 3 }], K = new Set(['x1', 'x9']);
const before = boardOdds(P, boardGrid({ rounds: 3, numTeams: 4, slotToTeam: slot, planned: kept }).grid, { kept: K });
ok(before.open.length === 10 && !before.open.some(c => [7, 12].includes(c.pickNo)) && before.now === 1 && !before.done, 'keepers: their picks are not open', before.open.map(c => c.pickNo).join());
ok(!before.at(5).has('x1') && !before.at(5).has('x9') && before.at(8).get('x20') === race(P.filter(p => !K.has(p.id)), 0)(6).get('x20'), 'keepers: out of the odds, and pick 8 is 6 picks away, not 7');
const picks = [[1, 'A', 'x2'], [2, 'B', 'x3'], [3, 'C', 'x30']].map(([pickNo, teamId, playerId]) => ({ pickNo, teamId, playerId })), mid = boardOdds(P, boardGrid({ rounds: 3, numTeams: 4, slotToTeam: slot, planned: kept, picks }).grid, { kept: K });
ok(mid.made === 3 && mid.now === 4 && !mid.at(8).has('x30') && [...mid.at(4).values()].every(x => x === 1), 'three picks in: they are gone, and the pick that is up has everyone', JSON.stringify([mid.made, mid.now]));
ok(mid.start(4).get('x4') < 0.75 && mid.start(4).has('x30'), 'start(): as it stood before the first pick', String(mid.start(4).get('x4')));
const placed = [...picks, { pickNo: 7, teamId: 'B', playerId: 'x1', isKeeper: true }, { pickNo: 12, teamId: 'D', playerId: 'x9', isKeeper: true }], live = boardOdds(P, boardGrid({ rounds: 3, numTeams: 4, slotToTeam: slot, picks: placed }).grid, { kept: K });
ok(live.made === 3 && live.open.length === 7 && Math.abs(live.at(8).get('x5') - mid.at(8).get('x5')) < 1e-12, 'keepers already placed in the draft count the same as planned ones');
const full = Array.from({ length: 12 }, (_, i) => ({ pickNo: i + 1, teamId: 'A', playerId: `x${i + 1}` })), over = boardOdds(P, boardGrid({ rounds: 3, numTeams: 4, slotToTeam: slot, picks: full }).grid);
ok(over.done && over.now === null && over.at(1).get('x1') === 1 && over.at(12).get('x1') < 0.05 && over.open.length === 12, 'a finished draft is read as it stood before pick 1');
const W = waitCost(P, before, 1, 8); ok(W.length === 4 && W.every(w => w.lost > 0 && w.from.pos === w.pos && w.to.price >= w.from.price) && W.find(w => w.pos === 'RB').from.id === 'x5', 'waiting costs something at every position, and x1, a keeper, is nobody\'s best left', JSON.stringify(W.map(w => [w.pos, w.from.id, w.to.id, +w.lost.toFixed(2)])));
ok(waitCost(P, before, 8, 8).every(w => Math.abs(w.lost) < 1e-12), 'waiting no picks costs nothing');
ok(RACE.shape === 'L' && RACE.a > 0 && RACE.s > 0, 'the fitted numbers are in');
console.log(`${pass} passed${fails.length ? `, ${fails.length} FAILED:\n  ${fails.join('\n  ')}` : ''}`); process.exit(fails.length ? 1 : 0);
