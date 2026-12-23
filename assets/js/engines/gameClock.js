// Which NFL games have kicked off (Dec 22, season-moments check). The data files are built once a morning, so between a kickoff
// and the next morning only Sleeper's schedule knows a player can't be started, benched or picked up for this week anymore.
//
// Source: https://api.sleeper.app/schedule/nfl/regular/<season>, the feed the Stats page reads. One row a game: {status: 'pre_game' |
// 'in_game' | 'complete', date (US date), home, away, week}. No kickoff times, so Sleeper's own status decides; a game dated before today
// (Eastern) has been played even if its status is behind. A game still 'in_game' counts as on through the next day (a night game ends after
// midnight Eastern), not longer, so a status that never moves on can't hold the week open.
//
// state(week, team): 'pre' (not started) | 'live' (being played) | 'done' (over) | 'bye' (no game that week) | null (no such team).

const SITE_TEAM = { LA: 'LAR' };   // nflverse's code for the Rams (ROS model, proj.json) vs Sleeper's
const key = t => SITE_TEAM[t] || t;

/** Today's date in the NFL's time zone, "2026-12-27". */
export const easternDay = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);

/** The clock from Sleeper's schedule rows; null when there are none. */
export function gameClock(rows, now = new Date()) {
  if (!Array.isArray(rows) || !rows.length) return null;
  const today = easternDay(now), yesterday = easternDay(new Date(now - 24 * 60 * 60 * 1000)), games = new Map(), at = new Map(), on = new Map(), teams = new Set();
  for (const g of rows) {
    const w = Number(g?.week); if (!w || !g.home || !g.away) continue;
    const s = g.status === 'in_game' && String(g.date) >= yesterday ? 'live' : /^(complete|cancell?ed)$/.test(g.status) || String(g.date) < today ? 'done' : 'pre';
    if (!games.has(w)) games.set(w, []);
    games.get(w).push({ state: s, date: String(g.date), home: key(g.home), away: key(g.away) });
    for (const t of [g.home, g.away]) { at.set(`${w}|${key(t)}`, s); on.set(`${w}|${key(t)}`, String(g.date)); teams.add(key(t)); }
  }
  return { live: true, ...clockOf((w, t) => at.get(`${w}|${key(t)}`) || (teams.has(key(t)) ? 'bye' : null), w => games.get(Number(w)) || [], (w, t) => on.get(`${w}|${key(t)}`) || '') };
}

/** The next best thing when the schedule can't be read: the morning's rest-of-season file, which lists each team's games still to play. It
 *  can't know about a game that has kicked off since. */
export function fileClock(ros) {
  if (!ros?.players) return null;
  const left = new Map();
  for (const p of Object.values(ros.players)) if (!left.has(key(p.team))) left.set(key(p.team), new Set(p.games || []));
  const byes = Object.fromEntries(Object.entries(ros.byes || {}).map(([t, ws]) => [key(t), ws]));
  return { live: false, ...clockOf((w, t) => { const g = left.get(key(t)); return !g ? null : g.has(Number(w)) ? 'pre' : (byes[key(t)] || []).includes(Number(w)) ? 'bye' : 'done'; },
    w => [...left.keys()].filter(t => !(byes[t] || []).includes(Number(w))).map(t => ({ state: left.get(t).has(Number(w)) ? 'pre' : 'done', date: '', home: t, away: t })),
    (w, t) => ros.lastGame?.[Object.keys(ros.lastGame || {}).find(x => key(x) === key(t))] || '') };
}

function clockOf(state, games, date) {
  return {
    state, games, date,   // date(week, team): the day of his team's game (US date), '' when it isn't known
    /** Has his team's game that week kicked off? */
    started: (w, t) => { const s = state(w, t); return s === 'live' || s === 'done'; },
    anyStarted: w => games(w).some(g => g.state !== 'pre'),
    weekOver: w => { const g = games(w); return g.length > 0 && g.every(x => x.state === 'done'); },
    lastDate: w => games(w).map(g => g.date).sort().pop() || ''
  };
}

/** Has a game kicked off that the saved league may not have the points of yet? Only dates are known, so any game started on or after the day of
 *  the last sync counts, and any being played now. */
export function playedSince(clock, week, syncedAt) {
  if (!clock?.live || !week || !syncedAt) return false;
  const day = easternDay(new Date(syncedAt));
  return clock.games(week).some(g => g.state === 'live' || (g.state !== 'pre' && g.date >= day));
}

/** This week's lineups as they stand, once its first game has kicked off (else null). teamOf(id): the NFL team he's on now, from Sleeper's
 *  player list, which is what Sleeper locks him by. of(teamId): what engines/lineup.js teamWeek needs. known: the league's lineups for that
 *  week were read (LeagueState lineups); without them a spot already used by someone who has played can't be told from an open one.
 *  fresh: false when the league couldn't be read again after a kickoff. Then its points for games since the last sync aren't real yet, and
 *  count as not known (null) instead of 0. */
export function weekInProgress({ state, clock, week, teamOf, fresh = true }) {
  if (!clock || week == null || !clock.anyStarted(week)) return null;
  const started = id => clock.started(week, teamOf(id)), teams = state?.lineups?.week === week ? state.lineups.teams : null, day = fresh || !state ? '' : easternDay(new Date(state.syncedAt));
  const spot = x => (day && x.playerId && started(x.playerId) && !(clock.date(week, teamOf(x.playerId)) < day) ? { ...x, points: null } : x);
  return { week, started, known: !!teams, stateOf: id => clock.state(week, teamOf(id)), of: teamId => ({ week, started, spots: teams?.[teamId]?.map(spot) || null }) };
}
