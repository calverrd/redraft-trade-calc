// Trade finder (Dec 24, 2026): the best fair swap with each other team, one that helps both lineups.
//
// It goes through every 1-for-1, 2-for-1 and 1-for-2 of the two teams' 12 most valuable QBs, RBs, WRs and TEs, keeps those the Trade Calc calls within FINDER.gap of even and that lift the other
// team's projected lineup by at least FINDER.theirs points a week, and takes the one that lifts yours most. Limits hand-set before any test and never tuned: 10% is a trade both could call fair, half
// a point a week is enough to point to. Tested on public leagues, Weeks 6, 8 and 10 of 2026, against what the players really scored: scripts/backtests/trade_finder/. Keeper leagues also get deals with next season's picks: below.
import { evaluateTrade, itemValue, keeperSurplus, FAIR_BANDS, FUTURE_DISCOUNT } from './trade.js?v=a8493530';
import { keeperChange } from './keeper.js?v=a836e2fa';
import { rosLineupPoints, countedWeeks } from './lineup.js?v=2f55d2d9';

export const FINDER = { players: 12, gap: 0.1, theirs: 0.5, show: 5, paid: FAIR_BANDS.even };   // paid: the limit for deals with picks or dollars in them, what the page calls fair (an early reader, Dec 31: at 10% one in four opened as somebody's edge)
const SKILL = ['QB', 'RB', 'WR', 'TE'];
const pairs = l => l.flatMap((x, i) => l.slice(i + 1).map(y => [x, y])), it = l => l.map(id => ({ kind: 'player', id }));

/** A team's players worth offering, best first: on the roster (not IR), with a value and a projection past this week (vorp.js weekOnly has none: he'd look free to give away). */
export const offers = (team, table) => team.roster.map(id => table.byId.get(id)).filter(r => r && SKILL.includes(r.pos) && r.value > 0 && table.proj.players[r.id] && !table.proj.players[r.id].weekOnly).sort((a, b) => b.value - a.value || String(a.id).localeCompare(String(b.id))).slice(0, FINDER.players).map(r => r.id);

/** A team's projected lineup after a trade, the men on its IR counted for the weeks they're back, as the calc counts it (trade.js lineupImpact; Jan 2: without them a deal said to lift both teams could do less in the calc). */
const linePts = (t, give, get, table, settings, now) => rosLineupPoints([...[...t.roster, ...(t.ir || [])].filter(x => !give.includes(x)), ...get], table.proj, settings.starterSlots, now).total;

/** What the calc says each player is worth, looked up once: his season, and in a keeper league what keeping him saves (trade.js itemValue). */
const priceOf = ctx => { const seen = new Map(); return id => { if (!seen.has(id)) seen.set(id, itemValue({ kind: 'player', id }, ctx)); return seen.get(id); }; };

/** The two teams' keepers after a trade in which `a` gets `get` and gives `give` (keeper.js keeperChange), or null outside a keeper league. {a, b}: what the trade really does to what each one's
 *  keepers save, in the calc's points; fair: it stays within `limit` for either team once only that is counted. A player's price has all that keeping him saves, but a team with three better
 *  keepers, or without the pick he costs, gets none of it (an early reader, Dec 31: a third of the deals paid for keeping somebody the team wouldn't have kept). */
export function reallyKept(a, b, get, give, ctx, limit) {
  if (!ctx.keeper || !ctx.plan) return null;
  const to = (l, t) => l.filter(x => x.kind !== 'dollars').map(x => ({ ...x, to: t })), kc = keeperChange(ctx.plan.ctx, ctx.plan.curve, [...to(get, a), ...to(give, b)]), off = 1 - (ctx.discount ?? FUTURE_DISCOUNT.default);
  const real = t => { const x = kc.get(t); return x ? (x.after - x.before) * off : 0; }, saves = l => l.reduce((s, x) => s + (x.kind === 'player' ? keeperSurplus({ ...ctx, id: x.id }).value : 0), 0);
  const e = evaluateTrade(get, give, ctx), said = saves(get) - saves(give), ra = real(a), rb = real(b), ok = (mine, theirs) => mine - theirs >= -limit * Math.max(mine, theirs);
  return { a: ra, b: rb, fair: ok(e.totalA - said + ra, e.totalB) && ok(e.totalB + said + rb, e.totalA) };
}

/** A team that would keep somebody it gets, but in place of a keeper it has: {team, in, out, counted, real} a team, in the calc's points, or [] when what's counted for keeping them is about what it's worth there. sides: the calc's two, [{teamId, items}].
 *  counted: what the verdict adds for keeping them (keeperSurplus); real: how much more the team's keepers save with them than without, the rest of the trade done. Said past FAIR_BANDS.even of the bigger side, the most a fair trade may be off by
 *  (Fable, Dec 31: in 57 of 255 such trades the team gained less than half of what its price counted, and the page said nothing). A player it wouldn't keep at all is views/calc.js's other line. */
