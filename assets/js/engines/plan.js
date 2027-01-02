// The draft guide's My picks and its one-page sheet: facts by round for one spot in a snake draft (no DOM).
// Nothing here is a new call. The chance he's there is availability.js's race, targets and avoids are preseason.js's lists, and what waiting costs is waitCost.
// It isn't a script to follow: of the eleven set plans played out over 15 seasons (data/preseason_model.json, plans), none was clearly better than taking the best man left.
import { race, waitCost } from './availability.js?v=ca69738f';
import { pickNoAt } from './draft.js?v=d7b332d7';
import { QB_TE, DART_FROM_ROUND } from './preseason.js?v=99d3a025';

/** All hand-set, no source: what gets a line. They move no call and no number. */
export const PLAN = {
  there: 0.5,     // "should be there": at least this chance to last to your pick
  waits: 0.7,     // this chance or better at your next pick: he can wait, so he isn't in the list
  slips: 0.1,     // a target with less than `there` but at least this: take him if he slips
  turn: 3,        // your next pick is this close: nobody has to wait, so the list is simply the best there
  rows: 5, perPos: 2,   // names in a round, and at one position (a target is never left off for his position)
  least: 3,       // fewer than this left once those who can wait are out: the best of them come back in
  few: 3,         // names in each of the three short lines
};
/** Names on the printed sheet by position in a 12-team league (scaled to the league): about one draft's worth. Hand-set. */
export const SHEET = { QB: 18, RB: 54, WR: 60, TE: 18 };

/** ranked: preseason.js rankBoard's rows (best first), less anybody kept; lists: draftLists' Map id -> target / avoid / dart. Whose picks: spot (1 to numTeams) for `rounds` rounds, or
 *  cells, a league's own ([{round, no}], traded picks and all). used: overall numbers of picks that keepers take: nobody is drafted there.
 *  Returns one entry a pick: {round, no, next (null at the last one), late, turn, there: [{r, now, then}], slip, wait, leave, hurt: the same, more: how many other targets worth this pick should be there,
 *  over: {slip, leave, hurt}: how many more each of those lines would name, cost: waitCost's rows}. hurt = out for Week 1 when the season started (r.out: only the boards of past seasons know it), so never advice, but named.
 *  now = the chance he lasts to your pick; then = to your next one, if you pass on him. r.inj is his injury tag: the page shows it beside his name. */
export function myPicks(ranked, lists, { spot, numTeams, rounds, order = 'snake', reversalRound = 0, cells = null, used = new Set(), set = PLAN }) {
  if (!cells && !(Number.isInteger(spot) && spot >= 1 && spot <= numTeams)) return [];   // "5" or 2.5 would count wrong picks
  const picks = (cells || Array.from({ length: rounds }, (_, i) => ({ round: i + 1, no: pickNoAt(i + 1, spot, numTeams, { order, reversalRound }) }))).filter(c => !used.has(c.no)).sort((a, b) => a.no - b.no);
  // everybody with a price can be drafted, a man known to be out too; the lists leave him off
  const pool = ranked.filter(r => Number.isFinite(r.price)), R0 = race(pool.map(r => ({ id: r.id, price: r.price, gone: false })), 0);
  const taken = [...used].sort((a, b) => a - b), before = no => no - 1 - taken.filter(u => u < no).length, mine = new Set(picks.map(c => before(c.no)));   // men drafted before a pick: a keeper's pick drafts nobody
  // picks in a row (12 and 13): nobody else picks in between, so the second has the first one's chances. Any other pick of yours counts like a pick: that man would mostly have gone by then
  const odds = { at: no => { const n = before(no); let run = 0; while (mine.has(n - run - 1)) run++; return R0(n - run); } }, is = (q, l) => lists.get(q.r.id) === l;
  return picks.map(({ round, no }, i) => {
    const next = picks[i + 1]?.no ?? null, late = round >= DART_FROM_ROUND, turn = next !== null && before(next) - before(no) <= set.turn;
    const A = odds.at(no), B = next === null ? null : odds.at(next), every = pool.map(r => ({ r, now: A.get(r.id) || 0, then: B && (B.get(r.id) || 0) })), all = every.filter(q => !q.r.out);
    // from the round the late list starts in, nobody has beaten draft order (lab J89): draft price decides. Before that, our own order.
    all.sort((a, b) => (late ? a.r.price - b.r.price : a.r.rank - b.r.rank) || a.r.rank - b.r.rank);
    const waits = q => next !== null && !turn && q.then >= set.waits, n = {}, there = [];
    const fill = (size, ok) => { for (const q of all) if (there.length < size && !there.includes(q) && ok(q) && ((n[q.r.pos] || 0) < set.perPos || is(q, 'target'))) { n[q.r.pos] = (n[q.r.pos] || 0) + 1; there.push(q); } };
    const fits = q => q.now >= set.there && !is(q, 'avoid') && (late || q.r.adjAdp <= no + numTeams);   // nobody more than a round before our own price
    fill(set.rows, q => fits(q) && (late || !waits(q))); fill(set.least, fits);
    const over = {}, few = (f, k) => { const a = (k === 'hurt' ? every : all).filter(f); if (k) over[k] = Math.max(0, a.length - set.few); return a.slice(0, set.few); }, wait = few(q => is(q, 'target') && fits(q) && waits(q) && !there.includes(q));
    return { round, no, next, late, turn, there, slip: few(q => is(q, 'target') && q.now >= set.slips && q.now < set.there, 'slip'), wait, more: all.filter(q => is(q, 'target') && fits(q) && !there.includes(q) && !wait.includes(q)).length,
      leave: few(q => is(q, 'avoid') && q.now >= set.there && !waits(q) && q.r.price <= no + numTeams, 'leave'),
      hurt: few(q => q.r.out && q.now >= set.there && !waits(q) && q.r.price <= no + numTeams, 'hurt'), over, cost: late || turn || next === null ? [] : waitCost(pool.filter(r => !r.out), odds, no, next) };
  });
}

/** The sheet: {QB: [{r, n, list, line}], ...} in our order; line = a new tier starts above him. tiers: Map id -> tier number.
 *  A man who was out for Week 1 (r.out) is on it too: somebody will still draft him, and the page prints "out" beside his name. */
export function sheet(ranked, lists, tiers, numTeams, sizes = SHEET) {
  return Object.fromEntries(QB_TE.map(pos => {
    const mine = ranked.filter(r => r.pos === pos).slice(0, Math.round(sizes[pos] * numTeams / 12));
    return [pos, mine.map((r, i) => ({ r, n: i + 1, list: lists.get(r.id) || '', line: i > 0 && tiers.get(r.id) !== tiers.get(mine[i - 1].id) }))];
  }));
}
