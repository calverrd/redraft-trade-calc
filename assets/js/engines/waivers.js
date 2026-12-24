// Waiver Wire (CLAUDE.md §4 #waivers): the synced league's free agents, sorted three ways.
//   Role Forecaster Stashes: RB / WR / TE free agents ranked by the Role Forecast (next 4 games). (Dec 23, audits) Rising roles used to come first whatever
//   their forecast, so 15 of them could fill the list ahead of better players. The forecast already has the trend in it: on 22,867 forecasts from
//   2020-2025 players flagged rising didn't go on to beat theirs at any position, and the first 15 free agents by forecast alone scored 6.0 points a game over
//   their next four, 5.5 in the old order. So the arrow is a note now.
//   It's a forecast for games he plays, so whoever is expected to miss more than half of what's left isn't on the list; the best of those are named (away).
//   Weekly Streamers: QB / TE / K / DST free agents by next week's projection, at the positions the league starts.
//   Bids: what each free agent adds to your best lineup for the rest of the fantasy season. FAAB leagues get a
//   suggested bid as a share of your remaining budget; rolling / reverse-standings leagues get a claim order.
// Once a week's games are on (Dec 22): nobody whose game has kicked off is a streamer, and a bid counts him only from the next week on, around
// the starters of yours who are already set. If your lineup hasn't been read, bids leave this week out: which spots are open isn't known.
// A full roster has to drop somebody for each add (Dec 23): the bid names him, the player whose going costs your best lineup least over the same
// weeks (ties: the least trade value, this season's or in a keeper league next season's if that's more), and the gain is what's left after he's gone.
// While a week is on, a player whose game has started can't be dropped until it's over (Gemini, Dec 23). So each add is priced two ways and the better
// one shown: now, for somebody who hasn't played; or after the week (later), for anybody, counting only the weeks after it. Neither possible: no bid.
import { roleForecast, usageFor, MOSTLY_OUT } from './mispricing.js?v=62d31347';
import { rosLineupPoints, countedWeeks } from './lineup.js?v=2f55d2d9';

