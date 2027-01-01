// Custom-scoring VORP (CLAUDE.md §3A).
//
// 1. Every player's projected points under the league's own scoring, from the rest-of-season model's per-game stat
//    lines (data/projections_ros.json: QB/RB/WR/TE). Kickers and defenses have no stat model, so they're valued from
//    the points they've actually scored in this league's lineups (league scoring already applied).
// 2. Replacement level per position from the league's starting slots: numTeams x each slot's count, with FLEX / SF
//    starts going to whichever eligible position has the best player left (the slot's `eligible` array decides, never
//    its name). The baseline is the best player left over once every start is filled.
//    Kickers and defenses: the league's average points per start instead (they're streamed; see buildProjections).
// 3. VORP = projected points - baseline. Only players who win a start can be above zero, so the count of positive
//    VORP is at most numTeams x starters, inside the draftable pool numTeams x (starters + bench).

import { nestedSlots, exactStarts } from './lineup.js?v=2f55d2d9';

import { extraPoints, EXTRA_KEYS, LINE_KEYS } from './extras.js?v=4c0430c8';

// nflverse team codes (ROS model, kdst.json) vs this site's (Sleeper DST ids): only the Rams differ
const SITE_TEAM = { LA: 'LAR' };
const NFLVERSE_TEAM = { LAR: 'LA' }, EDGE_TEAM = SITE_TEAM;   // the Stats page (edges.json) writes the Rams as this site does

export const DEFAULT_SETTINGS = {
  // used when no league is synced: a common 12-team PPR league
  numTeams: 12,
  scoring: { pass_yd: 0.04, pass_td: 4, pass_int: -2, pass_2pt: 2, rush_yd: 0.1, rush_td: 6, rush_2pt: 2, rec: 1, rec_yd: 0.1, rec_td: 6, rec_2pt: 2, fum_lost: -2 },
  starterSlots: [
    { slot: 'QB', count: 1, eligible: ['QB'] }, { slot: 'RB', count: 2, eligible: ['RB'] }, { slot: 'WR', count: 2, eligible: ['WR'] },
    { slot: 'TE', count: 1, eligible: ['TE'] }, { slot: 'FLEX', count: 1, eligible: ['RB', 'WR', 'TE'] },
    { slot: 'K', count: 1, eligible: ['K'] }, { slot: 'DST', count: 1, eligible: ['DST'] }
  ],
  benchSlots: 6, irSlots: 1,
  playoffs: { teams: 6, startWeek: 15, byes: 2 },
  keeper: { keepersPerTeam: 0, costType: 'round', costRule: '', maxYearsKept: null },
  auction: { budget: 200, minBid: 1 }
};

// The model's stat columns -> the Sleeper scoring keys they feed. Two-point conversions are one column in the model;
// a QB's count as passing ones, a RB's as rushing, WR/TE's as receiving (where nearly all of each come from).
const POS_BONUS_REC = { QB: 'bonus_rec_qb', RB: 'bonus_rec_rb', WR: 'bonus_rec_wr', TE: 'bonus_rec_te' };
const TWO_PT = { QB: 'pass_2pt', RB: 'rush_2pt', WR: 'rec_2pt', TE: 'rec_2pt' };
export function statKeys(stat, pos) {
  switch (stat) {
    case 'carries': return ['rush_att'];
    case 'targets': return [];
    case 'rec': return ['rec', POS_BONUS_REC[pos]];   // bonus_rec_te etc. are extra points per catch on top of rec
    case 'two_pt': return [TWO_PT[pos]];
    case 'rush_td': return pos === 'QB' ? ['rush_td', 'bonus_rush_td_qb'] : ['rush_td'];
    default: return [stat];
  }
}

/** Points per game from one per-game stat line ({stat: value}) under `scoring`; what the line has no column for (first downs, long plays, yardage bonuses...) is
 *  worked out from what it has (extras.js). */
export function scoreLine(line, pos, scoring) {
  let pts = 0;
  for (const [stat, v] of Object.entries(line)) for (const k of statKeys(stat, pos)) if (k && scoring[k]) pts += v * scoring[k];
  return pts + extraPoints({ ...line, rush_att: line.carries ?? line.rush_att ?? 0 }, pos, scoring, LINE_KEYS);
}

// Offensive scoring keys the projections can't cover (a kick returner's yards, a fumble recovered...): listed so the
// page can say their points aren't in them. Defense, kicker and IDP keys don't apply to the stat model.
const OFFENSE_KEY = /^(pass_|rush_|rec|bonus_(pass|rush|rec|fd)|fum$|fum_lost)/;
export function unprojectedKeys(scoring, stats) {
  const used = new Set(LINE_KEYS);
  for (const s of stats) for (const pos of ['QB', 'RB', 'WR', 'TE']) for (const k of statKeys(s, pos)) used.add(k);
  return Object.entries(scoring).filter(([k, v]) => v && OFFENSE_KEY.test(k) && !used.has(k) && !/^fum_re[ct]/.test(k)).map(([k]) => k).sort();
}

