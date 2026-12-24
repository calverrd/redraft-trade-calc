// Buy & Sell (CLAUDE.md §3D) and the Waiver Wire's role read.
//
// Role Forecast: ported from dynasty-trade-calc (index.html UTIL_W / UTIL_W2, its NUMBERS.md N59 / N60, METHODS.md §3):
// a forecast of the next four games' full-PPR points per game from snap share, rush share, target share, air-yard
// share and PPR PPG, read over his last 4 games and over his season and blended. Fit there on 2016-2025; held out
// by season it missed by RB 3.39, WR 3.16, TE 2.45 PPG and beat xFP/G fitted the same way at every position. RB / WR /
// TE only (no QB version).
// (Dec 22) Version 3 when the usage file has "rf": the same shares and scoring over his last 4 games and season, how thin the season still
// is, last season's points a game, NFL year, draft pick, and his last 1 and 2 games against his season; the 0-100 score leaves out
// last season, year and pick. Same weights as stats.html (tests/site/check_models.mjs holds the two together). Each season 2020-2025 by
// a fit that never saw it, every forecast from a player's first game: average miss RB 3.33 -> 3.21, WR 3.06 -> 2.92, TE 2.09 -> 1.97.
//
// Redraft Mispricing Score, per position: the player's average percentile on two production reads (rest-of-season PPG in
// the league's scoring and the Role Forecast) minus his percentile on market value (FantasyCalc redraft). Positive = the
// market rates him below his production (Buy Low); negative = above it (Sell High).
// Backtested Dec 21, 2026 (docs/reports/accuracy.md; 2021-2025, FantasyPros' rest-of-season rank standing in for the
// market, since old FantasyCalc values don't exist): the top 15% of buys beat what their market rank usually scores by
// 0.9 points a game, the bottom 15% fell short by 0.5. Expected points per game was a third read until then; it had no
// tie to beating the market (rank correlation 0.02) and diluted the other two (0.074 with it, 0.110 without; as good or
// better in all 5 seasons). Expected points and touchdown luck stay on the cards as context: in that backtest touchdown luck said nothing (0.008) and points
// under or over expected pointed the wrong way in 4 of 5 seasons (-0.029), so (Dec 23, audits) a card lists them all, whichever board it is on, in words that
// describe instead of "buy" and "sell".
// The boards are ordered by the value gap: the market value of a player at his production percentile minus his own.

export const ROLE_W = {   // UTIL_W: v1 = b0 + w . [snap %, rush share, target share, air-yard share, PPR PPG]
  RB: { b0: 1.6999, w: [0.03253, 6.84395, 12.65552, 0.15887, 0.33757], top: 20.89 },
  WR: { b0: 0.6621, w: [0.03233, 13.87153, 21.65826, -1.26954, 0.33745], top: 18.21 },
  TE: { b0: 0.4853, w: [0.0296, 27.69977, 22.58976, 7.82827, 0.17684], top: 14.97 }
};
export const ROLE_W2 = {  // UTIL_W2: forecast = c + a v1(last 4) + b v1(season); top = the 99th-percentile forecast
  RB: { a: 0.4047, b: 0.6311, c: -0.1918, top: 20.75 },
  WR: { a: 0.2547, b: 0.7902, c: -0.3386, top: 18.24 },
  TE: { a: 0.3579, b: 0.7084, c: -0.341, top: 15.05 }
};

