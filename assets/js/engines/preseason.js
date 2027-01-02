// Pre-Season board math (docs/reports/preseason-model.md). The order is the market's: Sleeper's preseason ADP, with
// each player moved by his call (points a week above or below his price, from the backtested model in
// scripts/preseason/), at most one round. In simulated drafts over eleven past seasons, each called from the seasons
// before it, that order beat plain ADP by about 1.5 points a week on average, but by nothing since 2020 (the seasons with
// Sleeper's own prices): about even with ADP, maybe a little better. The lists it's built from hold up in both. The order used before (value over a replacement
// starter) lost to plain ADP by four to five, in all but one of 22 season-and-league tests: it takes quarterbacks and
// tight ends too early.

export const QB_TE = ['QB', 'RB', 'WR', 'TE'];

/** Expected points per week from a roster spot at an ADP (the curve is per position, ADP 1..300, always falling). */
export function expectedPpw(curve, adp) {
  if (!curve?.length) return 0;
  const a = Math.max(1, Math.min(curve.length, adp)), lo = Math.floor(a), hi = Math.min(curve.length, lo + 1), t = a - lo;
  return curve[lo - 1] * (1 - t) + curve[hi - 1] * t;
}

/** The ADP a call moves a player to: where the curve gives his price's points plus the call, at most `cap` picks away.
 *  A positive call moves him earlier. */
export function adjustedAdp(curve, adp, call, cap) {
  if (!curve?.length || !call) return adp;
  const target = expectedPpw(curve, adp) + call;
  const lo = Math.max(1, adp - cap), hi = Math.min(curve.length, adp + cap);
  if (call > 0) { for (let a = adp; a >= lo; a -= 0.25) if (expectedPpw(curve, a) >= target) return a; return lo; }
  for (let a = adp; a <= hi; a += 0.25) if (expectedPpw(curve, a) <= target) return a;
  return Math.max(adp, hi);
}

/** Two or more quarterbacks can start (a superflex spot, or two QB spots): the board then goes by superflex ADP. */
export function isSuperflex(settings) {
  let qb = 0;
  for (const s of settings.starterSlots) if (s.count > 0 && s.eligible.includes('QB')) qb += s.count;
  return qb >= 2;
}

/** The ranked board for a league: [{...entry, price, adjAdp, spots, ppw, rank, posRank, posAdpRank}], best first.
 *  price is the ADP that fits the league; spots how many picks the call moves him (+ = earlier). */
export function rankBoard(players, curves, settings, { cap = settings.numTeams } = {}) {
  const sf = isSuperflex(settings);
  const rows = players.filter(p => QB_TE.includes(p.pos)).map(p => {
    const price = (sf && p.adp_sf) || p.adp, adjAdp = adjustedAdp(curves[p.pos], price, p.call || 0, cap);
    return { ...p, price, adjAdp, spots: Math.round(price - adjAdp), ppw: expectedPpw(curves[p.pos], adjAdp) };
  });
  rows.sort((a, b) => a.adjAdp - b.adjAdp || a.price - b.price || String(a.id).localeCompare(String(b.id)));
  rows.forEach((r, i) => { r.rank = i + 1; });
  for (const pos of QB_TE) {
    const mine = rows.filter(r => r.pos === pos);
    mine.forEach((r, i) => { r.posRank = i + 1; });
    [...mine].sort((a, b) => a.price - b.price).forEach((r, i) => { r.posAdpRank = i + 1; });
  }
  return rows;
}

/** Tiers for one position's ranked list (best first): the split that keeps the players in each tier closest in expected
 *  points (least squares, as in Jenks natural breaks), with a tier for about every TIER_SIZE players down to `depth`.
 *  Everyone past that shares the last tier (deeper, the differences are noise). Returns Map id -> tier. */
