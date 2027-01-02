// The draft assistant's logic (no DOM). Jan 1 2027, the owner: "build the draft assistant that way, starting from ADP": who's left, who lasts to your
// next pick, what waiting costs and what your team still needs. Our calls are tags beside the names and change no order: drafted straight off our list,
// 2012-2026, we about tied plain ADP (scripts/backtests/our_list, list_sizes), so nothing here says "take him".
import { waitCost } from './availability.js?v=ca69738f';

/** A man is listed for your pick when he has this chance or better to be there, and this many a position (judgement: three names fit a phone's tile). */
export const LISTED = 0.1, SHOWN = 3;
/** The position that costs most to wait on is marked in red from this many points a week (judgement: under it, back-to-back picks marked a tenth of a point). */
export const COSTLY = 0.3;

/** Starting spots a team hasn't filled: [{slot, eligible, count}], filled greedily, narrow spots first (as engines/draft.js rosterNeeds). */
export function openStarts(positions, starterSlots) {
  const left = [...positions];
  return starterSlots.map((s, i) => ({ ...s, i })).filter(s => s.count > 0).sort((a, b) => a.eligible.length - b.eligible.length || a.i - b.i).map(s => {
    let count = s.count;
    for (let c = 0; c < s.count; c++) { const k = left.findIndex(p => s.eligible.includes(p)); if (k < 0) break; left.splice(k, 1); count--; }
    return { slot: s.slot, eligible: s.eligible, count, i: s.i };
  }).filter(s => s.count > 0).sort((a, b) => a.i - b.i);
}

/** Picks marked by hand, with the ones the league's own feed has caught up with taken out: the feed wins on a pick's number and on a player. */
export function withHand(picks, hand) {
  const nos = new Set(picks.map(p => p.pickNo)), ids = new Set(picks.map(p => p.playerId)), left = [];
  for (const p of hand || []) if (!nos.has(p.pickNo) && !ids.has(p.playerId)) { nos.add(p.pickNo); ids.add(p.playerId); left.push({ ...p, hand: true }); }
  return { picks: [...picks, ...left], hand: left };
}

/** The same for an auction, where a sale has no number until the league gives it one: a mark goes once the feed has that player, whatever team and price it says. */
export function withSold(picks, hand) {
  const ids = new Set(picks.map(p => p.playerId)), left = [];
  for (const p of hand || []) if (!ids.has(p.playerId)) { ids.add(p.playerId); left.push({ ...p, hand: true }); }
  return { picks: [...picks, ...left], hand: left };
}

/** Who on the board is this man? For a player a league names by an id the site doesn't know. rows: the board's ({id, name, pos, nflTeam or team}). Returns f({name, pos, nflTeam}) -> id or
 *  null: the same name (without Jr. or III) and position, or else the same first letter, last name, position and team (Josh and Joshua). Two men who fit are nobody. */
export function byName(rows) {
  const key = s => String(s || '').normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, ''), bare = n => String(n || '').trim().replace(/[\s,]+(jr|sr|ii|iii|iv|v)\.?$/i, '');
  const keys = (n, pos, team) => { const [first, ...rest] = bare(n).split(/\s+/), last = key(rest.join('')); return [`${key(bare(n))}|${pos}`, ...(team && last ? [`${key(first)[0]}.${last}|${pos}|${team}`] : [])]; }, at = new Map();
  for (const r of rows) for (const k of keys(r.name, r.pos, r.nflTeam || r.team)) at.set(k, at.has(k) && at.get(k) !== r.id ? null : r.id);
  return p => { const k = p?.name ? keys(p.name, p.pos, p.nflTeam).find(x => at.has(x)) : null; return (k && at.get(k)) || null; };
}

