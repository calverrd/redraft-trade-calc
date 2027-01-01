// League page math (CLAUDE.md §4 #league): standings, all-play, Monte Carlo playoff odds, remaining strength of
// schedule, power rankings and the playoff-weeks matrix. A week counts as played once the league's current week is
// past it (the current week's games may still be going).
import { fantasyWeeks, playoffRounds } from './vorp.js?v=c2444648';
import { teamWeek } from './lineup.js?v=2f55d2d9';
import { easternDay } from './gameClock.js?v=a6614dfd';

export const playedRows = state => {
  const { regEnd } = fantasyWeeks(state.settings);
  return state.matchups.filter(m => m.week < state.currentWeek && m.week <= regEnd);
};

/** Standings from the platform's own records: wins (a tie is half), then points for. */
export function standings(state) {
  const pct = t => { const g = t.record.wins + t.record.losses + t.record.ties; return g ? (t.record.wins + t.record.ties / 2) / g : 0; };
  return [...state.teams].sort((a, b) => pct(b) - pct(a) || b.record.wins - a.record.wins || b.pf - a.pf || a.name.localeCompare(b.name))
    .map((t, i) => ({ rank: i + 1, team: t, pct: pct(t) }));
}

/** All-play: every played week, each team against every other team's score that week. luck = actual wins minus the
 *  wins its all-play rate would give over the games it played. */
export function allPlay(state) {
  const out = Object.fromEntries(state.teams.map(t => [t.teamId, { w: 0, l: 0, t: 0, games: 0, actual: 0 }]));
  const byWeek = groupBy(playedRows(state), m => m.week);
  for (const rows of Object.values(byWeek)) {
    for (const r of rows) {
      const o = out[r.teamId]; if (!o) continue;
      for (const s of rows) if (s !== r) { if (r.points > s.points) o.w++; else if (r.points < s.points) o.l++; else o.t++; }
      const opp = rows.find(s => s !== r && s.matchupId === r.matchupId);
      if (opp) { o.games++; o.actual += r.points > opp.points ? 1 : r.points === opp.points ? 0.5 : 0; }
    }
  }
  for (const o of Object.values(out)) {
    const n = o.w + o.l + o.t;
    o.pct = n ? (o.w + o.t / 2) / n : 0;
    o.luck = o.actual - o.pct * o.games;
  }
  return out;
}

/** Weekly results a team gets (2 in leagues that also play the median) and the weeks the platform's records already count: they can move on
 *  before its week number does, on Tuesdays. */
export function recorded(state) {
  const all = state.teams.map(t => t.record.wins + t.record.losses + t.record.ties).sort((a, b) => a - b), games = all[Math.floor(all.length / 2)] || 0;   // the middle team: a commissioner can add a win to one
  const past = Math.max(0, state.currentWeek - 1), per = state.settings.median ? 2 : past > 1 ? Math.max(1, Math.round(games / past)) : 1;
  return { per, weeks: past > 1 || state.settings.median ? Math.floor(games / per) : past };
}

/** Remaining regular-season pairings: {week: [[teamA, teamB], ...]}. */
export function remainingSchedule(state) {
  const { regEnd } = fantasyWeeks(state.settings), out = {}, from = Math.max(state.currentWeek, recorded(state).weeks + 1);
  const rows = state.matchups.filter(m => m.week >= from && m.week <= regEnd);
  for (const [w, list] of Object.entries(groupBy(rows, m => m.week))) {
    const pairs = [];
    for (const [, g] of Object.entries(groupBy(list, m => m.matchupId))) if (g.length === 2) pairs.push([g[0].teamId, g[1].teamId]);
    if (pairs.length) out[w] = pairs;
  }
  return out;
}

/** Each team's weekly scoring: the mean of its played weeks, and one league-wide spread around each team's own mean
 *  (Bessel-corrected for one mean per team). From dynasty-trade-calc's playoff model, where the corrected spread was
 *  tested on 960 real head-to-head games (log loss 0.553 -> 0.525). Until there are 10 more team-games than teams,
 *  the dynasty site's stand-in spread of 22 points is used (its NUMBERS.md P7: hand-set, only for the first weeks). */