export const TIER_SIZE = 6;      // judgement: about five quarterback, seven running back and eight receiver tiers
export function tiers(list, depth = list.length, key = 'ppw') {
  const n = Math.min(list.length, depth), out = new Map(); if (!n) return out;
  const K = Math.min(n, Math.max(1, Math.round(n / TIER_SIZE))), x = list.slice(0, n).map(r => r[key]);
  const S = [0], Q = [0]; for (const v of x) { S.push(S[S.length - 1] + v); Q.push(Q[Q.length - 1] + v * v); }
  const cost = (i, j) => Q[j] - Q[i] - (S[j] - S[i]) ** 2 / (j - i);          // spread of players i..j-1 around their average
  let best = Array.from({ length: n + 1 }, (_, j) => (j ? cost(0, j) : 0)); const cut = [null, new Array(n + 1).fill(0)];
  for (let k = 2; k <= K; k++) {
    const next = new Array(n + 1).fill(Infinity), from = new Array(n + 1).fill(0);
    for (let j = k; j <= n; j++) for (let i = k - 1; i < j; i++) { const c = best[i] + cost(i, j); if (c < next[j] - 1e-12) { next[j] = c; from[j] = i; } }
    best = next; cut.push(from);
  }
  const starts = new Set(); for (let k = K, j = n; k > 1; k--) { j = cut[k][j]; starts.add(j); }
  let t = 1; list.forEach((r, i) => { if (i < n && starts.has(i)) t++; out.set(r.id, t); });
  return out;
}

/** Draft lists for a ranked board, as graded in data/preseason_model.json (record). Rounds are rounds of numTeams picks
 *  by price. Targets and Avoids: the highest and lowest calls in rounds 1-5 and in rounds 6-10, a fifth of each pool.
 *  Dart throws: from round 11 on, the likeliest at each position to give a weekly starter's points. Players tagged out
 *  (inj) are on no list: the backtest left out players known to miss Week 1. */
export const LIST_SHARE = 0.2;                         // the backtest's: 15% and 25% did about as well
export const TARGET_ROUNDS = 10, DART_FROM_ROUND = 11;
/** The late dart throws are off the site (the owner, Jan 1 2027: "Drop it for now but I want us to continue testing it when we work on the preseason guide"). No list beat taking the next man by ADP.
 *  The code stays for those tests: globalThis.RTC_LATE_LIST = true brings the list back, which the engine tests do. */
export const lateList = () => globalThis.RTC_LATE_LIST === true;
/** What Targets and Avoids have done when each season's signals are picked again without that season, from earlier seasons only: the shares the pages show. The record in data/preseason_model.json is kinder,
 *  because its signals were chosen with every season in view. Source: dynasty repo, scripts/backtests/guide_pick_again/out/lab.txt (J169, run once Jan 1 2027), "WITHOUT THEM, AS IN 2027", checked by a second model
 *  (docs/guide-fixes-after-check-47.md). n players in rounds 1-10; by2 beat their ADP by 2+ points a week, bust 2+ under; avg against their ADP. order: the same kind of list drafted straight down against ADP
 *  (scripts/backtests/our_list, J176's strict list, full PPR): points a week, its 95% range, seasons ahead. Worked out again at the spring refit. */
export const PICKED_AGAIN = { from: 2016, to: 2026, seasons: 11, target: { n: 247, by2: 73, bust: 58, avg: 0.53 }, avoid: { n: 243, by2: 49, bust: 74, avg: -0.40 }, all: { n: 1233, by2: 292, bust: 317 },
  order: { from: 2012, to: 2026, diff: 0.08, lo: -1.86, hi: 2.02, better: 9, seasons: 15 } };
export const DARTS = { QB: 3, RB: 5, WR: 5, TE: 3 };   // in a 12-team league, as backtested; scaled to the league
/** The season's first game: the Thursday after Labor Day (2012-2026: right but for 2012 and 2026, a day earlier). */
export function kickoff(season) {
  const d = new Date(Date.UTC(season, 8, 1)); d.setUTCDate(1 + (8 - d.getUTCDay()) % 7 + 3); return d;
}

/** When an upcoming board's prices are from, and whether that's too long ago to draft from: it's rebuilt every morning
 *  until kickoff (then it stays as it was), so before that more than STALE_DAYS old means the daily update is failing. */
export const STALE_DAYS = 3;   // judgement: one missed morning happens, three in a row is a problem
export function priceAge(built, season, today = new Date()) {
  const t = Date.parse(built); if (!Number.isFinite(t)) return { date: 'an unknown date', stale: true };
  return { date: new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), stale: today - t > STALE_DAYS * 864e5 && today < kickoff(season) };
}

/** Can he be on a list: a call and odds (the top 200), and not known to be out. */
export const canList = r => !r.inj && !r.out && typeof r.beat === 'number';
const lateByPos = (ranked, numTeams, sort) => QB_TE.flatMap(pos => ranked.filter(r => canList(r) && r.pos === pos && Math.ceil(r.price / numTeams) >= DART_FROM_ROUND)
  .sort(sort).slice(0, Math.max(1, Math.round(DARTS[pos] * numTeams / 12))));