/** Playoff rounds: log2 of the bracket filled to a power of two. */
export const playoffRounds = teams => (teams >= 2 ? Math.ceil(Math.log2(teams)) : 0);
/** The fantasy season's weeks: regular season ends the week before the playoffs; the playoffs run playoffs.weeks weeks (leagues with two-week
 *  rounds or a two-week final), else one week per round. */
export function fantasyWeeks(settings) {
  const p = settings.playoffs || {};
  if (p.startWeek === 0 && p.teams === 0) return { regEnd: 18, playoffStart: 19, end: 18 };   // no playoffs (Dec 23, audit): Week 18 is a regular week too
  const start = p.startWeek > 1 ? p.startWeek : 15;
  const rounds = playoffRounds(p.teams), weeks = rounds ? p.weeks || rounds : 0;
  return { regEnd: start - 1, playoffStart: start, end: Math.min(18, start + weeks - 1) };
}

// K/DST per-start averages are shrunk toward the position's average by this many made-up average starts, so one big
// week doesn't make a kicker look elite. 3 is a judgement call (about a quarter of a season's starts), not fitted.
export const KDST_SHRINK_STARTS = 3;

/** K and DST points per start in this league's played weeks: {id: {perGame, starts}}. */
export const kdstRates = state => kdstStats(state).rates;
/** The same, plus each position's league-wide average points per start ({rates, posAvg}). */
export function kdstStats(state) {
  if (!state) return { rates: {}, posAvg: {} };
  const played = new Set(state.matchups.filter(m => m.week < state.currentWeek).map(m => m.week));
  const acc = {};
  for (const m of state.matchups) {
    if (!played.has(m.week)) continue;
    m.starters.forEach((id, j) => {
      const pos = state.players[id]?.pos;
      if (pos !== 'K' && pos !== 'DST') return;
      (acc[id] ||= { pos, pts: 0, n: 0 }); acc[id].pts += m.starterPoints[j] || 0; acc[id].n++;
    });
  }
  const posAvg = {};
  for (const pos of ['K', 'DST']) {
    const rows = Object.values(acc).filter(r => r.pos === pos), n = rows.reduce((a, r) => a + r.n, 0);
    posAvg[pos] = n ? rows.reduce((a, r) => a + r.pts, 0) / n : 0;
  }
  const out = {};
  for (const [id, r] of Object.entries(acc)) out[id] = { perGame: (r.pts + KDST_SHRINK_STARTS * posAvg[r.pos]) / (r.n + KDST_SHRINK_STARTS), starts: r.n };
  return { rates: out, posAvg };
}

/**
 * Projections for every player the ROS model covers, plus K/DST from the league's starts.
 * Returns {players: {id: {id, pos, nflTeam, perGame, avail, ppg, weekly: {week: pts}, ros}}, weeks, asofWeek, nextWeek, unprojected, extras}.
 *   ppg    = expected points per remaining team game (perGame x chance of playing)
 *   weekly = expected points in each remaining fantasy week (0 on a bye)
 *   ros    = the sum of weekly
 *   weekOnly = he hasn't played this season: this week's number only
 */
