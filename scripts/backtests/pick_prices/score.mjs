// J119, PLAN.md. node score.mjs RETURNS.json [self]   (values: data/values_redraft.json as it stands)
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { pickCurve, VALUE_BLEND } from '../../../assets/js/engines/keeper.js'; import { evaluateTrade, ADJ, FAIR_BANDS } from '../../../assets/js/engines/trade.js';
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '../../..'), N = 12, T = 15, TOP = 144, SPOTS = 148, LEVEL = 97.5, DRAWS = 4000, SUMMERS = Array.from({ length: 14 }, (_, i) => String(2012 + i));
const L = [], say = (t = '') => { console.log(t); L.push(t); }, mean = a => a.reduce((x, y) => x + y, 0) / a.length;
const rng = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const R = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')); for (const y of [...SUMMERS, '2026']) if (R[y]?.length !== SPOTS) { console.log(`stopped: no returns for ${y}`); process.exit(2); }
/** the page's curve over values, best first: spot i (1-based) -> value, nobody kept */
const curveOf = vals => pickCurve({ N, T, universe: vals.map((v, i) => ({ pid: String(i), vy1: v })), teamSlot: {}, owned: {} }, new Set(), new Map(), new Map()).val;
const V = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/values_redraft.json'), 'utf8')), F = '1qb-ppr1', red = new Map(V.formats[F].filter(r => r[1] > 0).map(r => [String(r[0]), r[1]])), dyn = new Map(V.dynasty[F].filter(r => r[1] > 0).map(r => [String(r[0]), r[1]]));
const ids = [...new Set([...red.keys(), ...dyn.keys()])], blend = (r, d) => ids.map(i => { const a = red.get(i) ?? dyn.get(i), b = dyn.get(i) ?? red.get(i); return r * a + d * b; }).sort((x, y) => y - x);
const CALC = { 'a. redraft values (a renewed league)': curveOf(blend(1, 0)), 'b. the in-season blend': curveOf(blend(VALUE_BLEND.y1.r, VALUE_BLEND.y1.d)) };
/** what the calc says of a swap of spots: evaluateTrade itself, a pick's price being its spot's on this curve (one round a spot) */
const gap = (cv, A, B) => { const ctx = { table: { rows: [{ value: cv[1] }], byId: new Map() }, settings: { numTeams: N }, discount: 0, keeper: true, strength: ADJ.defaultStrength, plan: { curve: { roundAvg: cv }, ctx: {} } }, it = s => s.map(r => ({ kind: 'pick', round: r })); return evaluateTrade(it(A), it(B), ctx).gap; };
const swaps = []; for (let a = 1; a <= TOP; a += 1) for (let b = a + 1; b <= TOP; b += 3) for (let c = b + 1; c <= TOP; c += 3) { swaps.push([[a], [b, c]]); for (let d = c + 1; d <= TOP; d += 9) swaps.push([[a, d], [b, c]]); }
const got = (r, s) => s.reduce((x, i) => x + r[i - 1], 0), fair = cv => { const f = swaps.filter(([A, B]) => Math.abs(gap(cv, A, B)) <= FAIR_BANDS.even); return f; };
/** a summer's average over the swaps called fair, each round of the earliest spot (1 to EARLY) counting the same */
const EARLY = 8, off = (f, y) => { const s = Array(EARLY).fill(0), n = Array(EARLY).fill(0); for (const [A, B] of f) { const k = Math.ceil(A[0] / N) - 1; if (k < EARLY) { s[k] += got(R[y], A) - got(R[y], B); n[k]++; } } const l = s.map((x, k) => (n[k] ? x / n[k] : null)).filter(x => x != null); if (l.length < 4) throw new Error('fair swaps in under 4 rounds'); return mean(l); };
function boot(v) { const r = rng(119), m = []; for (let k = 0; k < 4000; k++) { let s = 0; for (let i = 0; i < v.length; i++) s += v[Math.floor(r() * v.length)]; m.push(s / v.length); } m.sort((a, b) => a - b); const q = (100 - LEVEL) / 200; return [m[Math.floor(q * m.length)], m[Math.floor((1 - q) * m.length)]]; }
/** a falling curve through the average return of these summers, the page's average of 5, on the calc's scale */
function fromResults(ys, cv, src = R) {
  const a = Array.from({ length: SPOTS }, (_, i) => mean(ys.map(y => src[y][i]))), blocks = []; for (const x of a) { blocks.push([x, 1]); while (blocks.length > 1 && blocks.at(-2)[0] < blocks.at(-1)[0]) { const [q, n] = blocks.pop(), [p, m] = blocks.pop(); blocks.push([(p * m + q * n) / (m + n), m + n]); } }
  const e = blocks.flatMap(([x, n]) => Array(n).fill(x)), c = curveOf([...e, ...Array(N * T + 2 - e.length).fill(e.at(-1))]), tot = v => v.slice(1, TOP + 1).reduce((x, y) => x + y, 0), k = tot(cv) / tot(c); return c.map(x => x * k);
}
const f2 = x => `${x >= 0 ? '+' : ''}${x.toFixed(2)}`, pc = x => `${(100 * x).toFixed(1)}%`;
const drawn = (() => { const r = rng(119), o = []; for (let i = 0; i < DRAWS; i++) o.push(swaps[Math.floor(r() * swaps.length)]); return o; })();
const right = (cv, s, y) => { const g = gap(cv, ...s), d = got(R[y], s[0]) - got(R[y], s[1]); return d === 0 ? .5 : (g > 0) === (d > 0) ? 1 : 0; };