/** What straight ADP would take instead of the dart throws, position by position: what that list is graded against. */
export const dartsByAdp = (ranked, numTeams) => lateByPos(ranked, numTeams, (a, b) => a.price - b.price);
export function draftLists(ranked, numTeams) {
  const out = new Map(), rd = r => Math.ceil(r.price / numTeams), open = ranked.filter(canList);
  for (const [lo, hi] of [[1, 5], [6, TARGET_ROUNDS]]) {
    const pool = open.filter(r => rd(r) >= lo && rd(r) <= hi).sort((a, b) => b.call - a.call), n = Math.round(pool.length * LIST_SHARE);
    for (const r of pool.slice(0, n)) if (r.call > 0) out.set(r.id, 'target');
    for (const r of pool.slice(pool.length - n)) if (n && r.call < 0) out.set(r.id, 'avoid');
  }
  if (lateList()) for (const r of lateByPos(ranked, numTeams, (a, b) => b.start - a.start || a.price - b.price)) out.set(r.id, 'dart');
  return out;
}

/** The fit a season's board uses (curves, fit_seasons in data/preseason_model.json): its own, else the newest before it,
 *  never a later one, which would have seen its results. */
export function fitFor(fits, season) {
  const keys = Object.keys(fits).sort((a, b) => a - b);
  return fits[keys.filter(k => Number(k) <= season).pop() ?? keys[0]];
}

/** The record's prices are Sleeper's own, as on the board, from this season on; before it, FantasyPros' consensus ADP. */
export const SLEEPER_FROM = 2020;

/** The track record as totals over the seasons in record (data/preseason_model.json): for each list the average result vs
 *  price, seasons it came out right, and how many of its players beat their ADP by any amount (beat), by two
 *  points a week or more (by2) and busted, two or more short (bust) (typical: of everyone in the same rounds); rate: the
 *  share of Targets that beat theirs by 2+, of Avoids that busted, of Dart throws that gave a weekly starter's points; and how the board's order, and the value order it replaced (old), did
 *  against plain ADP in the league shape given (se: standard error across seasons). */
export function recordTotals(record, league) {
  const mean = a => a.reduce((x, y) => x + y, 0) / (a.length || 1), sum = (v, i) => v.reduce((a, x) => a + (x[i] || 0), 0);
  const list = (k, sign) => { const v = record.map(r => r[k]).filter(x => x && x[2]); return { avg: mean(v.map(x => x[0])), right: v.filter(x => x[0] * sign > 0).length, seasons: v.length, beat: sum(v, 1), n: sum(v, 2), by2: sum(v, 3), bust: sum(v, 4) }; };
  const se = v => (v.length > 1 ? Math.sqrt(v.reduce((a, x) => a + (x - mean(v)) ** 2, 0) / (v.length - 1) / v.length) : 0);
  const d = record.map(r => r.drafts?.[league]).filter(Boolean), diff = d.map(x => x.board[0] - x.adp[0]), was = d.filter(x => x.old).map(x => x.old[0] - x.adp[0]);
  const target_early = list('target_early', 1), target_mid = list('target_mid', 1), avoid_early = list('avoid_early', -1), avoid_mid = list('avoid_mid', -1);
  const dart = { starters: record.reduce((a, r) => a + r.dart[0], 0), n: record.reduce((a, r) => a + r.dart[1], 0), byAdp: record.reduce((a, r) => a + r.dart[2], 0) };
  const of = (k, a, b) => (a[k] + b[k]) / (a.n + b.n || 1), all = record.map(r => r.typical || []);
  return {
    from: record[0]?.season, to: record[record.length - 1]?.season, seasons: record.length,
    target_early, target_mid, avoid_early, avoid_mid, dart,
    rate: { target: of('by2', target_early, target_mid), avoid: of('bust', avoid_early, avoid_mid), dart: dart.starters / (dart.n || 1) },
    other: { target: of('bust', target_early, target_mid), avoid: of('by2', avoid_early, avoid_mid) },       // the wrong way round: Targets that busted, Avoids that beat theirs by 2+
    typical: { beat: sum(all, 0), n: sum(all, 1), by2: sum(all, 2), bust: sum(all, 3) },
    order: { diff: mean(diff), se: se(diff), better: diff.filter(x => x > 0).length, seasons: diff.length, first: mean(d.map(x => x.board[2])), firstAdp: mean(d.map(x => x.adp[2])) },
    old: { diff: mean(was), lost: was.filter(x => x < 0).length, seasons: was.length },
  };
}

