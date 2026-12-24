// Will he still be there? The chance each player lasts to a later pick of a snake draft (no DOM). Method, tests and
// numbers: scripts/backtests/draft_avail (PLAN.md, RESULTS.md); the dynasty site's Draft Board uses the same race for rookies.
//
// A race: every player has an arrival time, log T = log(ADP + a) + s x a random draw, and whoever arrives first is picked
// first. After c picks, t0 is where c arrivals are expected; m more picks take it to t1, where m are expected among the players
// left. His odds = S(t1) / S(t0). So it reacts to who's gone, and the same board always gives the same odds (nothing is drawn).
// Tried and left out: slowing a position down when the teams picking in between already have their quarterback, tight end, kicker or
// defense. It made the odds worse in both development seasons (RESULTS.md, test 2).

/** Fitted on real snake drafts, 2023-2026 (RESULTS.md). extra: names behind the list, so late picks can go to them. */
export const RACE = { shape: 'L', a: 10.06, s: 0.0914, extra: 30 };
/** "Slid": the odds before the first pick gave him this chance or less to last this long (judgement). */
export const SLID = 0.25;

function erfc(x) {   // Numerical Recipes' erfcc: good to 1.2e-7
  const z = Math.abs(x), t = 1 / (1 + 0.5 * z);
  const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
  return x >= 0 ? r : 2 - r;
}
export const SURVIVE = { G: z => Math.exp(-Math.exp(z)), N: z => 0.5 * erfc(z * Math.SQRT1_2), L: z => 1 / (1 + Math.exp(z)) };

/** players: [{id, price (ADP), gone}] - everyone who could be drafted; kept players left out. made: picks made so far (keepers not
 *  counted). Returns at(m): Map id -> chance he's still there after m more picks (players already gone aren't in it). */
export function race(players, made, par = RACE) {
  const F = SURVIVE[par.shape], top = players.reduce((t, p) => Math.max(t, p.price), 0), off = Math.max(0, made - players.filter(p => p.gone).length);
  const all = players.map(p => ({ id: p.id, l: Math.log(p.price + par.a), on: !p.gone }));
  for (let j = 0; j < par.extra; j++) all.push({ id: null, l: Math.log(top + 1 + j + par.a), on: j >= off });
  const solve = (f, target, lo, hi) => { for (let i = 0; i < 40; i++) { const u = (lo + hi) / 2; if (f(u) < target) lo = u; else hi = u; } return (lo + hi) / 2; };
  const t0 = made > 0 ? solve(u => all.reduce((t, p) => t + 1 - F((u - p.l) / par.s), 0), made, -8, 14) : null;
  const left = all.filter(p => p.on), memo = new Map(); for (const p of left) p.S0 = t0 === null ? 1 : Math.max(1e-12, F((t0 - p.l) / par.s));
  return m => {
    if (memo.has(m)) return memo.get(m);
    const out = new Map(); memo.set(m, out);
    if (m <= 0) { for (const p of left) if (p.id) out.set(p.id, 1); return out; }
    const f = u => p => F((u - p.l) / par.s) / p.S0, t1 = solve(u => { const g = f(u); return left.reduce((t, p) => t + 1 - g(p), 0); }, Math.min(m, left.length - 0.5), t0 ?? -8, 16), g = f(t1);
    for (const p of left) if (p.id) out.set(p.id, Math.min(1, g(p)));
    return out;
  };
}

/** The odds for a draft board. rows: the list ({id, price}); grid: engines/draft.js boardGrid (cells with pick / planned / pickNo); kept: ids of kept
 *  players. Returns {open: the open cells in pick order, now: the pick that's up, done, made, at(pickNo), start(pickNo)}: at = the chance he's there
 *  when that pick comes up, given who's gone; start = the same, as it stood before the first pick. A finished draft is read as it stood
 *  before its first pick. Keepers aren't drafted, so neither they nor the picks they use count. */
export function boardOdds(rows, grid, { kept = new Set(), par = RACE } = {}) {
  const cells = grid.flat().sort((a, b) => a.pickNo - b.pickNo), real = cells.filter(c => c.pick && !c.keeper), open0 = cells.filter(c => !c.pick && !c.planned);
  const done = !open0.length && real.length > 0, live = cells.filter(c => !c.keeper && !c.planned), open = done ? live : open0;
  const gone = new Set(real.map(c => c.pick.playerId)), pool = rows.filter(r => !kept.has(r.id)), list = z => pool.map(r => ({ id: r.id, price: r.price, gone: !z && gone.has(r.id) }));
  const R0 = race(list(true), 0, par), R = done || !real.length ? R0 : race(list(false), real.length, par), before = (a, no) => a.filter(c => c.pickNo < no).length;
  return { open, now: done ? null : open[0]?.pickNo ?? null, done, made: real.length, at: no => R(before(open, no)), start: no => R0(before(live, no)) };
}

/** What waiting costs: for each position, the best one likely left at one pick and at a later one, by `worth` (points a week from the
 *  price curves). ev = the expected worth of the best one left; name = the likeliest to be the best left. */
export function waitCost(rows, odds, noA, noB, worth = 'ppw', positions = ['QB', 'RB', 'WR', 'TE']) {
  const A = odds.at(noA), B = odds.at(noB);
  return positions.map(pos => {
    const list = rows.filter(r => r.pos === pos && A.has(r.id) && Number.isFinite(r[worth])).sort((a, b) => b[worth] - a[worth]);
    const best = P => { let none = 1, ev = 0, top = null, tp = 0; for (const r of list) { const p = P.get(r.id) || 0, q = none * p; ev += q * r[worth]; if (q > tp) { tp = q; top = r; } none *= 1 - p; if (none < 1e-4) break; } return { ev, top }; };
    const a = best(A), b = best(B); return a.top && b.top ? { pos, from: a.top, to: b.top, lost: a.ev - b.ev } : null;
  }).filter(Boolean);
}