export const SPREAD_STAND_IN = 22;
/** A team's average is pulled toward the league's as if it had played this many extra average games, and the odds allow
 *  for how uncertain it still is. Fit on 390 real matchups of the owner's Sleeper league (2019-2026, each week predicted
 *  from the weeks before it): log loss 0.668 with no pull, 0.657 at 4, and nearly flat from 2 to 6
 *  (docs/reports/accuracy.md). */
export const MEAN_PULL_GAMES = 4;
export function teamScoring(state) {
  const pts = {};
  for (const r of playedRows(state)) (pts[r.teamId] ||= []).push(r.points);
  const all = Object.values(pts).flat(), lm = mean(all);
  let ss = 0, cnt = 0;
  for (const p of Object.values(pts)) { const m = mean(p); for (const x of p) { ss += (x - m) ** 2; cnt++; } }
  const n = Object.keys(pts).length;
  const spread = cnt > n + 10 ? Math.sqrt(ss / (cnt - n)) : SPREAD_STAND_IN;
  return Object.fromEntries(state.teams.map(t => {
    const p = pts[t.teamId] || [];
    return [t.teamId, { avg: p.length ? mean(p) : lm, mean: (p.reduce((a, x) => a + x, 0) + lm * MEAN_PULL_GAMES) / (p.length + MEAN_PULL_GAMES), meanSd: spread / Math.sqrt(p.length + MEAN_PULL_GAMES), sd: spread, games: p.length }];
  }));
}

/** (Dec 24) What each team should score a week from here on, for the odds: past scores and the lineup it can field now, projected (injuries, trades and pickups in it).
 *  mean = league's + past x (its own pulled average - league's) + now x (its projected week - league's): the average of fits on 278 public leagues of 2026 (0.49, 0.65) and 612 of 2025 (0.51, 0.48).
 *  meanSd and sd: what's left unexplained between teams and week to week, in units of the league's spread. Graded on other leagues: scripts/backtests/playoff_odds/. */
export const STRENGTH = { past: 0.5, now: 0.57, meanSd: 0.39, sd: 0.87 };
/** {teamId: projected points a week over the regular-season weeks left}, or null when there's nothing to go on (no projections yet, playoffs) or that hasn't been graded so early (proj.early,
 *  Weeks 1-3: it was on Weeks 6 to 12, scripts/backtests/playoff_odds/). A man whose game of the week under way is over counts his usual number there (had, engines/vorp.js; Jan 1 2027: he counted 0, so a
 *  team with Thursday's players fell in the odds and the rankings on Friday). had = false leaves him at 0: for what a trade adds, since nobody gets a game that has been played. */
export function projectedStrength(state, proj, { had = true } = {}) {
  const { regEnd } = fantasyWeeks(state.settings), weeks = proj?.inSeason && !proj.early ? proj.weeks.filter(w => w <= regEnd) : [];
  if (!weeks.length) return null;
  const val = w => id => { const p = proj.players[id]; return p ? { pos: p.pos, value: p.weekly[w] || (had && w === proj.weeks[0] && p.had) || 0 } : null; };
  const out = Object.fromEntries(state.teams.map(t => [t.teamId, mean(weeks.map(w => teamWeek([...t.roster, ...t.ir], val(w), state.settings.starterSlots, null).total))]));
  return Object.values(out).every(x => x > 0) ? out : null;
}
export function withStrength(sc, now) {
  const ids = Object.keys(sc), lm = mean(ids.map(id => sc[id].mean)), ln = mean(ids.map(id => now[id]));
  return Object.fromEntries(ids.map(id => [id, { ...sc[id], mean: lm + STRENGTH.past * (sc[id].mean - lm) + STRENGTH.now * (now[id] - ln), meanSd: STRENGTH.meanSd * sc[id].sd, sd: STRENGTH.sd * sc[id].sd }]));
}

/** Remaining strength of schedule: the average weekly points of each team's remaining regular-season opponents. */
export function remainingSos(state) {
  const sc = teamScoring(state), sched = remainingSchedule(state), out = {};
  for (const t of state.teams) {
    const opps = Object.values(sched).flatMap(pairs => pairs.filter(p => p.includes(t.teamId)).map(p => (p[0] === t.teamId ? p[1] : p[0])));
    out[t.teamId] = { games: opps.length, oppAvg: opps.length ? mean(opps.map(o => sc[o].avg)) : null };
  }
  return out;
}

