// Cheat Sheet (owner, Dec 19; modelled on FantasyPros' cheat sheets): every position ranked by this league's projections,
// rest of season or one week, each player marked as yours, the compared team's, a free agent or another team's.
// Reads only the value table (engines/trade.js) and its projections (engines/vorp.js buildProjections).

export const CHEAT_POS = ['QB', 'RB', 'WR', 'TE', 'K', 'DST'];
// players listed per position: about two starters a team at the deep positions in a 12-team league (judgement)
export const CHEAT_DEPTH = { QB: 40, RB: 80, WR: 100, TE: 40, K: 32, DST: 32 };

/**
 * table: buildValueTable's result. mode: 'ros' | 'week'. week: a fantasy week in table.proj.weeks (mode 'week').
 * mine: your teamId (or null). vs: 'free' (free agents) or a teamId to compare with.
 * Returns {pos: [{rank, id, name, nflTeam, pts, status, owner, bye}]}, status 'mine' | 'vs' | 'free' | 'other',
 * bye = the first remaining fantasy week he has no game (ROS mode only; a weekly sheet leaves out anyone without a game).
 * hideOthers drops 'other' rows (and 'free' rows when comparing with a team). Ranks count every player, hidden or not.
 */
export function cheatSheet(table, { mode = 'ros', week = null, mine = null, vs = 'free', hideOthers = false } = {}) {
  const proj = table.proj, weeks = proj.weeks || [];
  const w = mode === 'week' ? (weeks.includes(week) ? week : proj.nextWeek ?? weeks[0] ?? null) : null;
  const out = {};
  for (const pos of CHEAT_POS) {
    const rows = table.rows.filter(r => r.pos === pos && proj.players[r.id]).map(r => {
      const p = proj.players[r.id];
      const pts = mode === 'week' ? (w == null ? 0 : p.weekly[w] || 0) : p.ros || 0;
      const byeWeek = p.perGame > 0 ? weeks.find(x => (p.weekly[x] || 0) === 0) ?? null : null;
      const status = r.owner == null ? 'free' : r.owner === mine ? 'mine' : r.owner === vs ? 'vs' : 'other';
      return { id: r.id, name: r.name, nflTeam: r.nflTeam, pts, status, owner: r.owner, bye: mode === 'week' ? null : byeWeek };
    }).filter(x => x.pts > 0)   // weekly: players on a bye or out that week aren't ranked
      .sort((a, b) => b.pts - a.pts || a.name.localeCompare(b.name)).slice(0, CHEAT_DEPTH[pos]);
    rows.forEach((x, i) => { x.rank = i + 1; });
    out[pos] = hideOthers ? rows.filter(x => x.status === 'mine' || (vs === 'free' ? x.status === 'free' : x.status === 'vs')) : rows;
  }
  return { byPos: out, week: w, weeks };
}
