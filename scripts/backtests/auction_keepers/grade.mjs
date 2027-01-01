// J120, PLAN.md: node grade.mjs OUT.json [--selftest]. Totals only.
import fs from 'node:fs'; import path from 'node:path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../..') + '/', J = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const K = await import(ROOT + 'assets/js/engines/keeper.js'), { makeIndex } = await import(ROOT + 'assets/js/adapters/players.js');
const D = J(process.argv[2]), SELF = process.argv.includes('--selftest'), TOP = 120, FMT = '1qb-ppr05', V = J(ROOT + 'data/values_redraft.json').formats[FMT], index = makeIndex(J(ROOT + 'data/players.json'));
const curve = {}; for (const [id, v] of V) if (v > 0) (curve[index.player(String(id))?.pos] ||= []).push(v); for (const p in curve) curve[p].sort((a, b) => b - a);
const SLOT = { 0: ['QB', ['QB']], 2: ['RB', ['RB']], 4: ['WR', ['WR']], 6: ['TE', ['TE']], 23: ['FLEX', ['RB', 'WR', 'TE']], 3: ['RB_WR_FLEX', ['RB', 'WR']], 5: ['WR_TE_FLEX', ['WR', 'TE']], 16: ['DST', ['DST']], 17: ['K', ['K']] };