export function inPlaceOf(sides, ctx) {
  if (!ctx.keeper || !ctx.plan) return [];
  const { ctx: c, curve } = ctx.plan, off = 1 - (ctx.discount ?? FUTURE_DISCOUNT.default), moves = sides.flatMap(s => s.items.filter(x => x.kind !== 'dollars').map(x => ({ ...x, to: s.teamId }))), all = keeperChange(c, curve, moves), e = evaluateTrade(sides[0].items, sides[1].items, ctx);
  return sides.flatMap(s => {
    const x = all.get(s.teamId), came = s.items.filter(i => i.kind === 'player' && x?.kept.includes(i.id)).map(i => i.id); if (!came.length) return [];
    const was = keeperChange(c, curve, moves.filter(m => !(m.kind === 'player' && came.includes(m.id)))).get(s.teamId), counted = came.reduce((a, id) => a + keeperSurplus({ ...ctx, id }).value, 0), real = Math.max(0, x.after - was.after) * off;
    return counted - real > FAIR_BANDS.even * Math.max(e.totalA, e.totalB) ? [{ team: s.teamId, in: came, out: was.kept.filter(id => !x.kept.includes(id)), counted, real }] : [];
  });
}

/** The best swap between `me` and `other`, or null: {teamId, give, get, mine, theirs (points a week), gap}. ctx: the Trade Calc's (evaluateTrade). now: teamId -> its week in progress (lineup.js). */
export function bestSwap(me, other, ctx, now = () => null) {
  const { table, settings } = ctx, nA = now(me.teamId), nB = now(other.teamId), weeks = countedWeeks(table.proj, nA).length;
  if (!weeks || (nA && !nA.spots) || (nB && !nB.spots)) return null;   // a week on, with lineups that haven't been read
  const v = priceOf(ctx), worth = l => l.reduce((a, id) => a + v(id), 0), pts = (t, n, give, get) => linePts(t, give, get, table, settings, n);
  const a = offers(me, table), b = offers(other, table), a0 = pts(me, nA, [], []), b0 = pts(other, nB, [], []);
  const all = [...a.flatMap(x => b.map(y => [[x], [y]])), ...pairs(a).flatMap(x => b.map(y => [x, [y]])), ...a.flatMap(x => pairs(b).map(y => [[x], y]))];
  let best = null;
  for (const [give, get] of all) {
    const va = worth(give), vb = worth(get); if (Math.abs(va - vb) > 0.35 * Math.max(va, vb)) continue;   // too far apart for the value adjustment to close
    const e = evaluateTrade(it(get), it(give), ctx); if (Math.abs(e.gap) > FINDER.gap) continue;
    const mine = (pts(me, nA, give, get) - a0) / weeks; if (!(mine > 0) || (best && mine <= best.mine)) continue;
    const theirs = (pts(other, nB, get, give) - b0) / weeks; if (theirs < FINDER.theirs) continue;
    if (reallyKept(me.teamId, other.teamId, it(get), it(give), ctx, FINDER.gap)?.fair === false) continue;
    best = { teamId: other.teamId, give, get, mine, theirs, gap: e.gap };
  }
  return best;
}

/** Would `team` be over the roster limit after giving `out` players and getting `into`? */
export const mustDrop = (team, settings, out, into) => { const spots = settings.starterSlots.reduce((a, s) => a + s.count, 0) + (settings.benchSlots || 0); return into > out && spots > 0 && team.roster.length - out + into > spots; };

/** The best swap with each other team, the most helpful to `me` first; FINDER.show of them. */
export const findTrades = (me, teams, ctx, now) => teams.filter(t => t.teamId !== me.teamId).map(t => bestSwap(me, t, ctx, now)).filter(Boolean).sort((x, y) => y.mine - x.mine).slice(0, FINDER.show);

// ---------- keeper leagues: players now for next season's picks or dollars (Dec 31, 2026; the owner's question about trading picks) ----------
// A team that's after this season's title pays with next season's draft; one that's out of it is paid. The limits above (half a point a week, 12 players a team), but
// within the 5% the page calls fair. At most two picks, and never one the paying team's likely keepers use up. By hand, not tuned: the lineup gains are the tested swaps' (half to two thirds came true), deals with picks in them haven't been tested.