// version 3 (dynasty-trade-calc RF3_W, its NUMBERS.md N181 / N182): f = the forecast, u = the 0-100 score; intercept first, then forecastInputs' order
export const RF3_W = {
  RB: { top: 20.75,
    f: [0.51481, 0.047042, -0.076858, -3.2727, 9.3076, -3.2342, 16.705, -23.581, 18.568, 0.20957, 0.49013, 0.79472, 0.00020652, 0.10353, -5.5335, 3.0229, -16.7, 8.9376, 63.277, -55.662, -0.34883, -0.38579, 0.018063, 0.36683, 0.070951, 7.6637, 3.3042, -0.22359, -0.5319, -0.16259, 0.095436, -1.2342, 0.020682, 1.4465, 1.0519, 0.031405, 0.16056, 1.6119],
    u: [0.87136, 0.052257, -0.098124, -2.7365, 9.953, 0.99783, 16.544, -27.112, 21.669, 0.25112, 0.47913, 1.4208, -0.025021, 0.16831, -10.402, 9.6696, -36.117, 30.418, 76.459, -70.188, -0.40004, -0.37107, 0.020592, 1.1866, 0.94195, 0.03074, 0.022897, 1.6112] },
  WR: { top: 18.24,
    f: [-0.19644, 0.016743, -0.026411, 38.562, -29.357, 5.3809, 11.103, -1.1763, -0.62573, 0.30457, 0.48132, 0.075011, 0.012342, 0.064849, -74.567, 65.326, -20.25, 7.0761, -3.7069, 6.4033, -0.78496, -0.093614, 0.0028651, 0.54109, 0.30714, 7.8022, 0.055123, 2.109, 0.071, -0.46173, 0.10821, -1.364, 0.0064062, 1.3563, 2.4628, 0.021391, 0.93803, 0.86754],
    u: [0.31355, 0.01583, -0.043165, 36.901, -25.706, 5.1334, 14.829, -0.59905, -0.19932, 0.31259, 0.50254, 0.83876, 0.010477, 0.1116, -72.56, 65.109, -22.744, 14.763, -4.806, 6.9191, -0.78349, -0.10147, 0.0057753, 1.2558, 2.3199, 0.0215, 0.93217, 0.6746] },
  TE: { top: 15.05,
    f: [0.10851, 0.022501, -0.029934, 28.556, -11.02, 3.0048, 26.857, 4.4255, 0.11647, 0.14216, 0.31694, -0.66312, -0.023429, 0.079282, -51.985, 64.322, -27.549, 7.9898, -1.4673, -4.9542, -0.10485, -0.37588, -0.015126, 0.53564, -0.88368, 10.146, 1.0973, -0.025862, -0.13248, -0.085561, 0.20063, -1.7092, 0.0071081, 1.6912, -0.69275, 0.016971, -0.072143, 2.9219],
    u: [0.43461, 0.022728, -0.043124, 24.876, -9.6875, 2.8112, 29.471, 3.9689, 3.3811, 0.15003, 0.30931, -0.31188, -0.02658, 0.11697, -39.748, 75.788, -25.953, 12.67, 0.15469, -8.4781, -0.11722, -0.33894, 0.0064557, 1.7601, -1.0737, 0.017497, -0.028133, 2.7591] } };
export const RF3_THIN = 4;   // thin = 4 / (games + 4): 0.8 after one game, 0.5 after 4, 0.2 after 16
// (Dec 24) The forecast's last step: toward Sleeper's PPR number for his next game (dynasty-trade-calc RF4_W, its NUMBERS.md N225; the same numbers in stats.html). + a + b (gap) + c (gap x thin),
// gap = that number - the forecast; with no number for him, + d + e (forecast). [a, b, c, d, e]. 2022-2025, each season by a fit on earlier ones, with Sleeper's numbers as they stand early in
// the week: average miss RB 3.12 -> 3.05, WR 2.87 -> 2.80, TE 1.96 -> 1.92, in 4 of 4 seasons each. The 0-100 score never reads it, nor does the Buy & Sell score ("base"): that one was
// tested on the forecast without it (Dec 22), and Sleeper's next number is the news the market already has.
export const RF4_W = { RB: [0.34011, 0.16432, 0.23345, -0.83653, -0.0004175], WR: [-0.022311, 0.2079, 0.31691, 0.080629, -0.064163], TE: [0.12846, 0.22063, 0.27648, -0.13344, -0.051558] };
const nextStep = (pos, p, n, nx) => { const W = RF4_W[pos]; if (!W || nx === undefined) return p; const t = RF3_THIN / (n + RF3_THIN), g = nx == null ? 0 : nx - p; return Math.max(0, p + W[0] + W[1] * g + W[2] * g * t + (nx == null ? W[3] + W[4] * p : 0)); };

/** data/usage.json with "nx" on each player from data/next-game.json; the usage as it was when that file is missing, for another week or has no game for his team. */
export function withNextGame(usage, next) {
  if (!usage || !next || !Array.isArray(next.teams) || !next.p || Number(next.season) !== Number(usage.season) || Number(next.week) !== Number(usage.throughWeek) + 1) return usage;
  const T = new Set(next.teams);
  return { ...usage, players: Object.fromEntries(Object.entries(usage.players).map(([id, u]) => [id, T.has(u.tm) ? { ...u, nx: next.p[id] != null ? Number(next.p[id]) : null } : u])) };
}

