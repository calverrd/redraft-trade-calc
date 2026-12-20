// Pre-Season board math (docs/reports/preseason.md). Sleeper's preseason PPR ADP is the backbone: a player's expected
// points per week is what his position at his ADP scored in past seasons (an ADP curve per position, fit on earlier
// seasons only). The nudge (points per week, from the backtested model) moves him along that curve, capped at one
// round either way, and the board ranks by value over a replacement starter in the synced league's lineup, so a
// superflex, 3-WR or TE-flex league reorders positions. Tiers split the ranked list where the value drops most.
import { replacementBaselines } from './vorp.js?v=34a66d3f';

export const QB_TE = ['QB', 'RB', 'WR', 'TE'];
export const SEASON_WEEKS = 17;   // points per week -> a season, only to make the value column readable

/** Expected points per week at an ADP (the curve is per position, ADP 1..300, never rising). */
export function expectedPpw(curve, adp) {
  if (!curve?.length) return 0;
  const a = Math.max(1, Math.min(curve.length, adp)), lo = Math.floor(a), hi = Math.min(curve.length, lo + 1), t = a - lo;
  return curve[lo - 1] * (1 - t) + curve[hi - 1] * t;
}

/** The ADP the nudge moves a player to: where the curve gives his expected points plus the nudge, at most `cap` picks
 *  away. A positive nudge moves him earlier. */
export function adjustedAdp(curve, adp, nudge, cap) {
  if (!curve?.length || !nudge) return adp;
  const target = expectedPpw(curve, adp) + nudge;
  const lo = Math.max(1, adp - cap), hi = Math.min(curve.length, adp + cap);
  if (nudge > 0) { for (let a = adp; a >= lo; a -= 0.25) if (expectedPpw(curve, a) >= target) return a; return lo; }
  for (let a = adp; a <= hi; a += 0.25) if (expectedPpw(curve, a) <= target) return a;
  return hi;
}

/** The ranked board for a league: [{...entry, adjAdp, spots, ppw, value, vorp, posRank, posAdpRank, rank}]. */
export function rankBoard(players, curves, settings, { cap = settings.numTeams } = {}) {
  const rows = players.filter(p => QB_TE.includes(p.pos)).map(p => {
    const curve = curves[p.pos]; const adjAdp = adjustedAdp(curve, p.adp, p.nudge || 0, cap);
    const ppw = expectedPpw(curve, adjAdp);
    return { ...p, adjAdp, spots: Math.round(p.adp - adjAdp), ppw, value: ppw * SEASON_WEEKS };
  });
  const base = replacementBaselines(rows.map(r => ({ id: r.id, pos: r.pos, pts: r.value })), settings.starterSlots, settings.numTeams).baseline;
  for (const r of rows) r.vorp = r.value - (base[r.pos] ?? 0);
  rows.sort((a, b) => b.vorp - a.vorp || a.adp - b.adp || String(a.id).localeCompare(String(b.id)));
  rows.forEach((r, i) => { r.rank = i + 1; });
  for (const pos of QB_TE) {
    rows.filter(r => r.pos === pos).forEach((r, i) => { r.posRank = i + 1; });
    rows.filter(r => r.pos === pos).sort((a, b) => a.adp - b.adp).forEach((r, i) => { r.posAdpRank = i + 1; });
  }
  return rows;
}

/** Tiers for a ranked list (best first): a new tier starts after the gaps in value that stand out from the rest,
 *  more than TIER_SD standard deviations above the list's average gap; at most MAX_TIERS. Only the top `depth`
 *  players are tiered (deeper the gaps are noise); the rest share the last tier. */
export const TIER_SD = 1.5;      // judgement: 1.0 hit the tier cap; 1.5 gives about 7 tiers over the 2026 top 150 and 7 in the top 40 RBs
export const MAX_TIERS = 14;
export function tiers(list, key = 'vorp', depth = list.length) {
  const n = Math.min(list.length, depth);
  const gaps = [];
  for (let i = 0; i < n - 1; i++) gaps.push(list[i][key] - list[i + 1][key]);
  const mean = gaps.reduce((a, b) => a + b, 0) / (gaps.length || 1);
  const sd = Math.sqrt(gaps.reduce((a, g) => a + (g - mean) ** 2, 0) / (gaps.length || 1));
  const cut = gaps.map((g, i) => ({ g, i })).filter(x => x.g > mean + TIER_SD * sd).sort((a, b) => b.g - a.g).slice(0, MAX_TIERS - 1).map(x => x.i).sort((a, b) => a - b);
  const out = new Map(); let t = 1, c = 0;
  list.forEach((r, i) => { out.set(r.id, t); if (c < cut.length && i === cut[c] && i < n - 1) { t++; c++; } });
  return out;
}

