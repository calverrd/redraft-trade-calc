// Buy & Sell (CLAUDE.md §3D) and the Waiver Wire's role read.
//
// Role Forecast: ported from dynasty-trade-calc (index.html UTIL_W / UTIL_W2, its NUMBERS.md N59 / N60, METHODS.md §3):
// a forecast of the next four games' full-PPR points per game from snap share, rush share, target share, air-yard
// share and PPR PPG, read over his last 4 games and over his season and blended. Fit there on 2016-2025; held out
// by season it missed by RB 3.39, WR 3.16, TE 2.45 PPG and beat xFP/G fitted the same way at every position. RB / WR /
// TE only (no QB version). The WR calibration curve (its J17) is staged off there, so it's left out here too.
//
// Redraft Mispricing Score, per position: the player's average percentile on two production reads (rest-of-season PPG in
// the league's scoring and the Role Forecast) minus his percentile on market value (FantasyCalc redraft). Positive = the
// market rates him below his production (Buy Low); negative = above it (Sell High).
// Backtested Dec 21, 2026 (docs/reports/accuracy.md; 2021-2025, FantasyPros' rest-of-season rank standing in for the
// market, since old FantasyCalc values don't exist): the top 15% of buys beat what their market rank usually scores by
// 0.9 points a game, the bottom 15% fell short by 0.5. Expected points per game was a third read until then; it had no
// tie to beating the market (rank correlation 0.02) and diluted the other two (0.074 with it, 0.110 without; as good or
// better in all 5 seasons). Expected points and touchdown luck stay on the cards as context.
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

// Thresholds, each with its source:
export const MIN_GAMES = 4;          // the forecast's last-4-games read needs 4 games
export const ROLE_MOVE = 8;          // role rising / falling: last-4 read vs season read, 8+ points on the 0-100 scale
                                     //   (dynasty-trade-calc's Weekly Report role-riser cut: a jump of 8+)
export const TD_FLAG = 2;            // touchdowns 2+ above / below expected: judgement (about a fifth of a season's
                                     //   TDs for a starter), not fitted
export const OPP_FLAG = 2;           // expected PPG 2+ above / below actual on the same scoring: judgement, not fitted
export const BOARD_CUT = 10;         // on a board when market and production percentiles differ by 10+ points:
                                     //   judgement, keeps near-ties off the boards
export const BOARD_SIZE = 25;

const v1 = (pos, m) => { const M = ROLE_W[pos]; return M.b0 + M.w.reduce((t, w, i) => t + w * (m[i] || 0), 0); };

/** Role Forecast for one player's usage row ({s: {m}, l4: {m}}): {pred (PPR PPG), score (0-100), move (last 4 vs
 *  season, 0-100 points)}; null for QBs or too few games. */
export function roleForecast(pos, u) {
  if (!ROLE_W[pos] || !u || u.s.g < MIN_GAMES) return null;
  const B = ROLE_W2[pos];
  const last = v1(pos, u.l4.m), season = v1(pos, u.s.m);
  const pred = Math.max(0, B.c + B.a * last + B.b * season);
  return { pred, score: Math.max(0, Math.min(100, 100 * pred / B.top)), move: 100 * (last - season) / ROLE_W[pos].top };
}

// Box-score columns (usage.json "box") -> Sleeper scoring keys, as dynasty-trade-calc's STATS_LINEAR. Per-game
// bonuses (100-yard games, long TDs) can't be scored from season totals and are left out.
const LINEAR = { pass_cmp: 'cmp', pass_att: 'att', pass_yd: 'py', pass_td: 'ptd', pass_int: 'int', pass_2pt: 'p2', pass_fd: 'pfd',
  rush_att: 'car', rush_yd: 'ry', rush_td: 'rtd', rush_2pt: 'r2', rush_fd: 'rfd', rec: 'rec', rec_yd: 'cy', rec_td: 'ctd', rec_2pt: 'c2',
  rec_fd: 'cfd', fum: 'fum', fum_lost: 'fl', st_td: 'sttd' };
const BONUS_REC = { QB: 'bonus_rec_qb', RB: 'bonus_rec_rb', WR: 'bonus_rec_wr', TE: 'bonus_rec_te' };

/** Points from box-score totals under a scoring map. cols = usage.json "box" names, box = their totals. */
export function boxPoints(box, cols, pos, scoring) {
  const v = Object.fromEntries(cols.map((c, i) => [c, box[i] || 0]));
  let pts = 0;
  for (const [k, c] of Object.entries(LINEAR)) if (scoring[k]) pts += scoring[k] * (v[c] || 0);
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
    const vals = [r.market, r.ppg, rf.pred, ex.xppg, ex.par];
    if (!vals.every(Number.isFinite)) { miss('a non-numeric input'); continue; }
    rows.push({ row: r, u, rf, ex, market: r.market, ros: r.ppg, role: rf.pred, xppg: ex.xppg });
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
      x.flags = [];
      if (tdDiff >= TD_FLAG) x.flags.push({ kind: 'sell', text: `TD-inflated: ${x.ex.td} TDs on ${x.ex.tdx.toFixed(1)} expected` });
      if (tdDiff <= -TD_FLAG) x.flags.push({ kind: 'buy', text: `TD-unlucky: ${x.ex.td} TDs on ${x.ex.tdx.toFixed(1)} expected` });
      if (oppDiff >= OPP_FLAG) x.flags.push({ kind: 'buy', text: `under-producing his opportunity: ${x.ex.xppg.toFixed(1)} expected PPG vs ${x.ex.par.toFixed(1)} actual` });
      if (oppDiff <= -OPP_FLAG) x.flags.push({ kind: 'sell', text: `over-producing his opportunity: ${x.ex.par.toFixed(1)} PPG vs ${x.ex.xppg.toFixed(1)} expected` });
      if (x.rf.move >= ROLE_MOVE) x.flags.push({ kind: 'buy', text: 'role rising over his last 4 games' });
      if (x.rf.move <= -ROLE_MOVE) x.flags.push({ kind: 'sell', text: 'role shrinking over his last 4 games' });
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