// Suggested bid: 4% of your remaining FAAB per point a week your best lineup gains (10 points a week = 40%), capped at
// 100%. A judgement call for a starting point, not fitted: it puts a weekly starter-level upgrade (8-12 points) at
// roughly a third of the budget, the size of a top waiver add. The page says so and shows the gain behind it.
export const FAAB_PCT_PER_POINT = 4;
// Two drops this close cost the same, so trade value picks between them: the same 0.05 points below which a bid isn't listed (Dec 23, a display cut).
export const SAME_COST = 0.05;
// Your last backup quarterback counts as this many points dearer to drop, unless the player coming in is one (Dec 24). He adds nothing to an average projection, yet dropping a quarterback really cost 4 to 6 points
// over the next four weeks, two or three times what other drops did: he plays when the starter is hurt or on a bye. On 32,000 real moves of two seasons it changes 1 drop in 40 and saves 0.15 points a move over four
// weeks [0.08, 0.22] and 0.30 by Week 15 [0.17, 0.43], ahead in 18 of 18 weeks (one-QB leagues +0.21, superflex and two-QB, where the third one is the spare, +0.50); 1 was fitted on 2026, and 2 to 16 did the same (scripts/backtests/season_replay/drops.py). Only for choosing who goes: the gain shown is
// the real one.
export const QB_KEEP = 1;
export const STASH_SIZE = 15, STREAM_SIZE = 5, BID_SIZE = 15, AWAY_SIZE = 5;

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
  const roles = fa.filter(r => ['RB', 'WR', 'TE'].includes(r.pos)).map(r => ({ r, rf: roleForecast(r.pos, usage?.players?.[r.id]), games: usage?.players?.[r.id]?.s.g, last: usage?.players?.[r.id]?.lastW }))
    .filter(x => x.rf).sort((a, b) => b.rf.pred - a.rf.pred), out = x => (proj.players[x.r.id]?.avail ?? 1) < MOSTLY_OUT;
  const stashes = roles.filter(x => !out(x)).slice(0, STASH_SIZE), least = stashes.length < STASH_SIZE ? 0 : stashes.at(-1).rf.pred, away = roles.filter(x => out(x) && x.rf.pred > least).slice(0, AWAY_SIZE);
  const live = w == null ? null : progress(w), late = r => !!live?.started(r.id), starts = new Set(state.settings.starterSlots.filter(s => s.count > 0).flatMap(s => s.eligible));
  const streamers = {};
  for (const pos of ['QB', 'TE', 'K', 'DST'].filter(p => starts.has(p))) {
    streamers[pos] = w == null ? [] : fa.filter(r => r.pos === pos && proj.players[r.id] && !late(r)).map(r => ({ r, next: proj.players[r.id].weekly[w] || 0 }))
      .filter(x => x.next > 0).sort((a, b) => b.next - a.next).slice(0, STREAM_SIZE);
  }
  // bids: lineup gain for your team, best free agents first (only those with a projection can gain anything)
  const team = state.teams.find(t => t.teamId === teamId);
  let bids = [], locked = false;   // locked: somebody would help, but the roster is full and nobody on it can be dropped any more
  const spots = state.settings.starterSlots.reduce((a, s) => a + s.count, 0) + (state.settings.benchSlots || 0);
  const openSpots = team ? Math.max(0, spots - team.roster.length) : 0, now = live ? live.of(teamId) : null, weeks = countedWeeks(proj, now);
  if (team && weeks.length) {
    const ids = [...team.roster];
    const base = rosLineupPoints(ids, proj, state.settings.starterSlots, now).total;
    for (const r of fa.filter(x => proj.players[x.id])) {
      const gain = rosLineupPoints([...ids, r.id], proj, state.settings.starterSlots, now).total - base;
      if (gain > 0.05) bids.push({ r, gain, drop: null });
    }
    bids.sort((a, b) => b.gain - a.gain);
    if (!openSpots && spots) {
      const value = new Map(table.rows.map(r => [r.id, Math.max(r.value || 0, state.mode === 'keeper' ? table.nextYear?.get(r.id) || 0 : 0)])), net = [];
      const posOf = id => proj.players[id]?.pos || state.players?.[id]?.pos || '', on = !!live && weeks.includes(w), after = weeks.filter(x => !(on && x === w)), sum = (T, ws) => ws.reduce((a, x) => a + T.byWeek[x], 0);
      const points = list => rosLineupPoints(list, proj, state.settings.starterSlots, now), had = points(ids), without = new Map(ids.map(id => [id, ids.filter(x => x !== id)]));
      locked = bids.length > 0 && on && !after.length && ids.every(id => live.started(id));
      const lastBackup = ids.filter(id => posOf(id) === 'QB').length - 1 <= state.settings.starterSlots.reduce((a, s) => a + (s.eligible.includes('QB') ? s.count : 0), 0);   // dropping one leaves no spare
      for (const b of bids) {
        const keepQb = lastBackup && b.r.pos !== 'QB';
        // sorted by the gain before anyone is dropped, which is never less than after: once the list is full of better ones, the rest can't get in
        if (net.length >= BID_SIZE && [...net].sort((a, z) => z.gain - a.gain)[BID_SIZE - 1].gain >= b.gain) break;
        const left = ids.map(id => ({ id, T: points([...without.get(id), b.r.id]) }));
        // the drop that leaves the most over the weeks ws, and what's left
        const best = (list, ws) => {
          const c = list.map(x => { const gain = sum(x.T, ws) - sum(had, ws); return { id: x.id, gain, rank: gain - (keepQb && posOf(x.id) === 'QB' ? QB_KEEP : 0) }; }), most = Math.max(...c.map(x => x.rank));
          return c.filter(x => x.rank >= most - SAME_COST).sort((a, z) => (value.get(a.id) || 0) - (value.get(z.id) || 0) || z.rank - a.rank || (String(a.id) < String(z.id) ? -1 : 1))[0] || null;
        };
        const soon = best(left.filter(x => !on || !live.started(x.id)), weeks), wait = on && after.length ? best(left, after) : null;
        const d = wait && (!soon || wait.gain > soon.gain + SAME_COST) ? { ...wait, later: true } : soon;
        if (d && d.gain > 0.05) net.push({ ...b, gain: d.gain, drop: d.id, later: !!d.later });
      }
      bids = net.sort((a, b) => b.gain - a.gain);
    }
    bids.splice(BID_SIZE);
    for (const b of bids) b.perWeek = b.gain / Math.max(1, weeks.length - (weeks.includes(w) && (late(b.r) || b.later) ? 1 : 0));   // a week over the weeks he can still play
  }
  const faab = state.settings.waivers.type === 'faab';
  // a team can be below 0 (spent traded-in FAAB): nothing left to bid
  const remaining = team ? Math.max(0, team.faabRemaining) : 0, budget = team ? team.faabBudget : 0;
  bids.forEach((b, i) => {
    b.priority = i + 1;
    b.pct = faab ? Math.min(100, Math.round(b.perWeek * FAAB_PCT_PER_POINT)) : null;
    b.dollars = faab ? Math.floor(remaining * b.pct / 100) : null;
  });
  return { fa, stashes, away, streamers, bids, faab, remaining, budget, nextWeek: w, live: !!live, weeks, openSpots, locked, lastWeek: weeks.length === 1 ? weeks[0] : null };   // weeks: the ones the bids count
}