/** Version 3's inputs from one usage row: {f, u}. m = [snap %, rush share, target share, air-yard share, PPR PPG]; l2 / l1 = [snap %, rush share,
 *  target share] over his last 2 games / last game; rf = [last season's PPR PPG or null, NFL season, draft pick (262 = undrafted)]. */
export function forecastInputs(u) {
  const t = RF3_THIN / (u.s.g + RF3_THIN), raw = [0, 1, 2, 3, 4].flatMap(i => [u.l4.m[i] || 0, u.s.m[i] || 0]), now = [t, ...raw.map(x => x * t)];
  const [py, yr, pick] = u.rf, no = py == null ? 1 : 0, yg = yr != null && yr <= 3 ? 1 : 0, lp = Math.log(pick || 262);
  const past = [py || 0, (py || 0) * t, no, no * t, yg, yg * t, lp * yg, lp * yg * t, lp * no, lp * no * t];
  const move = [u.l2, u.l1].flatMap(v => [0, 2, 1].map(i => (v[i] || 0) - (u.s.m[i] || 0)));   // snaps, targets, rushes
  return { f: [...raw, ...now, ...past, ...move], u: [...raw, ...now, ...move] };
}
const dot = (w, x) => Math.max(0, x.reduce((a, v, i) => a + w[i + 1] * v, w[0]));

// Thresholds, each with its source:
export const MIN_GAMES = 4;          // version 2's last-4-games read needs 4 games (version 3 was built and graded from a player's first game, so it has
                                     //   no such floor); and the boards' backtest asked for 4+ games, so they still do
export const MOSTLY_OUT = 0.5;       // (Dec 23, audit) expected to play less than half of the games left: said on a Sell High card, and off the stash list (judgement, a display cut)
export const ROLE_MOVE = 8;          // role up / down: last-4 read vs season read, 8+ points on the 0-100 scale
                                     //   (dynasty-trade-calc's Weekly Report role-riser cut: a jump of 8+)
export const TD_FLAG = 2;            // touchdowns 2+ above / below expected: judgement (about a fifth of a season's
                                     //   TDs for a starter), not fitted
export const OPP_FLAG = 2;           // expected PPG 2+ above / below actual on the same scoring: judgement, not fitted
export const BOARD_CUT = 10;         // on a board when market and production percentiles differ by 10+ points:
                                     //   judgement, keeps near-ties off the boards
export const BOARD_SIZE = 25;

const v1 = (pos, m) => { const M = ROLE_W[pos]; return M.b0 + M.w.reduce((t, w, i) => t + w * (m[i] || 0), 0); };

/** Role Forecast for one player's usage row ({s: {m}, l4: {m}}): {pred (PPR PPG, the number shown), base (before the step toward his next game), score (0-100), move (last 4 vs
 *  season, 0-100 points)}; null for QBs, and for the old version with too few games. (Dec 23, audit) The 4-game floor was version 2's; version 3 kept it here
 *  by mistake, which hid 93 of 533 players today and would hide everybody through September. After 1-3 games it misses by 3.2 (RB), 2.7 (WR) and 1.9 (TE)
 *  points a game, 2020-2025, against 3.2, 2.9 and 2.0 over all forecasts. */
export function roleForecast(pos, u) {
  const v3 = !!u && Array.isArray(u.rf) && !!u.l2 && !!u.l1;
  if (!ROLE_W[pos] || !u || !(u.s.g >= (v3 ? 1 : MIN_GAMES))) return null;
  const B = ROLE_W2[pos];
  const last = v1(pos, u.l4.m), season = v1(pos, u.s.m);
  const old = Math.max(0, B.c + B.a * last + B.b * season), move = 100 * (last - season) / ROLE_W[pos].top;
  if (v3) { const x = forecastInputs(u), R = RF3_W[pos], base = dot(R.f, x.f); return { pred: nextStep(pos, base, u.s.g, u.nx), base, score: Math.min(100, 100 * dot(R.u, x.u) / R.top), move, old, v: 3 }; }
  return { pred: old, base: old, score: Math.max(0, Math.min(100, 100 * old / B.top)), move, old, v: 2 };
}