// 10,000 simulated seasons: the playoff odds move by under half a point between runs at that size.
export const SIMS = 10000;

/** Is a finish in the top `spots` already certain ('in') or out of reach ('out')? Each team can still win or lose every result it has left, and
 *  points for can break a tie either way. A little cautious: a schedule can settle it sooner. */
export function certain(teams, wins, left, spots) {
  return Object.fromEntries(teams.map(id => {
    const others = teams.filter(t => t !== id), reach = others.filter(t => wins[t] + left >= wins[id]).length, ahead = others.filter(t => wins[t] > wins[id] + left).length;
    return [id, reach < spots ? 'in' : ahead >= spots ? 'out' : null];
  }));
}

/** Can the league's teams still trade? {open, lastWeek, until}, or null when its settings don't say (a league saved before Dec 24 has none until its next sync). Sleeper gives a week, and trades
 *  go through until its Monday's over: 3,407 real trades in 840 leagues with a deadline, 2025 and 2026, 3 of them later. ESPN gives a time. */
export function tradeWindow(state, now = Date.now()) {
  const t = state?.settings?.trades; if (!t) return null;
  return { open: !t.off && !(t.lastWeek && state.currentWeek > t.lastWeek) && !(t.until && now > t.until), off: !!t.off, lastWeek: t.lastWeek || null, until: t.until || null };
}

/** What a page about trades says when none can go through this season, or null. (Dec 23, audit: Buy & Sell and the Trade Calc went on as if trades were open.) */
export function deadlinePassed(state, now = Date.now()) {
  const w = tradeWindow(state, now); if (!w || w.open || state.currentWeek > 18) return null;
  return w.off ? 'Trades are turned off in your league.' : `Your league's trade deadline was ${w.lastWeek ? `week ${w.lastWeek}` : new Date(w.until).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}, so no trade can go through this season.`;
}

/** Is the league split into divisions? (ESPN lists one division for a league that isn't.) */
export const splitLeague = settings => (settings.divisions || []).length > 1;

/** The seeds of a league with divisions: each division's best team first, then everybody else by the table (Sleeper's rule, and ESPN's usual one). table: team ids, best first; divOf: id -> its division.
 *  (Jan 1, 2027) In 955 finished Sleeper leagues with divisions this named the real bracket in 92 of 100, the overall table in 80; where they differ it was right 124 times and the table 8 (the dynasty repo's big_leagues/, lab J158).
 *  More divisions than places: the best of the winners (right in 9 of the 10 such league seasons there, the table in 1; the checker, Jan 1). A team without a division: the table as it is. */
export function winnersFirst(table, divOf) {
  if (table.some(id => divOf[id] == null)) return table;
  const seen = new Set(), best = table.filter(id => !seen.has(divOf[id]) && seen.add(divOf[id])); return [...best, ...table.filter(id => !best.includes(id))];
}

/** Monte Carlo playoff odds over the remaining regular season. Seeds by wins, then points for (Sleeper's tiebreak;
 *  ESPN leagues can set others), each division's winner first where the league has divisions (winnersFirst). Seeded, so a page shows the same odds
 *  on every load. Once the regular season is over: the platform's own playoff field (state.bracket), else the final table.
 *  (Dec 22) settled: 'in' / 'out' when nothing left can change it, so the page never says 100% or 0% before that. A week whose games are all
 *  over (clock) counts its real scores, not simulated ones, even before the platform moves on. Leagues where every team also plays the week's
 *  median (settings.median) get that second result in the simulation too.
 *  (Gemini, Dec 22) A league split into divisions: nobody is settled before the bracket is set, and once the games are over there are no odds until
 *  then (waiting: true). Sleeper and ESPN put division winners in first, and leagues have rules of their own: in six real seasons, "by record" and
 *  "division winners first" named the same teams every time, and 12 of the 120 teams were in or out against both (docs/reports/season-moments.md).
 *  (Jan 1 2027) at: the share of the simulated seasons a team ends in each place of the regular-season table, first place first (by record, then points). Once the season is over: its place in the final table.
 *  draft: how the next rookie draft goes by a final table, (table, { id: { w, pf } }) => team ids, the first pick's first. Then slot: the share of the seasons a team ends up with each pick. The dynasty page prices
 *  this year's firsts with it (its labs J152 and J158). */