// Next week (Dec 19 and 21; measured in docs/reports/accuracy.md):
// - (Dec 22) Sleeper's projected stat line in this league's scoring (read live by model.js, as the Stats page does; data/sleeper_week.json when that
//   fails) plus the points a learned mix of Sleeper and our weekly
//   matchup model (data/proj.json: usage, Vegas, opponent, teammates out) adds or takes off: proj.json "m", in full PPR, made by
//   scripts/proj/mix.py. The same number as Proj on the Stats page and on the dynasty site (projOf in stats.html): other scoring keeps the same
//   points; for QBs where a passing TD pays 5+ they're scaled by Sleeper's 6-point number over its 4-point one, kept within 0.8-1.6. Tested on
//   2022-2025, each season by a model fit on earlier ones: squared error below the blend it replaces in 4 of 4 seasons; close start / sit pairs
//   57.3% right against the blend's 57.0% and Sleeper's 56.5% (2022-2026).
// - No "m" for him (an older file, a failed step): the blend, Sleeper(league) + share x (ours - Sleeper(same scoring as ours)), share per position
//   from the file (average miss 4.65 PPR points on 2026 Weeks 1-12; Sleeper 4.70, ours alone 4.81). Without Sleeper's line: ours, rescaled to
//   the league by his rest-of-season stat line. Without either: his rest-of-season rate.
// - (Dec 23) then the weather: this week's number moves by the percent the last projections run gave his position in that game (proj.json "wx", made by
//   scripts/proj/wx.py from the forecast, from 36 hours before kickoff; the Weather tab shows it). The same rule as Proj on the Stats page and on the dynasty
//   site, where it was tested: on 2022-2026 game-day forecasts it hadn't seen, better in 4 of 5 seasons, kickers 4 of 5. D/ST gets none.
// - Sleeper has him under a point (or not at all): its number stands. On Week 15, 99 such players our model gave 4.4
//   points a game averaged 0.1.
// - injury tags (data/depth.json): Out, IR, PUP, NFI, suspended or Doubtful = no points (Doubtful players played 1% of
//   the time, 139 reports, 2020-2025). A tag left over from a game already played says nothing about the next one, so an
//   Out or Doubtful tag counts from the Thursday after his team's last game (Wednesday brings the new week's first
//   practice reports); until then, and for a player on IR whom Sleeper projects to return, the projection decides. On a Monday, with the site on
//   the next week already, a tag on one of Monday night's teams is about tonight: it counts there and not for the next week (Dec 23).
// Later weeks: the rest-of-season model's rate x his chance of playing (it has the injury tags in it), moved part of the way to next week's number
// (LATER_W): the rate's expert ranks are from last Friday, next week's number knows who has been hurt since. A player who's out next week comes down
// too. (Until now the games he misses were added to the weeks after; in 2022-2025 that had such players at 6.5 points a game over the next weeks
// and they scored 4.2.)
// The projected weeks start with the first one that has at least half its teams still to play, so on Sunday night and
// Monday the site is on the coming week, not on the last game or two of the old one.
// How far later weeks follow next week's number: later = rate + up x gap when next week is higher, + down x gap when it's lower. Fit on 2021-2025
// (20,145 player-weeks, target: points a team game two to five weeks out); each season 2022-2025 by a fit on earlier ones: squared error -0.80
// [-0.98, -0.62] against the old rule, 4 of 4 seasons, better at every position. scripts/backtests/later_weeks/.
export const LATER_W = { QB: [0.15, 0.31], RB: [0.35, 0.28], WR: [0.25, 0.29], TE: [0.23, 0.30] };
export const laterRate = (pos, rate, next) => { const w = LATER_W[pos], gap = next - rate; return w && Number.isFinite(gap) ? Math.max(0, rate + (gap > 0 ? w[0] : w[1]) * gap) : rate; };
// The matchup in later weeks (data/edges.json, scripts/build_edges.mjs: the Stats page's Schedule Edge for his team's position group, full PPR): a player gets
// his share of it, by projected points. Two to four weeks out on 2022-2025 (23,181 player-weeks): squared error -0.38 [-0.55, -0.21] on top of the step above, 3 of 4
// seasons; the two together -1.13 [-1.47, -0.83], 4 of 4. A typical move is half a point.
const LONG_OUT = /^(IR|PUP|NFI|Sus)/i, WEEK_OUT = /^(Out|Doubtful)/i, SLEEPER_MIN = 1;
const PPR_SCORING = { pass_yd: 0.04, pass_td: 4, pass_int: -2, pass_2pt: 2, rush_yd: 0.1, rush_td: 6, rush_2pt: 2, rec: 1, rec_yd: 0.1, rec_td: 6, rec_2pt: 2, fum_lost: -2 };
const QB6_SCORING = { pass_yd: 0.04, pass_td: 6, pass_int: -4, rush_yd: 0.1, rush_td: 6, fum_lost: -2 };   // build_proj.py's 6-point QB number
export function injuryTag(news, id) { return news?.depth?.inj?.[id]?.[0] || news?.depth?.out?.[id] || null; }
const day = t => Math.floor(Date.parse(String(t).slice(0, 10)) / 864e5);
/** Is this Out / Doubtful tag about a game his team has already played? */
export function staleTag(tag, updatedAt, lastGame) {
  if (!tag || !WEEK_OUT.test(tag) || !lastGame || !updatedAt) return false;
  return day(updatedAt) < tagsFreshFrom(day(lastGame));
}
/** The day (since 1970) tags start to be about a team's next game: the Thursday (UTC) after its week's games, the first
 *  daily build after Wednesday's practice reports. Same day for every team in a week, so a Thursday-night player isn't
 *  ruled out of the next game over the weekend (Gemini, Dec 21). Two days are added first so that a Wednesday game
 *  (Christmas) waits for the following week's Thursday. 1970-01-01 was a Thursday, so Thursdays are multiples of 7.
 *  build_ros.py's tags_fresh_from() is the same rule. */
export const tagsFreshFrom = lastDay => Math.ceil((lastDay + 2) / 7) * 7;
/** His injury status for the week the site is on: {injury: a tag about that week's game, lastWeekTag: one about the game before it}. behind: teams that
 *  still have a game in the week before (Monday night's, once the site has moved on): their Out and Doubtful tags are about that game (Dec 23: they
 *  were read as about the week after, so a player ruled out on Monday stood at 0 for the next week until Tuesday's build). */
export function injuryStatus(news, id, ros, team, behind = []) {
  const tag = injuryTag(news, id), t = NFLVERSE_TEAM[team] || team, stale = staleTag(tag, news?.depth?.updatedAt, ros?.lastGame?.[t]) || (WEEK_OUT.test(tag || '') && behind.includes(t));
  return { injury: stale ? null : tag, lastWeekTag: stale ? tag : null };
}
/** What the forecast does to a position in a team's game this week, in percent (data/proj.json "wx"): 0 indoors, for D/ST, in good weather, in any other week, and
 *  until a projections run is within 36 hours of kickoff. */