function selfTest() {
  const flat = fromResults(SUMMERS, CALC['b. the in-season blend']), bent = p => { const f = fair(flat.map(x => x ** p)); return mean(SUMMERS.map(y => off(f, y))); }, b = bent(1.4), up = bent(1 / 1.4);
  const own = fair(flat), o = mean(SUMMERS.map(y => off(own, y))); if (!(b < o - .2 && up > o + .2)) throw new Error(`a calc too steep or too flat isn't found: ${b}, ${up} against ${o}`); if (!(Math.abs(o) < .25)) throw new Error(`the returns' own curve looks biased: ${o}`);
  if (!own.every(([A, B]) => Math.abs(gap(flat, A, B)) <= .05) || !own.some(s => s[0].length === 1) || !own.some(s => s[0].length === 2)) throw new Error('fair swaps'); if (!flat.every((x, i) => i < 2 || x <= flat[i - 1] + 1e-9)) throw new Error('the curve rises');
  console.log(`self-test: a calc too steep (power 1.4) is off by ${f2(b)}, one too flat (1/1.4) by ${f2(up)}, the results' own curve by ${f2(o)}; ${own.length} fair swaps of ${swaps.length}, both kinds`);
}
selfTest(); if (process.argv[3] === 'self') process.exit(0);
say(`# J119: what a draft spot returned against what the calc says; ${new Date().toISOString().slice(0, 16)}Z; summers 2012-2025 (14), 12 teams, one QB, PPR; values of ${V.updated.slice(0, 10)}`);
const rd = (v, r) => mean(v.slice((r - 1) * N, r * N)); say('\n## A. A round\'s worth against a 1st\'s'); say('round | returned (range over summers) | ' + Object.keys(CALC).join(' | '));
for (let r = 1; r <= 12; r++) { const s = SUMMERS.map(y => rd(R[y], r)), one = mean(SUMMERS.map(y => rd(R[y], 1))), b = boot(s); say(`${r} | ${pc(mean(s) / one)} (${pc(b[0] / one)} to ${pc(b[1] / one)}), ${mean(s).toFixed(2)} points a week | ` + Object.values(CALC).map(c => pc(rd(c.slice(1), r) / rd(c.slice(1), 1))).join(' | ')); }
say('\n## B. The swaps the calc calls fair, and a curve from results');
for (const [name, cv] of Object.entries(CALC)) {
  const f = fair(cv), kinds = [1, 2].map(n => f.filter(s => s[0].length === n)), v = SUMMERS.map(y => off(f, y)), b = boot(v), ks = kinds.map(k => mean(SUMMERS.map(y => off(k, y))));
  const mine = SUMMERS.map(y => { const c = fromResults(SUMMERS.filter(x => x !== y), cv), q = fair(c); return [off(q, y), mean(drawn.map(s => (Math.abs(gap(cv, ...s)) > .05 && Math.abs(gap(cv, ...s)) <= .5) || (Math.abs(gap(c, ...s)) > .05 && Math.abs(gap(c, ...s)) <= .5) ? [right(c, s, y) - right(cv, s, y)] : []).flat()), mean(drawn.map(s => right(cv, s, y)))]; });
  const m0 = mine.map(x => x[0]), mb = boot(m0), d = mine.map(x => x[1]), db = boot(d), all = fromResults(SUMMERS, cv), veto = mean(drawn.map(s => right(all, s, '2026') - right(cv, s, '2026'))), changed = drawn.filter(s => (gap(all, ...s) > 0) !== (gap(cv, ...s) > 0)).length; if (!changed) throw new Error('the curve changes no call');
  const ok = Math.abs(mean(m0)) < Math.abs(mean(v)) / 2 && mb[0] <= 0 && mb[1] >= 0 && db[0] > 0 && veto >= 0;
  say(`${name}: ${f.length} fair swaps. The earliest spot's side got back ${f2(mean(v))} points a week more than the other [${LEVEL}% ${f2(b[0])}, ${f2(b[1])}], above zero in ${v.filter(x => x > 0).length} of 14; one for two ${f2(ks[0])}, two for two ${f2(ks[1])}`);
  say(`   the curve from results (fit on the other summers): ${f2(mean(m0))} [${f2(mb[0])}, ${f2(mb[1])}]; its favorite returned more ${f2(100 * mean(d))} in 100 more often than the calc's [${f2(100 * db[0])}, ${f2(100 * db[1])}] (the calc's: ${pc(mean(mine.map(x => x[2])))}); ${changed} of ${DRAWS} calls change; 2026 ${f2(100 * veto)} -> ${ok ? 'PASSES' : 'does not pass'}`);
}
fs.mkdirSync(path.join(HERE, 'out'), { recursive: true }); fs.writeFileSync(path.join(HERE, 'out/run.txt'), L.join('\n') + '\n');