export function playoffOdds(state, { sims = SIMS, seed = 20261219, clock = null, strength = null, draft = null } = {}) {
  const P = state.settings.playoffs, teams = state.teams.map(t => t.teamId), { regEnd } = fantasyWeeks(state.settings);
  const sched = remainingSchedule(state), past = teamScoring(state), sc = strength && state.teams.every(t => Number.isFinite(strength[t.teamId])) ? withStrength(past, strength) : past;
  const weeks = Object.keys(sched);
  // status: 'final' once the regular season is over; 'preseason' before Week 1; 'no_schedule' mid-season with no
  // remaining pairings to simulate (odds not shown); 'no_playoffs' in a league that plays none; else 'simulated'
  const final = state.currentWeek > regEnd || (regEnd > 0 && recorded(state).weeks >= regEnd);
  const status = final ? 'final' : weeks.length ? 'simulated' : state.currentWeek === 0 ? 'preseason' : 'no_schedule';
  const none = more => ({ odds: Object.fromEntries(teams.map(id => [id, { playoff: null, bye: null, avgSeed: null, at: null }])), weeksLeft: 0, sims: 0, final: false, status, ...more });
  if (P.startWeek === 0 && P.teams === 0) return none({ status: 'no_playoffs' });   // (Dec 23, audit) a league without playoffs has no odds, seeds or byes
  if (status === 'preseason' || status === 'no_schedule') return none();
  const split = splitLeague(state.settings), divOf = Object.fromEntries(state.teams.map(t => [t.teamId, t.division]));
  const base = Object.fromEntries(state.teams.map(t => [t.teamId, { w: t.record.wins + t.record.ties / 2, pf: t.pf }]));
  const rank = cur => [...teams].sort((x, y) => cur[y].w - cur[x].w || cur[y].pf - cur[x].pf || String(x).localeCompare(String(y)));
  if (final) {
    if (split && !state.bracket?.teams?.length) return none({ final, waiting: true });
    const table = rank(base), B = state.bracket, field = B?.teams?.length ? B.teams : table.slice(0, P.teams), known = !B?.teams?.length || B.seeded;
    const odds = Object.fromEntries(teams.map(id => { const i = field.indexOf(id), inn = i >= 0, bye = inn && (B?.byes ? B.byes.includes(id) : i < P.byes); return [id, { playoff: +inn, bye: +bye, avgSeed: !inn ? table.indexOf(id) + 1 : known ? i + 1 : null, at: teams.map((_, j) => +(j === table.indexOf(id))), settled: inn ? 'in' : 'out', settledBye: bye ? 'in' : 'out' }]; }));
    if (draft) draft(table, base).forEach((id, i) => { odds[id].slot = teams.map((_, j) => +(j === i)); });
    return { odds, weeksLeft: 0, sims: 1, final, status };
  }
  // weeks whose games are all over, read from the platform since: their real scores
  const pts = {}; for (const m of state.matchups) if (sched[m.week]) (pts[m.week] ||= {})[m.teamId] = m.points;
  const real = new Set(weeks.filter(w => clock?.weekOver(w) && easternDay(new Date(state.syncedAt)) > clock.lastDate(w)));
  const half = Math.floor(teams.length / 2), median = !!state.settings.median;
  const play = (cur, w, score) => {   // one week's games, and the week's median where the league plays it
    const got = [];
    for (const [a, b] of sched[w]) {
      const [pa, pb] = score(a, b); got.push([a, pa], [b, pb]);
      cur[a].pf += pa; cur[b].pf += pb;
      const d = pa > pb ? 1 : pa < pb ? 0 : 0.5; cur[a].w += d; cur[b].w += 1 - d;   // a real score can be a tie: half a win each
    }
    if (median) got.sort((x, y) => y[1] - x[1]).slice(0, half).forEach(([id]) => { cur[id].w++; });
  };
  for (const w of real) play(base, w, (a, b) => [pts[w][a], pts[w][b]]);
  if (split && real.size === weeks.length) return none({ waiting: true });
  const left = weeks.filter(w => !real.has(w)), out = Object.fromEntries(teams.map(id => [id, { playoff: 0, bye: 0, seedSum: 0, at: teams.map(() => 0), ...(draft && { slot: teams.map(() => 0) }) }]));
  const n = left.length ? sims : 1;   // nothing left to play: one "simulation" (no games) is the final table
  const rnd = mulberry32(seed);
  for (let s = 0; s < n; s++) {
    const cur = Object.fromEntries(teams.map(id => [id, { w: base[id].w, pf: base[id].pf }]));
    // each simulated season first draws how good every team really is, then plays its games
    const mu = Object.fromEntries(teams.map(id => [id, sc[id].mean + sc[id].meanSd * gauss(rnd)]));
    for (const w of left) play(cur, w, (a, b) => [mu[a] + sc[a].sd * gauss(rnd), mu[b] + sc[b].sd * gauss(rnd)]);
    const table = rank(cur); table.forEach((id, i) => { out[id].at[i]++; }); if (draft) draft(table, cur).forEach((id, i) => { out[id].slot[i]++; });
    (split ? winnersFirst(table, divOf) : table).forEach((id, i) => {
      if (i < P.teams) out[id].playoff++;
      if (i < P.byes) out[id].bye++;
      out[id].seedSum += i + 1;
    });
  }
  const wins = Object.fromEntries(teams.map(id => [id, base[id].w])), more = left.length * (median ? 2 : 1), table = rank(base);
  const sure = spots => (split ? {} : left.length ? certain(teams, wins, more, spots) : Object.fromEntries(table.map((id, i) => [id, i < spots ? 'in' : 'out'])));
  const inn = sure(P.teams), bye = sure(P.byes);
  for (const [id, o] of Object.entries(out)) { o.playoff /= n; o.bye /= n; o.avgSeed = o.seedSum / n; delete o.seedSum; o.at = o.at.map(x => x / n); if (draft) o.slot = o.slot.map(x => x / n); o.settled = inn[id]; o.settledBye = P.byes ? bye[id] : 'out'; }
  return { odds: out, weeksLeft: left.length, sims: n, final, status, roster: sc !== past, started: left.filter(w => clock?.anyStarted(Number(w))).map(Number) };
}
/** Chances as the pages write them: 100% and 0% only once nothing left can change it (settled: 'in' / 'out'); every simulated season agreeing isn't enough. */
export const pctTxt = (x, settled) => (x == null ? '—' : settled === 'in' ? '100%' : settled === 'out' ? '0%' : x >= 0.995 ? '>99%' : x < 0.005 ? '<1%' : `${Math.round(x * 100)}%`);