export function weatherPct(doc, week, pos, team) {
  const a = doc?.wx?.adj; if (!a || Number(doc.week) !== Number(week)) return 0;
  const x = Number(a[NFLVERSE_TEAM[team] || team]?.[pos]); return Number.isFinite(x) ? x : 0;
}
export const WX_SHOWN = 2;   // percent: from here a change is shown beside a player. The dynasty Weather tab's line for "no effect" (its NUMBERS N202, WX_CHIP in stats.html)
const wxGames = doc => Object.values(doc?.wx?.adj || {}).filter(a => Object.values(a).some(x => Math.abs(x) >= WX_SHOWN)).length / 2;   // both teams of a game carry the same numbers
/** The fantasy weeks still to project, the first one being the week the site is on: {inSeason, asof, weeks, overWeek, teamGames, fw}. */
export function siteWeeks({ ros, settings, state = null, clock = null }) {
  const fw = fantasyWeeks(settings);
  const inSeason = !!ros && (!state || state.season === ros.season);
  // no projections for this season (before Week 1 is over, or a failed load): the league's current week is still to play
  const asof = inSeason ? ros.asofWeek : Math.max(0, (state?.currentWeek || 0) - 1);
  let weeks = [];
  for (let w = asof + 1; w <= fw.end; w++) weeks.push(w);
  const teamGames = {};
  if (inSeason) for (const p of Object.values(ros.players)) teamGames[p.team] ||= new Set(p.games || []);
  let overWeek = null;
  while (inSeason && clock && weeks.length && clock.weekOver(weeks[0])) { overWeek = weeks[0]; weeks = weeks.slice(1); }
  if (inSeason && ros.byes && weeks.length > 1) {
    const play = Object.keys(teamGames).filter(t => !(ros.byes[t] || []).includes(weeks[0]));
    if (play.length && play.filter(t => teamGames[t].has(weeks[0])).length < play.length / 2) { overWeek = weeks[0]; weeks = weeks.slice(1); }
  }
  return { inSeason, early: inSeason && !!ros.early, asof, weeks, overWeek, teamGames, fw };
}

// (Dec 31, J125) A man no NFL team employs keeps this share of his old chance of playing: 0.31 = the points such men went on to score over the points their number promised, 2016-2026,
// after Weeks 4 to 14 (scripts/backtests/no_team/). The file only knows his last team, so he was projected as if he still had a job.
export const NO_TEAM = 0.31;

