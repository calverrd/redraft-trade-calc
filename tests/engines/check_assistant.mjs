// The draft assistant's logic: node tests/engines/check_assistant.mjs
import { openStarts, withHand, withSold, saleProblem, byName, assist, auctionAssist, LISTED, SHOWN } from '../../assets/js/engines/assistant.js';
import { boardGrid } from '../../assets/js/engines/draft.js';
import { boardOdds, waitCost } from '../../assets/js/engines/availability.js';
let pass = 0; const fails = [], ok = (c, n, x = '') => { if (c) pass++; else fails.push(`${n}${x ? ` (${x})` : ''}`); }, same = (a, b, n) => ok(JSON.stringify(a) === JSON.stringify(b), n, JSON.stringify(a));
const one = (slot, count, ...e) => ({ slot, count, eligible: e.length ? e : [slot] });
const SLOTS = [one('QB', 1), one('RB', 2), one('WR', 2), one('TE', 1), one('FLEX', 1, 'RB', 'WR', 'TE'), one('K', 1)], left = p => openStarts(p, SLOTS).map(s => `${s.slot}${s.count}`).join(' ');
same(left([]), 'QB1 RB2 WR2 TE1 FLEX1 K1', 'an empty team needs every spot, in the league\'s order');
same(left(['RB', 'RB', 'RB']), 'QB1 WR2 TE1 K1', 'the third back takes the flex');
same(left(['QB', 'QB', 'RB']), 'RB1 WR2 TE1 FLEX1 K1', 'a second quarterback fills nothing');
same(openStarts(['QB', 'QB'], [one('SF', 1, 'QB', 'RB', 'WR', 'TE'), one('QB', 1)]), [], 'superflex: the second quarterback fills it, whatever the order of the spots');
same(openStarts(['', undefined], [one('QB', 1)]).length, 1, 'a player without a position fills nothing');

// by hand: the league's own pick wins on the number and on the player
const P = (pickNo, playerId) => ({ pickNo, playerId, teamId: '1' });
let h = withHand([P(1, 'a')], [P(2, 'b')]); ok(h.picks.length === 2 && h.picks[1].hand && h.hand.length === 1, 'a pick marked by hand joins the others');
h = withHand([P(1, 'a'), P(2, 'c')], [P(2, 'b')]); ok(h.picks.length === 2 && !h.hand.length, 'the league says somebody else went there: the mark goes, and he is back');
h = withHand([P(1, 'a'), P(2, 'c'), P(3, 'b')], [P(2, 'b')]); ok(h.picks.length === 3 && !h.hand.length, 'the league has him at another pick: no player twice');
h = withHand([], [P(1, 'a'), P(1, 'b'), P(2, 'a')]); ok(h.picks.length === 1, 'two marks on one pick or one player: the first counts'); same(withHand([P(1, 'a')], null).picks.length, 1, 'no marks at all');

