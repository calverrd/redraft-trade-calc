// J121, PLAN.md: node grade.mjs LISTS.json LEAGUE.json [--selftest]. Totals only.
import fs from 'node:fs'; import path from 'node:path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../..') + '/', J = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const K = await import(ROOT + 'assets/js/engines/keeper.js'), { makeIndex } = await import(ROOT + 'assets/js/adapters/players.js');
const D = J(process.argv[2]), L = J(process.argv[3]), SELF = process.argv.includes('--selftest'), TOP = 120, POS = ['QB', 'RB', 'WR', 'TE'], FMT = '1qb-ppr1', V = J(ROOT + 'data/values_redraft.json'), index = makeIndex(J(ROOT + 'data/players.json'));
const BLEND = { now1: [K.VALUE_BLEND.y1.r, K.VALUE_BLEND.y1.d], now2: [K.VALUE_BLEND.y2.r, K.VALUE_BLEND.y2.d], new1: [0.2, 0.8], new2: [0, 1] };
// today's values by position rank, redraft and dynasty: what the pages put on the nth man at his position
const byPos = rows => { const c = {}; for (const [id, v] of rows) if (v > 0) (c[index.player(String(id))?.pos] ||= []).push(v); for (const p in c) c[p].sort((a, b) => b - a); return c; }, red = byPos(V.formats[FMT]), dyn = byPos(V.dynasty[FMT]);
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;

/** {id: [redraft value, dynasty value]} from two lists, a man missing from one standing on the other, as keeper.js has it. */
function valued(ros, dy) {
  const out = new Map(), put = (l, k, c) => { const n = {}; for (const [id, p] of l) { const i = n[p] = (n[p] || 0) + 1; if (!out.has(id)) out.set(id, { id, pos: p, v: [0, 0] }); out.get(id).v[k] = c[p][i - 1] ?? 1; } };
  put(ros, 0, red); put(dy, 1, dyn); for (const x of out.values()) { x.v[1] ||= x.v[0]; x.v[0] ||= x.v[1]; } return [...out.values()];
}
const mix = (men, [r, d]) => men.map(x => ({ ...x, s: r * x.v[0] + d * x.v[1] })).sort((a, b) => b.s - a.s || (a.id < b.id ? -1 : 1));
/** Today's form: his place in the blend is his place in the draft. */
const asIs = (men, b) => mix(men, b).map(x => [x.id, x.pos]);
/** The new form: the blend orders each position; the nth man there goes where the nth usually goes in August. */
const usualPlaces = (men, b, usual) => { const n = {}; return mix(men, b).map(x => { const i = n[x.pos] = (n[x.pos] || 0) + 1, u = usual[x.pos]; return { ...x, at: u[i - 1] ?? 400 + i }; }).sort((a, b) => a.at - b.at).map(x => [x.id, x.pos]); };

