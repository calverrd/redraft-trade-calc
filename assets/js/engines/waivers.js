// Waiver Wire (CLAUDE.md §4 #waivers): the synced league's free agents, sorted three ways.
//   Role Forecaster Stashes: RB / WR / TE free agents ranked by the Role Forecast (next 4 games), rising roles first.
//   Weekly Streamers: QB / TE / K / DST free agents by next week's projection.
//   Bids: what each free agent adds to your best lineup for the rest of the fantasy season. FAAB leagues get a
//   suggested bid as a share of your remaining budget; rolling / reverse-standings leagues get a claim order.
import { roleForecast, ROLE_MOVE, usageFor } from './mispricing.js?v=e25a531c';
import { rosLineupPoints } from './lineup.js?v=ccfdee7c';

// Suggested bid: 4% of your remaining FAAB per point a week your best lineup gains (10 points a week = 40%), capped at
// 100%. A judgement call for a starting point, not fitted: it puts a weekly starter-level upgrade (8-12 points) at
// roughly a third of the budget, the size of a top waiver add. The page says so and shows the gain behind it.
export const FAAB_PCT_PER_POINT = 4;
export const STASH_SIZE = 15, STREAM_SIZE = 5, BID_SIZE = 15;

/** Every player in the value table who isn't on a roster or IR in the synced league. */
export function freeAgents(state, table) {
  const taken = new Set(state.teams.flatMap(t => [...t.roster, ...t.ir]));
  return table.rows.filter(r => !taken.has(r.id));
}

export function waiverBoards({ state, table, usage: usageIn, teamId }) {
  const usage = usageFor(usageIn, state.season);
  const fa = freeAgents(state, table);
  const proj = table.proj, w = proj.nextWeek;
  const stashes = fa.filter(r => ['RB', 'WR', 'TE'].includes(r.pos)).map(r => ({ r, rf: roleForecast(r.pos, usage?.players?.[r.id]) }))
    .filter(x => x.rf).sort((a, b) => (b.rf.move >= ROLE_MOVE) - (a.rf.move >= ROLE_MOVE) || b.rf.pred - a.rf.pred).slice(0, STASH_SIZE);
  const streamers = {};
  for (const pos of ['QB', 'TE', 'K', 'DST']) {
    streamers[pos] = w == null ? [] : fa.filter(r => r.pos === pos && proj.players[r.id]).map(r => ({ r, next: proj.players[r.id].weekly[w] || 0 }))
      .filter(x => x.next > 0).sort((a, b) => b.next - a.next).slice(0, STREAM_SIZE);
  }
  // bids: lineup gain for your team, best free agents first (only those with a projection can gain anything)
  const team = state.teams.find(t => t.teamId === teamId);
  const bids = [];
  if (team && proj.weeks.length) {
    const ids = [...team.roster];
    const base = rosLineupPoints(ids, proj, state.settings.starterSlots).total;
    const weeksLeft = proj.weeks.length;
    for (const r of fa.filter(x => proj.players[x.id])) {
      const gain = rosLineupPoints([...ids, r.id], proj, state.settings.starterSlots).total - base;
      if (gain > 0.05) bids.push({ r, gain, perWeek: gain / weeksLeft });
    }
    bids.sort((a, b) => b.gain - a.gain);
    bids.splice(BID_SIZE);
  }
  const faab = state.settings.waivers.type === 'faab';
  // a team can be below 0 (spent traded-in FAAB): nothing left to bid
  const remaining = team ? Math.max(0, team.faabRemaining) : 0, budget = team ? team.faabBudget : 0;
  bids.forEach((b, i) => {
    b.priority = i + 1;
    b.pct = faab ? Math.min(100, Math.round(b.perWeek * FAAB_PCT_PER_POINT)) : null;
    b.dollars = faab ? Math.floor(remaining * b.pct / 100) : null;
  });
  return { fa, stashes, streamers, bids, faab, remaining, budget, nextWeek: w };
}