// twelve teams, sixty players by ADP
const pos = ['RB', 'WR', 'QB', 'TE'], rows = Array.from({ length: 120 }, (_, i) => ({ id: `p${i + 1}`, pos: pos[[0, 1, 0, 1, 1, 0, 1, 0, 2, 3][i % 10]], price: i + 1, ppw: 20 - 3 * Math.log(i + 1) }));
const at = made => { const g = boardGrid({ rounds: 10, numTeams: 12, slotToTeam: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, String(i + 1)])), picks: made.map((id, i) => P(i + 1, id)) }).grid, O = boardOdds(rows, g); return { O, mine: O.open.filter(c => c.teamId === '5').map(c => c.pickNo) }; };
{
  const { O, mine } = at(['p1', 'p2', 'p4', 'p3']), A = assist({ rows, odds: O, mine, open: openStarts([], SLOTS) });
  ok(A.at === 5 && A.then === 20, 'on the clock at 5, next at 20 (snake)'); ok(A.best.id === 'p5', 'the best left is the first by ADP', A.best.id);
  ok(A.tiles.every(t => t.men.length <= SHOWN && t.men.every((m, i, a) => m.row.pos === t.pos && (!i || a[i - 1].row.price < m.row.price))), 'each tile: its own position, in ADP order');
  ok(!A.tiles.some(t => t.men.some(m => ['p1', 'p2', 'p3', 'p4'].includes(m.row.id))), 'nobody who is gone'); ok(A.tiles.every(t => t.men.every(m => m.here === 1 && m.back >= 0 && m.back < 1)), 'up now: everybody left is there, and his chance to come back is a chance');
  const W = waitCost(rows, O, 5, 20); ok(W.length === 4 && W.every(w => Math.abs(A.tiles.find(t => t.pos === w.pos).lost - w.lost) < 1e-12), 'what waiting costs is the odds engine\'s own number');
  ok(A.tiles.map(t => t.state + t.count).join() === 'need1,need2,need2,need1' && !A.late, 'an empty team needs all four');
}
{
  const { O, mine } = at(['p1', 'p2']), A = assist({ rows, odds: O, mine, open: openStarts(['RB', 'RB', 'QB'], SLOTS) });
  ok(A.at === 5 && A.tiles.every(t => t.men.every(m => m.here >= LISTED)) && A.tiles.some(t => t.men.some(m => m.here < 1)), 'two picks away: nobody under the line, and the chance to be there shows'); ok(A.tiles.map(t => t.state).join() === 'set,flex,need,need', 'quarterback set, back only for the flex', A.tiles.map(t => t.state).join());
  ok(JSON.stringify(assist({ rows: rows.map(r => ({ ...r, beat2: Math.random(), spots: 9 })), odds: O, mine, open: [] }).tiles.map(t => t.men.map(m => m.row.id))) === JSON.stringify(A.tiles.map(t => t.men.map(m => m.row.id))), 'our calls change no order');
}
{ // twelfth of twelve, before the draft: the name on top is the likeliest best left, not the first who might be
  const g = boardGrid({ rounds: 10, numTeams: 12, slotToTeam: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, String(i + 1)])), picks: [] }).grid, O = boardOdds(rows, g, { me: '12' }), A = assist({ rows, odds: O, mine: [12, 13, 36], open: openStarts([], SLOTS) }), M = O.at(12), first = rows.find(r => M.get(r.id) >= LISTED);
  const q = rows.map((r, i) => M.get(r.id) * rows.slice(0, i).reduce((a, x) => a * (1 - M.get(x.id)), 1)), top = rows[q.indexOf(Math.max(...q))]; ok(A.best.id === top.id && A.best.id !== first.id && A.sure === M.get(top.id) && A.sure > 1.5 * M.get(first.id), 'the likeliest best left, with his chance', JSON.stringify([A.best.id, A.sure, first.id, M.get(first.id)]));
  ok(A.tiles.every(t => t.lost < 1e-9 && t.men.every(m => Math.abs(m.here - m.back) < 1e-9)), 'two picks in a row: waiting costs nothing');
}
{
  const { O } = at([]), A = assist({ rows, odds: O, mine: [116], open: openStarts(['RB'], SLOTS) }); ok(A.then === null && A.late && A.tiles.every(t => t.lost === null && t.men.every(m => m.back === null)), 'the last pick: nothing to wait for, and it has to fill a spot');
  ok(assist({ rows, odds: O, mine: [], open: [] }) === null, 'no picks left: nothing to show');
  ok(assist({ rows: rows.map(r => ({ ...r, ppw: undefined })), odds: O, mine: [5, 20], open: [] }).tiles.every(t => t.lost === null && t.men.length), 'no price curves (market order): the names without a cost of waiting');
}
{ // an auction's sales marked by hand: no number to go by, so only the player decides
  const S = (id, teamId = '1', amount = 5) => ({ pickNo: null, playerId: id, teamId, amount }), feed = [{ ...P(1, 'a'), teamId: '2', amount: 30 }, { ...P(2, 'c'), teamId: '1', amount: 9 }];
  let w = withSold(feed, [S('b'), S('d')]); ok(w.picks.length === 4 && w.hand.length === 2 && w.hand.every(p => p.hand), 'sales marked by hand all join, though none has a number');
  w = withSold(feed, [S('a', '1', 55), S('b')]); same([w.hand.map(p => p.playerId).join(), w.picks.filter(p => p.playerId === 'a').map(p => `${p.teamId} ${p.amount}`).join()], ['b', '2 30'], 'the league has him with another team and price: its sale stands, the mark goes');
  w = withSold(feed, [S('b'), S('b', '2', 7)]); ok(w.hand.length === 1 && w.hand[0].amount === 5, 'one player marked twice: once'); same(withSold(feed, null).hand.length, 0, 'no sales marked');
  const teams = [{ teamId: '1', name: 'One', openSpots: 3, maxBid: 40 }, { teamId: '2', name: 'Two', openSpots: 0, maxBid: 0 }], say = o => saleProblem({ playerId: 'b', teamId: '1', amount: '12', teams, taken: new Set(['a']), minBid: 1, ...o });
  same([say({}), say({ amount: '40' }), say({ amount: 1 })], ['', '', ''], 'a sale that can stand, up to the most the team can pay and down to the minimum');
  const bad = [say({ playerId: null }), say({ playerId: 'a' }), say({ teamId: '' }), say({ teamId: '2' }), say({ amount: '' }), say({ amount: '0' }), say({ amount: '3.5' }), say({ amount: 'x' }), say({ amount: '41' }), say({ amount: '4', minBid: 5 })];
  ok(bad.every(Boolean) && new Set(bad).size === 7, 'no player, a sold one, no team, a full team, no price, a price nobody can pay: each says why', JSON.stringify(bad));
}
{ // a player the league names by an id we don't know
  const M = (id, name, pos, nflTeam) => ({ id, name, pos, nflTeam }), who = byName([M('1', 'Joshua Palmer', 'WR', 'BUF'), M('2', "D'Andre Smith Jr.", 'RB', 'DET'), M('3', 'Mike Brown', 'WR', 'CHI'), M('4', 'Mike Brown', 'WR', 'LV'), M('5', 'Tre Jones', 'RB', 'NYG'), M('6', 'Ty Jones', 'RB', 'NYG'), M('7', 'Solo', 'WR', 'CHI')]);
  same([who(M('x', 'Dandre Smith', 'RB', '')), who(M('x', 'Josh Palmer', 'WR', 'BUF')), who(M('x', 'Solo', 'WR', 'LV'))], ['2', '1', '7'], 'the same name, or a short first name on the same team');
  same([who(M('x', 'Josh Palmer', 'WR', 'LAC')), who(M('x', 'Josh Palmer', 'TE', 'BUF')), who(M('x', 'Mike Brown', 'WR', 'CHI')), who(M('x', 'Troy Jones', 'RB', 'NYG')), who(M('x', 'Sam', 'WR', 'CHI')), who(undefined)], [null, null, null, null, null, null], 'another team or position, two who fit, or nobody: no guess');
}
{ // an auction: the three who go for the most at each position, what you can't pay, who can outbid you
  const men = [['a', 'RB', 50.4], ['b', 'RB', 61], ['c', 'RB', 12], ['d', 'RB', 8], ['e', 'RB', 3], ['f', 'WR', 40], ['g', 'QB', 0], ['i', 'K', 1]], $ = new Map(men.map(m => [m[0], m[2]])), rows = men.map(([id, pos]) => ({ id, pos }));
  const A = auctionAssist({ rows, price: id => $.get(id), open: openStarts(['WR', 'WR'], SLOTS), max: 55, rivals: [55, 56, 90, 10] }), rb = A.tiles.find(t => t.pos === 'RB');
  ok(A.over === 2, 'only teams that can bid more count, not level ones', A.over); ok(rb.men.map(m => m.row.id).join() === 'b,a,c' && rb.men.map(m => m.out).join() === 'true,false,false' && rb.men[1].price === 50, 'dearest first, whole dollars, and who is out of reach');
  const close = auctionAssist({ rows: [['x', 1.1], ['y', .9], ['z', 1.3], ['v', .6]].map(([id, v]) => ({ id, pos: 'TE', v })), price: id => ({ x: 1.1, y: .9, z: 1.3, v: .6 })[id], open: [], max: 9 }).tiles.find(t => t.pos === 'TE'); ok(close.men.map(m => m.row.id).join() === 'z,x,y', 'three at $1: still dearest first', close.men.map(m => m.row.id).join());
  ok(rb.more === 2 && rb.next === 8, 'how many are left after the three, and what the next costs', `${rb.more} ${rb.next}`); const q = A.tiles.find(t => t.pos === 'QB'), w = A.tiles.find(t => t.pos === 'WR'); ok(!q.men.length && q.next === null && q.state === 'need', 'nobody with a price: none listed'); ok(w.state === 'flex' && rb.state === 'need' && rb.count === 2, 'what is still open decides the word beside each position');
}
console.log(`${pass} passed, ${fails.length} failed`); for (const f of fails) console.log('FAIL:', f); process.exit(fails.length ? 1 : 0);