/** (Dec 31, 2026) What a trade does to the chance of the playoffs: the same simulated seasons with the rosters as they are and as they'd be ({before, after}: playoffOdds), or null when there's
 *  nothing left to simulate or no projections to tell the rosters apart. moves: Map player id -> the team that gets him. In the odds a point of projected lineup counts STRENGTH.now of a
 *  point, beside the points a team has scored; those were scored without the men it gets now, so what a trade adds to the lineup counts TRADE_POINT (Jan 1, 2027; the dynasty repo's
 *  scripts/backtests/move_worth and fresh_leagues: in 1,179 finished leagues of 2021-2025 a projected point a week gained by trade brought 1.10, between 1.03 and 1.18).
 *  After the trade is made the League tab weighs the new lineup like any other, so its odds move less than was said here until the new men have scored. */
export const TRADE_POINT = 1;
export function tradeOdds(state, proj, moves, { clock = null, before = null } = {}) {
  const run = s => { const strength = projectedStrength(s, proj); return strength && playoffOdds(s, { clock, strength }); }, was = before || run(state); if (was?.status !== 'simulated' || !was.weeksLeft || !was.roster) return null;
  const teams = state.teams.map(t => ({ ...t, roster: [...t.roster.filter(id => !moves.has(id)), ...[...moves].filter(([, to]) => to === t.teamId).map(([id]) => id)], ir: t.ir.filter(id => !moves.has(id)) }));
  const now = projectedStrength(state, proj), left = { had: false }, a = projectedStrength(state, proj, left), b = projectedStrength({ ...state, teams }, proj, left); if (!now || !a || !b) return null;
  const strength = Object.fromEntries(Object.keys(now).map(id => [id, now[id] + (b[id] - a[id]) * TRADE_POINT / STRENGTH.now]));
  return { before: was, after: playoffOdds({ ...state, teams }, { clock, strength }) };
}