/** (Off the page since Jan 1 2027: its record flatters itself, see PICKED_AGAIN.order.) The order's record in a few words. all, recent: recordTotals().order over the whole record and since SLEEPER_FROM.
 *  "Better" takes two standard errors in both, "probably a little better" one in both (judgement). */
export function orderVerdict(all, recent) {
  const by = n => all.diff >= n * all.se && recent.diff >= n * recent.se && all.diff > 0;
  return by(2) ? 'better than ADP' : by(1) ? 'probably a little better than ADP' : all.diff > 0 ? 'about even with ADP, maybe a little better' : 'no better than ADP';
}

/** How the calls did in the season held back, in words. test, usual: how closely they went with results that season, and on
 *  average in the seasons before (correlations). "About as good" is within a tenth (judgement). */
export function heldBackVerdict(test, usual) {
  const r = test / usual;
  return test <= 0 ? 'missed' : r < 0.5 ? 'pointed the right way, but less than half as strongly as usual' : r < 0.9 ? 'pointed the right way, but less strongly than usual' : r <= 1.1 ? 'were about as good as usual' : 'were better than usual';
}

/** The simulated league shape most like this one (the names in data/preseason_model.json): how many flex spots it starts. */
export function closestShape(names, settings) {
  const flex = settings.starterSlots.filter(s => s.count > 0 && s.eligible.length > 1).reduce((a, s) => a + s.count, 0);
  return names.find(n => n.includes(flex >= 2 ? '3 flex' : '1 flex')) || names[0];
}

/** Week-to-week changes on a board. history: [{date: 'YYYY-MM-DD', basis, p: {id: [adp, team, name, pos, call, start,
 *  superflex adp, out]}}], oldest first. Compared with the newest snapshot at least `days` days older than `today` (else
 *  the oldest one before today). Returns null until there is one. ADP moves count only for players drafted by pick
 *  `maxAdp` then or now, and only half a pick or more.
 *  With curves and settings, also who joined and left each draft list (joined / left; null when that snapshot has no
 *  calls): [{...player, list, was, now (the lists he was and is on), from, price (his price then and now), callWas,
 *  gone}]. Both sides are listed by today's curves and league settings, so only prices, calls and tags can make a change:
 *  new curves or another league size never do. Calls can also all shift at once, when what they rest on changes
 *  (build_preseason.basis_of: a refit, or a signal joining): shifted names those parts. */
export function weeklyChanges(players, history, today, { days = 7, maxAdp = 200, top = 10, curves = null, settings = null, basis = null } = {}) {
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
  let joined = null, left = null;
  const calls = Object.values(was).some(w => typeof w[4] === 'number' && typeof w[5] === 'number');
  if (curves && settings && calls) {
    const old = Object.entries(was).map(([id, [adp, team, name, pos, call, start, adp_sf, out]]) => ({ id, adp, team, name, pos, call: call || 0, start, beat: typeof start === 'number' ? 0 : undefined, adp_sf, inj: out ? 'out' : undefined }));
    const N = settings.numTeams, before = rankBoard(old, curves, settings), after = rankBoard(players, curves, settings), A = draftLists(before, N), B = draftLists(after, N);
    const rowWas = new Map(before.map(r => [r.id, r])), rowNow = new Map(after.map(r => [r.id, r]));
    const moved = lists => [...lists].filter(([id]) => A.get(id) !== B.get(id)).map(([id, list]) => ({ ...(rowNow.get(id) || rowWas.get(id)), list, was: A.get(id) || null, now: B.get(id) || null,
      from: rowWas.get(id)?.price ?? null, callWas: rowWas.get(id)?.call ?? null, gone: !rowNow.has(id) })).sort((a, b) => a.price - b.price);
    joined = moved(B); left = moved(A);
  }
  const shifted = basis && base.basis ? Object.keys(basis).filter(k => basis[k] !== base.basis[k]) : [];
  return {
    since: base.date, added, removed, teams, joined, left, shifted,
    risers: moves.filter(m => m.picks > 0).sort((a, b) => b.picks - a.picks).slice(0, top),
    fallers: moves.filter(m => m.picks < 0).sort((a, b) => a.picks - b.picks).slice(0, top),
  };
}