// Box-score columns (usage.json "box") -> Sleeper scoring keys, as dynasty-trade-calc's STATS_LINEAR. Per-game
// bonuses (100-yard games, long TDs) can't be scored from season totals and are left out.
const LINEAR = { pass_cmp: 'cmp', pass_att: 'att', pass_yd: 'py', pass_td: 'ptd', pass_int: 'int', pass_2pt: 'p2', pass_fd: 'pfd',
  rush_att: 'car', rush_yd: 'ry', rush_td: 'rtd', rush_2pt: 'r2', rush_fd: 'rfd', rec: 'rec', rec_yd: 'cy', rec_td: 'ctd', rec_2pt: 'c2',
  rec_fd: 'cfd', fum: 'fum', fum_lost: 'fl', st_td: 'sttd' };
const FD_TD = { pass_fd: 'ptd', rush_fd: 'rtd', rec_fd: 'ctd' };   // (Dec 24) nflverse counts a touchdown as a first down, Sleeper doesn't
const BONUS_REC = { QB: 'bonus_rec_qb', RB: 'bonus_rec_rb', WR: 'bonus_rec_wr', TE: 'bonus_rec_te' };

/** Points from box-score totals under a scoring map. cols = usage.json "box" names, box = their totals. */
export function boxPoints(box, cols, pos, scoring) {
  const v = Object.fromEntries(cols.map((c, i) => [c, box[i] || 0]));
  let pts = 0;
  for (const [k, c] of Object.entries(LINEAR)) if (scoring[k]) pts += scoring[k] * (v[c] || 0);
  for (const [k, c] of Object.entries(FD_TD)) if (scoring[k]) pts -= scoring[k] * (v[c] || 0);
  if (scoring[BONUS_REC[pos]]) pts += scoring[BONUS_REC[pos]] * (v.rec || 0);
  return pts;
}

/** Expected points per game in the league's scoring, as far as ffopportunity's components allow (dynasty-trade-calc
 *  xfpLeague): xFP is full PPR with 4-point pass TDs and -2 INTs; its expected catches, pass TDs and INTs move it to
 *  the league's values. `par` = actual PPG on the same partial scoring, which is what it's compared with. */
export function expectedPpg(u, usage, pos, scoring) {
  const s = u.s; if (!s.xg) return null;
  const x = Object.fromEntries(usage.x.map((k, i) => [k, s.x[i] || 0]));
  const n = (k, d) => (typeof scoring[k] === 'number' ? scoring[k] : d);
  const recPts = n('rec', 0) + n(BONUS_REC[pos], 0);
  const xfp = x.xfp + (recPts - 1) * x.rec_x + (n('pass_td', 4) - 4) * x.ptd_x + (n('pass_int', -2) + 2) * x.int_x;
  const parSc = { pass_yd: 0.04, pass_td: n('pass_td', 4), pass_int: n('pass_int', -2), pass_2pt: 2, rush_yd: 0.1, rush_td: 6, rush_2pt: 2,
    rec: n('rec', 0), [BONUS_REC[pos]]: n(BONUS_REC[pos], 0), rec_yd: 0.1, rec_td: 6, rec_2pt: 2, fum_lost: -2 };
  return { xppg: xfp / s.xg, par: boxPoints(s.box, usage.box, pos, parSc) / s.g, tdx: x.td_x, td: s.td };
}

const pctRanks = (list, key) => {
  // percentile of each item's key within the list, 0-100, ties share the average rank
  const sorted = list.map((x, i) => [x[key], i]).sort((a, b) => a[0] - b[0]);
  const out = new Array(list.length);
  for (let i = 0; i < sorted.length;) {
    let j = i; while (j + 1 < sorted.length && sorted[j + 1][0] === sorted[i][0]) j++;
    const p = sorted.length > 1 ? 100 * ((i + j) / 2) / (sorted.length - 1) : 50;
    for (let k = i; k <= j; k++) out[sorted[k][1]] = p;
    i = j + 1;
  }
  return out;
};

/**
 * Buy Low / Sell High boards. table = the value table (trade.js); usage = data/usage.json; scoring = league scoring.
 * Returns {buy, sell, scored, excluded: {count, why: {reason: n}}}. Every score is a finite number; a player missing
 * any input is left off and counted.
 */