/** Power rankings: each roster's best-lineup projection per remaining fantasy week, with the week-by-week matrix for
 *  the playoff weeks (actual points for weeks already played). progress(week): engines/gameClock.js weekInProgress for that week, or null; in a
 *  week that's under way a team counts what its starters have scored plus the best of who's still to play (Dec 22: Monday's partial scores
 *  used to stand as final ones, and players who had played counted 0). A team whose lineup, or a starter's points, haven't been read has no number for
 *  that week, and then no team's average counts it, so they all cover the same weeks (weeks; unread: the week left out, or null).
 *  (Jan 1 2027) The order, from Week 4 to the end of the regular season: what each team should score a week from here on, the playoff odds' own number (STRENGTH: points so far and the lineup it can
 *  field now), in `expected`. On 1,179 finished leagues it called which of two teams would score more the rest of the way right 74.8 times in 100, the lineup alone 73.5 (lab J150, power_rank/).
 *  Weeks 1-3 and the playoffs weren't tested: expected is null there and the order is the lineup's, as before. */
export function powerRankings(state, proj, { clock = null, progress = () => null } = {}) {
  const fw = fantasyWeeks(state.settings);
  const playoffWeeks = [];
  for (let w = fw.playoffStart; w <= fw.end; w++) playoffWeeks.push(w);
  const live = Object.fromEntries([proj.overWeek, ...proj.weeks.slice(0, 1)].filter(w => w != null).map(w => [w, progress(w)]));
  const over = w => w < state.currentWeek || !!(clock?.weekOver(w) && easternDay(new Date(state.syncedAt)) > clock.lastDate(w));
  // can team id's week in progress be counted? Its lineup was read, and the points of everyone in it who has started
  const can = (w, id) => !!live[w].of(id).spots?.every(s => !s.playerId || s.points != null || !live[w].started(s.playerId));
  const unread = Object.keys(live).map(Number).find(w => live[w] && !over(w) && !state.teams.every(t => can(w, t.teamId))) ?? null, counted = proj.weeks.filter(w => w !== unread);
  const rows = state.teams.map(t => {
    const ids = [...t.roster, ...t.ir];
    const week = w => teamWeek(ids, id => { const p = proj.players[id]; return p ? { pos: p.pos, value: (w === proj.overWeek ? p.over : p.weekly[w]) || 0 } : null; }, state.settings.starterSlots, live[w]?.of(t.teamId) || null).total;
    const ahead = counted.map(week);
    const matrix = playoffWeeks.map(w => {
      const game = state.matchups.find(m => m.teamId === t.teamId && m.week === w);
      if (w === unread && !can(w, t.teamId)) return { week: w, pts: null, actual: false, partial: false };
      if (over(w) || (w === proj.overWeek && !live[w])) return { week: w, pts: game && (over(w) || game.points > 0) ? game.points : null, actual: !!game && over(w), partial: !!game && !over(w) };
      if (w === proj.overWeek) return { week: w, pts: game ? week(w) : null, actual: false, partial: !!game };
      return { week: w, pts: proj.weeks.includes(w) ? week(w) : null, actual: false, partial: !!live[w]?.known };
    });
    return { team: t, perWeek: ahead.length ? mean(ahead) : 0, matrix, expected: null };
  });
  const now = projectedStrength(state, proj), sc = now && withStrength(teamScoring(state), now);
  const ranked = !!sc && rows.every(r => Number.isFinite(sc[r.team.teamId]?.mean) && sc[r.team.teamId].games > 0);
  if (ranked) for (const r of rows) r.expected = sc[r.team.teamId].mean;
  rows.sort((a, b) => (ranked ? b.expected - a.expected : 0) || b.perWeek - a.perWeek || a.team.name.localeCompare(b.team.name));
  rows.forEach((r, i) => { r.rank = i + 1; });
  return { rows, playoffWeeks, weeks: counted, unread, ranked };
}

