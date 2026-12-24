// Trade finder (Dec 24, 2026): the best fair swap with each other team, one that helps both lineups.
//
// It goes through every 1-for-1, 2-for-1 and 1-for-2 of the two teams' 12 most valuable QBs, RBs, WRs and TEs, keeps those the Trade Calc calls within FINDER.gap of even and that lift the other
// team's projected lineup by at least FINDER.theirs points a week, and takes the one that lifts yours most. Limits hand-set before any test and never tuned: 10% is a trade both could call fair, half
// a point a week is enough to point to. Tested on public leagues, Weeks 6, 8 and 10 of 2026, against what the players really scored: scripts/backtests/trade_finder/.
import { evaluateTrade } from './trade.js?v=745e9356';
import { rosLineupPoints, countedWeeks } from './lineup.js?v=2f55d2d9';

export const FINDER = { players: 12, gap: 0.1, theirs: 0.5, show: 5 };
const SKILL = ['QB', 'RB', 'WR', 'TE'];
const pairs = l => l.flatMap((x, i) => l.slice(i + 1).map(y => [x, y])), it = l => l.map(id => ({ kind: 'player', id }));

/** A team's players worth offering, best first: on the roster (not IR), with a value and a projection past this week (vorp.js weekOnly has none: he'd look free to give away). */
export const offers = (team, table) => team.roster.map(id => table.byId.get(id)).filter(r => r && SKILL.includes(r.pos) && r.value > 0 && table.proj.players[r.id] && !table.proj.players[r.id].weekOnly).sort((a, b) => b.value - a.value || String(a.id).localeCompare(String(b.id))).slice(0, FINDER.players).map(r => r.id);

/** The best swap between `me` and `other`, or null: {teamId, give, get, mine, theirs (points a week), gap}. ctx: the Trade Calc's (evaluateTrade). now: teamId -> its week in progress (lineup.js). */
export function bestSwap(me, other, ctx, now = () => null) {
  const { table, settings } = ctx, nA = now(me.teamId), nB = now(other.teamId), weeks = countedWeeks(table.proj, nA).length;
  if (!weeks || (nA && !nA.spots) || (nB && !nB.spots)) return null;   // a week on, with lineups that haven't been read
  const worth = l => l.reduce((a, id) => a + table.byId.get(id).value, 0), pts = (t, n, give, get) => rosLineupPoints([...t.roster.filter(x => !give.includes(x)), ...get], table.proj, settings.starterSlots, n).total;
  const a = offers(me, table), b = offers(other, table), a0 = pts(me, nA, [], []), b0 = pts(other, nB, [], []);
  const all = [...a.flatMap(x => b.map(y => [[x], [y]])), ...pairs(a).flatMap(x => b.map(y => [x, [y]])), ...a.flatMap(x => pairs(b).map(y => [[x], y]))];
  let best = null;
  for (const [give, get] of all) {
    const va = worth(give), vb = worth(get); if (Math.abs(va - vb) > 0.35 * Math.max(va, vb)) continue;   // too far apart for the value adjustment to close
    const e = evaluateTrade(it(get), it(give), ctx); if (Math.abs(e.gap) > FINDER.gap) continue;
    const mine = (pts(me, nA, give, get) - a0) / weeks; if (!(mine > 0) || (best && mine <= best.mine)) continue;
    const theirs = (pts(other, nB, get, give) - b0) / weeks; if (theirs < FINDER.theirs) continue;
    best = { teamId: other.teamId, give, get, mine, theirs, gap: e.gap };
  }
  return best;
}

/** Would `team` be over the roster limit after giving `out` players and getting `into`? */
export const mustDrop = (team, settings, out, into) => { const spots = settings.starterSlots.reduce((a, s) => a + s.count, 0) + (settings.benchSlots || 0); return into > out && spots > 0 && team.roster.length - out + into > spots; };

/** The best swap with each other team, the most helpful to `me` first; FINDER.show of them. */
export const findTrades = (me, teams, ctx, now) => teams.filter(t => t.teamId !== me.teamId).map(t => bestSwap(me, t, ctx, now)).filter(Boolean).sort((x, y) => y.mine - x.mine).slice(0, FINDER.show);