/** The next draft's picks a team can pay with: [{kind: 'pick', round, originalTeamId}], those worth something its likely keepers don't use (plan: the Keepers tab's {ctx, curve, effRound, keeperTeam}). */
export function openPicks(teamId, picks, plan) {
  const own = picks.filter(p => p.ownerTeamId === teamId), used = {}; for (const [pid, r] of plan?.effRound || []) if (plan.keeperTeam.get(pid) === teamId) used[r] = (used[r] || 0) + 1;
  return own.filter((p, i) => own.slice(i + 1).filter(q => q.round === p.round).length >= (used[p.round] || 0)).map(p => ({ kind: 'pick', round: p.round, originalTeamId: p.originalTeamId }));
}
/** Auction: the dollars of its next budget a team can trade away: what's left after its likely keepers and the lowest bid on every other spot. */
export function openDollars(teamId, state, plan) {
  const { ctx, kept, keeperTeam } = plan || {}, room = ctx?.room?.y1; if (!room) return 0;
  const mine = [...kept].filter(id => keeperTeam.get(id) === teamId), budget = state.teams.find(t => t.teamId === teamId)?.auctionBudget || state.settings.auction?.budget || 200;
  return Math.max(0, Math.floor(budget - mine.reduce((a, id) => a + ctx.seqOf(id)[0], 0) - room.minBid * Math.max(0, Math.round(room.N / ctx.N) - mine.length)));
}
/** What evens `get` against `give` within FINDER.paid, best first: one pick, nearest first, then two; in an auction amounts of dollars (up to `most`). [{pay, gap}] */
function payment(get, give, ctx, { open, most }) {
  const need = get.reduce((a, x) => a + itemValue(x, ctx), 0) - give.reduce((a, x) => a + itemValue(x, ctx), 0); if (!(need > 0)) return [];
  const nearest = list => list.map(pay => ({ pay, gap: evaluateTrade(get, [...give, ...pay], ctx).gap })).filter(x => Math.abs(x.gap) <= FINDER.paid).sort((x, y) => Math.abs(x.gap) - Math.abs(y.gap));
  if (most) { const one = itemValue({ kind: 'dollars', amount: 1 }, ctx); if (!(one > 0)) return []; const m = Math.round(need / one); return nearest([...Array(9).keys()].map(i => m - 4 + i).filter(d => d >= 1 && d <= most).map(amount => [{ kind: 'dollars', amount }])); }
  const v = open.map(p => [p, itemValue(p, ctx)]).filter(x => x[1] > 0), close = x => x > 0.6 * need && x < 1.6 * need;   // further off than the value adjustment can close
  return [...nearest(v.filter(x => close(x[1])).map(x => [x[0]])), ...nearest(pairs(v).filter(([x, y]) => close(x[1] + y[1])).map(([x, y]) => [x[0], y[0]]))];
}
/** Fair deals between a team after this season (`now`) and one looking to the next (`later`): one player of later's for picks (or dollars) of now's, alone or with a player of now's, each lifting
 *  now's lineup by FINDER.theirs a week and later's next season. side 'buy': the one that lifts now's lineup most, for now's list; 'sell': one for each of later's players, picks or dollars only.
 *  pay: {open: openPicks(now), most: dollars}. [{get, give, pay, now, later, next, gap}]: get, give = player ids as `now` sees them; now, later = points a week; next = value later's next season gains (the picks, and what the trade really does to its keepers). */
export function pickDeals(now, later, ctx, pay, side, week = () => null) {
  const { table, settings } = ctx, nA = week(now.teamId), nB = week(later.teamId), weeks = countedWeeks(table.proj, nA).length; if (!weeks || (nA && !nA.spots) || (nB && !nB.spots)) return [];
  const pts = (t, n, give, get) => linePts(t, give, get, table, settings, n), a0 = pts(now, nA, [], []), b0 = pts(later, nB, [], []);
  const tries = [], out = [];
  for (const y of offers(later, table)) for (const x of [null, ...(side === 'buy' ? offers(now, table) : [])]) { const give = x ? [x] : [], up = (pts(now, nA, give, [y]) - a0) / weeks; if (up >= FINDER.theirs) tries.push({ y, give, up }); }
  tries.sort((p, q) => q.up - p.up || p.give.length - q.give.length);
  for (const { y, give, up } of tries) {
    let deal = null; for (const x of payment(it([y]), it(give), ctx, pay)) {
      const k = reallyKept(now.teamId, later.teamId, it([y]), [...it(give), ...x.pay], ctx, FINDER.paid); if (k?.fair === false) continue;
      const next = x.pay.reduce((a, p) => a + itemValue(p, ctx), 0) + (k?.b ?? 0); if (next > 0) { deal = { ...x, next }; break; }
    }
    if (!deal) continue;
    out.push({ get: [y], give, pay: deal.pay, gap: deal.gap, now: up, later: (pts(later, nB, [y], give) - b0) / weeks, next: deal.next }); if (side === 'buy') break;
  }
  return out;
}
/** The deals to show of all teams' (each with its teamId): a buyer's by the points they add this season, one a team; a seller's by what they add next season, each player once, with the team he'd help most of those
 *  not on the list yet (of all, once every team is). */
export function bestDeals(list, side) {
  if (side === 'buy') return [...list].sort((x, y) => y.now - x.now).slice(0, FINDER.show);
  const by = new Map(), seen = new Set(), out = []; for (const x of list) by.set(x.get[0], [...(by.get(x.get[0]) || []), x].sort((a, b) => b.now - a.now));
  for (const l of [...by.values()].sort((a, b) => b[0].next - a[0].next).slice(0, FINDER.show)) { const x = l.find(d => !seen.has(d.teamId)) || l[0]; seen.add(x.teamId); out.push(x); }
  return out.sort((a, b) => b.next - a.next);
}