// What a week of Sleeper's projections has to have, and which of its numbers aren't stats: the same as scripts/proj/build_sleeper_week.py, which writes
// data/sleeper_week.json from the same answer.
export const LINES_MIN = 200;
const NOT_STAT = /adp|^pts_|^gp$|^gms|^rank/;
/** Sleeper's answer for one week -> {cols, p: {id: [values]}} as in data/sleeper_week.json; null when it isn't a full week of that season. */
export function sleeperLines(rows, season, week) {
  const st = {};
  for (const x of Array.isArray(rows) ? rows : []) {
    if (!x?.player_id || !['QB', 'RB', 'WR', 'TE'].includes(x.player?.position) || String(x.season) !== String(season) || Number(x.week) !== Number(week) || !x.stats?.pts_ppr) continue;
    const line = Object.fromEntries(Object.entries(x.stats).filter(([k, v]) => typeof v === 'number' && v && !NOT_STAT.test(k)).map(([k, v]) => [k, Math.round(v * 100) / 100]));
    if (Object.keys(line).length) st[x.player_id] = line;
  }
  if (Object.keys(st).length < LINES_MIN) return null;
  const cols = [...new Set(Object.values(st).flatMap(l => Object.keys(l)))].sort();
  return { cols, p: Object.fromEntries(Object.entries(st).map(([id, l]) => [id, cols.map(c => l[c] || 0)])) };
}
// (Sleeper's first downs, long plays and catches by length are replaced: extras.js)
const statPts = (cols, vals, sc, pos) => cols.reduce((a, c, i) => a + (sc[c] && !EXTRA_KEYS.has(c) ? sc[c] * vals[i] : 0), 0) + extraPoints(Object.fromEntries(cols.map((c, i) => [c, vals[i]])), pos, sc);
// noTeam(id): true when Sleeper lists him and with no NFL team (false for a man it doesn't know).
// clock (engines/gameClock.js, optional; Dec 22): a week whose last game is over by Sleeper's schedule is behind us, whatever the file says (an
// old file, or the hours between Monday night and the morning's build).
export function buildProjections({ ros, settings, state = null, nflTeamOf = () => '', posOf = () => '', noTeam = () => false, kdst = null, news = null, clock = null }) {
  const { inSeason, early, asof, weeks, overWeek, teamGames } = siteWeeks({ ros, settings, state, clock }), players = {};
  const behind = overWeek == null ? [] : Object.keys(teamGames).filter(t => teamGames[t].has(overWeek));   // see injuryStatus
  const w0 = weeks[0], wk = news?.week, sl = news?.sleeper;
  const isWeek = (doc, w) => inSeason && doc && Number(doc.season) === Number(ros.season) && w != null;
  const modelFor = w => !!(isWeek(wk, w) && wk.p && Number(wk.week) === w), linesFor = w => (isWeek(sl, w) ? sl.weeks?.[w] || null : null);
  const weekModel = modelFor(w0), slWeek = linesFor(w0);
  // (Dec 24, tab audit) whose schedule he plays: the team he's on today (Sleeper's list, as the weather and the kickoff locks already did). The rest-of-season file has the
  // last team he played for, so a man who has moved kept his old team's bye, games and matchups. No team now, or one the file doesn't know: the file's
  const teamNow = (id, was) => { const t = nflTeamOf(id), c = NFLVERSE_TEAM[t] || t; return teamGames[c] ? c : was; };
  const qb6 = (settings.scoring?.pass_td ?? 4) >= 5;   // (Dec 22) was 6: the Stats page's rule, so both read a 5-point league the same way
  // one player's points in the week being set (w0), or in the one the site has just moved on from (overWeek: Monday's players, for the
  // power rankings): {pts, next: where they come from, out}
  const weekPts = (id, p, line, perGame, avail, tag, stale, w, scoring = settings.scoring) => {
    const model = modelFor(w), sW = linesFor(w);
    let pts = perGame * avail, next = 'ros';
    const six = p.pos === 'QB' && qb6, v = model ? wk.p[id] : null, ours = v ? (six && v[1] != null ? v[1] : v[0]) : null;
    const same = six && v?.[1] != null ? QB6_SCORING : PPR_SCORING;   // the scoring our number is in
    const s = sW ? sW.p[id] : null, sLeague = s ? Math.max(0, statPts(sW.cols, s, scoring, p.pos)) : 0;
    const sPpr = s ? statPts(sW.cols, s, PPR_SCORING, p.pos) : 0;
    const m = model && Number.isFinite(wk.m?.[id]) ? wk.m[id] : null;   // the learned mix: points to add to Sleeper's number
    if (sW && sPpr < SLEEPER_MIN) { pts = sLeague; next = 'sleeper-out'; }
    else if (sW && m != null) {
      const k = p.pos === 'QB' && qb6 && sPpr > 0 ? Math.max(0.8, Math.min(1.6, statPts(sW.cols, s, QB6_SCORING, p.pos) / sPpr)) : 1;
      pts = Math.max(0, statPts(sW.cols, s, scoring, p.pos) + k * m); next = 'mix';
    }
    else if (sW && ours != null) { pts = Math.max(0, sLeague + (wk.blend?.[p.pos] ?? 0) * (ours - statPts(sW.cols, s, same, p.pos))); next = 'blend'; }
    else if (sW) { pts = sLeague; next = 'sleeper'; }
    else if (ours != null) {
      const den = scoreLine(line, p.pos, same);
      pts = den > 0 ? ours * perGame / den : ours;   // no rest-of-season stat line to rescale by: as is
      next = 'week-model';
    }
    const wx = next === 'ros' ? 0 : weatherPct(isWeek(wk, w) ? wk : null, w, p.pos, nflTeamOf(id) || p.team);   // today's team, as on the Stats page; the flat rate is no week's own number
    const dry = pts; pts *= 1 + wx / 100;
    const back = LONG_OUT.test(tag || '') && sW && sPpr >= SLEEPER_MIN;   // on IR, but Sleeper has him back next week
    const out = (model && (wk.late_out || []).includes(id)) || !!(tag && !stale && !back && (LONG_OUT.test(tag) || WEEK_OUT.test(tag)));
    return out ? { pts: 0, dry: 0, next: 'out', out, wx: 0 } : { pts, dry, next, out, wx };   // dry: the number before the weather, which the weeks after follow
  };
  // (Jan 1 2027, Fable) the week under way is in `weeks` until most teams have played it, and a team that has (Thursday's) has no game left in it: 0 in `weekly`, right for what is still to come, wrong for how
  // strong a team is. had: his usual number for that week then, for projectedStrength; 0 on a bye, and for a man who is out
  const played = team => w0 != null && !!ros?.byes && !!teamGames[team] && !teamGames[team].has(w0) && !(ros.byes[team] || []).includes(w0);
  const edges = isWeek(news?.edges, w0) ? news.edges.e || {} : {}, group = {}, ppr = (p, line) => scoreLine(line, p.pos, PPR_SCORING);
  if (inSeason) for (const [id, p] of Object.entries(ros.players)) { const k = `${teamNow(id, p.team)}|${p.pos}`; group[k] = (group[k] || 0) + ppr(p, Object.fromEntries(ros.stats.map((s, i) => [s, p.pg[i] || 0]))) * p.avail; }
  const covered = new Set(inSeason ? [...LINE_KEYS, ...ros.stats.flatMap(k => ['QB', 'RB', 'WR', 'TE'].flatMap(pos => statKeys(k, pos)))] : []), shared = Object.fromEntries(Object.entries(settings.scoring || {}).filter(([k]) => covered.has(k)));
  if (inSeason) {
    for (const [id, p] of Object.entries(ros.players)) {
      const line = Object.fromEntries(ros.stats.map((s, i) => [s, p.pg[i] || 0]));
      const perGame = scoreLine(line, p.pos, settings.scoring);
      const team = teamNow(id, p.team), g = teamGames[team];
      const { injury, lastWeekTag } = injuryStatus(news, id, ros, team, behind), tag = injury || lastWeekTag, stale = !!lastWeekTag;
      const gone = noTeam(id), avail = p.avail * (gone ? NO_TEAM : 1);
      const weekly = Object.fromEntries(weeks.map(w => [w, g.has(w) ? perGame * avail : 0]));
      const tonight = overWeek != null && g.has(overWeek) ? weekPts(id, p, line, perGame, avail, tag, staleTag(tag, news?.depth?.updatedAt, ros.lastGame?.[team]), overWeek) : null, over = tonight?.pts || 0;
      let next = 'ros', wx = 0;
      if (w0 != null && g.has(w0)) {
        const x = weekPts(id, p, line, perGame, avail, tag, stale, w0);
        weekly[w0] = x.pts; next = x.next; wx = x.wx;
        // (Dec 31) not on the numbers of Weeks 1 to 3 (ros.early): this step was fit and graded from Week 4 on, those were graded without it (scripts/backtests/early_weeks/). Nor for a man without a team: his rate is cut above instead
        if (!early && !gone) {
          // the gap is measured in the scoring both numbers cover: next week's can count things (a returner's yards) that the rate has no column for. It's also without the weather: a storm this Sunday says nothing about the week after
          const like = x.next === 'ros' ? perGame * avail : x.out ? 0 : weekPts(id, p, line, perGame, avail, tag, stale, w0, shared).dry;
          const later = laterRate(p.pos, perGame * avail, like);
          const std = ppr(p, line) * avail, all = group[`${team}|${p.pos}`] || 0, share = all > 0 ? std / all : 0, unit = std > 0 ? perGame * avail / std : 0;
          for (const w of weeks.slice(1)) if (g.has(w)) weekly[w] = Math.max(0, later + share * unit * (edges[p.pos]?.[EDGE_TEAM[team] || team]?.[w] || 0));
        }
      }
      const had = played(team) && !(tag && (LONG_OUT.test(tag) || WEEK_OUT.test(tag))) ? perGame * (p.tag && !tag && Number.isFinite(p.well) ? p.well * (gone ? NO_TEAM : 1) : avail) : 0;   // last week's tag too: once his team has played, the game it was about is this one. A tag that has gone since the file: his chance without one (well), as on the dynasty pages
      players[id] = { id, pos: p.pos, nflTeam: team, perGame, avail, ppg: perGame * avail, weekly, had, over, ros: sum(Object.values(weekly)), range: p.range || null, source: 'ros', next, wx, injury, lastWeekTag };
    }
  }
  // (Dec 24, tab audit) Players the rest-of-season file doesn't have, because they haven't played this season: a backup's first start, a star's first game back. Sleeper projects
  // them and the Stats page shows it, but here they were nobody: "no projection" in a lineup, and not on Waivers or the Cheat Sheet. They get this week's number by the same rule as
  // everyone else, and nothing after it (there's no rate to go on until they've played). About 12 a season are projected for 5 points or more, 2021-2026 Weeks 4 on: 12.5 projected on
  // average, 10.3 scored; closer than 0 in 6 of 6 seasons. weekOnly: trade values and replacement levels leave them as they were (engines/trade.js, computeVorp).
  if (inSeason) for (const id of new Set([overWeek, w0].flatMap(w => (w == null ? [] : Object.keys(linesFor(w)?.p || {}))))) {
    const pos = posOf(id), team = teamNow(id, null), g = teamGames[team]; if (players[id] || !g || !['QB', 'RB', 'WR', 'TE'].includes(pos)) continue;
    const { injury, lastWeekTag } = injuryStatus(news, id, ros, team, behind), tag = injury || lastWeekTag, at = w => (w != null && g.has(w) && linesFor(w)?.p[id] ? weekPts(id, { pos, team }, {}, 0, 1, tag, w === w0 ? !!lastWeekTag : staleTag(tag, news?.depth?.updatedAt, ros.lastGame?.[team]), w) : null);
    const now = at(w0), before = at(overWeek), real = x => x && x.next !== 'sleeper-out'; if (!real(now) && !real(before)) continue;
    const weekly = Object.fromEntries(weeks.map(w => [w, w === w0 && now ? now.pts : 0]));
    players[id] = { id, pos, nflTeam: team, perGame: 0, avail: 1, ppg: 0, weekly, over: before?.pts || 0, ros: weekly[w0] || 0, range: null, source: 'week', weekOnly: true, next: now?.next || (g.has(w0) && slWeek ? 'sleeper-out' : 'ros'), wx: now?.wx || 0, injury, lastWeekTag };   // played his first game on Sunday and Sleeper has nothing for him next: "not expected to play", as for anyone
  }
  const kdstOk = kdst && kdst.teams && kdst.season === (state?.season ?? ros?.season) && inSeason;
  const kd = kdstStats(state);
  // league-starts rates only without the Schedule Edge file: with it, a kicker who was started and then cut would
  // linger at his old average (Gemini, Dec 19)
  if (!kdstOk) for (const [id, r] of Object.entries(kd.rates)) {
    const team = r && state.players[id]?.pos === 'DST' ? id : (state.players[id]?.nflTeam || nflTeamOf(id));
    const g = teamGames[team] || teamGames[NFLVERSE_TEAM[team]];   // a team's remaining games, from any of its players in the ROS model
    const weekly = Object.fromEntries(weeks.map(w => [w, !g || g.has(w) ? r.perGame : 0]));
    players[id] = { id, pos: state.players[id].pos, nflTeam: team, perGame: r.perGame, avail: 1, ppg: r.perGame, weekly, had: played(teamGames[team] ? team : NFLVERSE_TEAM[team]) ? r.perGame : 0, ros: sum(Object.values(weekly)), range: null, source: 'starts', starts: r.starts };
  }
  // Schedule Edge K / D/ST projections (data/kdst.json, scripts/build_kdst.py) for every team, when they're for this
  // season: each team's defense (Sleeper id = the team) and its current kicker, week by week (0 on a bye). They replace
  // the league-starts rates above. Standard scoring, or the league's own once engines/kdst.js has been over it (inLeague). A week the file doesn't
  // cover uses the team's average projection.
  if (kdstOk) {
    const covered = new Set((kdst.weeks || []).map(Number));
    const put = (id, pos, team, byWeek) => {
      const vals = Object.values(byWeek).map(Number).filter(Number.isFinite);
      if (!id || !vals.length) return;
      const avg = vals.reduce((a, x) => a + x, 0) / vals.length;
      const wx = w => (pos === 'K' ? weatherPct(isWeek(wk, w) ? wk : null, w, pos, team) : 0), at = w => (Number(byWeek[w]) || 0) * (1 + wx(w) / 100);   // (Dec 23) a kicker's number has this week's weather in it too; the file doesn't
      const gone = played(teamGames[team] ? team : NFLVERSE_TEAM[team]), weekly = Object.fromEntries(weeks.map(w => [w, w === w0 && gone ? 0 : covered.has(w) ? at(w) : avg]));   // the file keeps a week until every game in it is over
      players[id] = { id, pos, nflTeam: team, perGame: avg, avail: 1, ppg: avg, weekly, had: gone ? avg : 0, wx: w0 != null && covered.has(w0) ? wx(w0) : 0, over: at(overWeek), ros: sum(Object.values(weekly)), range: null, source: 'schedule-edge' };
    };
    for (const [team0, t] of Object.entries(kdst.teams)) { const team = SITE_TEAM[team0] || team0; put(team, 'DST', team, t.dst || {}); put(t.kicker, 'K', team, t.k || {}); }
  }
  // Without them: kickers and defenses are streamed, so a free agent at either is about an average start, and their
  // replacement level is the league's average points per start at the position over the remaining weeks (only players
  // who've been started have data, so the usual "best player left over" would sit far below the waiver wire). With
  // every team projected, the usual replacement level works and no override is needed.
  const kdstReplacement = kdstOk ? {} : Object.fromEntries(Object.entries(kd.posAvg).map(([pos, a]) => [pos, a * weeks.length]));
  return { players, weeks, asofWeek: asof, nextWeek: weeks[0] ?? null, byes: inSeason && ros.byes ? { ...ros.byes, ...(ros.byes.LA ? { LAR: ros.byes.LA } : {}) } : null, overWeek, behind, weekModel: !!weekModel, sleeperWeek: !!slWeek, inSeason: !!inSeason, early: !!early, weatherGames: weekModel ? wxGames(wk) : 0, kdstReplacement, kdst: !!kdstOk, kdstInLeague: kdstOk ? kdst.inLeague || { K: false, DST: false } : null, kdstUncounted: kdstOk ? kdst.uncounted || null : null, unprojected: ros ? unprojectedKeys(settings.scoring, ros.stats) : [], extras: inSeason ? Object.keys(settings.scoring || {}).filter(k => settings.scoring[k] && LINE_KEYS.has(k)) : [] };
}

