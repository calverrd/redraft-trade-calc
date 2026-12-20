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

// nflverse team codes (ROS model, kdst.json) vs this site's (Sleeper DST ids): only the Rams differ
const SITE_TEAM = { LA: 'LAR' };
const NFLVERSE_TEAM = { LAR: 'LA' };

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
    default: return [stat];
  }
}

/** Points per game from one per-game stat line ({stat: value}) under `scoring`. */
export function scoreLine(line, pos, scoring) {
  let pts = 0;
  for (const [stat, v] of Object.entries(line)) for (const k of statKeys(stat, pos)) if (k && scoring[k]) pts += v * scoring[k];
  return pts;
}

// Offensive scoring keys the model has no column for (first downs, yardage bonuses, completions...): listed so the
// page can say their points aren't in the projection. Defense, kicker and IDP keys don't apply to the stat model.
const OFFENSE_KEY = /^(pass_|rush_|rec|bonus_(pass|rush|rec|fd)|fum$|fum_lost)/;
export function unprojectedKeys(scoring, stats) {
  const used = new Set();
  for (const s of stats) for (const pos of ['QB', 'RB', 'WR', 'TE']) for (const k of statKeys(s, pos)) used.add(k);
  return Object.entries(scoring).filter(([k, v]) => v && OFFENSE_KEY.test(k) && !used.has(k) && !/^fum_re[ct]/.test(k)).map(([k]) => k).sort();
}

/** The fantasy season's weeks: regular season ends the week before the playoffs; the playoffs run one week per round
 *  (Sleeper's two-week rounds aren't modeled). Rounds = log2 of the bracket filled to a power of two. */