/** Both forms' price for everybody, and what each player went for. */
function summer(y) {
  const { adp, picks, had, slots } = D[y], n = {}, pos = new Map(adp), val = adp.map(([id, p]) => { const k = n[p] = (n[p] || 0) + 1; return [id, curve[p][k - 1] ?? 1]; });
  const settings = { numTeams: 12, starterSlots: Object.entries(slots).filter(([s]) => SLOT[s]).map(([s, c]) => ({ slot: SLOT[s][0], count: c, eligible: SLOT[s][1] })), benchSlots: slots[20], auction: { budget: 200, minBid: 1 }, keeper: { keepersPerTeam: 2 } };
  const state = { season: Number(y), currentWeek: 0, draftType: 'auction', settings, players: {}, matchups: [], tradedPicks: [], draft: { status: 'pre_draft', rounds: 15 }, teams: Array.from({ length: 12 }, (_, i) => ({ teamId: String(i + 1), name: '', roster: [], ir: [], record: { wins: 0, losses: 0, ties: 0 }, pf: 0, auctionBudget: 200 })) };
  const ctx = K.buildKeeperCtx({ state, values: { formats: { [FMT]: val } }, format: FMT, names: id => ({ name: id, pos: pos.get(id) }) });
  const kept = new Map(picks.filter(p => p[2]).map(p => [p[0], p[1]])), paid = new Map(picks.map(p => [p[0], p[1]]));
  const at = { ...ctx, seqOf: id => [kept.get(id)] }, open = { ...at, ...K.openRoom(at, new Set(kept.keys())) };
  const spots = 12 * settings.starterSlots.reduce((a, s) => a + s.count, 0) + 12 * settings.benchSlots, money = 2400 - [...kept.values()].reduce((a, x) => a + x, 0);
  const dollar = ctx.universe.filter(p => !kept.has(p.pid)).map(p => p.vy1).sort((a, b) => b - a).slice(0, spots - kept.size).reduce((a, x) => a + x, 0) / money;   // engines/keeper.js openDollar, as it was
  const line = id => (ctx.byId.get(id)?.vy1 || 0) / dollar, room = id => K.goesFor(id, open);
  return { y, men: adp.slice(0, TOP).map(a => a[0]).filter(id => !kept.has(id)), had: had.filter(([id]) => !kept.has(id)), paid, line, room, factor: open.factor, kept: kept.size };
}
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
function rng(seed) { let s = seed; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function grade(S) {
  const A = S.map(s => ({ y: s.y, n: s.men.length, line: mean(s.men.map(i => Math.abs(s.line(i) - (s.paid.get(i) || 0)))), room: mean(s.men.map(i => Math.abs(s.room(i) - (s.paid.get(i) || 0)))) }));
  const d = A.map(a => a.room - a.line), r = rng(120), b = Array.from({ length: 1e4 }, () => mean(d.map(() => d[Math.floor(r() * d.length)]))).sort((x, y) => x - y);
  const calls = f => S.filter(s => s.had.length).map(s => [s.had.filter(([i, c]) => (f(s)(i) > c) === ((s.paid.get(i) || 0) > c)).length, s.had.length]), tot = l => l.reduce((a, x) => [a[0] + x[0], a[1] + x[1]], [0, 0]);
  const bl = tot(calls(s => s.line)), br = tot(calls(s => s.room)), yes = tot(S.filter(s => s.had.length).map(s => [s.had.filter(([i, c]) => (s.paid.get(i) || 0) > c).length, s.had.length]));
  const pass = b[9875] < 0 && d.filter(x => x < 0).length >= 7 && br[0] >= bl[0];
  return { A, d: mean(d), lo: b[124], hi: b[9875], better: d.filter(x => x < 0).length, bl, br, yes, pass };
}
const S = Object.keys(D).map(summer);
if (SELF) {
  const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) process.exitCode = 1; };
  const as = f => S.map(s => ({ ...s, paid: new Map([...new Set([...s.men, ...s.had.map(h => h[0])])].map(i => [i, f(s)(i)])) }));
  const w = grade(as(s => s.room)), l = grade(as(s => s.line));
  ok(w.pass && w.A.every(a => a.room < 1e-9), 'a league that pays the curve: it passes, with no miss'); ok(!l.pass && l.A.every(a => a.line < 1e-9), 'a league that pays the line: it fails');
  ok(S.every(s => s.men.filter(i => Math.abs(s.line(i) - s.room(i)) > 1).length > 60), 'the two forms differ by over $1 for most players', S.map(s => s.men.filter(i => Math.abs(s.line(i) - s.room(i)) > 1).length).join());
  ok(S.every(s => s.men.every(i => !D[s.y].picks.some(p => p[2] && p[0] === i))), 'no kept player is graded'); ok(S.every(s => s.factor > 0.8 && s.factor < 1.6), `keeper inflation in a sane range: ${S.map(s => s.factor.toFixed(2)).join(' ')}`);
  const none = S.map(s => ({ ...s, had: [] })); ok(grade(none).yes[1] === 0, 'no players who could have been kept: no calls, no crash');
} else {
  const g = grade(S); console.log(`J120: ${S.length} summers (${S[0].y}-${S.at(-1).y}), one 12-team $200 auction keeper league, top ${TOP} by ADP less those kept; target: what each went for`);
  for (const a of g.A) console.log(`${a.y}  players ${a.n}  kept ${S.find(s => s.y === a.y).kept}  inflation ${S.find(s => s.y === a.y).factor.toFixed(2)}  miss: line $${a.line.toFixed(2)}  room $${a.room.toFixed(2)}`);
  console.log(`A. mean miss line $${mean(g.A.map(a => a.line)).toFixed(2)}, room $${mean(g.A.map(a => a.room)).toFixed(2)}; difference ${g.d.toFixed(2)} [97.5% ${g.lo.toFixed(2)}, ${g.hi.toFixed(2)}], better in ${g.better} of ${g.A.length}`);
  console.log(`B. calls right: line ${g.bl.join(' of ')}, room ${g.br.join(' of ')} (worth keeping after all: ${g.yes.join(' of ')})`); console.log(g.pass ? 'PASS: the room\'s prices go in' : 'FAIL: the straight line goes back');
  const by = (lo, hi) => S.flatMap(s => s.men.slice(lo, hi).map(i => [s.line(i) - (s.paid.get(i) || 0), s.room(i) - (s.paid.get(i) || 0)])); for (const [a, b] of [[0, 12], [12, 36], [36, 72], [72, 120]]) { const l = by(a, b); console.log(`   open players ${a + 1}-${Math.min(b, 120)}: line says $${mean(l.map(x => x[0])).toFixed(1)} too much, room $${mean(l.map(x => x[1])).toFixed(1)} (n ${l.length})`); }
}