/** "weather −12%" for a player whose number this week the forecast moves enough to show, else ''. */
export const weatherText = p => { const x = Math.abs(p?.wx || 0); return x >= WX_SHOWN ? `weather ${p.wx < 0 ? '−' : '+'}${Math.round(x)}%` : ''; };

/** One sentence on where next week's points come from, for the pages that show them; and another when the forecast moves anyone. */
export const weekSource = proj => madeFrom(proj) + (proj.weatherGames ? ` The weather forecast is in it and moves players in ${proj.weatherGames === 1 ? '1 game' : `${proj.weatherGames} games`}: see Weather.` : '');
const madeFrom = proj => proj.sleeperWeek && proj.weekModel ? `Week ${proj.nextWeek} blends Sleeper's projection with our matchup model (usage, betting line, opponent, teammates out).`
  : proj.sleeperWeek ? `Week ${proj.nextWeek} is Sleeper's projection in this league's scoring; our matchup model is added once the week before is over.`
  : proj.weekModel ? `Week ${proj.nextWeek} comes from our matchup model (usage, betting line, opponent, teammates out).`
  : `Week ${proj.nextWeek} is each player's rest-of-season rate times his chance of playing.`;

/**
 * Replacement baselines. `players` is a list of {id, pos, pts}. Each slot's starts (numTeams x count) go, one at a
 * time, to the best player left at any position in its `eligible` list; slots with fewer eligible positions fill
 * first (QB before SF, RB before FLEX); slots that overlap without nesting (RB/WR beside WR/TE) go through lineup.js exactStarts. The baseline for a
 * position is the best player not given a start.
 * Returns {baseline: {pos: pts}, starters: Set of ids, demand: {pos: starts}, split: {slot: {pos: starts}}}.
 */
