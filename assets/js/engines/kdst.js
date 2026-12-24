// Kicker and D/ST projections in the league's own scoring (Dec 22, 2026, season-moments check).
// data/kdst.json (scripts/build_kdst.py) has them in standard scoring only, so in a league that scores a D/ST another way My League, the Cheat Sheet,
// Waivers and trade values showed a different number from the Stats page (10.2 against 14.8 for the same defense).
// Nothing new is modeled here: these are stats.html's formulas (kPoints, sfKModel, kProjector, defPoints, sfDefModel, dstProjector, linesIdx), which score
// each past game in the league's keys first, on the same two files (data/stats/<season>.json, data/lines.json). The weights and where they come from are
// documented there; tests/site/check_models.mjs fails if this file and the page differ by anything.

const ALIAS = { LA: 'LAR', JAC: 'JAX', WSH: 'WAS', LVR: 'LV', OAK: 'LV', SD: 'LAC', STL: 'LAR' }, key = t => { const u = String(t || '').toUpperCase(); return ALIAS[u] || u; };
const DEF_KEY = /^(pts_allow|yds_allow|sack$|int$|fum_rec$|ff$|safe$|blk_kick$|def_td$|def_2pt$|def_4_and_stop$|def_st_)/, K_KEY = /^(fgm|fgmiss|xpm|xpmiss)/;
export const DEF_STD = { sack: 1, int: 2, fum_rec: 2, ff: 1, safe: 2, blk_kick: 2, def_td: 6, def_2pt: 0, def_st_td: 6, def_st_ff: 1, def_st_fum_rec: 1,
  pts_allow_0: 10, pts_allow_1_6: 7, pts_allow_7_13: 4, pts_allow_14_20: 1, pts_allow_21_27: 0, pts_allow_28_34: -1, pts_allow_35p: -4 };
export const K_STD = { fgm_0_19: 3, fgm_20_29: 3, fgm_30_39: 3, fgm_40_49: 4, fgm_50p: 5, xpm: 1, fgmiss: -1, xpmiss: -1 };
const K2 = { own: 0.1914, imp: 0.0756, sp: 0.069, dome: 0.3668, cold: -0.3464, c0: -0.0714, week: 13 };

/** The league's own K and D/ST keys, for a position it starts: {K, DST}, null where it starts none or sends no keys (ESPN's aren't mapped). */
export function kdstKeys(settings) {
  const starts = pos => (settings?.starterSlots || []).some(s => s.count > 0 && s.eligible.includes(pos));
  const pick = (pos, re) => { const own = Object.fromEntries(Object.entries(settings?.scoring || {}).filter(([k, v]) => re.test(k) && typeof v === 'number')); return starts(pos) && Object.keys(own).length ? own : null; };
  return { K: pick('K', K_KEY), DST: pick('DST', DEF_KEY) };
}
// Kicker and team-defense scoring no number here counts, because the stats file has no column for it, by Sleeper's key; the pages name it. Checked
// against Sleeper's official points for every defense and kicker on a roster in two real leagues, Weeks 1-15 of 2026: these formulas match but for a few
// stat corrections. (Dec 23, audit) Fourth-down stops count too (stop4, from the dynasty builder), 1.3 points a game for the average defense in a league
// that gives 2; a stats file from before that has no column for them, and then they are still named.
const COUNTED = { K: /^(fgm(_(0_19|20_29|30_39|40_49|50p|50_59|60p|yds|yds_over_30))?|fgmiss.*|xpm|xpmiss)$/, DST: /^(sack|int|fum_rec|ff|safe|blk_kick|def_td|def_2pt|def_st_(td|ff|fum_rec)|(pts|yds)_allow.*)$/ };
const SCORED = { K: /^(fg|xp)(?!_ret)/, DST: /^(def_|sack_yd|tkl|qb_hit|(int|fum|blk_kick|fg)_ret_yd)/ };
const PLAIN = { def_4_and_stop: 'fourth-down stops', def_3_and_out: 'three-and-outs', def_forced_punts: 'forced punts', def_pass_def: 'passes defended', tkl_loss: 'tackles for loss', qb_hit: 'hits on the quarterback' };
/** What a league's K and D/ST scoring gives points for that these numbers leave out, for the positions it starts: {K: [...], DST: [...]} in words. */
export function uncounted(settings, stats = null) {
  const stops = !!stats?.def?.cols?.includes('stop4');
  const on = pos => (settings?.starterSlots || []).some(s => s.count > 0 && s.eligible.includes(pos));
  return Object.fromEntries(['K', 'DST'].map(pos => [pos, on(pos) ? Object.entries(settings.scoring || {}).filter(([k, v]) => v && SCORED[pos].test(k) && !COUNTED[pos].test(k) && !(stops && k === 'def_4_and_stop')).map(([k]) => PLAIN[k] || k) : []]));
}
const same = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].every(k => (a[k] || 0) === (b[k] || 0));
/** Does this league need the season's stats and lines to get its K or D/ST numbers? */
export const needsOwnScoring = settings => { const o = kdstKeys(settings); return !!((o.K && !same(o.K, K_STD)) || (o.DST && !same(o.DST, DEF_STD))); };