/** Position by round for a league, from past seasons: each position's average points per week over a replacement
 *  starter in this league's lineup, by draft round (rounds of numTeams picks), and in how many seasons it beat the
 *  round's other positions. history: [[season, pos, adp, ppw]...]. Set-and-forget value: a player who isn't
 *  started or is cut still counts for his whole season, so late QBs (usually streamed) look worse than they play. */
export function positionByRound(history, settings, { seasons, rounds = 15 } = {}) {
  const N = settings.numTeams;
  const bySeason = new Map();
  // ids by row number: two players can share a season, position and ADP, and replacementBaselines tracks ids
  history.forEach(([s, pos, adp, ppw], i) => { if (!seasons || seasons.includes(s)) (bySeason.get(s) || bySeason.set(s, []).get(s)).push({ id: `h${i}`, pos, adp, pts: ppw }); });
  const cell = new Map(), beat = new Map(), seen = new Map();
  for (const [s, rows] of bySeason) {
    const base = replacementBaselines(rows, settings.starterSlots, N).baseline;
    const per = new Map();
    for (const r of rows) {
      const rd = Math.ceil(r.adp / N); if (rd > rounds) continue;
      const k = `${rd}|${r.pos}`; const v = r.pts - (base[r.pos] ?? 0);
      (cell.get(k) || cell.set(k, []).get(k)).push(v);
      (per.get(k) || per.set(k, []).get(k)).push(v);
    }
    for (let rd = 1; rd <= rounds; rd++) {
      const m = QB_TE.map(p => [p, per.get(`${rd}|${p}`)]).filter(([, v]) => v && v.length >= 2).map(([p, v]) => [p, v.reduce((a, b) => a + b, 0) / v.length]);
      if (m.length < 2) continue;
      const avg = m.reduce((a, [, v]) => a + v, 0) / m.length;
      for (const [p, v] of m) { const k = `${rd}|${p}`; seen.set(k, (seen.get(k) || 0) + 1); if (v > avg) beat.set(k, (beat.get(k) || 0) + 1); }
    }
  }
  const table = [];
  for (let rd = 1; rd <= rounds; rd++) {
    const row = { round: rd };
    for (const p of QB_TE) {
      const v = cell.get(`${rd}|${p}`) || [];
      row[p] = v.length ? { mean: v.reduce((a, b) => a + b, 0) / v.length, n: v.length, beat: beat.get(`${rd}|${p}`) || 0, of: seen.get(`${rd}|${p}`) || 0 } : null;
    }
    table.push(row);
  }
  return { table, seasons: [...bySeason.keys()].sort() };
}

/** How the nudge did (look-back boards): mean result vs price of players it moved up / down at least `minSpots`. */
export function nudgeReport(rows, minSpots) {
  const up = rows.filter(r => r.spots >= minSpots && r.resid != null), down = rows.filter(r => r.spots <= -minSpots && r.resid != null);
  const mean = a => a.length ? a.reduce((s, r) => s + r.resid, 0) / a.length : null;
  return { up: { n: up.length, mean: mean(up) }, down: { n: down.length, mean: mean(down) } };
}

/** Draft lists for a ranked board (docs/reports/preseason.md, "Targets, avoids and dart throws"). Rounds are rounds of
 *  numTeams picks by ADP. Backtest, 2020-2025 with each season held out (12-team rounds), then 2026 once, per season the
 *  mean result vs. ADP of the 12 players with the highest / lowest nudge in each pool:
 *   - Targets, rounds 1-10: early (1-5) +0.39 a week (2026 -1.08), middle (6-10) +0.78 (2026 +1.22).
 *   - Avoids, rounds 6-10 only: -0.93 a week (2026 -1.59). In rounds 1-5 the lowest nudges did +0.14 (2026 +0.42):
 *     no edge, so early players are never marked avoid.
 *   - Dart throws, round 11 on: the board's top 15 late players became starters (QB12 / RB24 / WR30 / TE12 per week)
 *     26% of the time vs. 22% for the 15 earliest by ADP and 17% for any late player (2026: 53% / 40% / 23%).
 *  LIST_SHARE: the backtest's 12 of about 60 players per pool, a fifth. */