export function replacementBaselines(players, starterSlots, numTeams) {
  const pools = {};
  for (const p of players) (pools[p.pos] ||= []).push(p);
  for (const pool of Object.values(pools)) pool.sort((a, b) => b.pts - a.pts || String(a.id).localeCompare(String(b.id)));
  const next = Object.fromEntries(Object.keys(pools).map(k => [k, 0]));
  const starters = new Set(), demand = {}, split = {};
  const slots = starterSlots.map((s, i) => ({ ...s, i })).filter(s => s.count > 0)
    .sort((a, b) => a.eligible.length - b.eligible.length || a.i - b.i);
  if (!nestedSlots(slots)) {
    for (const s of slots) split[s.slot] ||= {};
    for (const { slot, p } of exactStarts(players, slots.map(s => ({ ...s, count: s.count * numTeams })))) if (p) {
      next[p.pos]++; starters.add(p.id); demand[p.pos] = (demand[p.pos] || 0) + 1; split[slot][p.pos] = (split[slot][p.pos] || 0) + 1;
    }
  } else for (const s of slots) {
    split[s.slot] ||= {};
    for (let c = 0; c < s.count * numTeams; c++) {
      let best = null;
      for (const pos of s.eligible) {
        const cand = pools[pos]?.[next[pos]];
        if (cand && (!best || cand.pts > best.pts)) best = cand;
      }
      if (!best) break;   // the league has more starts than projected players at these positions
      next[best.pos]++; starters.add(best.id);
      demand[best.pos] = (demand[best.pos] || 0) + 1;
      split[s.slot][best.pos] = (split[s.slot][best.pos] || 0) + 1;
    }
  }
  const baseline = {};
  for (const [pos, pool] of Object.entries(pools)) {
    // no slot can start this position: no one is above replacement
    const startable = slots.some(s => s.eligible.includes(pos));
    baseline[pos] = !startable ? (pool[0]?.pts ?? 0) : (pool[next[pos]]?.pts ?? 0);
  }
  return { baseline, starters, demand, split };
}

