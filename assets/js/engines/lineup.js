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
  // back in the league's slot order, for display
  const rank = Object.fromEntries(starterSlots.map((s, i) => [s.slot, i]));
  lineup.sort((a, b) => rank[a.slot] - rank[b.slot]);
  return { lineup, total: lineup.reduce((a, x) => a + x.pts, 0), bench: [...left] };
}

/** A roster's best-lineup points in each remaining fantasy week, and their sum. */
export function rosLineupPoints(ids, proj, starterSlots) {
  const byWeek = {};
  for (const w of proj.weeks) {
    byWeek[w] = optimalLineup(ids, id => {
      const p = proj.players[id];
      return p ? { pos: p.pos, value: p.weekly[w] || 0 } : null;
    }, starterSlots).total;
  }
  return { byWeek, total: Object.values(byWeek).reduce((a, x) => a + x, 0) };
}
