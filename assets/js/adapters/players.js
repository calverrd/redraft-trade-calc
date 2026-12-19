// Player ID crosswalk, read from data/players.json (written by scripts/build_redraft_data.py).
// File: { updated, fields: ["name","pos","team","espn","fc","gsis"], p: { sleeperId: [name, pos, team, espn, fc, gsis] } }
// Sleeper ids are the canonical ids (CLAUDE.md section 2). Team defenses are keyed by their Sleeper id, the team
// abbreviation ("KC"), with pos "DST".

// ESPN pro team ids -> Sleeper team abbreviations. ESPN's team defenses use player id -(16000 + proTeamId),
// e.g. -16012 is Kansas City. Source: ESPN's pro team list (season endpoint, view=proTeamSchedules_wl), as used by
// the open-source espn-api client; ESPN's "WSH" is Sleeper's "WAS". Not yet confirmed against a live league from this
// workspace: espn.js compares it with each defense's own proTeamId on every sync and reports any mismatch, and the
// live gate (tests/state/check_live.mjs) fails on one.
export const ESPN_PRO_TEAMS = {
  1: 'ATL', 2: 'BUF', 3: 'CHI', 4: 'CIN', 5: 'CLE', 6: 'DAL', 7: 'DEN', 8: 'DET', 9: 'GB', 10: 'TEN',
  11: 'IND', 12: 'KC', 13: 'LV', 14: 'LAR', 15: 'MIA', 16: 'MIN', 17: 'NE', 18: 'NO', 19: 'NYG', 20: 'NYJ',
  21: 'PHI', 22: 'ARI', 23: 'PIT', 24: 'LAC', 25: 'SF', 26: 'SEA', 27: 'TB', 28: 'WAS', 29: 'CAR', 30: 'JAX',
  33: 'BAL', 34: 'HOU'
};

export function espnDstToSleeper(espnId) {
  const n = Number(espnId);
  if (!(n <= -16001 && n >= -16099)) return null;
  return ESPN_PRO_TEAMS[-n - 16000] || null;
}

export function makeIndex(json) {
  const p = (json && json.p) || {};
  const byEspn = new Map();
  for (const [sid, row] of Object.entries(p)) if (row[3] != null && row[3] !== '') byEspn.set(String(row[3]), sid);
  const toState = sid => {
    const r = p[sid];
    if (!r) return null;
    return { name: r[0], pos: r[1], nflTeam: r[2] || '', ids: { sleeper: sid, espn: r[3] == null ? null : String(r[3]), fantasycalc: r[4] == null ? null : Number(r[4]), gsis: r[5] == null ? null : String(r[5]) } };
  };
  return {
    size: Object.keys(p).length,
    has: sid => sid in p,
    player: toState,
    sleeperFromEspn: espnId => {
      const dst = espnDstToSleeper(espnId);
      if (dst) return p[dst] ? dst : null;
      return byEspn.get(String(espnId)) || null;
    }
  };
}

export async function loadIndex(url = './data/players.json', fetchFn = globalThis.fetch) {
  const r = await fetchFn(url);
  if (!r.ok) throw new Error(`players.json: HTTP ${r.status}`);
  return makeIndex(await r.json());
}
