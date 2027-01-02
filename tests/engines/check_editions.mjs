// The draft guide's weekly editions, offline: node tests/engines/check_editions.mjs
import fs from 'node:fs';
import { readEditions, nextDay, editionFor, why, changes, editionLog, onList, closeCalls, listsNow, withEdition, sinceEdition, boardNow, sentence, words, CLOSE, CLOSE_MAX, LEAST } from '../../assets/js/engines/editions.js';
import { rankBoard, draftLists, canList, QB_TE } from '../../assets/js/engines/preseason.js';
import { DEFAULT_SETTINGS } from '../../assets/js/engines/vorp.js';
globalThis.RTC_LATE_LIST = true;   // the late dart throws: off the site, still tested here (engines/preseason.js lateList)

let pass = 0; const fails = [];
const ok = (c, name, extra = '') => { if (c) pass++; else fails.push(`${name}${extra ? ` (${extra})` : ''}`); };
const read = p => JSON.parse(fs.readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8'));
const M = read('data/preseason_model.json'), B = read('data/preseason/2026.json'), C = M.curves['2026'], SET = { ...DEFAULT_SETTINGS, numTeams: 12 };
const FIELDS = ['id', 'name', 'pos', 'team', 'adp', 'adp_sf', 'call', 'beat', 'beat2', 'flop', 'start', 'inj', 'experts', 'price_place', 'reasons', 'moves'], SIG = M.signals;
// an edition file made from the real 2026 board; by() below says what moved a man and how far
const seen = {}, base = B.players.filter(p => p.adp <= 300).map(p => { seen[p.pos] = (seen[p.pos] || 0) + 1; return { ...p, inj: undefined, experts_place: seen[p.pos], price_place: seen[p.pos], reasons: [0], moves: null }; });
/** Which way the experts moved him since the edition before, as editions.py's way(): the places themselves stay in this test, the file has none. */
const way = (x, y) => (!x && !y ? null : !x ? 2 : !y ? -2 : Math.sign(x - y)), ways = (players, then) => { const m = new Map((then || []).map(p => [p.id, p])); return players.map(p => ({ ...p, experts: m.has(p.id) ? way(m.get(p.id).experts_place, p.experts_place) : null })); };
const file = (...eds) => ({ season: 2026, fields: FIELDS, words: ['big target share for his ADP ▲', 'new team ▲'], dates: ['2026-07-18', '2026-07-25', '2026-08-01'],
  editions: eds.map((players, i) => ({ no: i + 1, due: `2026-0${7 + (i > 1)}-${['18', '25', '01'][i]}`, built: 'x', experts: 'x', basis: { model: 'a', experts: true, routes: true }, last: false, p: ways(players, eds[i - 1]).map(p => FIELDS.map(f => p[f] ?? null)) })) });
const change = (id, f) => base.map(p => (p.id === id ? { ...p, ...(typeof f === 'function' ? f(p) : f) } : p));
const E = (...eds) => readEditions(file(...eds)).map(e => editionFor(e, C, SET));
/** What moved him, as an edition says it: points a week on his call, odds: the same three on his odds of starting. rest: a change none of the three explains. */
const by = (p, { experts = 0, team = 0, price = 0, rest = 0, odds = [0, 0, 0] }) => ({ call: p.call + experts + team + price + rest, moves: [experts, team, price, ...odds] });
const callTo = (p, call, more = {}) => ({ ...by(p, { experts: call - p.call }), ...more });      // the experts' doing

// ---------- reading, and the lists ----------
const R = readEditions(file(base)); const [a] = E(base);
ok(R[0].players.length === base.length && R[0].players[0].reasons[0] === 'big target share for his ADP ▲' && R[0].players.every(p => !('inj' in p)) && R[0].players.some(p => !('beat' in p)), 'read: reasons in words, no empty tag, no odds past the top 200');
ok(readEditions(null).length === 0 && readEditions({}).length === 0, 'no file: no editions');
const L = draftLists(rankBoard(B.players.map(p => ({ ...p, inj: undefined })), C, SET), 12);
ok([...a.lists].sort().join() === [...L].sort().join(), "an edition's lists are the board's own (the same draftLists)");
ok(nextDay(file(base), '2026-07-18') === '2026-07-25' && nextDay(file(base), '2026-07-25') === '2026-07-25' && nextDay(file(base), '2026-07-28') === '2026-07-25' && nextDay(file(base), '2026-07-29') === '2026-08-01' && nextDay(file(base, base, base), '2026-08-01') === null && nextDay(null, 'x') === null, 'the next edition\'s day');
for (const [k, l] of Object.entries(a.lines)) {
  const [list, g] = k.split(' '), s = list === 'avoid' ? -1 : 1, v = r => (list === 'dart' ? r.start : r.call), rd = r => Math.ceil(r.price / 12), pool = a.ranked.filter(r => canList(r) && (list === 'dart' ? r.pos === g && rd(r) > 10 : g === 'early' ? rd(r) <= 5 : rd(r) > 5 && rd(r) <= 10));
  const on = pool.filter(r => a.lists.get(r.id) === list).map(v), off = pool.filter(r => a.lists.get(r.id) !== list).map(v);
  ok(on.length && off.length && l.on === (s > 0 ? Math.min(...on) : Math.max(...on)) && l.off === (s > 0 ? Math.max(...off) : Math.min(...off)) && l.on * s >= l.off * s && l.cut === (l.on + l.off) / 2, `the line of ${k}`);
}
ok(Object.keys(a.lines).length === 8, 'eight lines: two lists in two groups, one late list in four');

// ---------- why ----------
const on = (list, g, last = true) => { const r = a.ranked.filter(r => a.lists.get(r.id) === list && (g === 'early' ? r.price <= 60 : g === 'mid' ? r.price > 60 && r.price <= 120 : r.pos === g)).sort((x, y) => (list === 'avoid' ? y.call - x.call : x.call - y.call)); return last ? r[0] : r[r.length - 1]; };
const off = (list, g) => a.ranked.filter(r => canList(r) && !a.lists.has(r.id) && (g === 'early' ? r.price <= 60 : r.price > 60 && r.price <= 120)).sort((x, y) => (list === 'avoid' ? x.call - y.call : y.call - x.call))[0];
const go = players => changes(a, E(base, players)[1]), of = (cs, id) => cs.find(c => c.id === id);
ok(go(base).length === 0, 'nothing moved: no change');
{ const t = on('target', 'early', false), cs = go(change(t.id, p => callTo(p, -0.1, { experts_place: p.experts_place + 9 }))), c = of(cs, t.id), j = cs.find(x => x.joined && x.list === 'target');
  ok(c && !c.joined && c.list === 'target' && c.why[0].k === 'experts' && words(c).why.startsWith('The experts moved him down.'), 'a Target the experts drop', JSON.stringify(c));
  ok(j && j.why[0].k === 'others' && j.why[0].by.join() === t.name && words(j).why === `${t.name} made room.` && words(j).head === 'Joined Targets', 'and the one who takes his place says whose it was', JSON.stringify(j)); }
{ const p0 = off('avoid', 'mid'), cs = go(change(p0.id, p => callTo(p, -2, { experts_place: p.experts_place + 5 }))), c = of(cs, p0.id), l = cs.find(x => !x.joined && x.list === 'avoid');
  ok(c?.joined && c.list === 'avoid' && c.why[0].k === 'experts' && l?.why[0].k === 'others' && words(l).why === `${p0.name} took his place.`, 'an Avoid: the same the other way round', JSON.stringify([c, l])); }
{ const t = a.ranked.find(r => a.lists.get(r.id) === 'target' && r.price > 85 && r.price <= 120), n = Math.round(t.price) - 14, cs = go(change(t.id, p => ({ ...by(p, { price: -.1 - p.call }), adp: n }))), c = of(cs, t.id);
  ok(c && c.why[0].k === 'price' && words(c).why.startsWith(`His ADP rose from pick ${Math.round(t.price)} to ${n}.`) && c.why.length === 1, 'his price ran away: the price, and no word of the experts, whose place for him is the same', JSON.stringify(c)); }
{ const t = on('target', 'early', false), cs = go(change(t.id, { adp: 90 })), c = of(cs, t.id);
  ok(!c || c.why[0].k === 'rounds', 'other rounds'); const d = on('dart', 'WR'), cs2 = go(change(d.id, { adp: 100 })), e = of(cs2, d.id);
  ok(e && !e.joined && e.why[0].k === 'rounds' && e.why[0].to === 'mid' && words(e).why.includes('into rounds 6 to 10') && words(e).head === 'Left late-round list', 'a late man whose price climbs out of the late rounds', JSON.stringify(e)); }
{ const d = on('dart', 'WR', false), c = of(go(change(d.id, { adp: 230, beat: null, beat2: null, flop: null, start: null, call: 0 })), d.id); ok(c && c.why.length === 1 && words(c).why === `His ADP fell from pick ${Math.round(d.price)} to 230. Our calls cover the top 200.`, 'a late man who falls out of the top 200', JSON.stringify(c));
  const v = off('avoid', 'mid'), b = E(change(v.id, { adp: 230, beat: null, beat2: null, call: 0 }), change(v.id, p => callTo(p, -3))), e = of(changes(b[0], b[1]), v.id); ok(e?.joined && words(e).why === `His ADP rose from pick 230 to ${Math.round(v.price)}. Our calls cover the top 200.`, 'and one who comes into it', JSON.stringify(e)); }
{ const t = on('target', 'mid'), c = of(go(change(t.id, { inj: 'PUP' })), t.id); ok(c && !c.joined && c.why.length === 1 && words(c).why === 'He is on the PUP list: hurt, and not practicing yet.', 'a tag takes him off', JSON.stringify(c));
  const b = E(change(t.id, { inj: 'PUP' }), base), d = of(changes(b[0], b[1]), t.id); ok(d?.joined && d.why[0].k === 'back' && words(d).why === 'He is off the PUP list.', 'and off the tag he is back', JSON.stringify(d)); }
{ const t = on('avoid', 'mid'), c = of(go(base.filter(p => p.id !== t.id)), t.id); ok(c && !c.joined && c.why[0].k === 'gone' && words(c).why === 'He is no longer in the first 300 picks.' && c.name === t.name && c.price === t.price, 'nobody drafts him any more');
  const b = E(base.filter(p => p.id !== t.id), base), d = of(changes(b[0], b[1]), t.id); ok(d?.joined && d.why[0].k === 'new' && d.was === null, 'new to the board'); }
{ const t = on('target', 'early', false), c = of(go(change(t.id, p => ({ ...by(p, { team: -.1 - p.call }), team: 'NYJ' }))), t.id); ok(c && c.why[0].k === 'team' && words(c).why.startsWith(`He went from ${t.team} to NYJ.`), 'a trade', JSON.stringify(c));
  ok(sentence({ k: 'team', from: 'FA', to: 'KC' }, { pos: 'WR' }) === 'He signed with KC.' && sentence({ k: 'team', from: 'KC', to: 'FA' }, { pos: 'WR' }) === 'KC let him go.', 'signed and released'); }
{ const f = file(base, change(on('target', 'mid').id, p => callTo(p, -1))); f.editions[1].basis = { model: 'b', experts: true, routes: true }; const [x, y] = readEditions(f).map(e => editionFor(e, C, SET)); ok(changes(x, y).every(c => c.why[0].k === 'basis' && words(c).why.startsWith('The model was fit again')), 'a new fit is named before anything about the player'); }
{ // the line moved, not him: ten men climb over the last Target; his own call went down a hair, far less than the line rose
  const t = on('target', 'mid'), up = a.ranked.filter(r => canList(r) && r.price > 60 && r.price <= 120 && !a.lists.has(r.id)).slice(0, 3).map(r => r.id), cs = go(base.map(p => (up.includes(p.id) ? { ...p, ...callTo(p, 3), experts_place: 1 } : p.id === t.id ? { ...p, ...callTo(p, p.call - .001), experts_place: p.experts_place + 1 } : p))), c = of(cs, t.id);
  ok(c && c.why[0].k === 'others' && c.why[0].by.length === 3 && / and .* came in\.$/.test(words(c).why), 'passed by three others: says who', JSON.stringify(c)); }
{ // two swaps the same week, one early and one in the middle rounds: each names its own
  const e = on('target', 'early', false), m = on('target', 'mid', false), cs = go(base.map(p => (p.id === e.id || p.id === m.id ? { ...p, ...callTo(p, -.05), experts_place: p.experts_place + 9 } : p))), j = cs.filter(c => c.joined && c.list === 'target');
  ok(j.length === 2 && j[0].why[0].by.join() === e.name && j[1].why[0].by.join() === m.name, 'the one who made room is from the same rounds', JSON.stringify(j)); }
const ks = c => c?.why.map(x => x.k).join();
{ // both his price and the experts moved: whichever moved the call more comes first, and a man who is named says who else helped
  const t = a.ranked.find(r => a.lists.get(r.id) === 'target' && r.price > 85 && r.price <= 120), two = (x, y) => ks(of(go(change(t.id, p => ({ adp: p.adp - 10, experts_place: p.experts_place + 2, ...by(p, { experts: -x, price: -y }) }))), t.id));
  ok(two(.2, .9) === 'price,experts' && two(.9, .2) === 'experts,price', 'the bigger reason first', two(.2, .9) + ' ' + two(.9, .2)); }
// what moved him the other way is never the reason
{ const t = on('target', 'mid'), three = a.ranked.filter(r => canList(r) && r.price > 60 && r.price <= 120 && !a.lists.has(r.id)).slice(0, 3), c = of(go(base.map(p => (p.id === t.id ? { ...p, team: 'NYJ', ...by(p, { team: .05 }) } : three.some(r => r.id === p.id) ? { ...p, ...by(p, { rest: 4 }) } : p))), t.id);
  ok(c && !c.joined && ks(c) === 'others' && c.why[0].by.length === 3, 'traded, which made him better, and passed by three: the three, not the trade', JSON.stringify(c)); }
{ const q = off('target', 'mid'), l = a.lines['target mid'], up = l.on - q.call + .3, one = o => of(go(change(q.id, o)), q.id), call = v => (v < 0 ? '−' : '+') + Math.abs(v).toFixed(1), went = `our call on him went from ${call(q.call)} to ${call(q.call + up)}`;
  let c = one(p => ({ adp: p.adp + 3, experts_place: p.experts_place + 1, ...by(p, { experts: -.1, price: up + .1 }) })); ok(c?.joined && ks(c) === 'price' && words(c).why === `His ADP fell from pick ${Math.round(q.price)} to ${Math.round(q.price + 3)}.`, 'the experts moved him down a place, his price fell more: the price, not the experts', JSON.stringify(c));
  c = one(p => ({ adp: p.adp - 2, ...by(p, { price: -.1, rest: up + .1 }) })); ok(c?.joined && ks(c) === 'own' && words(c).why === went[0].toUpperCase() + went.slice(1) + '.', 'his price rose and hurt him, his call rose for another reason: his call, not the price', words(c).why);
  c = one(p => ({ adp: p.adp - 2, ...by(p, { price: up }) })); ok(ks(c) === 'price' && words(c).why === `His ADP rose from pick ${Math.round(q.price)} to ${Math.round(q.price - 2)}, and ${went}.`, 'a price that climbs and still helps: said with his call, since nobody would expect it', words(c).why);
  c = one(p => ({ experts_place: p.experts_place + 2, ...by(p, { experts: up }) })); ok(ks(c) === 'experts' && words(c).why.endsWith(`, and ${went}.`), 'the same for the experts', words(c).why);
  c = one(p => ({ adp: p.adp + .4, price_place: p.price_place + 2, ...by(p, { price: up }) })); ok(ks(c) === 'place' && words(c).why === `His ADP fell from pick ${q.price.toFixed(Math.round(q.price) === Math.round(q.price + .4) ? 1 : 0)} to ${(q.price + .4).toFixed(Math.round(q.price) === Math.round(q.price + .4) ? 1 : 0)} (${q.pos}${q.price_place} to ${q.pos}${q.price_place + 2}), and ${went}.`, 'a price that hardly moved while others passed: both, with his call', words(c).why);
  c = one(p => ({ price_place: p.price_place + 2, ...by(p, { price: up }) })); ok(words(c).why === `By ADP he went from ${q.pos}${q.price_place} to ${q.pos}${q.price_place + 2}, and ${went}.`, 'a price that stood still while others passed: his place', words(c).why); ok(sentence({ k: 'place', from: 4, to: 3, was: 90, now: 90, oneQb: true, num: { from: .1, to: .3 } }, { pos: 'QB' }) === 'By ADP in one-quarterback drafts he went from QB4 to QB3, and our call on him went from +0.1 to +0.3.', 'in superflex: whose place it is');
  c = one(p => ({ adp: p.adp + .4, experts_place: null, price_place: null, ...by(p, { experts: up * .8, price: up * .2 }) })); ok(ks(c) === 'experts,price' && !/null|undefined/.test(words(c).why) && words(c).why.startsWith('The experts no longer rank him. His ADP fell from pick '), 'dropped by the experts the week his price slipped: no place that is not there', words(c).why);
  c = one(p => ({ adp: p.adp + 8, team: 'NYJ', experts_place: p.experts_place - 3, ...by(p, { experts: up / 6, team: up / 3, price: up / 2 }) })); ok(ks(c) === 'price,team,experts' && words(c).why.split('. ').length === 2, 'three reasons: the biggest first, two of them said', JSON.stringify(c));
  c = x => ks(one(p => ({ adp: p.adp + 5, experts_place: p.experts_place - 3, ...by(p, { experts: 1, price: x }) }))); ok(c(.09) === 'experts' && c(.11) === 'experts,price' && LEAST[1] === .1, 'a second reason did at least a tenth of the first', c(.09) + ' ' + c(.11));
  c = one(p => ({ adp: p.adp + 5, ...by(p, { price: .00005, rest: up }) })); ok(ks(c) === 'own', 'and a price that did nothing is no reason at all', JSON.stringify(c));
  c = one(p => ({ team: null, ...by(p, { team: up }) })); ok(words(c).why === `${q.team} let him go.`, 'let go');
  const [u, v] = [change(q.id, { experts_place: null, price_place: null }), change(q.id, p => ({ ...by(p, { experts: up }) }))].map(ps => ps), [x, y] = E(u, v); ok(words(of(changes(x, y), q.id)).why === 'The experts rank him now.' && sentence({ k: 'experts', way: -2 }, { pos: 'WR' }) === 'The experts no longer rank him.', 'ranked now, or no longer');
  const three = E(base, base, change(q.id, p => ({ adp: p.adp + 3, ...by(p, { price: up }) }))); ok(ks(of(changes(three[0], three[2]), q.id)) === 'own' && ks(of(changes(three[1], three[2]), q.id)) === 'price', 'what moved him is measured from the edition before: against an older one, only his number is said'); }
{ // the late list goes by the odds of starting, not by the call
  const l = a.lines['dart WR'], q = a.ranked.filter(r => canList(r) && r.pos === 'WR' && r.price > 130 && !a.lists.has(r.id))[0], up = l.on + .05, gain = up - q.start, one = o => of(go(change(q.id, o)), q.id);
  let c = one(p => ({ adp: p.adp - 6, start: up, ...by(p, { price: -.2, odds: [0, 0, gain] }) })); ok(c?.joined && c.list === 'dart' && ks(c) === 'price' && words(c).why === `His ADP rose from pick ${Math.round(q.price)} to ${Math.round(q.price - 6)}.`, 'a late man: his price rose, his call fell, his odds rose', JSON.stringify(c));
  c = one(p => ({ start: up, ...by(p, { rest: -.2 }) })); ok(c?.joined && words(c).why === `His odds of starting went from ${(q.start * 100).toFixed(0)}% to ${(up * 100).toFixed(0)}%.`, 'odds up and nothing to name: the odds', c && words(c).why);
  c = one(p => ({ adp: p.adp + 6, start: up, experts_place: p.experts_place - 4, ...by(p, { experts: .3, price: .4, odds: [gain + .02, 0, -.02] }) })); ok(ks(c) === 'experts', 'a price that fell helped his call and hurt his odds: no reason to join the late list');
  c = one(p => ({ adp: p.adp + 6, start: up, ...by(p, { price: .4, odds: [0, 0, gain] }) })); ok(ks(c) === 'price' && words(c).why.endsWith(`, and his odds of starting went from ${(q.start * 100).toFixed(0)}% to ${(up * 100).toFixed(0)}%.`), 'a price that fell and still raised his odds: said with them', words(c).why);
  const two = x => ks(one(p => ({ adp: p.adp - 6, start: up, experts_place: p.experts_place - 4, ...by(p, { experts: 1 - x, price: x, odds: [gain * x, 0, gain * (1 - x)] }) }))); ok(two(.6) === 'experts,price' && two(.4) === 'price,experts', 'a late man: the first is what moved his odds most, whatever his call says', two(.6) + ' ' + two(.4));
  c = one(p => ({ start: q.start - .02, ...by(p, { rest: 2 }) })); ok(!c, 'a better call with worse odds: not on it');
  const d = on('dart', 'WR'), x = of(go(change(d.id, p => ({ start: .01, ...by(p, { rest: 1 }) }))), d.id); ok(x && !x.joined && x.why[0].k === 'own' && x.why[0].num.odds, 'off it by his odds though his call rose', JSON.stringify(x)); }
{ // other rounds: the price is said once, in the right direction, with where it took him
  const t = a.ranked.find(r => a.lists.get(r.id) === 'target' && r.price > 61 && r.price < 90), c = of(go(change(t.id, p => ({ adp: 45, ...by(p, { price: -9 }) }))), t.id), late = a.ranked.find(r => a.lists.get(r.id) === 'avoid' && r.price > 100 && r.price <= 120), e = of(go(change(late.id, p => ({ adp: 140, ...by(p, { price: .4, odds: [0, 0, -.1] }) }))), late.id);
  ok(words(c).why.startsWith(`His ADP rose from pick ${Math.round(t.price)} to 45, into rounds 1 to 5,`) && !c.why.some(x => x.k === 'price'), 'up into the early rounds', words(c).why); ok(words(e).why.startsWith(`His ADP fell from pick ${Math.round(late.price)} to 140, into the late rounds,`) && !e.why.some(x => x.k === 'price'), 'down into the late ones', words(e).why); }
{ const t = on('avoid', 'mid', false), c = of(go(change(t.id, p => ({ ...by(p, { experts: 9 }), experts_place: Math.max(1, p.experts_place - 5) }))), t.id); ok(c?.joined && c.other === 'avoid' && words(c).head === 'Went from Avoids to Targets', 'from one list to the other is one change', JSON.stringify(c)); }
{ // two quarterbacks: rounds go by the superflex price, calls stop by the one-quarterback one, and the sentence says which
  const SF = { ...SET, starterSlots: [...SET.starterSlots, { count: 1, eligible: ['QB', 'RB', 'WR', 'TE'] }] }, sf = ps => ps.map(p => ({ ...p, adp_sf: p.pos === 'QB' ? p.adp * .75 : p.adp * 1.1 })), pair_ = (x, y) => { const [u, v] = readEditions(file(sf(x), sf(y))).map(e => editionFor(e, C, SF)); return { u, cs: changes(u, v) }; };
  const { u } = pair_(base, base), q = u.ranked.find(r => u.lists.get(r.id) === 'dart' && r.pos === 'QB'), c = of(pair_(base, change(q.id, { adp: 204, beat: null, beat2: null, call: 0, start: null })).cs, q.id);
  ok(q.price < q.adp && c && words(c).why === `His ADP in one-quarterback drafts fell from pick ${Math.round(q.adp)} to 204. Our calls cover the top 200.`, 'superflex: past the top 200 by the one-quarterback price', c && words(c).why);
  const t = u.ranked.find(r => u.lists.get(r.id) === 'target' && r.price > 85 && r.price <= 110), e = of(pair_(base, change(t.id, p => ({ adp: p.adp - 3, ...by(p, { price: -4 }) }))).cs, t.id); ok(words(e).why === `His ADP in one-quarterback drafts rose from pick ${Math.round(t.adp)} to ${Math.round(t.adp - 3)}.`, 'and a call moved by his price: that price', words(e).why); }
ok(['IR', 'PUP', 'Sus', 'NA', 'DNR'].every(t => !sentence({ k: 'out', tag: t }, {}).includes(`(${t})`) && !sentence({ k: 'back', tag: t }, {}).includes(`(${t})`)) && sentence({ k: 'out', tag: 'XX' }, {}) === 'He is out (XX).', "every tag the build keeps is in words, and a new one isn't lost");
ok(sentence({ k: 'own', num: { from: .31, to: .34 } }, {}) === 'Our call on him went from +0.31 to +0.34.' && sentence({ k: 'own', num: { from: -.04, to: .06 } }, {}) === 'Our call on him went from +0.0 to +0.1.' && sentence({ k: 'own', num: { from: .3, to: .3000001 } }, {}) === 'Our call on him moved a hair.' && sentence({ k: 'price', from: 60, to: 59 }, {}) === 'His ADP rose from pick 60 to 59.', 'two numbers never read the same');

// ---------- random summers: prices, places, teams, tags and new names all move. The site's own fit works the calls out (its weights by round and
// all, on made-up last seasons), and every reason is held against what that one thing does alone, worked out here, not read from the file ----------
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, nrm = () => rnd() + rnd() + rnd() + rnd() - 2; let nChanges = 0, bad = 0, silent = 0, wrong = []; const kinds = {}, FIT = M.models['2026'], ODDS = M.odds['2026'];
/** preseason.py's predict() and odds(), for a man whose other signals (sig, in standard deviations from normal at pick 80) are made up. */
const model = p => {
  const up = c => Math.min(1, Math.max(0, (p.adp - (c - 15)) / 30)), e = up(60), l = up(120), R = [1 - e, e - l, l], L = Math.log(Math.max(1, p.adp)); let call = 0;
  for (const [s, [i, b, sd]] of Object.entries(FIT.trend[p.pos])) { const v = s === 'expert' ? (p.experts_place ? Math.log(p.price_place / p.experts_place) : null) : s === 'moved' ? (p.team ? +(p.team !== p.was) : null) : i + b * Math.log(80) + sd * p.sig[s]; if (v !== null) call += Math.max(-3, Math.min(3, (v - (i + b * L)) / sd)) * R.reduce((t, r, k) => t + r * FIT.w[p.pos][s][k], 0); }
  const la = Math.log(Math.max(1, p.adp) / 60), x = [la, call, ...QB_TE.map(q => +(p.pos === q)), ...QB_TE.map(q => la * (p.pos === q))]; return { call, start: 1 / (1 + Math.exp(-ODDS.start.reduce((t, c, k) => t + c * x[k], 0))) }; };
const ALONE = { experts: ['experts_place'], team: ['team'], price: ['adp', 'price_place'] };
/** What each thing did alone between two weeks, to his call or his odds: the check's own, and what the file is given. */
const alone = (x, y, k, what) => { const both = x.experts_place && y.experts_place, f = both ? ALONE[k] : k === 'experts' ? ['experts_place', 'price_place'] : k === 'price' ? ['adp'] : ALONE[k]; return model({ ...x, ...Object.fromEntries(f.map(f => [f, y[f]])) })[what] - model(x)[what]; };
const week = (ps, sf) => { for (const pos of QB_TE) { let i = 0; ps.filter(p => p.pos === pos).sort((x, y) => x.adp - y.adp).forEach(p => { p.price_place = p.experts_place ? ++i : null; }); } return ps.filter(p => p.adp <= 300 && !p.away).map(p => ({ ...p, adp_sf: sf[p.pos] * p.adp, ...(p.adp <= 200 ? { ...model(p), beat: .5, flop: .2 } : { call: 0, beat: null, beat2: null, flop: null, start: null }) })); };
const since = (then, ps) => { const m = new Map(then.map(p => [p.id, p])); return ps.map(p => { const x = m.get(p.id); return { ...p, moves: x && x.beat && p.beat ? ['call', 'start'].flatMap(w => Object.keys(ALONE).map(k => alone(x, p, k, w))) : null }; }); };
const SETS = [SET, { ...SET, numTeams: 10 }, { ...SET, numTeams: 14 }, { ...SET, starterSlots: [...SET.starterSlots, { count: 1, eligible: ['QB', 'RB', 'WR', 'TE'] }] }], TEAMS = ['KC', 'NYJ', 'DAL', null], GOOD = { target: 1, avoid: -1, dart: 1 };
for (let k = 0; k < 12; k++) {
  let now = base.map(p => ({ ...p, was: rnd() < .8 ? p.team : 'KC', sig: Object.fromEntries(SIG.map(s => [s, nrm()])) })); const eds = [], sf = { QB: .5, RB: 1.15, WR: 1.15, TE: 1.2 }; eds.push(week(now, sf));
  for (let w = 0; w < 4; w++) { now = now.map(p => { const t = rnd() < .03; return { ...p, adp: Math.max(1, Math.round(10 * p.adp * (1 + nrm() * .09)) / 10), experts_place: rnd() < .02 ? null : Math.max(1, (p.experts_place || p.last) + Math.round(nrm() * 2)), last: p.experts_place || p.last, team: t ? TEAMS[Math.floor(rnd() * 4)] : p.team, inj: rnd() < .03 ? (p.inj ? undefined : 'IR') : p.inj, away: rnd() < .03 }; }); eds.push(since(eds[w], week(now, sf))); }
  for (const set of SETS) {
    const read = readEditions(file(...eds)), all = read.map(e => editionFor(e, C, set)), log = editionLog(read, C, set), N = set.numTeams, rd = x => (Math.ceil(x / N) <= 5 ? 'early' : Math.ceil(x / N) <= 10 ? 'mid' : 'late'); if (log.map(l => l.no).join() !== '5,4,3,2,1' || !log[4].first || log[4].changes.length) bad++;
    let lists = new Map(all[0].lists);
    for (const l of [...log].reverse()) { const A = all[l.no - 2], Z = all[l.no - 1];
      for (const c of l.changes) { nChanges++; if (c.joined) lists.set(c.id, c.list); else lists.delete(c.id); const t = words(c); if (!t.why || /undefined|null|NaN|Infinity/.test(t.why + t.head)) silent++;
        const x = A.by.get(c.id), y = Z.by.get(c.id), d = GOOD[c.list] * (c.joined ? 1 : -1), what = c.list === 'dart' ? 'start' : 'call', num = r => r[what], both = x && y && x.beat && y.beat;
        const g = c.list + ' ' + (c.list === 'dart' ? c.pos : y && rd(y.price)), own = both ? (num(y) - num(x)) * d : 0, line = A.lines[g] && Z.lines[g] ? (A.lines[g].cut - Z.lines[g].cut) * d : 0, same = both && rd(x.price) === rd(y.price);
        const X = eds[l.no - 2].find(p => p.id === c.id), Y = eds[l.no - 1].find(p => p.id === c.id), did = both ? Object.fromEntries(Object.keys(ALONE).map(k => [k, alone(X, Y, k, what) * d])) : {}, top = Object.keys(did).filter(k => did[k] > LEAST[0] && !(k === 'price' && !same)).sort((u, v) => did[v] - did[u]);
        const true_ = { gone: () => !y, new: () => x === undefined && y, out: () => y.inj && !x?.inj, back: () => x.inj && !y.inj, past: () => x.adp <= 200 && y.adp > 200, into: () => x.adp > 200 && y.adp <= 200, rounds: () => both && !same,
          experts: () => did.experts > 0 && X.experts_place !== Y.experts_place && c.why.find(r => r.k === 'experts').way === way(X.experts_place, Y.experts_place), team: () => did.team > 0 && x.team !== y.team, price: () => did.price > 0 && x.adp !== y.adp && same, place: () => did.price > 0 && x.price_place !== y.price_place && same && Math.abs(x.adp - y.adp) < 1,
          own: () => own > 0 && (own >= line || !same) && !top.length && c.why.length === 1, others: () => c.why.length === 1 && same && (own <= 0 || own < line) };
        for (const r of c.why) { kinds[r.k] = (kinds[r.k] || 0) + 1; if (!true_[r.k]()) wrong.push(`${r.k}: ${JSON.stringify(c)}`); }
        const said = c.why.map(r => (r.k === 'place' ? 'price' : r.k)).filter(k => ALONE[k]); const want = top.filter(k => did[k] >= did[top[0]] * .1); if ((said.length || top.length && own > 0 && (own >= line || !same) && !['out', 'back', 'past', 'into'].includes(c.why[0].k)) && said.join() !== want.join()) wrong.push(`${said} said, ${top} true: ${JSON.stringify(c)}`);      // all of them, the biggest first
        for (const r of c.why) { const good = { experts: r.way > 0, price: c.list === 'dart' ? r.to < r.from : r.to > r.from, place: null }[r.k]; if (r.k === 'experts' && Math.abs(r.way) === 2) { if (r.num) wrong.push('a number with a man newly ranked'); kinds.ranked = (kinds.ranked || 0) + 1; } else if (good === null ? !r.num : good !== undefined && (good === d > 0) === !!r.num) wrong.push(`a surprise not said, or said for nothing: ${JSON.stringify(c)}`); if (r.num) kinds.num = (kinds.num || 0) + 1; } } }
    if ([...lists].sort().join() !== [...all[4].lists].sort().join()) bad++;
    for (const [id, list] of all[4].lists) { const o = onList(all, id), hist = all.map(e => e.lists.get(id) || null); if (o.list !== list || hist.slice(5 - o.weeks).some(v => v !== list) || (o.weeks < 5 && hist[4 - o.weeks] === list) || o.since !== all[5 - o.weeks].ed.due) bad++; }
    const wide = closeCalls(all[4], 99, .2); if (['target', 'avoid'].some(l => ['on', 'off'].some(s => wide[l][s].some(r => r.short > .2)))) bad++;
    const cc = closeCalls(all[4]); for (const list of ['target', 'avoid']) for (const side of ['on', 'off']) { const x = cc[list][side]; if (x.length > CLOSE_MAX || x.some((r, i) => r.short > CLOSE || (all[4].lists.get(r.id) === list) !== (side === 'on') || r.inj || (i && r.short < x[i - 1].short))) bad++; }
  }
}
ok(nChanges > 1500 && bad === 0, 'first lists plus every change in the log are the last lists, in four kinds of league', `${nChanges} changes, ${bad} bad`);
ok(silent === 0, 'every change has a reason in words', String(silent)); ok(wrong.length === 0, 'every reason given pushed him that way, and the first of them most', `${wrong.length}: ${wrong[0]}`);
ok(['gone', 'new', 'out', 'back', 'past', 'into', 'rounds', 'experts', 'team', 'price', 'place', 'num', 'ranked', 'others'].every(k => kinds[k] > 5), 'and every kind of reason turned up', JSON.stringify(kinds));
ok(onList([{ lists: new Map([['1', 'target']]), ed: { due: 'a' } }, { lists: new Map(), ed: { due: 'b' } }, { lists: new Map([['1', 'target']]), ed: { due: 'c' } }], '1').times === 2 && onList([a], 'nobody') === null, 'back on a list: the second time');

// ---------- between editions ----------
const today = B.players.map(p => ({ ...p, call: 9, beat: .99, beat2: .98, flop: .01, start: .99, reasons: ['today'], inj: undefined })), ed = readEditions(file(base))[0];
{ const w = withEdition([...today, { id: 'new', name: 'New Man', pos: 'RB', team: 'KC', adp: 40, call: 3, beat: .9 }], ed), x = w.find(p => p.id === base[0].id), n = w.find(p => p.id === 'new');
  ok(x.call === base[0].call && x.beat === base[0].beat && x.beat2 === base[0].beat2 && x.beat2 > 0 && x.start === base[0].start && x.flop === base[0].flop && x.reasons[0] !== 'today' && w.filter(p => p.adp > 200 && p.adp <= 300).every(p => !('beat' in p) && !('beat2' in p)), "this morning's prices with the edition's calls");
  ok(n.fresh && n.call === 0 && !('beat' in n) && !canList(n), 'a man the edition did not know has no call and is on no list'); }
{ const t = on('target', 'early'), u = on('avoid', 'mid'), v = a.ranked.find(r => !a.lists.has(r.id) && r.price > 30 && r.price < 40), z = a.ranked.find(r => !a.lists.has(r.id) && r.price > 40 && r.price < 50), same = sinceEdition(today, a, SET);
  ok(Object.values(same).every(x => x.length === 0), 'nothing happened: nothing said', JSON.stringify(same).slice(0, 200));
  const s = sinceEdition([...today.filter(p => p.id !== z.id).map(p => (p.id === t.id ? { ...p, inj: 'IR' } : p.id === u.id ? { ...p, adp: p.adp * .7 } : p.id === v.id ? { ...p, team: 'NYJ', adp: p.adp + 2 } : p)), { id: 'new', name: 'New Man', pos: 'RB', team: 'KC', adp: 40 }], a, SET);
  ok(s.out.map(r => r.id + r.list).join() === t.id + 'target' && s.moved.map(r => r.id).join() === u.id && s.moved[0].from === u.price && s.team.map(r => r.fromTeam).join() === (v.team || 'FA') && s.gone.map(r => r.id).join() === z.id && s.fresh.map(r => r.id).join() === 'new', 'out, moved, new team, gone, new', JSON.stringify(s).slice(0, 400));
  const hurt = E(change(t.id, { inj: 'IR' }))[0], again = sinceEdition(today.map(p => (p.id === t.id ? { ...p, inj: 'IR' } : p.id === u.id ? { ...p, adp: p.adp * 1.4 } : p)), hurt, SET);
  ok(again.out.length === 0 && again.moved.map(r => r.id).join() === u.id, 'a tag the edition knew is not news; a price that fell far is', JSON.stringify(again).slice(0, 300));
  const early = a.ranked.find(r => r.price < 4 && r.price > 1.5); ok(sinceEdition(today.map(p => (p.id === early.id ? { ...p, adp: p.adp + 2 } : p)), a, SET).moved.length === 0, 'two picks at the top of the draft are no jump'); }
{ // the lists stand still: whatever the prices do, only a tag or leaving the board takes a man off, and nobody joins
  const [t, u, v] = ['target', 'avoid', 'dart'].map(l => a.ranked.find(r => a.lists.get(r.id) === l)), wild = today.map(p => ({ ...p, adp: Math.max(1, 260 - p.adp) })), same = listsNow(a, wild);
  ok([...same.lists].join() === [...a.lists].join() && same.off.length === 0, 'every price upside down: the same lists');
  const now = listsNow(a, wild.filter(p => p.id !== v.id).map(p => (p.id === t.id ? { ...p, inj: 'IR' } : p))); ok(now.lists.size === a.lists.size - 2 && !now.lists.has(t.id) && !now.lists.has(v.id) && now.lists.get(u.id) === 'avoid' && now.off.map(o => `${o.id} ${o.list} ${o.why} ${o.tag}`).sort().join() === [`${t.id} target out IR`, `${v.id} dart gone null`].sort().join(), 'one tagged out, one nobody drafts: off, and it says why', JSON.stringify(now.off)); }
ok(QB_TE.length === 4 && why.length === 6, 'the shapes this test leans on');
// ---------- boardNow: what both tabs show this morning ----------
{ const board = { kind: 'upcoming', players: base }, none = boardNow(board, null, C, SET), plain = rankBoard(base, C, SET), same = (x, y) => [...x].sort().join() === [...y].sort().join();
  ok(none.e === null && none.since === null && none.eds.length === 0 && same(none.lists, draftLists(plain, 12)) && none.ranked.map(r => r.id).join() === plain.map(r => r.id).join(), "boardNow: no edition yet: the morning's own board");
  // an edition where one man was a target; this morning he is out, another man's price halved, and the model would call a third one differently
  const t = on('target', 'early'), m = on('target', 'mid'), d = on('avoid', 'early'), ed = file(base), today = { kind: 'upcoming', players: base.map(p => (p.id === t.id ? { ...p, inj: 'IR' } : p.id === m.id ? { ...p, adp: p.adp / 2 } : p.id === d.id ? { ...p, call: 9, beat: .9 } : p)) }, now = boardNow(today, ed, C, SET), was = E(base)[0].lists;
  ok(!now.lists.has(t.id) && now.lists.size === was.size - 1 && [...now.lists].every(([id, l]) => was.get(id) === l), "boardNow: the edition's lists, less the man who is out since", `${now.lists.size} of ${was.size}`);
  ok(now.off.length === 1 && now.off[0].id === t.id && now.since.out[0]?.id === t.id && now.since.moved.some(r => r.id === m.id), 'boardNow: and what has happened since');
  const r = now.ranked.find(q => q.id === d.id), q = now.ranked.find(x => x.id === m.id); ok(r.call === base.find(p => p.id === d.id).call && q.price === m.price / 2 && now.lists.get(m.id) === 'target', "boardNow: today's prices with the edition's calls");
  ok(boardNow({ ...today, kind: 'lookback' }, ed, C, SET).e === null, 'boardNow: a look-back has its own board, whatever file is there'); }

console.log(`${pass} passed, ${fails.length} failed`); for (const f of fails) console.log('FAIL:', f); process.exit(fails.length ? 1 : 0);