// ---------- small helpers ----------
/** (Dec 24) The chance to win one week's game: normal(lead / spread), lead = points so far plus points still to come, his minus hers, spread = sqrt(WIN_V x the points both still have
 *  to come). WIN_V fit on 15,224 real games of 303 leagues (Weeks 5-13 of 2026), graded on 34,378 games of 700 others before Thursday, on Sunday morning, after the early games, after the
 *  late ones and before Monday: at each moment, of the games called 60%, 70%, 80% and so on, as many were won (within 3 points). The same on 34,540 games of 2025. scripts/backtests/win_chance/. */
export const WIN_V = 4.69;
/** A player in a game now: his points so far plus this much of his projection still to come. Nobody tells the page how much of the game is left; at halftime it's 0.46 of the projection on average (16,077
 *  player-games, 2022-2026), whatever he did before it. */
export const LIVE_SHARE = 0.5;
const NOT_OVER = 1e-9;   // not a chance anyone reads: it only keeps a game that's still on from being exactly 1 or 0. The page shows both as >99% and <1%
export function winChance(a, b) {   // {total: points so far + still to come, left: still to come}
  const lead = a.total - b.total, left = a.left + b.left;
  // (Dec 24, tab audit) 50 points up on Monday night with one of hers still playing rounded to exactly 1, which the page reads as "won" (and 1 - 1 as "lost")
  return left > 0 ? Math.min(1 - NOT_OVER, Math.max(NOT_OVER, normCdf(lead / Math.sqrt(WIN_V * left)))) : lead > 0 ? 1 : lead < 0 ? 0 : 0.5;
}
/** The same chance for a lineup worth `gain` points less than the best one, or null when the game's own chance isn't known. All that's left can be the gain: everybody still to play in the set lineup is out. */
export const chanceWithout = (me, opp, gain) => (me?.chance == null || me.left < gain - 1e-9 ? null : winChance({ total: me.total - gain, left: Math.max(0, me.left - gain) }, opp));
function normCdf(z) {   // Abramowitz and Stegun 26.2.17, good to 7 decimals
  const t = 1 / (1 + 0.2316419 * Math.abs(z)), q = Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI) * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? 1 - q : q;
}
/** One week's games: [{a, b}] with {teamId, total, left, chance} each. Best lineups by projection; once games are on (now = weekInProgress), the points the starters have plus the best of who's left.
 *  chance is null when a lineup or some points haven't been read, and in the first week of a two-week playoff round. */
export function weekGames(state, proj, w, now = null) {
  const val = id => { const p = proj.players[id]; return p ? { pos: p.pos, value: (w === proj.overWeek ? p.over : p.weekly[w]) || 0 } : null; }, P = state.settings.playoffs || {}, long = w >= P.startWeek && P.weeks > playoffRounds(P.teams);
  const side = id => {
    const t = state.teams.find(x => x.teamId === id), live = now?.of(id) || null; if (!t) return null;
    const L = teamWeek(t.roster, val, state.settings.starterSlots, live), scored = L.scored || 0;
    const mid = LIVE_SHARE * L.lineup.reduce((x, s) => x + (s.held && now.stateOf(s.id) === 'live' ? val(s.id)?.value || 0 : 0), 0);
    return { teamId: id, total: L.total + mid, left: L.total - scored + mid, sure: !(live && !live.spots) && !L.unread };
  };
  return Object.values(groupBy(state.matchups.filter(m => m.week === w && m.matchupId != null), m => m.matchupId)).filter(g => g.length === 2).map(g => {
    const [a, b] = g.map(m => side(m.teamId)); if (!a || !b) return null;
    const p = a.sure && b.sure && !long && a.total + b.total > 0 ? winChance(a, b) : null;
    return { a: { ...a, chance: p }, b: { ...b, chance: p == null ? null : 1 - p } };
  }).filter(Boolean);
}

