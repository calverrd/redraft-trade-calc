// ESPN scoring stat ids -> Sleeper scoring_settings keys (CLAUDE.md section 2: Sleeper's key names are canonical).
// ESPN gives each scoring rule as { statId, points, pointsOverrides }, points per unit (e.g. 0.04 per passing yard).
// Source: the stat id table in the open-source espn-api client (cwendt94/espn-api, espn/football/constant.py),
// which reads the same v3 endpoint. Only ids listed here are carried over; any other id a league scores is reported
// in `unmapped` so it is visible rather than silently dropped. Kicker and defense stat ids are left for Phase 2,
// when VORP needs them.
export const ESPN_STAT_TO_SLEEPER = {
  0: 'pass_att',
  1: 'pass_cmp',
  3: 'pass_yd',
  4: 'pass_td',
  19: 'pass_2pt',
  20: 'pass_int',
  23: 'rush_att',
  24: 'rush_yd',
  25: 'rush_td',
  26: 'rush_2pt',
  42: 'rec_yd',
  43: 'rec_td',
  44: 'rec_2pt',
  53: 'rec',
  68: 'fum',
  72: 'fum_lost',
  211: 'pass_fd',
  212: 'rush_fd',
  213: 'rec_fd'
};
// (Dec 23, audit) "Every N yards" rules, ESPN's other way to score yardage: stat id -> [Sleeper key, N]. They were unmapped, so a league set up that way
// ("every 25 passing yards" and so on) got no yardage points at all. Read as points / N a yard. ESPN pays whole steps only, so a projection comes out
// up to half a step high for each kind of yardage (about half a point where a step pays 1), much the same for everyone who gets that yardage.
export const ESPN_EVERY_N = {
  5: ['pass_yd', 5], 6: ['pass_yd', 10], 7: ['pass_yd', 20], 8: ['pass_yd', 25], 9: ['pass_yd', 50], 10: ['pass_yd', 100],
  27: ['rush_yd', 5], 28: ['rush_yd', 10], 29: ['rush_yd', 20], 30: ['rush_yd', 25], 31: ['rush_yd', 50], 32: ['rush_yd', 100],
  47: ['rec_yd', 5], 48: ['rec_yd', 10], 49: ['rec_yd', 20], 50: ['rec_yd', 25], 51: ['rec_yd', 50], 52: ['rec_yd', 100]
};
// ESPN lineup slot ids for the positions a rule can pay differently (pointsOverrides), with Sleeper's points-per-catch bonus for each. A TE premium shows
// up as pointsOverrides[6] on the receptions rule (stat 53).
export const ESPN_TE_SLOT = 6;
const REC_BONUS = { 0: 'bonus_rec_qb', 2: 'bonus_rec_rb', 4: 'bonus_rec_wr', [ESPN_TE_SLOT]: 'bonus_rec_te' };

/** scoringItems -> { scoring, unmapped, byPosition }. bonus_rec_te and the other three are the extra over the base reception value (never a total);
 *  byPosition: ids of the rules that pay a QB, RB, WR or TE differently on anything but catches, which Sleeper's keys can't say (Dec 23: those, and an
 *  RB's or WR's own catch value, used to be dropped without a word). */
export function mapEspnScoring(items = []) {
  const scoring = {}, unmapped = [], byPosition = [];
  for (const it of items) {
    const [key, per] = ESPN_EVERY_N[it.statId] || [ESPN_STAT_TO_SLEEPER[it.statId], 1];
    const v = Number(it.points);
    if (!key) { if (v) unmapped.push({ statId: it.statId, points: v }); continue; }
    scoring[key] = (scoring[key] || 0) + (Number.isFinite(v) ? v / per : 0);
    const own = Object.keys(REC_BONUS).map(slot => [slot, it.pointsOverrides?.[slot]]).filter(([, x]) => x != null && Number.isFinite(Number(x)) && Number(x) !== v);
    if (it.statId === 53) for (const [slot, x] of own) scoring[REC_BONUS[slot]] = Math.round((Number(x) - v) * 1000) / 1000;
    else if (own.length) byPosition.push(it.statId);
  }
  // (Dec 24) ESPN pays a first down on a touchdown too, as the NFL's own count does; Sleeper, whose keys these are, doesn't, and the site counts them Sleeper's way. So an ESPN league's first-down points go on its
  // touchdowns as well. From a scoring guide (fantasyfootballhelper.com, "points per first down"), not checked against a real ESPN box score.
  for (const [fd, td] of [['pass_fd', 'pass_td'], ['rush_fd', 'rush_td'], ['rec_fd', 'rec_td']]) if (scoring[fd]) scoring[td] = (scoring[td] || 0) + scoring[fd];
  return { scoring, unmapped, byPosition };
}