export function fantasyWeeks(settings) {
  const p = settings.playoffs || {}, start = p.startWeek > 1 ? p.startWeek : 15;
  const rounds = p.teams >= 2 ? Math.ceil(Math.log2(p.teams)) : 0;
  return { regEnd: start - 1, playoffStart: start, end: Math.min(18, rounds ? start + rounds - 1 : start - 1) };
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
 * Returns {players: {id: {id, pos, nflTeam, perGame, avail, ppg, weekly: {week: pts}, ros}}, weeks, asofWeek, nextWeek, unprojected}.
 *   ppg    = expected points per remaining team game (perGame x chance of playing)
 *   weekly = expected points in each remaining fantasy week (0 on a bye)
 *   ros    = the sum of weekly
 */
// Dec 19 (owner: an Out QB was a streamer; a QB who'd taken over the job was projected for 2 points):
// - next week = the weekly matchup model (data/proj.json, scripts/proj/build_proj.py: usage, Vegas, opponent, teammates
//   out; PPR, and 6-point passing TDs for QBs), rescaled to this league's scoring by the player's ROS stat line
//   (league points / PPR points per game). Its backtest miss, 4.81 PPR points a player-week on 2026 Weeks 1-12, beat
//   a flat season rate. Only when the file is for that week.
// - injury tags (data/depth.json): Out, IR, PUP, NFI or suspended = no points next week; Doubtful = a quarter
//   (judgement: Doubtful players seldom play). Later weeks keep the ROS model's chance of playing.
// - a healthy QB1 on the depth chart (data/depth-chart.json) plays at least 90% of the weeks after next (judgement: the
//   availability model reads past snaps, so a new starter looked like a backup).
const OUT_TAG = /^(Out|IR|PUP|NFI|Sus)/i, LONG_OUT = /^(IR|PUP|NFI|Sus)/i, DOUBTFUL_SHARE = 0.25, QB1_AVAIL = 0.9;
const PPR_SCORING = { pass_yd: 0.04, pass_td: 4, pass_int: -2, pass_2pt: 2, rush_yd: 0.1, rush_td: 6, rush_2pt: 2, rec: 1, rec_yd: 0.1, rec_td: 6, rec_2pt: 2, fum_lost: -2 };
export function injuryTag(news, id) { return news?.depth?.inj?.[id]?.[0] || news?.depth?.out?.[id] || null; }
function qb1Set(chart) {
  const out = new Set();
  for (const rows of Object.values(chart?.teams || {})) {
    // a starter out for one week (Out) stays QB1: only long absences hand the job to the next man
    const qb = rows.filter(r => r[2] === 'QB' && !LONG_OUT.test(r[4] || '')).sort((a, b) => a[3] - b[3])[0];
    if (qb) out.add(String(qb[0]));
  }
  return out;
}
export function buildProjections({ ros, settings, state = null, nflTeamOf = () => '', kdst = null, news = null }) {
  const fw = fantasyWeeks(settings);
  const inSeason = ros && (!state || state.season === ros.season);
  const asof = inSeason ? ros.asofWeek : (state?.currentWeek || 0);
  const weeks = [];
  for (let w = asof + 1; w <= fw.end; w++) weeks.push(w);
  const players = {}, teamGames = {};
  const w0 = weeks[0], wk = news?.week;
  const weekModel = inSeason && wk && wk.p && Number(wk.season) === Number(ros.season) && Number(wk.week) === w0;
  const lateOut = new Set((weekModel && wk.late_out) || []), qb1 = qb1Set(news?.chart);
  const qb6 = (settings.scoring?.pass_td ?? 4) >= 6;
  if (inSeason) {
    for (const [id, p] of Object.entries(ros.players)) {
      const line = Object.fromEntries(ros.stats.map((s, i) => [s, p.pg[i] || 0]));
      const perGame = scoreLine(line, p.pos, settings.scoring);
      const g = new Set(p.games || []);
      (teamGames[p.team] ||= g);
      const tag = injuryTag(news, id);
      const avail = p.pos === 'QB' && qb1.has(id) && !tag ? Math.max(p.avail, QB1_AVAIL) : p.avail;
      const weekly = Object.fromEntries(weeks.map(w => [w, g.has(w) ? perGame * avail : 0]));
      let next = 'ros';
      if (w0 != null && g.has(w0)) {
        const v = weekModel ? wk.p[id] : null, ppr = scoreLine(line, p.pos, PPR_SCORING);
        if (v) {
          const six = p.pos === 'QB' && qb6 && v[1] != null, raw = six ? v[1] : v[0], den = six ? scoreLine(line, p.pos, { ...PPR_SCORING, pass_td: 6 }) : ppr;
          weekly[w0] = den > 0 ? raw * perGame / den : raw;   // no ROS stat line to rescale by: the matchup value as is
          next = 'week-model';
        }
        if (lateOut.has(id) || (tag && OUT_TAG.test(tag))) { weekly[w0] = 0; next = 'out'; }
        else if (tag && /^Doubtful/i.test(tag)) { weekly[w0] *= DOUBTFUL_SHARE; next = 'doubtful'; }
      }
      players[id] = { id, pos: p.pos, nflTeam: p.team, perGame, avail, ppg: perGame * avail, weekly, ros: sum(Object.values(weekly)), range: p.range || null, source: 'ros', next, injury: tag };
    }
  }
  const kdstOk = kdst && kdst.teams && kdst.season === (state?.season ?? ros?.season) && inSeason;
  const kd = kdstStats(state);
  // league-starts rates only without the Schedule Edge file: with it, a kicker who was started and then cut would
  // linger at his old average (Gemini, Dec 19)
  if (!kdstOk) for (const [id, r] of Object.entries(kd.rates)) {
    const team = r && state.players[id]?.pos === 'DST' ? id : (state.players[id]?.nflTeam || nflTeamOf(id));
    const g = teamGames[team] || teamGames[NFLVERSE_TEAM[team]];   // a team's remaining games, from any of its players in the ROS model
    const weekly = Object.fromEntries(weeks.map(w => [w, !g || g.has(w) ? r.perGame : 0]));
    players[id] = { id, pos: state.players[id].pos, nflTeam: team, perGame: r.perGame, avail: 1, ppg: r.perGame, weekly, ros: sum(Object.values(weekly)), range: null, source: 'starts', starts: r.starts };
  }
  // Schedule Edge K / D/ST projections (data/kdst.json, scripts/build_kdst.py) for every team, when they're for this
  // season: each team's defense (Sleeper id = the team) and its current kicker, week by week (0 on a bye). They replace
  // the league-starts rates above. Standard scoring. A week the file doesn't cover uses the team's average projection.
  if (kdstOk) {
    const covered = new Set((kdst.weeks || []).map(Number));
    const put = (id, pos, team, byWeek) => {
      const vals = Object.values(byWeek).map(Number).filter(Number.isFinite);
      if (!id || !vals.length) return;
      const avg = vals.reduce((a, x) => a + x, 0) / vals.length;
      const weekly = Object.fromEntries(weeks.map(w => [w, covered.has(w) ? (Number.isFinite(Number(byWeek[w])) ? Number(byWeek[w]) : 0) : avg]));
      players[id] = { id, pos, nflTeam: team, perGame: avg, avail: 1, ppg: avg, weekly, ros: sum(Object.values(weekly)), range: null, source: 'schedule-edge' };
    };
    for (const [team0, t] of Object.entries(kdst.teams)) { const team = SITE_TEAM[team0] || team0; put(team, 'DST', team, t.dst || {}); put(t.kicker, 'K', team, t.k || {}); }
  }
  // Without them: kickers and defenses are streamed, so a free agent at either is about an average start, and their
  // replacement level is the league's average points per start at the position over the remaining weeks (only players
  // who've been started have data, so the usual "best player left over" would sit far below the waiver wire). With
  // every team projected, the usual replacement level works and no override is needed.
  const kdstReplacement = kdstOk ? {} : Object.fromEntries(Object.entries(kd.posAvg).map(([pos, a]) => [pos, a * weeks.length]));
  return { players, weeks, asofWeek: asof, nextWeek: weeks[0] ?? null, byes: inSeason ? ros.byes || null : null, weekModel: !!weekModel, inSeason: !!inSeason, kdstReplacement, kdst: !!kdstOk, unprojected: ros ? unprojectedKeys(settings.scoring, ros.stats) : [] };
}

/**
 * Replacement baselines. `players` is a list of {id, pos, pts}. Each slot's starts (numTeams x count) go, one at a
 * time, to the best player left at any position in its `eligible` list; slots with fewer eligible positions fill
 * first (QB before SF, RB before FLEX). The baseline for a position is the best player not given a start.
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
  for (const s of slots) {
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
  const list = Object.values(proj.players).map(p => ({ id: p.id, pos: p.pos, pts: p.ros }));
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
