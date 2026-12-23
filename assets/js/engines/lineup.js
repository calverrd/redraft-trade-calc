// Best legal starting lineup for one week. Slots with fewer eligible positions fill first (QB, then RB / WR / TE,
// then partial flexes, then FLEX, then SF), each taking the best player left who can play it. With nested slots
// (QB inside SF, RB inside FLEX) filling the narrowest first gives the best total.

export function optimalLineup(ids, pts, starterSlots) {
  const left = new Set(ids);
  const order = starterSlots.map((s, i) => ({ ...s, i })).filter(s => s.count > 0)
    .sort((a, b) => a.eligible.length - b.eligible.length || a.i - b.i);
  const lineup = [];
  for (const s of order) {
    for (let c = 0; c < s.count; c++) {
      let best = null, bestPts = -Infinity;
      for (const id of left) {
        const p = pts(id);
        if (!p || !s.eligible.includes(p.pos)) continue;
        if (p.value > bestPts || (p.value === bestPts && String(id) < String(best))) { best = id; bestPts = p.value; }
      }
      if (best == null) { lineup.push({ slot: s.slot, id: null, pts: 0 }); continue; }   // an empty slot scores 0
      left.delete(best);
      lineup.push({ slot: s.slot, id: best, pts: bestPts });
    }
  }
  return { lineup: slotOrder(lineup, starterSlots), total: lineup.reduce((a, x) => a + x.pts, 0), bench: [...left] };
}

// back in the league's slot order, for display
function slotOrder(lineup, starterSlots) {
  const rank = Object.fromEntries(starterSlots.map((s, i) => [s.slot, i]));
  return lineup.sort((a, b) => rank[a.slot] - rank[b.slot]);
}

/** The best lineup in a week whose games have begun (Dec 22, season-moments check). A starter whose game has kicked off can't be moved: he
 *  keeps his spot and counts the points he has. Anyone else whose game has kicked off can't be put in. The open spots go to the best
 *  players still to play.
 *  spots: this week's real lineup, [{slot, playerId | null, points | null}] (LeagueState lineups); started(id): his game has kicked off.
 *  Returns optimalLineup's shape, with held: true on the starters who are set, plus scored (their points), unread (how many of them have no points
 *  read yet: they count 0) and late (bench players who've played). */
export function weekLineup(ids, pts, starterSlots, spots, started) {
  const held = (spots || []).filter(s => s.playerId && started(s.playerId)), set = new Set(held.map(s => s.playerId));
  const open = starterSlots.map(s => ({ ...s, count: Math.max(0, s.count - held.filter(x => x.slot === s.slot).length) }));
  const L = optimalLineup(ids.filter(id => !started(id) && !set.has(id)), pts, open), scored = held.reduce((a, x) => a + (x.points || 0), 0);
  return {
    lineup: slotOrder([...held.map(x => ({ slot: x.slot, id: x.playerId, pts: x.points ?? null, held: true })), ...L.lineup], starterSlots),
    total: scored + L.total, scored, unread: held.filter(x => x.points == null).length, bench: L.bench, late: ids.filter(id => started(id) && !set.has(id))
  };
}

/** What a team can still get from one week: weekLineup when that week's games have begun, else its best lineup. week = {week, spots, started}:
 *  see weekInProgress in engines/gameClock.js. */
export const teamWeek = (ids, pts, starterSlots, week) => (week ? weekLineup(ids, pts, starterSlots, week.spots, week.started) : optimalLineup(ids, pts, starterSlots));

/** The weeks a team's total can count: the ones left, minus a week in progress whose lineups haven't been read (now.spots null). There it isn't known
 *  which spots are used up, and with every spot counted as open anyone still to play looks like a starter (Gemini, Dec 22). */
export const countedWeeks = (proj, now = null) => proj.weeks.filter(w => !(now?.week === w && !now.spots));

/** A roster's best-lineup points in each remaining fantasy week that can be counted, and their sum. now: the week in progress, as in teamWeek (then
 *  its points are what the starters who've played have, plus the best of who's left). unread: starters who've played whose points haven't been read;
 *  the total leaves them out. */
export function rosLineupPoints(ids, proj, starterSlots, now = null) {
  const byWeek = {}; let unread = 0;
  for (const w of countedWeeks(proj, now)) {
    const L = teamWeek(ids, id => {
      const p = proj.players[id];
      return p ? { pos: p.pos, value: p.weekly[w] || 0 } : null;
    }, starterSlots, now?.week === w ? now : null);
    byWeek[w] = L.total; unread += L.unread || 0;
  }
  return { byWeek, total: Object.values(byWeek).reduce((a, x) => a + x, 0), unread };
}
