// League page math (CLAUDE.md §4 #league): standings, all-play, Monte Carlo playoff odds, remaining strength of
// schedule, power rankings and the playoff-weeks matrix. A week counts as played once the league's current week is
// past it (the current week's games may still be going).
import { fantasyWeeks } from './vorp.js?v=fe969df6';
import { optimalLineup } from './lineup.js?v=ccfdee7c';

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

/** Remaining regular-season pairings: {week: [[teamA, teamB], ...]}. */
export function remainingSchedule(state) {
  const { regEnd } = fantasyWeeks(state.settings), out = {};
  const rows = state.matchups.filter(m => m.week >= state.currentWeek && m.week <= regEnd);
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

/** Monte Carlo playoff odds over the remaining regular season. Seeds by wins, then points for (Sleeper's tiebreak;
 *  ESPN leagues can set others). Division winners aren't given automatic spots. Seeded, so a page shows the same odds
 *  on every load. */
export function playoffOdds(state, { sims = SIMS, seed = 20261219 } = {}) {
  const P = state.settings.playoffs, teams = state.teams.map(t => t.teamId);
  const sched = remainingSchedule(state), sc = teamScoring(state);
  const weeks = Object.keys(sched);
  // status: 'final' once the regular season is over; 'preseason' before Week 1; 'no_schedule' mid-season with no
  // remaining pairings to simulate (odds not shown); else 'simulated'
  const final = state.currentWeek > fantasyWeeks(state.settings).regEnd;
  const status = final ? 'final' : weeks.length ? 'simulated' : state.currentWeek === 0 ? 'preseason' : 'no_schedule';
  if (status === 'preseason' || status === 'no_schedule')
    return { odds: Object.fromEntries(teams.map(id => [id, { playoff: null, bye: null, avgSeed: null }])), weeksLeft: 0, sims: 0, final: false, status };
  const base = Object.fromEntries(state.teams.map(t => [t.teamId, { w: t.record.wins + t.record.ties / 2, pf: t.pf }]));
  const out = Object.fromEntries(teams.map(id => [id, { playoff: 0, bye: 0, seedSum: 0 }]));
  const n = final ? 1 : sims;   // regular season over: one "simulation" (no games) is the final table
  const rnd = mulberry32(seed);
  for (let s = 0; s < n; s++) {
    const cur = Object.fromEntries(teams.map(id => [id, { w: base[id].w, pf: base[id].pf }]));
    // each simulated season first draws how good every team really is, then plays its games
    const mu = final ? null : Object.fromEntries(teams.map(id => [id, sc[id].mean + sc[id].meanSd * gauss(rnd)]));
    for (const w of weeks) for (const [a, b] of sched[w]) {
      const pa = mu[a] + sc[a].sd * gauss(rnd), pb = mu[b] + sc[b].sd * gauss(rnd);
      cur[a].pf += pa; cur[b].pf += pb;
      if (pa > pb) cur[a].w++; else cur[b].w++;
    }
    const order = [...teams].sort((x, y) => cur[y].w - cur[x].w || cur[y].pf - cur[x].pf || String(x).localeCompare(String(y)));
    order.forEach((id, i) => {
      if (i < P.teams) out[id].playoff++;
      if (i < P.byes) out[id].bye++;
      out[id].seedSum += i + 1;
    });
  }
  for (const o of Object.values(out)) { o.playoff /= n; o.bye /= n; o.avgSeed = o.seedSum / n; delete o.seedSum; }
  return { odds: out, weeksLeft: weeks.length, sims: n, final, status };
}

/** Power rankings: each roster's best-lineup projection per remaining fantasy week, with the week-by-week matrix for
 *  the playoff weeks (actual points for weeks already played). */
export function powerRankings(state, proj) {
  const fw = fantasyWeeks(state.settings);
  const playoffWeeks = [];
  for (let w = fw.playoffStart; w <= fw.end; w++) playoffWeeks.push(w);
  const rows = state.teams.map(t => {
    const ids = [...t.roster, ...t.ir];
    const week = w => optimalLineup(ids, id => { const p = proj.players[id]; return p ? { pos: p.pos, value: p.weekly[w] || 0 } : null; }, state.settings.starterSlots).total;
    const ahead = proj.weeks.map(week);
    const matrix = playoffWeeks.map(w => {
      const played = state.matchups.find(m => m.teamId === t.teamId && m.week === w && (w < state.currentWeek || (w === proj.overWeek && m.points > 0)));
      if (played) return { week: w, pts: played.points, actual: true };
      return { week: w, pts: proj.weeks.includes(w) ? week(w) : null, actual: false };
    });
    return { team: t, perWeek: ahead.length ? mean(ahead) : 0, matrix };
  });
  rows.sort((a, b) => b.perWeek - a.perWeek || a.team.name.localeCompare(b.team.name));
  rows.forEach((r, i) => { r.rank = i + 1; });
  return { rows, playoffWeeks };
}

// ---------- small helpers ----------
export function mulberry32(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function gauss(rnd) { let u = 0; while (u === 0) u = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd()); }
const mean = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
function groupBy(a, f) { const o = {}; for (const x of a) (o[f(x)] ||= []).push(x); return o; }
