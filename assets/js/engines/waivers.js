// Waiver Wire (CLAUDE.md §4 #waivers): the synced league's free agents, sorted three ways.
//   Role Forecaster Stashes: RB / WR / TE free agents ranked by the Role Forecast (next 4 games), rising roles first.
//   Weekly Streamers: QB / TE / K / DST free agents by next week's projection, at the positions the league starts.
//   Bids: what each free agent adds to your best lineup for the rest of the fantasy season. FAAB leagues get a
//   suggested bid as a share of your remaining budget; rolling / reverse-standings leagues get a claim order.
// Once a week's games are on (Dec 22): nobody whose game has kicked off is a streamer, and a bid counts him only from the next week on, around
// the starters of yours who are already set. If your lineup hasn't been read, bids leave this week out: which spots are open isn't known.
import { roleForecast, ROLE_MOVE, usageFor } from './mispricing.js?v=e25a531c';
import { rosLineupPoints, countedWeeks } from './lineup.js?v=077bebec';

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

/** progress(week): engines/gameClock.js weekInProgress for that week, or null. */
export function waiverBoards({ state, table, usage: usageIn, teamId, progress = () => null }) {
  const usage = usageFor(usageIn, state.season);
  const fa = freeAgents(state, table);
  const proj = table.proj, w = proj.nextWeek;
  const stashes = fa.filter(r => ['RB', 'WR', 'TE'].includes(r.pos)).map(r => ({ r, rf: roleForecast(r.pos, usage?.players?.[r.id]) }))
    .filter(x => x.rf).sort((a, b) => (b.rf.move >= ROLE_MOVE) - (a.rf.move >= ROLE_MOVE) || b.rf.pred - a.rf.pred).slice(0, STASH_SIZE);
  const live = w == null ? null : progress(w), late = r => !!live?.started(r.id), starts = new Set(state.settings.starterSlots.filter(s => s.count > 0).flatMap(s => s.eligible));
  const streamers = {};
  for (const pos of ['QB', 'TE', 'K', 'DST'].filter(p => starts.has(p))) {
    streamers[pos] = w == null ? [] : fa.filter(r => r.pos === pos && proj.players[r.id] && !late(r)).map(r => ({ r, next: proj.players[r.id].weekly[w] || 0 }))
      .filter(x => x.next > 0).sort((a, b) => b.next - a.next).slice(0, STREAM_SIZE);
  }
  // bids: lineup gain for your team, best free agents first (only those with a projection can gain anything)
  const team = state.teams.find(t => t.teamId === teamId);
  const bids = [], now = live ? live.of(teamId) : null, weeks = countedWeeks(proj, now);
  if (team && weeks.length) {
    const ids = [...team.roster];
    const base = rosLineupPoints(ids, proj, state.settings.starterSlots, now).total;
    for (const r of fa.filter(x => proj.players[x.id])) {
      const gain = rosLineupPoints([...ids, r.id], proj, state.settings.starterSlots, now).total - base;
      if (gain > 0.05) bids.push({ r, gain, perWeek: gain / Math.max(1, weeks.length - (weeks.includes(w) && late(r) ? 1 : 0)) });   // a week over the weeks he can still play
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
  return { fa, stashes, streamers, bids, faab, remaining, budget, nextWeek: w, live: !!live, weeks };   // weeks: the ones the bids count
}
