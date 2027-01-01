// J156, OWN_PLAN.md: our order of late January averaged with the experts' list, so the list itself needn't be saved. grade.mjs runs it with --own or --guard JANUARY.json.
/** Two orders ([[id, pos], ...], best first) averaged: by the mean of a man's two places; off one of them he stands below it, in the order of the other. */
export function averaged(a, b) {
  const at = l => new Map(l.map(([id], i) => [id, i + 1])), A = at(a), B = at(b), pos = new Map([...b, ...a]);
  return [...pos.keys()].map(id => { const x = A.get(id) ?? a.length + B.get(id), y = B.get(id) ?? b.length + A.get(id); return { id, s: (x + y) / 2, x }; }).sort((p, q) => p.s - q.s || p.x - q.x).map(m => [m.id, pos.get(m.id)]);
}
/** Rank correlation among a's top n who are on b too (next_season.py alike). */
export function alike(a, b, n = 100) {
  const at = new Map(b.map((x, i) => [x, i])), men = a.slice(0, n).filter(x => at.has(x)), m = men.length; if (m < n / 2) return 0;
  const r = new Map([...men].sort((x, y) => at.get(x) - at.get(y)).map((x, i) => [x, i])); return 1 - 6 * men.reduce((t, x, i) => t + (i - r.get(x)) ** 2, 0) / (m * (m * m - 1));
}
/** grade.mjs's own functions come in: {D, YS, question, one, ours, mean, rng, TOP}. */
export function own({ YS, question, one, ours, mean, rng, TOP }, self) {
  const look = (A, B) => { const q = question('', 6, one((y, x) => ({ y: y + 1, a: A(x), b: B(x), aug: x.aug }))), d = q.S.map(s => s.b - s.a), r = rng(156), z = Array.from({ length: 1e4 }, () => mean(d.map(() => d[Math.floor(r() * d.length)]))).sort((x, y) => x - y); return { ...q, lo: z[250], hi: z[9749], pass: z[9749] < 0 && q.better >= 6 }; };
  const list = x => x.jan.exp.list, both = x => averaged(ours(x), list(x)), draft = x => x.aug.map(m => [m[0], m[1]]);
  if (self) {
    const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) process.exitCode = 1; }, L3 = [['a', 'QB'], ['b', 'RB'], ['c', 'WR']];
    ok(JSON.stringify(averaged(L3, [['c', 'WR'], ['a', 'QB'], ['d', 'TE']]).map(x => x[0])) === '["a","c","b","d"]', 'two orders averaged by hand: a (1, 2), c (3, 1), b (2, below the list), d (below ours, 3)');
    ok(JSON.stringify(averaged(L3, L3)) === JSON.stringify(L3), 'an order averaged with itself is itself'); ok(alike(['a', 'b', 'c'], ['a', 'b', 'c'], 3) === 1 && alike(['a', 'b', 'c'], ['c', 'b', 'a'], 3) === -1, 'how alike two lists are: 1 the same, -1 turned round');
    const won = look(ours, draft), lost = look(draft, ours); ok(won.pass && won.b < 1e-9 && !lost.pass, 'an order that is the draft itself passes; the other way round it fails');
    const u = look(ours, both), v = look(list, both); ok([...u.S, ...v.S].every(s => s.moved > 10), `the average is over $1 off ours, and off the list, for more than 10 men every summer (${u.S.map(s => s.moved).join(' ')} | ${v.S.map(s => s.moved).join(' ')})`); return;
  }
  const say = (n, q) => { console.log(`\n${n}`); for (const s of q.S) console.log(`   ${s.y}  players ${s.n}  $${s.a.toFixed(2)} -> $${s.b.toFixed(2)}`); console.log(`   mean $${q.a.toFixed(2)} -> $${q.b.toFixed(2)}: ${q.d.toFixed(2)} [95% ${q.lo.toFixed(2)}, ${q.hi.toFixed(2)}], lower in ${q.better} of ${q.S.length}`); };
  console.log(`J156: ${YS.length} winters (${YS[0]} to ${YS.at(-1)}), the August after each; top ${TOP} by any of the three, rookies left out; 12 teams, one QB, PPR, $200; miss in dollars a player`);
  const q = look(ours, both); say("our own order of late January -> averaged with the experts' new list", q); console.log(`   ${q.pass ? 'PASS' : 'FAIL'} (needs the range below 0 and 6 of 7)`); say("a reading, decides nothing: the experts' list alone -> the average", look(list, both));
}
/** How alike each winter's draft lists are to our own order: a reading, with no summer's result in it. */
export function guard({ D, YS, ours }, G) {
  const old = [], fresh = []; console.log("each winter's draft lists against our own order of that winter (rank correlation, the list's top 100)");
  for (const y of YS.filter(y => G[y])) { const mine = ours(D[y]).map(x => x[0]), c = G[y].map(l => ({ ...l, r: alike(l.ids, mine) })); for (const l of c) (l.old ? old : fresh).push(l.r); console.log(`   ${y + 1}  last summer's ${c.filter(l => l.old).map(l => l.r.toFixed(2)).join(' ')} | new ${c.filter(l => !l.old).map(l => l.r.toFixed(2)).join(' ')}`); }
  const say = a => `${Math.min(...a).toFixed(3)} to ${Math.max(...a).toFixed(3)} (${a.length})`; console.log(`   last summer's: ${say(old)}; new: ${say(fresh)}`);
}