function kPoints(r, sc) {
  const k = x => Number(sc[x]) || 0, n = r.f0 + r.f20 + r.f30 + r.f40 + r.f50 + r.f60, d = Object.keys(sc).filter(x => /^fgmiss_/.test(x)).map(x => Number(sc[x]) || 0), miss = d.length ? d.reduce((a, b) => a + b, 0) / d.length : 0;
  return k('fgm_0_19') * r.f0 + k('fgm_20_29') * r.f20 + k('fgm_30_39') * r.f30 + k('fgm_40_49') * r.f40 + k('fgm_50p') * (r.f50 + r.f60) + k('fgm_50_59') * r.f50 + k('fgm_60p') * r.f60
    + k('fgm') * n + k('fgm_yds') * r.fgyd + k('fgm_yds_over_30') * Math.max(0, r.fgyd - 30 * n) + (k('fgmiss') + miss) * r.fmiss + k('xpm') * r.xpm + k('xpmiss') * r.xpmiss;
}
function defPoints(r, sc) {
  const k = x => Number(sc[x]) || 0, pa = r.pa, ya = r.ya;
  return k('sack') * r.sack + k('int') * r.int + k('fum_rec') * r.fr + k('ff') * r.ff + k('def_td') * r.dtd + k('safe') * r.sfty + k('blk_kick') * r.blk + k('def_2pt') * r.d2pt + k('def_st_td') * r.sttd + k('def_st_fum_rec') * r.stfr + k('def_st_ff') * r.stff + k('def_4_and_stop') * (r.stop4 || 0)
    + (pa <= 0 ? k('pts_allow_0') : pa <= 6 ? k('pts_allow_1_6') : pa <= 13 ? k('pts_allow_7_13') : pa <= 20 ? k('pts_allow_14_20') : pa <= 27 ? k('pts_allow_21_27') : pa <= 34 ? k('pts_allow_28_34') : k('pts_allow_35p'))
    + (ya < 100 ? k('yds_allow_0_100') : ya < 200 ? k('yds_allow_100_199') : ya < 300 ? k('yds_allow_200_299') : ya < 350 ? k('yds_allow_300_349') : ya < 400 ? k('yds_allow_350_399') : ya < 450 ? k('yds_allow_400_449') : ya < 500 ? k('yds_allow_450_499') : ya < 550 ? k('yds_allow_500_549') : k('yds_allow_550p'))
    + k('pts_allow') * pa + k('yds_allow') * ya;
}
const mean = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0), sum = a => a.reduce((x, y) => x + y, 0), group = (a, f) => { const o = {}; for (const x of a) (o[f(x)] ||= []).push(x); return o; };
const table = (cols, rows) => (rows || []).map(r => Object.fromEntries(cols.map((c, i) => [c, r[i]])));

/** Implied team totals: the posted line, else ratings from each team's last six posted lines and 0.8 for the home side (linesIdx). */
function lineIndex(lines) {
  const G = (lines.g || []).map(a => ({ w: a[0], h: key(a[1]), a: key(a[2]), sp: a[3], tot: a[4], dome: a[5] === 'dome', out: a[5] === 'outdoors' })), per = {};
  G.filter(g => g.sp != null && g.tot != null).sort((x, y) => x.w - y.w).forEach(g => { const hi = (g.tot + g.sp) / 2, ai = g.tot - hi; (per[g.h] ||= []).push({ imp: hi, opp: ai }); (per[g.a] ||= []).push({ imp: ai, opp: hi }); });
  const last = Object.fromEntries(Object.entries(per).map(([t, L]) => [t, L.slice(-6)])), all = Object.values(last).flat(), lgi = all.length ? mean(all.map(x => x.imp)) : 22.5, off = {}, def = {}, by = {};
  for (const [t, L] of Object.entries(last)) { off[t] = mean(L.map(x => x.imp)) - lgi; def[t] = mean(L.map(x => x.opp)) - lgi; }
  for (const g of G) {
    let hi, ai;
    if (g.sp != null && g.tot != null) { hi = (g.tot + g.sp) / 2; ai = g.tot - hi; } else { hi = lgi + (off[g.h] || 0) + (def[g.a] || 0) + 0.8; ai = lgi + (off[g.a] || 0) + (def[g.h] || 0) - 0.8; }
    by[`${g.h}|${g.w}`] = { imp: hi, opp: ai, vs: g.a, dome: g.dome, out: g.out }; by[`${g.a}|${g.w}`] = { imp: ai, opp: hi, vs: g.h, dome: g.dome, out: g.out };
  }
  return { by, lgi };
}

/** Points above expectation by opponent: what the other side allowed or scored against each team, against that side's average in its other games. */
function paeBy(games, lgAvg) {
  const own = group(games, g => g.t), out = {};
  for (const g of games) { const others = own[g.t].filter(x => x.w !== g.w); (out[g.vs] ||= []).push(g.pts - (others.length ? mean(others.map(x => x.pts)) : lgAvg)); }
  return out;
}

