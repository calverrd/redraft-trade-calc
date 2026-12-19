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
  24: 'rush_yd',
  25: 'rush_td',
  26: 'rush_2pt',
  42: 'rec_yd',
  43: 'rec_td',
  44: 'rec_2pt',
  53: 'rec',
  72: 'fum_lost'
};
// ESPN lineup slot id for TE. A TE premium shows up as pointsOverrides[TE_SLOT] on the receptions rule (stat 53).
export const ESPN_TE_SLOT = 6;

/** scoringItems -> { scoring, unmapped }. bonus_rec_te is the extra over the base reception value (never a total). */
export function mapEspnScoring(items = []) {
  const scoring = {}, unmapped = [];
  for (const it of items) {
    const key = ESPN_STAT_TO_SLEEPER[it.statId];
    const v = Number(it.points);
    if (!key) { if (v) unmapped.push({ statId: it.statId, points: v }); continue; }
    scoring[key] = (scoring[key] || 0) + (Number.isFinite(v) ? v : 0);
    if (it.statId === 53 && it.pointsOverrides && it.pointsOverrides[ESPN_TE_SLOT] != null) {
      const te = Number(it.pointsOverrides[ESPN_TE_SLOT]);
      if (Number.isFinite(te) && te !== v) scoring.bonus_rec_te = Math.round((te - v) * 1000) / 1000;
    }
  }
  return { scoring, unmapped };
}