/** What's wrong with a sale typed in by hand, in words, or '' when it can stand. teams: liveInflation's or the page's own ({teamId, name, openSpots, maxBid}). */
export function saleProblem({ playerId, teamId, amount, teams, taken, minBid = 1 }) {
  const t = teams.find(x => x.teamId === teamId), n = Number(amount);
  if (!playerId) return 'Pick a player from the list.';
  if (taken.has(playerId)) return "He's already sold.";
  if (!t) return 'Choose the team that got him.';
  if (!(t.openSpots > 0)) return `${t.name} has no roster spot left.`;
  if (String(amount ?? '').trim() === '' || !Number.isInteger(n) || n < minBid) return `Type what he went for, in whole dollars, $${minBid} or more.`;
  return n > t.maxBid ? `${t.name} can't pay more than $${t.maxBid}.` : '';
}

/** The man likeliest to be the best left by ADP at a pick: the first by ADP with a chance can be one who is nearly always gone. here: rows in ADP order. */
function likeliest(here, A) { let none = 1, top = null, most = 0; for (const r of here) { const p = A.get(r.id) || 0, q = none * p; if (q > most) { most = q; top = r; } none *= 1 - p; } return top; }

/** What to look at for your next pick. rows: players in ADP order ({id, pos, price, ppw}); odds: availability.js boardOdds; mine: your open picks' numbers;
 *  open: openStarts. Returns {at, then, best (likeliest to be the best left by ADP), sure (his chance to be there), tiles: [{pos, state: 'need' | 'flex' | 'set', count, men: [{row, here, back}], lost}], late}: here / back =
 *  his chance to be there at this pick and at the one after it (null on your last pick); lost = points a week lost by waiting; late = every pick you have
 *  left is needed for a starting spot. */
export function assist({ rows, odds, mine, open, positions = ['QB', 'RB', 'WR', 'TE'] }) {
  if (!mine.length) return null;
  const [at, then = null] = mine, A = odds.at(at), B = then ? odds.at(then) : null, W = then ? new Map(waitCost(rows, odds, at, then, 'ppw', positions).map(w => [w.pos, w])) : new Map();
  const here = rows.filter(r => (A.get(r.id) ?? 0) >= LISTED).sort((a, b) => a.price - b.price);
  const tiles = positions.map(pos => {
    const own = open.filter(s => s.eligible.length === 1 && s.eligible[0] === pos).reduce((a, s) => a + s.count, 0), flex = open.some(s => s.eligible.length > 1 && s.eligible.includes(pos));
    return { pos, state: own ? 'need' : flex ? 'flex' : 'set', count: own, men: here.filter(r => r.pos === pos).slice(0, SHOWN).map(row => ({ row, here: A.get(row.id), back: B ? B.get(row.id) ?? 0 : null })), lost: W.get(pos)?.lost ?? null, to: W.get(pos)?.to ?? null };
  });
  const best = likeliest(here, A);
  return { at, then, best, sure: best ? A.get(best.id) : null, tiles, late: open.reduce((a, s) => a + s.count, 0) >= mine.length };
}

/** The same look at an auction. rows: players left ({id, pos}); price: id -> what he'd go for now (the tab's live prices); open: openStarts; max: the most you
 *  can legally bid; rivals: every other team's. Returns {over: teams that can bid more than you, tiles: [{pos, state, count, men: [{row, price, out}], more,
 *  next}]}: out = he'd go for more than you can bid; more = players with a price left after the ones shown, next = what the first of them goes for. */
export function auctionAssist({ rows, price, open, max, rivals = [], positions = ['QB', 'RB', 'WR', 'TE'] }) {
  const left = rows.map(row => ({ row, exact: price(row.id) || 0 })).sort((a, b) => b.exact - a.exact).map(({ row, exact }) => ({ row, price: Math.round(exact) })).filter(x => x.price > 0);
  return { over: rivals.filter(b => b > max).length, tiles: positions.map(pos => {
    const all = left.filter(x => x.row.pos === pos), own = open.filter(s => s.eligible.length === 1 && s.eligible[0] === pos).reduce((a, s) => a + s.count, 0), flex = open.some(s => s.eligible.length > 1 && s.eligible.includes(pos));
    return { pos, state: own ? 'need' : flex ? 'flex' : 'set', count: own, men: all.slice(0, SHOWN).map(x => ({ ...x, out: x.price > max })), more: Math.max(0, all.length - SHOWN), next: all[SHOWN]?.price ?? null };
  }) };
}