const SLOT = { 0: ['QB', ['QB']], 2: ['RB', ['RB']], 4: ['WR', ['WR']], 6: ['TE', ['TE']], 23: ['FLEX', ['RB', 'WR', 'TE']], 3: ['RB_WR_FLEX', ['RB', 'WR']], 5: ['WR_TE_FLEX', ['WR', 'TE']], 16: ['DST', ['DST']], 17: ['K', ['K']] };
/** What a one-QB, 12-team, $200 room pays for men in this order: the production prices. picks: a real summer's, for who was kept. */
function room(order, slots = { 0: 1, 2: 2, 4: 2, 6: 1, 23: 1, 16: 1, 17: 1, 20: 6 }, picks = []) {
  const settings = { numTeams: 12, starterSlots: Object.entries(slots).filter(([s]) => SLOT[s]).map(([s, c]) => ({ slot: SLOT[s][0], count: c, eligible: SLOT[s][1] })), benchSlots: slots[20], auction: { budget: 200, minBid: 1 }, keeper: { keepersPerTeam: 2 } }, pos = new Map(order);
  const state = { season: 2026, currentWeek: 0, draftType: 'auction', settings, players: {}, matchups: [], tradedPicks: [], draft: { status: 'pre_draft', rounds: 15 }, teams: Array.from({ length: 12 }, (_, i) => ({ teamId: String(i + 1), name: '', roster: [], ir: [], record: { wins: 0, losses: 0, ties: 0 }, pf: 0, auctionBudget: 200 })) };
  const ctx = K.buildKeeperCtx({ state, values: { formats: { [FMT]: order.map(([id], i) => [id, 100000 - i]) } }, format: FMT, names: id => ({ name: id, pos: pos.get(id) }) });
  const kept = new Map(picks.filter(p => p[2]).map(p => [p[0], p[1]])), at = { ...ctx, seqOf: id => [kept.get(id)] }, open = { ...at, ...K.openRoom(at, new Set(kept.keys())) };
  return id => (pos.has(id) ? K.goesFor(id, open) : 0);
}
function rng(seed) { let s = seed; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** One question: each summer's two orders against its draft. */
function question(name, need, summers) {
  const S = summers.map(({ y, a, b, aug }) => {
    const rook = new Set(aug.filter(x => x[2]).map(x => x[0])), truth = aug.map(x => [x[0], x[1]]), men = [...new Set([...truth.slice(0, TOP), ...a.slice(0, TOP), ...b.slice(0, TOP)].map(x => x[0]))].filter(i => !rook.has(i));
    const T = room(truth), A = room(a), B = room(b), at = l => new Map(l.map((x, i) => [x[0], i + 1])), pa = at(a), pb = at(b), pt = at(truth), pos = new Map([...truth, ...a, ...b]);
    return { y, n: men.length, a: mean(men.map(i => Math.abs(A(i) - T(i)))), b: mean(men.map(i => Math.abs(B(i) - T(i)))), moved: men.filter(i => Math.abs(A(i) - B(i)) > 1).length,
      // facts: how many places too high (+) the first 12 QBs and TEs and the first 30 RBs and WRs stood
      high: Object.fromEntries(POS.map(p => { const w = truth.filter(x => x[1] === p && !rook.has(x[0])).slice(0, p === 'QB' || p === 'TE' ? 12 : 30).map(x => x[0]); return [p, [pa, pb].map(m => mean(w.map(i => pt.get(i) - Math.min(m.get(i) ?? 250, 250))))]; })) };
  });
  const d = S.map(s => s.b - s.a), r = rng(121), q = Array.from({ length: 1e4 }, () => mean(d.map(() => d[Math.floor(r() * d.length)]))).sort((x, y) => x - y), lo = q[83], hi = q[9916], better = d.filter(x => x < 0).length;
  return { name, need, S, a: mean(S.map(s => s.a)), b: mean(S.map(s => s.b)), d: mean(d), lo, hi, better, pass: hi < 0 && better >= need };
}
/** The owner's kind of league: December's price against what each man then went for, and keep him or not. */
function league(form) {
  let miss = [], right = 0, calls = 0; const by = [];
  for (const y of Object.keys(D)) {
    const l = L[Number(y) + 1]; if (!l) throw new Error(`no auction for ${Number(y) + 1}`);
    const p = room(form(D[y]), l.slots, l.picks), kept = new Set(l.picks.filter(x => x[2]).map(x => x[0])), paid = new Map(l.picks.map(x => [x[0], x[1]])), rook = new Set(D[y].aug.filter(x => x[2]).map(x => x[0]));
    const men = l.adp.slice(0, TOP).map(x => x[0]).filter(i => !kept.has(i) && !rook.has(i)), m = mean(men.map(i => Math.abs(p(i) - (paid.get(i) || 0)))); miss.push(m); by.push([Number(y) + 1, m]);
    for (const [i, c] of l.had) if (!kept.has(i)) { calls++; right += (p(i) > c) === ((paid.get(i) || 0) > c); }
  }
  return { miss: mean(miss), right, calls, by };
}
const now1 = x => asIs(valued(x.dec.ros.list, x.dec.dyn.list), BLEND.now1), new1 = x => usualPlaces(valued(x.dec.ros.list, x.dec.dyn.list), BLEND.new1, x.usual);
const YS = Object.keys(D).map(Number), one = f => YS.map(y => f(y, D[y]));
const Q1 = (aug = x => x.aug) => question('1. next August, said in December', 6, one((y, x) => ({ y: y + 1, a: now1(x), b: new1(x), aug: aug(x) })));
const Q2 = () => question("2. next August, said in late January: 1's form against the experts' new draft list", 6, one((y, x) => ({ y: y + 1, a: usualPlaces(valued(x.dec.ros.list, x.jan.dyn.list), BLEND.new1, x.usual), b: x.jan.exp.list, aug: x.aug })));
const Q3 = () => question('3. the August after next, said in December', 5, one((y, x) => ({ y: y + 2, a: asIs(valued(x.dec.ros.list, x.dec.dyn.list), BLEND.now2), b: usualPlaces(valued(x.dec.ros.list, x.dec.dyn.list), BLEND.new2, x.usual), aug: x.aug2 })).filter(x => x.aug));

// J156 (OWN_PLAN.md): --own, or --guard JANUARY.json. Ours: question 2's first form
const ours = x => usualPlaces(valued(x.dec.ros.list, x.jan.dyn.list), BLEND.new1, x.usual), G = process.argv.indexOf('--guard');
if (G > 0 || process.argv.includes('--own')) { const O = await import('./own.mjs'), my = { D, YS, question, one, ours, mean, rng, TOP }; if (G > 0) O.guard(my, J(process.argv[G + 1])); else O.own(my, SELF); process.exit(); }

if (SELF) {
  const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) process.exitCode = 1; }, whole = f => x => f(x).map(m => [...m, false]);
  const w = Q1(whole(new1)), l = Q1(whole(now1)); ok(w.pass && w.b < 1e-9, 'summers drafted in the new order: it passes, no miss'); ok(!l.pass && l.a < 1e-9, "summers drafted in today's order: it fails");
  for (const [n, q] of [['1', Q1], ['2', Q2], ['3', Q3]]) ok(q().S.every(s => s.moved > 25), `question ${n}: the two forms are over $1 apart for more than 25 men every summer (${q().S.map(s => s.moved).join(' ')})`);
  ok(YS.length === 7 && YS.every(y => ['dec', 'jan'].every(k => Object.values(D[y][k]).every(t => t.list.length > 250 && t.lost <= 4))), 'seven winters, every list there and read');
  ok(YS.every(y => POS.every(p => D[y].usual[p].every((v, i, a) => !i || v > a[i - 1]))), 'the usual places climb'); ok(YS.every(y => D[y].dec.dyn.day <= `${y}-12-31` && D[y].jan.exp.day >= `${y + 1}-01-28`), 'no list from after its day');
  const T = room(D[2024].aug.map(x => [x[0], x[1]])), top = D[2024].aug.slice(0, 12).reduce((a, x) => a + T(x[0]), 0); ok(top > 500 && top < 900, `the 12 dearest of a summer cost $${Math.round(top)} of $2,400`);
  try { league(x => now1({ ...x, dec: { ros: { list: [] }, dyn: { list: [] } } })); ok(false, 'an empty list stops it'); } catch { ok(true, 'an empty list stops it'); }
} else {
  console.log(`J121: experts' lists of ${YS.length} winters (${YS[0]} to ${YS.at(-1)}) against the August draft places after them; top ${TOP} by any of the three, rookies left out; 12 teams, one QB, PPR, $200, nobody kept; miss in dollars a player`);
  for (const q of [Q1(), Q2(), Q3()]) {
    console.log(`\n${q.name}`); for (const s of q.S) console.log(`   ${s.y}  players ${s.n}  $${s.a.toFixed(2)} -> $${s.b.toFixed(2)}`);
    console.log(`   mean $${q.a.toFixed(2)} -> $${q.b.toFixed(2)}: ${q.d.toFixed(2)} [98.3% ${q.lo.toFixed(2)}, ${q.hi.toFixed(2)}], lower in ${q.better} of ${q.S.length} (needs ${q.need}): ${q.pass ? 'PASS' : 'FAIL'}`);
    console.log('   places too high (+), before -> after:', POS.map(p => `${p} ${[0, 1].map(k => mean(q.S.map(s => s.high[p][k])).toFixed(0)).join(' -> ')}`).join('  '));
  }
  const a = league(now1), b = league(new1); console.log(`\nThe league's auctions, December's price against what each man went for the next August (${a.by.length} summers): miss $${a.miss.toFixed(2)} -> $${b.miss.toFixed(2)} (lower in ${a.by.filter((x, i) => b.by[i][1] < x[1]).length}); keep him or not, right ${a.right} -> ${b.right} of ${a.calls}`);
  console.log(b.miss <= a.miss && b.right >= a.right ? "   the league doesn't go against question 1" : '   the league goes against question 1');
}
