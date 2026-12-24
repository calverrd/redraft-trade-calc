// Cheat Sheet (owner, Dec 19; modelled on FantasyPros' cheat sheets): every position ranked by this league's projections,
// rest of season or one week, each player marked as yours, the compared team's, a free agent or another team's.
// Reads only the value table (engines/trade.js) and its projections (engines/vorp.js buildProjections).

export const CHEAT_POS = ['QB', 'RB', 'WR', 'TE', 'K', 'DST'];
// players listed per position: about two starters a team at the deep positions in a 12-team league (judgement)
export const CHEAT_DEPTH = { QB: 40, RB: 80, WR: 100, TE: 40, K: 32, DST: 32 };

/**
 * table: buildValueTable's result. mode: 'ros' | 'week'. week: a fantasy week in table.proj.weeks (mode 'week').
 * mine: your teamId (or null). vs: 'free' (free agents) or a teamId to compare with. synced: false (no league) marks
 * nobody: every status is 'none'.
 * Returns {pos: [{rank, id, name, nflTeam, pts, status, owner, bye}]}, status 'mine' | 'vs' | 'free' | 'other' | 'none',
 * bye = the first remaining fantasy week his NFL team has no game, i.e. no projected player on that team scores (ROS
 *   mode only; a week he alone is out, injured or suspended, isn't a bye; a weekly sheet leaves out anyone without a game).
 * started(id) (weekly mode, optional): his game that week has kicked off, so he can't be put in anymore and isn't listed (Dec 22).
 * hideOthers drops 'other' rows (and 'free' rows when comparing with a team). Ranks count every player, hidden or not.
 */
export function cheatSheet(table, { mode = 'ros', week = null, mine = null, vs = 'free', hideOthers = false, synced = true, started = null } = {}) {
  const proj = table.proj, weeks = proj.weeks || [];
  // weeks each NFL team plays: any of its projected players scoring that week
  const plays = new Map();
  for (const p of Object.values(proj.players)) for (const w of weeks) if ((p.weekly[w] || 0) > 0) {
    if (!plays.has(p.nflTeam)) plays.set(p.nflTeam, new Set()); plays.get(p.nflTeam).add(w);
  }
  const w = mode === 'week' ? (weeks.includes(week) ? week : proj.nextWeek ?? weeks[0] ?? null) : null;
  const out = {};
  for (const pos of CHEAT_POS) {
    const rows = table.rows.filter(r => r.pos === pos && proj.players[r.id] && !(w == null && proj.players[r.id].weekOnly) && !(w != null && started?.(w, r.id))).map(r => {   // weekOnly (vorp.js): no rest-of-season number until he's played
      const p = proj.players[r.id];
      const pts = mode === 'week' ? (w == null ? 0 : p.weekly[w] || 0) : p.ros || 0;
      // the schedule's byes when the projections carry them (a game already played this week isn't a bye); else a
      // week no projected player on his team scores
      const games = plays.get(p.nflTeam), sb = proj.byes?.[p.nflTeam];
      const byeWeek = sb ? weeks.find(x => sb.includes(x)) ?? null : p.nflTeam && games ? weeks.find(x => !games.has(x)) ?? null : null;
      const status = !synced ? 'none' : r.owner == null ? 'free' : r.owner === mine ? 'mine' : r.owner === vs ? 'vs' : 'other';
      return { id: r.id, name: r.name, nflTeam: r.nflTeam, pts, status, owner: r.owner, bye: mode === 'week' ? null : byeWeek, injury: p.injury || null, missed: p.lastWeekTag || null };
    }).filter(x => x.pts > 0)   // weekly: players on a bye or out that week aren't ranked
      .sort((a, b) => b.pts - a.pts || a.name.localeCompare(b.name)).slice(0, CHEAT_DEPTH[pos]);
    rows.forEach((x, i) => { x.rank = i + 1; });
    out[pos] = hideOthers && synced ? rows.filter(x => x.status === 'mine' || (vs === 'free' ? x.status === 'free' : x.status === 'vs')) : rows;
  }
  return { byPos: out, week: w, weeks };
}