/** Usage only counts for its own season: last season's file (August, or an old league) is treated as missing. */
export const usageFor = (usage, season) => (usage && season != null && usage.season !== season ? null : usage);

export function mispricing({ table, usage, scoring }) {
  const why = {}; const miss = r => { why[r] = (why[r] || 0) + 1; };
  const rows = [];
  for (const r of table.rows) {
    if (!['QB', 'RB', 'WR', 'TE'].includes(r.pos)) continue;
    if (r.market == null) continue;   // not on the market list: not a trade target either way (not counted)
    const u = usage?.players?.[r.id];
    if (!u) { miss('no usage this season'); continue; }
    if (u.s.g < MIN_GAMES) { miss(`fewer than ${MIN_GAMES} games`); continue; }
    const rf = roleForecast(r.pos, u);
    if (!rf) { miss(r.pos === 'QB' ? 'QB (no Role Forecast)' : 'no Role Forecast'); continue; }
    if (r.ppg == null) { miss('no rest-of-season projection'); continue; }
    const ex = expectedPpg(u, usage, r.pos, scoring);
    if (!ex) { miss('no expected points'); continue; }
    const vals = [r.market, r.ppg, rf.base, ex.xppg, ex.par];
    if (!vals.every(Number.isFinite)) { miss('a non-numeric input'); continue; }
    rows.push({ row: r, u, rf, ex, market: r.market, ros: r.ppg, role: rf.base, xppg: ex.xppg });
  }
  const scored = [];
  for (const pos of ['RB', 'WR', 'TE']) {
    const g = rows.filter(x => x.row.pos === pos);
    const pm = pctRanks(g, 'market'), pr = pctRanks(g, 'ros'), pf = pctRanks(g, 'role');
    // the market value a player at his production percentile has at this position: "produces like a player worth X"
    const mk = g.map(x => x.market).sort((a, b) => a - b);
    const atPct = p => { const f = (p / 100) * (mk.length - 1), lo = Math.floor(f), hi = Math.ceil(f); return mk[lo] + (mk[hi] - mk[lo]) * (f - lo); };
    g.forEach((x, i) => {
      x.pMarket = pm[i]; x.pProd = (pr[i] + pf[i]) / 2;
      x.score = Math.round((x.pProd - x.pMarket) * 10) / 10;
      x.implied = mk.length ? atPct(x.pProd) : x.market;
      x.valueGap = x.implied - x.market;
      const tdDiff = x.ex.td - x.ex.tdx, oppDiff = x.ex.xppg - x.ex.par;
      x.flags = [];   // context, not calls
      if (tdDiff >= TD_FLAG) x.flags.push({ kind: 'td', text: `more touchdowns than expected: ${x.ex.td} on ${x.ex.tdx.toFixed(1)}` });
      if (tdDiff <= -TD_FLAG) x.flags.push({ kind: 'td', text: `fewer touchdowns than expected: ${x.ex.td} on ${x.ex.tdx.toFixed(1)}` });
      if (oppDiff >= OPP_FLAG) x.flags.push({ kind: 'xp', text: `scoring below his expected points: ${x.ex.par.toFixed(1)} a game on ${x.ex.xppg.toFixed(1)}` });
      if (oppDiff <= -OPP_FLAG) x.flags.push({ kind: 'xp', text: `scoring above his expected points: ${x.ex.par.toFixed(1)} a game on ${x.ex.xppg.toFixed(1)}` });
      if (x.rf.move >= ROLE_MOVE) x.flags.push({ kind: 'role', text: 'role up over his last 4 games' });
      if (x.rf.move <= -ROLE_MOVE) x.flags.push({ kind: 'role', text: 'role down over his last 4 games' });
      scored.push(x);
    });
  }
  // on a board: a percentile gap of BOARD_CUT+; ordered by the value gap, so players who matter in a trade lead (a
  // percentile gap near the bottom of the market is worth little)
  const buy = scored.filter(x => x.score >= BOARD_CUT).sort((a, b) => b.valueGap - a.valueGap).slice(0, BOARD_SIZE);
  const sell = scored.filter(x => x.score <= -BOARD_CUT).sort((a, b) => a.valueGap - b.valueGap).slice(0, BOARD_SIZE);
  const count = Object.values(why).reduce((a, n) => a + n, 0);
  return { buy, sell, scored, excluded: { count, why } };
}