/** VORP for every projected player: {id: vorp}, plus the baselines used. */
export function computeVorp(proj, settings) {
  const list = Object.values(proj.players).filter(p => !p.weekOnly).map(p => ({ id: p.id, pos: p.pos, pts: p.ros }));   // weekOnly: one week's points say nothing about a season's value
  const base = replacementBaselines(list, settings.starterSlots, settings.numTeams);
  for (const [pos, r] of Object.entries(proj.kdstReplacement || {})) if (pos in base.baseline) base.baseline[pos] = Math.max(base.baseline[pos], r);
  // With every kicker and defense projected (kdst.json): they're streamed, so replacement is picking up the best one
  // not needed as a starter each week, not holding one player all season. Baseline = the sum over the remaining weeks
  // of that week's (starts + 1)-th best projection at the position; kept if higher than the season-total baseline.
  if (proj.kdst) for (const pos of ['K', 'DST']) {
    if (!(pos in base.baseline)) continue;
    const d = base.demand[pos] || 0, pool = Object.values(proj.players).filter(p => p.pos === pos);
    const stream = proj.weeks.reduce((a, w) => a + (pool.map(p => p.weekly[w] || 0).sort((x, y) => y - x)[d] ?? 0), 0);
    base.baseline[pos] = Math.max(base.baseline[pos], stream);
  }
  const vorp = {};
  for (const p of list) vorp[p.id] = p.pts - (base.baseline[p.pos] ?? 0);
  return { vorp, ...base };
}

export const totalRosterSpots = s => s.starterSlots.reduce((a, x) => a + x.count, 0) + (s.benchSlots || 0);
const sum = a => a.reduce((x, y) => x + y, 0);