export const LIST_SHARE = 0.2;
export const TARGET_ROUNDS = 10, AVOID_FROM_ROUND = 6, DART_FROM_ROUND = 11;
export const DARTS_PER_TEAM = 1.25;   // 15 dart throws in a 12-team league, as backtested
/** Avoids model (round 3, Dec 19): when the board carries `avoid` scores (the five groups + FantasyPros' summer move
 *  and expert disagreement, from June on), Avoids are the lowest of those in rounds 1-10. Backtest, same 12-of-a-pool
 *  lists, 2020-2025 then 2026: rounds 1-5 -0.72 a week vs. ADP (-1.57), rounds 6-10 -0.96 (-2.96). Without the scores
 *  (before June, or the look-back of an older model), the main nudge in rounds 6-10 as above.
 *  A player on both Targets and Avoids (2 a season in the backtest) goes on neither. */
export function avoidScore(r) { return typeof r.avoid === 'number' ? r.avoid : r.nudge; }
export function draftLists(ranked, numTeams) {
  const N = numTeams, rd = r => Math.ceil(r.adp / N), out = new Map();
  const pool = (lo, hi) => ranked.filter(r => rd(r) >= lo && rd(r) <= hi);
  const take = (list, n) => list.slice(0, Math.max(1, Math.round(n)));
  const expert = ranked.some(r => typeof r.avoid === 'number');
  for (const [lo, hi] of [[1, 5], [6, TARGET_ROUNDS]]) {
    const p = pool(lo, hi), n = p.length * LIST_SHARE;
    const t = take([...p].filter(r => r.nudge > 0).sort((a, b) => b.nudge - a.nudge), n);
    const a = expert || lo >= AVOID_FROM_ROUND ? take([...p].filter(r => avoidScore(r) < 0).sort((x, y) => avoidScore(x) - avoidScore(y)), n) : [];
    const both = new Set(t.map(r => r.id).filter(id => a.some(r => r.id === id)));
    for (const r of t) if (!both.has(r.id)) out.set(r.id, 'target');
    for (const r of a) if (!both.has(r.id)) out.set(r.id, 'avoid');
  }
  // the board's order (value over replacement) among late players; ranked is already in that order
  for (const r of take(ranked.filter(r => rd(r) >= DART_FROM_ROUND), N * DARTS_PER_TEAM)) out.set(r.id, 'dart');
  return out;
}

/** Week-to-week changes on a board. history: [{date: 'YYYY-MM-DD', p: {id: [adp, team, name, pos]}}], oldest first.
 *  Compared with the newest snapshot at least `days` days older than `today` (else the oldest one before today).
 *  Returns null until there is one. ADP moves count only for players drafted by pick `maxAdp` then or now, and
 *  only half a pick or more. */
export function weeklyChanges(players, history, today, { days = 7, maxAdp = 200, top = 10 } = {}) {
  const t = Date.parse(today);
  const older = (history || []).filter(s => Date.parse(s.date) <= t - days * 864e5);
  const base = older.length ? older[older.length - 1] : (history || []).find(s => Date.parse(s.date) < t);
  if (!base) return null;
  const now = new Map(players.map(p => [p.id, p]));
  const was = base.p;
  const added = players.filter(p => !(p.id in was)).sort((a, b) => a.adp - b.adp);
  const removed = Object.entries(was).filter(([id]) => !now.has(id)).map(([id, [adp, team, name, pos]]) => ({ id, adp, team, name, pos })).sort((a, b) => a.adp - b.adp);
  const moves = [], teams = [];
  for (const p of players) {
    const w = was[p.id]; if (!w) continue;
    // a move under a pick would read as "0 picks"; rounded it's at least 1
    if (Math.min(w[0], p.adp) <= maxAdp && Math.abs(w[0] - p.adp) >= 0.5) moves.push({ ...p, from: w[0], picks: w[0] - p.adp });
    if ((w[1] || '') !== (p.team || '')) teams.push({ ...p, fromTeam: w[1] || 'FA' });
  }
  return {
    since: base.date, added, removed, teams,
    risers: moves.filter(m => m.picks > 0).sort((a, b) => b.picks - a.picks).slice(0, top),
    fallers: moves.filter(m => m.picks < 0).sort((a, b) => a.picks - b.picks).slice(0, top),
  };
}