/** Seeds in the order they meet: [1, 8, 4, 5, 2, 7, 3, 6] as indexes, null where a top seed has a bye. */
function bracketOrder(teams) {
  let o = [0]; const n = 2 ** playoffRounds(teams);
  while (o.length < n) { const m = 2 * o.length; o = o.flatMap(s => [s, m - 1 - s]); }
  return o.map(i => (i < teams ? i : null));
}
/** Weeks each playoff round takes, or null when there's no bracket: 1 each, 2 each, or a two-week final (playoffs.weeks). */
function roundWeeks(P) {
  const r = playoffRounds(P.teams); if (!r) return null;
  const w = P.weeks || r; return w === r ? Array(r).fill(1) : w === 2 * r ? Array(r).fill(2) : w === r + 1 ? [...Array(r - 1).fill(1), 2] : null;
}
/** (Dec 24) Once the playoffs are on: each team's chance to win the title, {id: 0-1}, or null when it can't be worked out (no bracket, two-week rounds, a week's games or lineups not read). Teams
 *  still in it by the playoff weeks' real scores, this round's games as they stand (weekGames), the rounds after by each team's projected lineup that week and winChance. A league that re-seeds after a
 *  round is taken to play the best seed left against the worst. progress(week): its games as they stand (gameClock.js weekInProgress), or null. */
export function titleOdds(state, proj, progress = () => null) {
  const P = state.settings.playoffs, lens = roundWeeks(P), field = state.bracket?.teams; if (!lens || lens.some(k => k > 1) || !field?.length || field.length !== P.teams) return null;
  const seed = Object.fromEntries(field.map((id, i) => [id, i])); let alive = [...field], r = 0;
  const games = w => Object.values(groupBy(state.matchups.filter(m => m.week === w && m.matchupId != null && alive.includes(m.teamId)), m => m.matchupId)).filter(g => g.length === 2);
  for (; r < lens.length && P.startWeek + r < state.currentWeek; r++) {
    const G = games(P.startWeek + r); if (!G.length || G.some(([a, b]) => !(a.points !== b.points))) return null;
    const lost = G.map(([a, b]) => (a.points < b.points ? a.teamId : b.teamId)); alive = alive.filter(id => !lost.includes(id));
  }
  const none = Object.fromEntries(state.teams.map(t => [t.teamId, 0])), want = 2 ** (lens.length - r);
  if (r === lens.length) return alive.length === 1 ? { ...none, [alive[0]]: 1 } : null;
  const w = P.startWeek + r, G = weekGames(state, proj, w, progress(w)).filter(g => alive.includes(g.a.teamId) && alive.includes(g.b.teamId)), busy = G.flatMap(g => [g.a.teamId, g.b.teamId]);
  if (G.some(g => g.a.chance == null) || G.length + (alive.length - busy.length) !== want / 2) return null;
  let on = [...G.map(g => ({ [g.a.teamId]: g.a.chance, [g.b.teamId]: g.b.chance })), ...alive.filter(id => !busy.includes(id)).map(id => ({ [id]: 1 }))];
  const best = d => Math.min(...Object.keys(d).map(id => seed[id])), val = x => id => { const p = proj.players[id]; return p ? { pos: p.pos, value: p.weekly[x] || 0 } : null; };
  // who meets whom next: the bracket's own halves when this round's games fit them, else best seed against worst
  const slot = Object.fromEntries(bracketOrder(P.teams).map((i, k) => [field[i], Math.floor(k / 2 ** (r + 1))])), fits = on.every(d => new Set(Object.keys(d).map(id => slot[id])).size === 1) && new Set(on.map(d => slot[Object.keys(d)[0]])).size === on.length;
  on.sort((a, b) => (fits ? slot[Object.keys(a)[0]] - slot[Object.keys(b)[0]] : best(a) - best(b)));
  if (!fits) on = on.length === 4 ? [on[0], on[3], on[1], on[2]] : on;
  for (let x = w + 1; on.length > 1; x++) {
    const tot = {}, pts = id => (tot[id] ??= teamWeek(state.teams.find(t => t.teamId === id).roster, val(x), state.settings.starterSlots, null).total), next = [];
    for (let i = 0; i < on.length; i += 2) { const d = {}; for (const [a, pa] of Object.entries(on[i])) for (const [b, pb] of Object.entries(on[i + 1])) { const q = winChance({ total: pts(a), left: pts(a) }, { total: pts(b), left: pts(b) }); d[a] = (d[a] || 0) + pa * pb * q; d[b] = (d[b] || 0) + pa * pb * (1 - q); } next.push(d); }
    on = next;
  }
  return { ...none, ...on[0] };
}

export function mulberry32(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function gauss(rnd) { let u = 0; while (u === 0) u = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd()); }
const mean = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
function groupBy(a, f) { const o = {}; for (const x of a) (o[f(x)] ||= []).push(x); return o; }