/** {K(team, week), DST(team, week)}: projected points in the scoring given (keys as Sleeper names them); null for a game that isn't on the schedule. */
export function kdstProjector(stats, lines, { K = K_STD, DST = DEF_STD } = {}) {
  const LX = lineIndex(lines), kr = table(stats.k_cols || [], stats.k), dr = table(stats.def?.cols || [], stats.def?.rows);
  const kg = kr.map(r => ({ t: key(r.tm), pts: kPoints(r, K) })), lgK = mean(kg.map(g => g.pts)), std = mean(kr.map(r => kPoints(r, K_STD))), sK = std > 0 ? lgK / std : 1;
  const ownK = Object.fromEntries(Object.entries(group(kg, g => g.t)).map(([t, L]) => [t, (sum(L.map(g => g.pts)) + 8 * lgK) / (L.length + 8)]));
  const dg = dr.map(r => ({ w: r.w, t: key(r.tm), vs: key(r.opp), pts: defPoints(r, DST) })), lgD = mean(dg.map(g => g.pts)), sD = lgD / 6.16;
  const ownD = Object.fromEntries(Object.entries(group(dg, g => g.t)).map(([t, L]) => [t, (sum(L.map(g => g.pts)) + 16 * lgD) / (L.length + 16)]));
  const opp = Object.fromEntries(Object.entries(paeBy(dg, lgD)).map(([t, L]) => [t, sum(L) / (L.length + 8)]));
  return {
    K: (t, w) => { const ln = LX.by[`${key(t)}|${w}`], own = ownK[key(t)]; return !ln || own == null ? null : lgK + K2.own * (own - lgK) + sK * (K2.imp * (ln.imp - LX.lgi) + K2.sp * (ln.imp - ln.opp) + (ln.dome ? K2.dome : 0) + (ln.out && w >= K2.week ? K2.cold : 0) + K2.c0); },
    DST: (t, w) => { const ln = LX.by[`${key(t)}|${w}`], own = ownD[key(t)]; return !ln || own == null ? null : lgD + 0.172 * (own - lgD) + 0.15 * (opp[ln.vs] || 0) - sD * (0.406 * (ln.opp - LX.lgi) + 0.062); }
  };
}

/**
 * data/kdst.json with its numbers in the league's own scoring, plus inLeague: {K, DST} = which of the two are. A position the league doesn't start stays in
 * standard scoring, as on the Stats page; so does everything when the season's stats or lines aren't there, or don't cover a team and week the file has.
 */
export function leagueKdst(kdst, settings, stats, lines) {
  if (!kdst?.teams) return kdst;
  const own = kdstKeys(settings), inLeague = { K: !!own.K && same(own.K, K_STD), DST: !!own.DST && same(own.DST, DEF_STD) }, teams = Object.fromEntries(Object.entries(kdst.teams).map(([t, x]) => [t, { ...x }]));
  const ok = stats && lines && Number(stats.season) === Number(kdst.season) && Number(lines.season) === Number(kdst.season) && stats.def && stats.k;
  if (ok && needsOwnScoring(settings)) {
    const P = kdstProjector(stats, lines, { K: own.K || K_STD, DST: own.DST || DEF_STD });
    for (const [pos, f] of [['K', 'k'], ['DST', 'dst']]) {
      if (!own[pos] || inLeague[pos]) continue;
      const next = Object.fromEntries(Object.entries(kdst.teams).map(([t, x]) => [t, Object.fromEntries(Object.keys(x[f] || {}).map(w => [w, P[pos](t, Number(w))]))]));
      if (Object.values(next).some(ws => Object.values(ws).some(v => !Number.isFinite(v)))) continue;
      for (const t of Object.keys(teams)) teams[t][f] = next[t];
      inLeague[pos] = true;
    }
  }
  return { ...kdst, teams, inLeague, uncounted: uncounted(settings, stats) };
}

/** The ones of K and DST this league starts; both without a league. */
export const kdstStarted = state => ['K', 'DST'].filter(p => !state || state.settings.starterSlots.some(s => s.count > 0 && s.eligible.includes(p)));
/** Which scoring the K and D/ST numbers on a page are in: "your league's scoring", "standard scoring", or both, and what of the league's they leave out.
 *  pos: the positions the page shows. */
export function kdstScoringText(proj, pos = ['K', 'DST']) {
  const L = proj.kdstInLeague || {}, own = pos.filter(p => L[p]), name = p => (p === 'DST' ? 'D/ST' : p), left = own.flatMap(p => proj.kdstUncounted?.[p] || []), less = left.length ? ` (not counting ${left.join(', ')})` : '';
  return own.length === pos.length && pos.length ? `your league's scoring${less}` : !own.length ? 'standard scoring' : `your league's scoring for ${own.map(name).join(' and ')}${less}, standard scoring for ${pos.filter(p => !L[p]).map(name).join(' and ')}`;
}
